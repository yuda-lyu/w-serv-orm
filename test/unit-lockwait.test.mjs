import assert from 'assert/strict'
import WServOrm from '../src/WServOrm.mjs'
import { buildBaseline, getRejectKey } from '../src/baseline.mjs'
import { createMemOrm } from './tools/memOrm.mjs'
import { getReject } from './tools/ormStub.mjs'
import { withTimeout, mkGate, flush, spyTimerMs, INT_CASES } from './tools/waitKit.mjs'


//規則帳本 R-GUARD-01(guardWrite之輸入檢查)、R-LOCK-01(表鎖與等候上限); 跨套件規格〈多人同時編輯之寫入契約〉
//持有者以測試控制之Promise持鎖, 等候逾時以小之lockWaitMs重現, 不以固定等待判定


let KEYS = ['id', 'name', 'order', 'timeUpdate', 'userIdUpdate']
let CG = { table: 'a', pk: 'id', fields: ['name'], orderKey: 'order' }

function mkSo(opt = {}) {
    let ds = {}
    for (let n of ['a', 'b', 'c']) {
        ds[n] = { keys: KEYS }
    }
    let m = createMemOrm()
    let diags = []
    let so = WServOrm(ds, m.WOrmMem, './unused', 'db', { funLog: (...a) => diags.push(a), ...opt })
    return { so, m, diags }
}

//hold, 以測試控制之Promise持有表鎖; 回傳{ gate, pm }, 返回時已取得鎖
async function hold(so, tables, ret = 'held') {
    let gate = mkGate()
    let entered = mkGate()
    let pm = so.withTabLocks(tables, async () => {
        entered.resolve()
        await gate.pm
        return ret
    })
    await withTimeout(entered.pm, '取得鎖')
    return { gate, pm }
}

let isLockErr = (e) => e instanceof Error && e.message === 'lockWaitTimeout' && e.key === 'lockWaitTimeout' && e.code === 'TIMEOUT' && getRejectKey(e) === 'lockWaitTimeout'


describe('guardWrite之輸入檢查(R-GUARD-01)', function() {

    //seed, 寫入一列並取得基準, 其後由他人改該列
    async function seed() {
        let o = mkSo()
        await o.so.woItems.a.save([{ id: 'r1', name: 'A', order: 1 }])
        let baseline = buildBaseline(await o.so.woItems.a.select({}), CG)
        await o.so.woItems.a.save([{ id: 'r1', name: 'by-other', order: 1 }])
        let cnt = { read: 0, write: 0 }
        let base = {
            tables: ['a'],
            read: async () => {
                cnt.read++
                return o.so.woItems.a.select({})
            },
            contract: CG,
            write: async () => {
                cnt.write++
                await o.so.woItems.a.save([{ id: 'r1', name: 'mine', order: 1 }])
                return 'written'
            },
        }
        return { ...o, baseline, base, cnt }
    }

    let MSG_KEY = 'invalid input of guardWrite, unsupported key'
    let MSG_ACC = 'invalid input of guardWrite, accessor property is not supported'
    let MSG_BASE = 'invalid input of guardWrite, contract needs baseline (undefined to skip the comparison)'
    let MSG_OBJ = 'invalid input of guardWrite, need an object'

    //rejects, 以p呼叫須reject該訊息之Error, read與write皆0次, 他人之值保留, 同表之鎖未被占用
    async function rejects(o, p, msg, label) {
        let e = await getReject(withTimeout(o.so.guardWrite(p), label))
        assert.ok(e instanceof Error, label)
        assert.equal(e.message, msg, label)
        assert.deepEqual(o.cnt, { read: 0, write: 0 }, label)
        assert.deepEqual(o.m.rows('a').map((v) => v.name), ['by-other'], label)
        assert.equal(await withTimeout(o.so.withTabLocks(['a'], () => 'free'), label), 'free', label)
    }

    it('GI01 五鍵有效而另有未知鍵(拼錯、Symbol鍵、不可列舉之鍵)者reject固定訊息且不回顯鍵名, 於取鎖與read之前', async function() {
        let o = await seed()
        let full = { ...o.base, baseline: o.baseline }
        await rejects(o, { ...full, baseLine: 1 }, MSG_KEY, 'baseLine')
        await rejects(o, { ...full, [Symbol('x')]: 1 }, MSG_KEY, 'Symbol鍵')
        await rejects(o, Object.defineProperty({ ...full }, 'hidden', { value: 1, enumerable: false }), MSG_KEY, '不可列舉之未知鍵')
    })

    it('GI02 baseline拼錯(取代baseline)而有contract者reject, 他人之修改不被覆蓋', async function() {
        let o = await seed()
        for (let k of ['baseLine', 'Baseline', 'base']) {
            await rejects(o, { ...o.base, [k]: o.baseline }, MSG_KEY, k)
        }
    })

    it('GI03 五鍵中任一為存取器者reject, getter不被執行', async function() {
        let o = await seed()
        let n = 0
        let full = { ...o.base, baseline: o.baseline }
        for (let k of ['tables', 'read', 'baseline', 'contract', 'write']) {
            let p = { ...full }
            Object.defineProperty(p, k, {
                get: () => {
                    n++
                    return full[k]
                },
                enumerable: true,
            })
            await rejects(o, p, MSG_ACC, k)
        }
        assert.equal(n, 0)
    })

    it('GI04 有contract而沒有自有之baseline鍵(缺鍵、只在原型上)者reject', async function() {
        let o = await seed()
        await rejects(o, { ...o.base }, MSG_BASE, '缺鍵')
        //原型為null之物件亦為純物件, 判定相同
        await rejects(o, Object.assign(Object.create(null), o.base), MSG_BASE, 'null原型')
    })

    it('GI05 不是純物件者(未給、null、原始值、陣列、函數、類別實例、baseline只在自訂原型上)reject need an object', async function() {
        let o = await seed()
        class C {}
        for (let [p, label] of [
            [undefined, 'undefined'], [null, 'null'], ['x', '字串'], [1, '數字'], [[], '陣列'], [() => 1, '函數'],
            [Object.assign(new C(), o.base, { baseline: o.baseline }), '類別實例'],
            [Object.assign(Object.create({ baseline: o.baseline }), o.base), '繼承之baseline'],
        ]) {
            await rejects(o, p, MSG_OBJ, label)
        }
    })

    it('GI06 寫明baseline: undefined而有contract者, 與兩者皆未給者: 不比對而寫入, 仍取鎖與讀取', async function() {
        for (let kind of ['baseline: undefined', '兩者皆無', '兩者皆undefined']) {
            let o = await seed()
            let p = { ...o.base }
            if (kind === 'baseline: undefined') {
                p.baseline = undefined
            }
            else if (kind === '兩者皆無') {
                delete p.contract
            }
            else {
                p.contract = undefined
                p.baseline = undefined
            }
            let h = await hold(o.so, ['a'])
            let pm = o.so.guardWrite(p)
            await flush()
            assert.deepEqual(o.cnt, { read: 0, write: 0 }, `${kind}: 等候表鎖`)
            h.gate.resolve()
            assert.equal(await withTimeout(pm, kind), 'written', kind)
            assert.deepEqual(o.cnt, { read: 1, write: 1 }, kind)
            assert.deepEqual(o.m.rows('a').map((v) => v.name), ['mine'], kind)
        }
    })

    it('GI07 帶有效基準者照常比對: 他人已改者baselineMismatch, 未改者寫入; baseline為null者baselineFormat', async function() {
        let o = await seed()
        assert.equal(getRejectKey(await getReject(o.so.guardWrite({ ...o.base, baseline: o.baseline }))), 'baselineMismatch')
        assert.equal(getRejectKey(await getReject(o.so.guardWrite({ ...o.base, baseline: null }))), 'baselineFormat')
        assert.equal(o.cnt.write, 0)
        let fresh = buildBaseline(await o.so.woItems.a.select({}), CG)
        assert.equal(await o.so.guardWrite({ ...o.base, baseline: fresh }), 'written')
    })

})


describe('表鎖之等候上限(opt.lockWaitMs, R-LOCK-01)', function() {

    it('LW01 持有者不落定時, 後到者於上限到時reject lockWaitTimeout(message、key、code), 其函數0次, 診斷恰一則列表名; 持有者放行後得其結果, 之後者可取得', async function() {
        let { so, diags } = mkSo({ lockWaitMs: 30 })
        let h = await hold(so, ['a'])
        let n = 0
        let e = await getReject(withTimeout(so.withTabLocks(['a'], () => {
            n++
        }), '等候逾時'))
        assert.ok(isLockErr(e), String(e))
        assert.deepEqual(diags, [['lock wait timeout', { tables: ['a'] }]])
        h.gate.resolve()
        assert.equal(await h.pm, 'held')
        assert.equal(await withTimeout(so.withTabLocks(['a'], () => 'next'), '其後取鎖'), 'next')
        assert.equal(n, 0, '逾時者之函數永不執行')
    })

    it('LW02 逾時不釋放持有者之鎖: 持有期間其後到者亦皆逾時, 不與持有者同時執行', async function() {
        let { so } = mkSo({ lockWaitMs: 20 })
        let h = await hold(so, ['a'])
        let ran = []
        for (let i = 0; i < 2; i++) {
            assert.ok(isLockErr(await getReject(withTimeout(so.withTabLocks(['a'], () => ran.push(i)), `第${i}個`))))
        }
        assert.deepEqual(ran, [])
        //不同表不受影響
        assert.equal(await so.withTabLocks(['b'], () => 'b-free'), 'b-free')
        h.gate.resolve()
        await h.pm
    })

    it('LW03 多表: 已取得第一表而等第二表逾時者, 釋出第一表, 等第一表者接續取得', async function() {
        let { so } = mkSo({ lockWaitMs: 1000 })
        let h = await hold(so, ['b'])
        let ms = await spyTimerMs(async (clock, list) => {
            //ab取得a之前推進時鐘, 使其等b之剩餘上限為20毫秒; 其後才等a者之上限為1000毫秒, 故必為ab先逾時
            let errAB = getReject(withTimeout(so.withTabLocks(['b', 'a'], () => 'ab'), 'ab'))
            clock.now = 980
            await flush()
            assert.deepEqual(list, [1000, 20], '已取得a而等候b')
            let ran = false
            let pmA = so.withTabLocks(['a'], () => {
                ran = true
                return 'a-ok'
            })
            await flush()
            assert.equal(ran, false, 'a由ab持有')
            assert.ok(isLockErr(await errAB))
            assert.equal(await withTimeout(pmA, 'a'), 'a-ok')
        })
        assert.deepEqual(ms, [1000, 20, 1000])
        h.gate.resolve()
        await h.pm
    })

    it('LW04 各表共用自呼叫起算之同一總期限: 等第一表用掉之時間自第二表之上限扣除', async function() {
        let { so } = mkSo({ lockWaitMs: 1000 })
        let ha = await hold(so, ['a'])
        let hb = await hold(so, ['b'])
        let e = null
        let ms = await spyTimerMs(async (clock, list) => {
            let pm = so.withTabLocks(['a', 'b'], () => 'never')
            await flush()
            assert.deepEqual(list, [1000])
            clock.now = 980.5
            ha.gate.resolve()
            e = await getReject(withTimeout(pm, '總期限'))
        })
        assert.deepEqual(ms, [1000, 20], '剩餘19.5毫秒進位')
        assert.ok(isLockErr(e))
        hb.gate.resolve()
        await Promise.all([ha.pm, hb.pm])
    })

    it('LW05 總期限於等第一表時已用盡者, 第二表之上限為0而非負值(負值會被視為不限等候)', async function() {
        let { so } = mkSo({ lockWaitMs: 1000 })
        let hb = await hold(so, ['b'])
        let e = null
        let ms = await spyTimerMs(async (clock) => {
            //a無人持有, 取得時不比對期限; 於其取得之前推進時鐘, 使等b時已逾總期限
            let pm = so.withTabLocks(['a', 'b'], () => 'never')
            clock.now = 5000
            e = await getReject(withTimeout(pm, '期限用盡'))
        })
        assert.deepEqual(ms, [1000, 0])
        assert.ok(isLockErr(e))
        hb.gate.resolve()
        await hb.pm
    })

    it('LW06 函數自己reject字串exceeded waitMs或帶code TIMEOUT之錯誤者原樣轉出, 不變成lockWaitTimeout, 無診斷', async function() {
        let { so, diags } = mkSo({ lockWaitMs: 30 })
        assert.equal(await getReject(so.withTabLocks(['a', 'b'], () => Promise.reject('exceeded waitMs'))), 'exceeded waitMs')
        let e = Object.assign(new Error('x'), { code: 'TIMEOUT' })
        assert.equal(await getReject(so.withTabLocks(['a'], () => {
            throw e
        })), e)
        assert.deepEqual(diags, [])
    })

    it('LW07 上限只及等候: 函數之執行時間長於lockWaitMs者正常完成(同一上限之後到者先逾時為證)', async function() {
        let { so } = mkSo({ lockWaitMs: 20 })
        let h = await hold(so, ['a'], 'long')
        assert.ok(isLockErr(await getReject(withTimeout(so.withTabLocks(['a'], () => 1), '後到者'))))
        h.gate.resolve()
        assert.equal(await h.pm, 'long')
    })

    it('LW08 同表重入: 內層於上限到時reject, 外層得以結束且鎖釋放', async function() {
        let { so } = mkSo({ lockWaitMs: 30 })
        let e = await getReject(withTimeout(so.withTabLocks(['a'], () => so.withTabLocks(['a'], () => 1)), '重入'))
        assert.ok(isLockErr(e))
        assert.equal(await withTimeout(so.withTabLocks(['a'], () => 'free'), '其後取鎖'), 'free')
    })

    it('LW09 巢狀次序相反之兩呼叫: 先到上限之一方得lockWaitTimeout, 另一方完成', async function() {
        let { so } = mkSo({ lockWaitMs: 1000 })
        //乙持b而後等c, 甲持c而後取a並等b; 甲取得a之前推進時鐘使其等b之剩餘上限為20毫秒, 乙等c之上限為1000毫秒, 故必為甲先逾時
        await spyTimerMs(async (clock) => {
            let inB = mkGate()
            let go = mkGate()
            let p2 = so.withTabLocks(['b'], async () => {
                inB.resolve()
                await go.pm
                return so.withTabLocks(['c'], () => 'two')
            })
            await withTimeout(inB.pm, '乙取得b')
            let p1 = so.withTabLocks(['c'], () => {
                let pm = so.withTabLocks(['a', 'b'], () => 'one')
                clock.now = 980
                go.resolve()
                return pm
            })
            assert.ok(isLockErr(await getReject(withTimeout(p1, '甲'))))
            assert.equal(await withTimeout(p2, '乙'), 'two')
        })
    })

    it('LW10 guardWrite等候逾時: 同一拒收鍵, read與write皆0次', async function() {
        let { so } = mkSo({ lockWaitMs: 30 })
        let h = await hold(so, ['a'])
        let n = 0
        let e = await getReject(withTimeout(so.guardWrite({
            tables: ['a'],
            read: async () => {
                n++
                return []
            },
            write: () => {
                n++
            },
        }), 'guardWrite'))
        assert.ok(isLockErr(e))
        assert.equal(n, 0)
        h.gate.resolve()
        await h.pm
        assert.equal(n, 0)
    })

    it('LW11 採用值: 未給與無效者600000, 有效者(含數字字串)為其值', async function() {
        for (let [v, exp] of INT_CASES) {
            let { so } = mkSo({ lockWaitMs: v })
            let h = await hold(so, ['a'])
            let ms = await spyTimerMs(async () => {
                let pm = so.withTabLocks(['a'], () => 'ok').catch((e) => e)
                h.gate.resolve()
                await pm
            })
            await h.pm
            assert.deepEqual(ms, [exp === null ? 600000 : exp], String(v))
        }
    })

})
