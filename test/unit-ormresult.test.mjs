import vm from 'vm'
import assert from 'assert/strict'
import getErrorMessage from 'wsemi/src/getErrorMessage.mjs'
import WServOrm from '../src/WServOrm.mjs'
import getMapOrm from '../src/getMapOrm.mjs'
import genTestData from '../src/genTestData.mjs'
import { genDiag, getBriefResult } from '../src/getDiagBrief.mjs'
import * as mDiagBrief from '../src/getDiagBrief.mjs'
import * as mIsOrmFail from '../src/isOrmFail.mjs'
import { createStub, getReject } from './tools/ormStub.mjs'
import { createMemOrm } from './tools/memOrm.mjs'
import { WRAPPED } from './tools/wrappedErrs.mjs'


//規則帳本 R-ORM-RESULT-01(寫入類回傳只認ORM明確回報之成功)、R-MSG-01(對外訊息為固定文字, 只列位置)、R-DIAG-01(主鍵與原文只在細節, 憑證逐值遮罩)
//w-orm系列規格: insert與delAll回聚合物件且ok為1; save與del回與輸入等長之逐筆陣列


let DS = { tests: { keys: ['id', 'name'] } }
let OK1 = { n: 1, ok: 1 }

function mkSo(plan = {}, ds = DS, url = './unused') {
    let stub = createStub()
    let diags = []
    let so = WServOrm(ds, stub.WOrmStub, url, 'db', { funLog: (...a) => diags.push(a) })
    let set = (p) => {
        stub.reset()
        diags.length = 0
        Object.assign(stub.plan, p)
    }
    set(plan)
    return { so, stub, diags, set, proc: (mode, input, opt) => so.procOrm('u1', 'tests', mode, input, opt) }
}


describe('ORM回傳只認成功: insert與delAll(聚合)', function() {

    let bads = [undefined, null, {}, [], { ok: false }, { ok: true }, { ok: '1' }, { ok: 0 }, { n: 1 }, [{ ok: 1 }, {}], [{ ok: 1 }, null], new Array(1), 1, 'x', true]

    it('OR01 沒有明確回報ok為1者(含無ok鍵、空陣列、陣列任一筆不是ok為1)皆以固定字串reject, 不回成功; 診斷一則', async function() {
        let { proc, set, diags } = mkSo()
        for (let r of bads) {
            for (let [mode, input, msg] of [['insert', [{ id: 'a' }], 'failed to insert data'], ['insert', { id: 'a' }, 'failed to insert data'], ['delAll', {}, 'failed to delete data'], ['delAll', { id: 'a' }, 'failed to delete data']]) {
                set({ [mode]: () => r })
                assert.equal(await getReject(proc(mode, input)), msg, `${mode} ${JSON.stringify(r)}`)
                assert.deepEqual(diags.map((v) => v[0]), [`tests.${mode} fail`])
            }
        }
    })

    it('OR02 回報ok為1者照常成功: 含略過既有主鍵與無命中(n為0), 及每筆皆ok為1之非空陣列', async function() {
        let { proc, set, diags } = mkSo()
        for (let r of [{ n: 1, ok: 1 }, { n: 0, ok: 1 }, { ok: 1 }, [{ ok: 1 }], [{ ok: 1 }, { n: 0, ok: 1 }]]) {
            set({ insert: () => r, delAll: () => r })
            assert.deepEqual(await proc('insert', [{ id: 'a' }]), [{ id: 'a' }])
            assert.deepEqual(await proc('delAll', {}), r)
            assert.deepEqual(diags, [])
        }
    })

})


describe('ORM回傳只認成功: save與del(逐筆)', function() {

    it('OR11 回傳不是陣列者(含ok為1之聚合物件)無從逐筆確認, 以固定字串reject; 陣列與單一物件輸入皆是', async function() {
        let { proc, set, diags } = mkSo()
        for (let r of [undefined, null, {}, { ok: 1 }, { n: 1, ok: 1 }, { ok: 0 }, 1, 'x', { 0: { ok: 1 }, length: 1 }]) {
            for (let [mode, msg] of [['save', 'failed to save data'], ['del', 'failed to delete data']]) {
                for (let input of [[{ id: 'a' }], { id: 'a' }]) {
                    set({ [mode]: () => r })
                    assert.equal(await getReject(proc(mode, input)), msg, `${mode} ${JSON.stringify(r)}`)
                    assert.deepEqual(diags.map((v) => v[0]), [`tests.${mode} fail`])
                }
            }
        }
    })

    it('OR12 回傳陣列而少一筆、缺ok、ok不為1或元素不是物件者, 列出該筆之位置', async function() {
        let { proc, set, diags } = mkSo()
        let cases = [
            [[], 'data[0], data[1], data[2]', [0, 1, 2]],
            [[OK1, OK1], 'data[2]', [2]],
            [[OK1, { n: 1 }, OK1], 'data[1]', [1]],
            [[null, OK1, OK1], 'data[0]', [0]],
            [[OK1, OK1, { ok: true }], 'data[2]', [2]],
            [[OK1, { ok: 0, err: 'E' }, 'x'], 'data[1], data[2]', [1, 2]],
        ]
        for (let [r, list, ks] of cases) {
            for (let [mode, msg] of [['save', 'failed to save data'], ['del', 'failed to delete data']]) {
                set({ [mode]: () => r })
                assert.equal(await getReject(proc(mode, [{ id: 'a' }, { id: 'b' }, { id: 'c' }])), `${msg}: ${list}`, `${mode} ${JSON.stringify(r)}`)
                assert.deepEqual(diags.map((v) => v.slice(0, 2)), [[`tests.${mode} fail`, { n: ks.length, ks }]])
            }
        }
    })

    it('OR13 save之輸入為單一物件而由本套件補欄位與主鍵者, 應有筆數以交給ORM者計: ORM回空陣列或該筆失敗皆列data[0]', async function() {
        let { proc, set } = mkSo({}, { tests: { keys: ['id', 'name', 'timeUpdate'] } })
        set({ save: () => [] })
        assert.equal(await getReject(proc('save', { name: undefined })), 'failed to save data: data[0]')
        set({ save: () => [{ ok: 0, err: 'E' }] })
        assert.equal(await getReject(proc('save', { name: undefined })), 'failed to save data: data[0]')
        set({ save: () => [OK1] })
        assert.equal(typeof (await proc('save', { name: undefined })).id, 'string')
    })

    it('OR14 ORM取空傳入之陣列後回空陣列者, 應有筆數以呼叫前計, 不當成功: save、del、mix之del與diff、genTestData皆是; 成功者回傳之id不受影響', async function() {
        let drain = (d) => {
            d.length = 0
            return []
        }
        let drainOk = (d) => {
            let r = d.map(() => OK1)
            d.length = 0
            return r
        }
        let drainAgg = (d) => {
            d.length = 0
            return OK1
        }
        let { proc, set } = mkSo()
        set({ save: drain, del: drain })
        assert.equal(await getReject(proc('save', [{ id: 'a' }, { id: 'b' }])), 'failed to save data: data[0], data[1]')
        assert.equal(await getReject(proc('del', [{ id: 'a' }, { id: 'b' }])), 'failed to delete data: data[0], data[1]')
        assert.equal(await getReject(proc('mix', { del: [{ id: 'a' }], diff: [{ id: 'b' }, { id: 'c' }] })), 'failed to delete data: data[0]; failed to update data: data[0], data[1]')
        set({ insert: drainAgg, save: drainOk, del: drainOk })
        assert.deepEqual(await proc('insert', [{ id: 'a' }]), [{ id: 'a' }])
        assert.deepEqual(await proc('save', [{ id: 'a' }]), [{ id: 'a' }])
        assert.deepEqual(await proc('mix', { add: [{ id: 'a' }], del: [{ id: 'b' }], diff: [{ id: 'c' }] }), [{ id: 'a' }, { id: 'b' }, { id: 'c' }])
        let e = await getReject(genTestData({ t: { funTest: () => [{ id: 'g1' }] } }, { t: { save: async (d) => drain(d) } }, { mode: 'funTest', bLog: false }))
        assert.ok(e.message.startsWith('failed to write test data into table[t]: [{"k":0,"id":"g1","err":'), e.message)
    })

    it('OR15 getRowsExpect: 陣列依length取快照(空洞為undefined, 不受覆寫之迭代器影響), 非空物件為1筆, 其餘原樣', function() {
        let { getRowsExpect } = mIsOrmFail
        let a = [{ id: 'a' }, { id: 'b' }]
        let r = getRowsExpect(a)
        assert.ok(r !== a && r[0] === a[0] && r[1] === a[1] && r.length === 2)
        a[Symbol.iterator] = function* () {}
        assert.equal(getRowsExpect(a).length, 2)
        assert.deepEqual(getRowsExpect(new Array(2)), [undefined, undefined])
        let o = { id: 'x' }
        assert.ok(getRowsExpect(o).length === 1 && getRowsExpect(o)[0] === o)
        let e = {}
        assert.equal(getRowsExpect(e), e)
        for (let v of [undefined, null, 'x', 1]) {
            assert.equal(getRowsExpect(v), v)
        }
    })

})


describe('ORM回傳只認成功: mix', function() {

    let input = () => ({ add: [{ id: 'a1' }], del: [{ id: 'd1' }], diff: [{ id: 'f1' }] })

    it('OR21 新增沒有明確成功者立即reject, 刪除與修改0次, 庫內舊列與被修改之列不變', async function() {
        for (let r of [undefined, [], {}, null, { ok: 0 }]) {
            let m = createMemOrm()
            let so = WServOrm(DS, m.WOrmMem, './unused', 'db', { funLog: () => {} })
            await so.woItems.tests.save([{ id: 'd1', name: 'old' }, { id: 'f1', name: 'old' }])
            m.reset()
            so.woItems.tests.insert = async () => r
            assert.equal(await getReject(so.procOrm('u1', 'tests', 'mix', { ...input(), diff: [{ id: 'f1', name: 'new' }] })), 'failed to insert data', JSON.stringify(r))
            assert.deepEqual([m.callsOf('del').length, m.callsOf('save').length], [0, 0])
            assert.deepEqual(m.rows('tests').map((v) => [v.id, v.name]), [['d1', 'old'], ['f1', 'old']])
        }
    })

    it('OR22 刪除或修改回傳不是陣列者(含ok為1之聚合物件)立即reject, 後續步驟不執行; 新增回ok為1之聚合物件為成功', async function() {
        let { proc, set, stub } = mkSo()
        for (let r of [undefined, { ok: 1 }, null, {}]) {
            set({ del: () => r })
            assert.equal(await getReject(proc('mix', input())), 'failed to delete data', JSON.stringify(r))
            assert.deepEqual(stub.calls.map((v) => v.fn), ['insert', 'del'])
            set({ save: () => r })
            assert.equal(await getReject(proc('mix', input())), 'failed to update data', JSON.stringify(r))
            assert.deepEqual(stub.calls.map((v) => v.fn), ['insert', 'del', 'save'])
        }
        set({ insert: () => ({ ok: 1 }) })
        assert.deepEqual(await proc('mix', input()), [{ id: 'a1' }, { id: 'd1' }, { id: 'f1' }])
    })

    it('OR23 刪除或修改回空陣列(少筆)者為逐筆失敗: 不中斷後續步驟, 最後一併reject並列位置', async function() {
        let { proc, set, stub } = mkSo()
        set({ del: () => [] })
        assert.equal(await getReject(proc('mix', input())), 'failed to delete data: data[0]')
        assert.deepEqual(stub.calls.map((v) => v.fn), ['insert', 'del', 'save'])
        set({ del: () => [], save: () => [] })
        assert.equal(await getReject(proc('mix', input())), 'failed to delete data: data[0]; failed to update data: data[0]')
    })

    it('OR24 刪除有逐筆失敗而修改整批失敗(reject、回聚合物件、回undefined)者, 訊息併入先前之逐筆失敗, 次序同步驟; 沒有逐筆失敗者只列整批失敗', async function() {
        //R-PERITEM-01: 只報修改失敗, 呼叫端會以為刪除皆已完成
        let { proc, set, stub } = mkSo()
        let bads = [() => Promise.reject(new Error('E-raw')), () => OK1, () => undefined]
        let two = () => ({ add: [{ id: 'a1' }], del: [{ id: 'd1' }, { id: 'd2' }], diff: [{ id: 'f1' }] })
        for (let save of bads) {
            set({ del: () => [OK1, { ok: 0, err: 'E-raw' }], save })
            assert.equal(await getReject(proc('mix', two())), 'failed to delete data: data[1]; failed to update data')
            assert.deepEqual(stub.calls.map((v) => v.fn), ['insert', 'del', 'save'])
            set({ save })
            assert.equal(await getReject(proc('mix', two())), 'failed to update data')
        }
        for (let del of bads) {
            set({ del })
            assert.equal(await getReject(proc('mix', two())), 'failed to delete data')
            assert.deepEqual(stub.calls.map((v) => v.fn), ['insert', 'del'])
        }
    })

    it('OR25 ORM函數同步拋錯(不是async之自製ORM)與回傳不是Promise者, 同ORM自身reject: 為該步驟整批失敗, 併入先前之逐筆失敗, 後續步驟不執行, 診斷為該步驟一則; 其他mode不變', async function() {
        //R-PERITEM-01 規則3: 三種失敗方式之結果須相同, 否則呼叫端不知先前之刪除有逐筆失敗
        let two = () => ({ add: [{ id: 'a1' }], del: [{ id: 'd1' }, { id: 'd2' }], diff: [{ id: 'f1' }] })
        let delPart = async (d) => d.map((_, k) => (k === 1 ? { ok: 0, err: 'E-raw' } : OK1))
        let throwE = () => {
            throw new RangeError('E-sync s3cr9t-77')
        }
        let throwStr = () => {
            throw 'E-str s3cr9t-77' // eslint-disable-line no-throw-literal
        }
        let hows = {
            reject: [() => Promise.reject(new RangeError('E-reject')), 'RangeError'],
            throw: [throwE, 'RangeError'],
            throwStr: [throwStr, null],
            array: [(d) => d.map(() => OK1), 'Error'],
            aggregate: [() => OK1, 'Error'],
            undefined: [() => undefined, 'Error'],
        }
        let steps = ['insert', 'del', 'save']
        let msgOf = {
            insert: 'failed to insert data',
            del: 'failed to delete data',
            save: 'failed to delete data: data[1]; failed to update data',
        }
        for (let how of Object.keys(hows)) {
            for (let [k, step] of steps.entries()) {
                let lab = `${how} ${step}`
                let calls = []
                let diags = []
                let [bad, errType] = hows[how]
                let fns = { insert: async () => OK1, del: delPart, save: async (d) => d.map(() => OK1), [step]: bad }
                let WOrm = function() {
                    return Object.fromEntries(steps.map((v) => [v, (d) => {
                        calls.push(v)
                        return fns[v](d)
                    }]))
                }
                let so = WServOrm(DS, WOrm, './unused', 'db', { funLog: (...a) => diags.push(a) })
                assert.equal(await getReject(so.procOrm('u1', 'tests', 'mix', two())), msgOf[step], lab)
                assert.deepEqual(calls, steps.slice(0, k + 1), lab)
                let ds = diags.filter((v) => v[0] !== 'tests.del fail')
                assert.deepEqual(ds.map((v) => v[0]), [`tests.${step} catch`], lab)
                if (errType !== null) {
                    assert.deepEqual(ds[0][1], { errType }, lab)
                }
                assert.ok(!JSON.stringify(diags.map((v) => v[1])).includes('s3cr9t'), lab)
                //單獨之insert、del、save仍由邊界保證處置: 同步拋出Error與回傳不是Promise者為固定字串
                if (how === 'throw' || how === 'aggregate') {
                    assert.equal(await getReject(so.procOrm('u1', 'tests', step, [{ id: 'x' }])), 'failed to process input', lab)
                }
            }
        }
    })

    it('OR26 以類別撰寫且方法讀寫this之ORM, 其函數回傳他realm之Promise者: mix三步驟皆成功, 各呼叫一次且this為該實例', async function() {
        //R-PERITEM-01 規則3: 回傳是否為Promise以有無catch判定, 不以本realm之instanceof; ORM之函數以實例之方法呼叫
        let toPm = vm.runInNewContext('(v) => Promise.resolve(v)')
        assert.ok(!(toPm(1) instanceof Promise)) //前提: 確為他realm之Promise
        class OrmCls {
            constructor() {
                this.calls = []
            }

            run(fn, r) {
                this.calls.push(fn)
                return toPm(r)
            }

            insert(d) {
                return this.run('insert', { n: d.length, ok: 1 })
            }

            del(d) {
                return this.run('del', d.map(() => OK1))
            }

            save(d) {
                return this.run('save', d.map(() => OK1))
            }
        }
        let diags = []
        let so = WServOrm(DS, OrmCls, './unused', 'db', { funLog: (...a) => diags.push(a) })
        assert.deepEqual(await so.procOrm('u1', 'tests', 'mix', input()), [{ id: 'a1' }, { id: 'd1' }, { id: 'f1' }])
        assert.deepEqual(so.woItems.tests.calls, ['insert', 'del', 'save'])
        assert.deepEqual(diags, [])
    })

})


describe('getBriefResult之判準與isOrmFail一致', function() {

    it('OR31 聚合物件只列ok為0, 其他只列型別; 陣列計ok不為1之筆數與位置; ok為存取器者不執行', function() {
        let n = 0
        let acc = Object.defineProperty({}, 'ok', {
            get: () => {
                n++
                return 0
            },
            enumerable: true,
        })
        let inherited = Object.create({ ok: 0 })
        for (let [r, exp] of [
            [{ ok: false }, { type: 'object' }], [{}, { type: 'object' }], [{ ok: 0 }, { ok: 0 }], [[], { n: 0, ks: [] }],
            [[{ ok: 1 }, {}, { ok: 0 }], { n: 2, ks: [1, 2] }], [acc, { type: 'object' }], [inherited, { type: 'object' }],
            [[{ ok: '1' }, null, 'x', { ok: 1 }], { n: 3, ks: [0, 1, 2] }],
            [undefined, { type: 'undefined' }], [null, { type: 'null' }], ['x', { type: 'string' }], [1, { type: 'number' }], [() => 1, { type: 'function' }],
        ]) {
            assert.deepEqual(getBriefResult(r), exp)
        }
        assert.equal(n, 0)
    })

})


describe('genTestData之寫入判定與轉換函數', function() {

    let ds = (rows) => ({ t: { funTest: () => rows } })
    let run = (rows, save, opt = {}) => genTestData(ds(rows), { t: { save } }, { mode: 'funTest', bLog: false, ...opt })
    let PRE = 'failed to write test data into table[t]: '

    it('OR41 save回傳不是陣列者reject, 訊息列原文(沒有JSON文字者為undefined字樣)', async function() {
        for (let [r, exp] of [[undefined, 'undefined'], [null, 'null'], [{}, '{}'], [{ n: 2, ok: 1 }, '{"n":2,"ok":1}'], ['x', '"x"'], [Symbol('s'), 'undefined']]) {
            let e = await getReject(run([{ id: 'g1' }], async () => r))
            assert.ok(e instanceof Error)
            assert.equal(e.message, `${PRE}${exp}`)
        }
    })

    it('OR42 失敗超過10筆者只列前10筆並附總筆數', async function() {
        let rows = Array.from({ length: 12 }, (_, k) => ({ id: `g${k}` }))
        let e = await getReject(run(rows, async (d) => d.map(() => ({ ok: 0, err: 'E-full' }))))
        assert.equal(e.message, `${PRE}${JSON.stringify(rows.slice(0, 10).map((v, k) => ({ k, id: v.id, err: 'E-full' })))}, ... (12 in total)`)
        let e10 = await getReject(run(rows.slice(0, 10), async (d) => d.map(() => ({ ok: 0, err: 'E-full' }))))
        assert.ok(!e10.message.includes('in total'))
    })

    it('OR43 hookFunTestData可為非同步: save收到解開後之列; 其reject轉出原值且不寫入; 非函數者視為未給', async function() {
        let got = []
        let save = async (d) => {
            got.push(d)
            return d.map(() => OK1)
        }
        await run([{ id: 'g1' }], save, { hookFunTestData: async (rows) => rows.map((v) => ({ ...v, x: 1 })) })
        await run([{ id: 'g1' }], save, { hookFunTestData: (rows) => rows.map((v) => ({ ...v, y: 1 })) })
        await run([{ id: 'g1' }], save, { hookFunTestData: 'x' })
        assert.deepEqual(got, [[{ id: 'g1', x: 1 }], [{ id: 'g1', y: 1 }], [{ id: 'g1' }]])
        let e = new Error('E-hook')
        assert.equal(await getReject(run([{ id: 'g1' }], save, { hookFunTestData: () => Promise.reject(e) })), e)
        assert.equal(got.length, 3)
    })

    it('OR44 應有筆數以轉換後之列計: hookFunTestData增一列而save只回一筆者reject, 列出該列之位置與主鍵; 減一列而save回一筆者成功', async function() {
        let save1 = async () => [OK1]
        let e = await getReject(run([{ id: 'g1' }], save1, { hookFunTestData: (rows) => [...rows, { id: 'g2' }] }))
        assert.ok(e.message.startsWith(PRE), e.message)
        let list = JSON.parse(e.message.slice(PRE.length))
        assert.deepEqual(list.map((v) => [v.k, v.id]), [[1, 'g2']])
        await run([{ id: 'g1' }, { id: 'g2' }], save1, { hookFunTestData: (rows) => rows.slice(0, 1) })
    })

    it('OR45 save回傳無法序列化者(BigInt、循環、toJSON拋錯): 原文改為只含型別之固定字樣, 仍列表名, 不外流序列化時之錯誤', async function() {
        let circ = { ok: 1 }
        circ.self = circ
        for (let [r, type] of [[{ n: 1n }, 'object'], [1n, 'bigint'], [circ, 'object'], [{
            toJSON() {
                throw new Error('E-json password=s3cr9t-77')
            },
        }, 'object']]) {
            let e = await getReject(run([{ id: 'g1' }], async () => r))
            assert.ok(e instanceof Error)
            assert.equal(e.message, `${PRE}<cannot be serialized: ${type}>`)
        }
    })

    //run3, 三表而第二張之save為save2; 回傳錯誤與各表之呼叫
    let run3 = async (save2) => {
        let calls = []
        let ds3 = {}
        let items = {}
        for (let t of ['t1', 't2', 't3']) {
            ds3[t] = {
                funTest: () => {
                    calls.push(`${t}.funTest`)
                    return [{ id: `${t}-1` }]
                },
            }
            items[t] = {
                save: (d) => {
                    calls.push(`${t}.save`)
                    return t === 't2' ? save2(d) : Promise.resolve(d.map(() => OK1))
                },
            }
        }
        return { err: await getReject(genTestData(ds3, items, { mode: 'funTest', bLog: false })), calls }
    }
    let PRE2 = 'failed to write test data into table[t2]: '
    let CALLS = ['t1.funTest', 't1.save', 't2.funTest', 't2.save']

    it('OR46 save回傳陣列而元素之ok或err為拋錯之存取器: 訊息列表名與遮罩後之原錯誤訊息, 原錯誤之遮罩副本在cause, 其後之表零呼叫', async function() {
        let bad = (key, thrown, o = {}) => Object.defineProperty(o, key, {
            get: () => {
                throw thrown
            },
            enumerable: true,
        })
        for (let mk of [(e) => bad('ok', e), (e) => bad('err', e, { ok: 0 })]) {
            let e = Object.assign(new RangeError('E mongodb://amy:s3cr9t-77@h1:27017/db'), { code: 'EACC' })
            let { err, calls } = await run3(async () => [mk(e)])
            assert.ok(err instanceof Error)
            assert.equal(err.message, `${PRE2}E mongodb://***@h1:27017/db`)
            assert.ok(err.cause instanceof RangeError && err.cause !== e)
            assert.deepEqual([err.cause.message, err.cause.code], ['E mongodb://***@h1:27017/db', 'EACC'])
            assert.ok(!`${err.stack} ${err.cause.stack}`.includes('s3cr9t'))
            assert.ok(e.message.includes('s3cr9t-77')) //呼叫端之原物件不變
            assert.deepEqual(calls, CALLS)
        }
        //所拋不是Error者亦同
        for (let [thrown, text] of [[null, '<no message: null>'], [undefined, '<no message: undefined>'], ['E-str token=zz9TokQ8', 'E-str token=***']]) {
            let { err } = await run3(async () => [bad('ok', thrown)])
            assert.equal(err.message, `${PRE2}${text}`)
            assert.ok('cause' in err && err.cause === (typeof thrown === 'string' ? 'E-str token=***' : thrown), text)
        }
    })

    it('OR47 save自身reject、同步拋錯、空訊息之連線錯誤、該表沒有ORM實例者: 同一格式, 無須遮罩之原錯誤以同一物件置於cause, 其後之表零呼叫', async function() {
        let e = Object.assign(new TypeError('E-plain'), { code: 'ECONNRESET' })
        let agg = Object.assign(new AggregateError([new Error('connect ECONNREFUSED ::1:1'), new Error('connect ECONNREFUSED 127.0.0.1:1')], ''), { code: 'ECONNREFUSED' })
        let empty = Object.assign(new Error(''), { code: 'ECONNRESET' })
        for (let [v, text] of [[e, 'E-plain'], [agg, 'connect ECONNREFUSED ::1:1; connect ECONNREFUSED 127.0.0.1:1'], [empty, '<no message: object, code: ECONNRESET>']]) {
            for (let save2 of [() => Promise.reject(v), () => {
                throw v
            }]) {
                let { err, calls } = await run3(save2)
                assert.ok(err instanceof Error && err !== v, text)
                assert.equal(err.message, `${PRE2}${text}`)
                assert.ok(err.cause === v, text)
                assert.deepEqual(calls, CALLS)
            }
        }
        let r = await getReject(genTestData(ds([{ id: 'g1' }]), {}, { mode: 'funTest', bLog: false }))
        assert.ok(r instanceof Error && r.message.startsWith(PRE) && r.cause instanceof TypeError, r.message)
    })

    it('OR48 save之連線錯誤為包裝者(自身之訊息為空, 驅動之原錯誤在original、parent): 訊息列原錯誤之各項原因且憑證已遮罩; 只有代碼者列代碼; original讀取拋錯者改取parent', async function() {
        for (let { name, mk, text } of WRAPPED) {
            let e = mk()
            assert.equal(e.message, '', name)
            let { err, calls } = await run3(() => Promise.reject(e))
            assert.equal(err.message, `${PRE2}${text}`, name)
            assert.ok(err.cause instanceof Error && !(err.cause.parent.errors ?? []).some((v) => v.message.includes('s3cr9t')), name)
            assert.deepEqual(calls, CALLS)
        }
    })

    it('OR49 save所reject者不是Error: 訊息取自遮罩後之原錯誤, 自有之message存取器不執行而列標記, 憑證鍵之值已遮罩', async function() {
        let n = 0
        let acc = Object.defineProperty({}, 'message', {
            get: () => {
                n++
                return 'E-acc'
            },
            enumerable: true,
        })
        for (let [v, text] of [[acc, '[Getter/Setter]'], [{ secretAccessKey: 's3cr9t-77' }, '{"secretAccessKey":"***"}']]) {
            let { err, calls } = await run3(() => Promise.reject(v))
            assert.equal(err.message, `${PRE2}${text}`)
            assert.ok(err.cause !== v, text)
            assert.deepEqual(calls, CALLS)
        }
        assert.equal(n, 0)
    })

})


describe('對外訊息不回顯呼叫端之輸入(R-MSG-01)', function() {

    let MARK = 'MARK<b>nope</b>'

    it('OR51 表名與mode無效者為固定文字, 診斷一則: safe只有型別, 細節為該值', async function() {
        let { so, diags, stub } = mkSo()
        for (let v of [MARK, 'constructor', '', 123, null, undefined, true, { MARK }]) {
            let type = v === null ? 'null' : typeof v
            diags.length = 0
            assert.equal(await getReject(so.procOrm('u1', v, 'select', {})), 'can not find table in ORM')
            assert.equal(diags.length, 1)
            assert.deepEqual(diags[0].slice(0, 2), ['procOrm invalid table', { type }])
            assert.deepEqual(JSON.stringify(diags[0][2]), JSON.stringify(v))
            diags.length = 0
            assert.equal(await getReject(so.procOrm('u1', 'tests', v, {})), 'invalid mode: must be select, insert, save, del, delAll or mix')
            assert.equal(diags.length, 1)
            assert.deepEqual(diags[0].slice(0, 2), ['procOrm invalid mode', { type }])
            assert.deepEqual(JSON.stringify(diags[0][2]), JSON.stringify(v))
        }
        assert.equal(await getReject(so.procOrm('u1', Symbol(MARK), 'select', {})), 'can not find table in ORM')
        assert.equal(stub.calls.length, 0)
    })

    it('OR52 主鍵為信箱之列失敗: save、del、mix三段之訊息只列位置, 主鍵與錯誤原文在細節而不在safe', async function() {
        let { proc, set, diags } = mkSo()
        let ID = 'someone@example.com'
        let fail = (d) => d.map(() => ({ ok: 0, err: 'E-raw' }))
        set({ save: fail, del: fail })
        for (let [mode, input, msg] of [
            ['save', [{ id: ID }], 'failed to save data: data[0]'],
            ['del', [{ id: ID }], 'failed to delete data: data[0]'],
            ['mix', { del: [{ id: ID }], diff: [{ id: `2${ID}` }] }, 'failed to delete data: data[0]; failed to update data: data[0]'],
        ]) {
            diags.length = 0
            assert.equal(await getReject(proc(mode, input)), msg)
            assert.ok(diags.length > 0)
            for (let d of diags) {
                assert.ok(!JSON.stringify(d.slice(0, 2)).includes(ID), mode)
                assert.ok(d[2][0].k === 0 && d[2][0].id.includes(ID) && d[2][0].err === 'E-raw', mode)
            }
        }
    })

    it('OR53 失敗超過10筆者列前10筆之位置並附總筆數', async function() {
        let { proc, set } = mkSo()
        set({ save: (d) => d.map(() => ({ ok: 0 })) })
        let rows = Array.from({ length: 11 }, (_, k) => ({ id: `r${k}` }))
        let list = rows.slice(0, 10).map((_, k) => `data[${k}]`).join(', ')
        assert.equal(await getReject(proc('save', rows)), `failed to save data: ${list}, ... (11 in total)`)
        assert.equal(await getReject(proc('save', rows.slice(0, 10))), `failed to save data: ${list}`)
    })

    it('OR54 直接使用getMapOrm(未給diag)之訊息相同', async function() {
        let logOrig = console.log
        console.log = () => {}
        try {
            let mapOrm = getMapOrm(DS, { tests: createStub().WOrmStub() })
            assert.equal(await getReject(mapOrm('u1', MARK, 'select', {})), 'can not find table in ORM')
            assert.equal(await getReject(mapOrm('u1', 'tests', MARK, {})), 'invalid mode: must be select, insert, save, del, delAll or mix')
        }
        finally {
            console.log = logOrig
        }
    })

})


describe('工具函數失敗訊息之遮罩次序(逐值遮罩後才序列化)', function() {

    //以genTestData之逐筆err與聚合原文驗之; recover共用同一函數, 接線見unit-bkrecover BR14
    let PW = 'pw"q9\\z-77'
    let run = (r, n = 1) => getReject(genTestData({ t: { funTest: () => Array.from({ length: n }, (_, k) => ({ id: `g${k}` })) } }, { t: { save: async () => r } }, { mode: 'funTest', bLog: false }))
    let listOf = (e) => JSON.parse(e.message.slice('failed to write test data into table[t]: '.length))

    it('OR61 err為巢狀JSON文字、密碼含引號: 密碼之任何片段皆不出現, 訊息之清單仍可解析', async function() {
        for (let pw of ['s3cr9t-77', PW]) {
            let err = `connect failed ${JSON.stringify({ host: 'h1', password: pw })}`
            let e = await run([{ ok: 0, err }])
            for (let frag of ['s3cr9t', 'pw"q9', 'q9\\', 'z-77']) {
                assert.ok(!e.message.includes(frag), `${frag}: ${e.message}`)
            }
            let list = listOf(e)
            assert.ok(list.length === 1 && list[0].k === 0 && list[0].id === 'g0' && list[0].err.startsWith('connect failed '), e.message)
        }
    })

    it('OR62 err為多行文字: 憑證遮罩而其餘各行保留', async function() {
        let list = listOf(await run([{ ok: 0, err: 'line one\npassword=s3cr9t-77\nline three' }]))
        assert.ok(list[0].err.startsWith('line one\n') && list[0].err.includes('***') && !list[0].err.includes('s3cr9t') && list[0].err.includes('line three'), list[0].err)
    })

    it('OR63 第一筆之err含未閉合引號而另有兩筆: 三筆皆列出, 第二、三筆不受影響', async function() {
        let list = listOf(await run([{ ok: 0, err: 'bad password="s3cr9t-77 unclosed' }, { ok: 0, err: 'E-second' }, { ok: 0, err: 'E-third' }], 3))
        assert.equal(list.length, 3)
        assert.ok(!list[0].err.includes('s3cr9t'), list[0].err)
        assert.deepEqual(list.slice(1), [{ k: 1, id: 'g1', err: 'E-second' }, { k: 2, id: 'g2', err: 'E-third' }])
    })

    it('OR64 聚合物件之原文: 憑證鍵與內文皆遮罩, 其餘鍵保留', async function() {
        let r = JSON.parse((await run({ n: 1, ok: 0, password: 's3cr9t-77', err: 'x password=s3cr9t-77', note: 'keep' })).message.slice('failed to write test data into table[t]: '.length))
        assert.ok(!JSON.stringify(r).includes('s3cr9t'), JSON.stringify(r))
        assert.deepEqual([r.n, r.ok, r.note], [1, 0, 'keep'])
    })

    it('OR65 每筆之err至多1000字元, 聚合原文至多20000字元, 一筆過長不影響其他筆', async function() {
        let list = listOf(await run([{ ok: 0, err: 'e'.repeat(1001) }, { ok: 0, err: 'f'.repeat(1000) }], 2))
        assert.ok(list[0].err.length <= 1003 && list[0].err.length >= 990 && list[0].err !== 'e'.repeat(1001), String(list[0].err.length))
        assert.equal(list[1].err, 'f'.repeat(1000))
        let e = await run({ ok: 0, err: 'g'.repeat(30000) })
        assert.ok(e.message.length > 19000 && e.message.length < 20100, String(e.message.length))
        //恰20000字元者原樣列出, 多1字元即截短
        for (let n of [20000, 20001]) {
            let r = { ok: 0, err: 'g'.repeat(n - '{"ok":0,"err":""}'.length) }
            let full = `failed to write test data into table[t]: ${JSON.stringify(r)}`
            assert.equal((await run(r)).message === full, n === 20000, String(n))
        }
    })

    it('OR66 清單內主鍵為BigInt者列為十進位文字, err為物件而未逾長度上限者仍為物件', function() {
        assert.deepEqual(JSON.parse(mDiagBrief.getShowFails([{ k: 0, id: 12n, err: { a: 1 } }], genDiag(undefined))), [{ k: 0, id: '12', err: { a: 1 } }])
    })

    it('OR67 長度上限以碼點計, 非BMP字元不因其佔兩個UTF-16單位而提早截短', function() {
        let diag = genDiag(undefined)
        let err = '\u{1F600}'.repeat(1000)
        assert.ok(JSON.parse(mDiagBrief.getShowFails([{ k: 0, id: 'a', err }], diag))[0].err === err)
        let raw = '\u{1F600}'.repeat(20000 - 2) //另有前後引號共20000碼點
        assert.ok(mDiagBrief.getShowRaw(raw, diag) === JSON.stringify(raw))
    })

    it('OR68 沒有JSON文字之ORM回傳(undefined、函數)列為undefined字樣', function() {
        for (let v of [undefined, () => {}]) {
            assert.equal(mDiagBrief.getShowRaw(v, genDiag(undefined)), 'undefined')
        }
    })

    it('OR69 getShowErr: 原錯誤之訊息至多1000碼點; 沒有訊息之物件列其JSON文字, 沒有文字者列型別', function() {
        let { getShowErr } = mDiagBrief
        let diag = genDiag(undefined)
        for (let c of ['e'.repeat(1000), '\u{1F600}'.repeat(1000)]) {
            assert.ok(getShowErr(new Error(c), diag) === c)
            let r = getShowErr(new Error(`${c}x`), diag)
            assert.ok(r !== `${c}x` && [...r].length <= 1003 && [...r].length >= 990, String([...r].length))
        }
        for (let [v, exp] of [['E-text', 'E-text'], [{ reason: 'E-r' }, '{"reason":"E-r"}'], [new Error(''), '<no message: object>'], [undefined, '<no message: undefined>'], [null, '<no message: null>'], ['', '<no message: string>']]) {
            assert.equal(getShowErr(v, diag), exp)
        }
    })

    it('OR70 getShowErr: 沒有訊息而有字串code者附上代碼(憑證已遮罩, 至多1000碼點); code不是非空字串或讀取拋錯者只列型別; 有訊息者不附', function() {
        let { getShowErr } = mDiagBrief
        let mk = (code, msg = '') => Object.assign(new Error(msg), { code })
        let diag = genDiag(undefined, ['zz9TokQ8'])
        for (let [e, exp] of [
            [mk('ECONNRESET'), '<no message: object, code: ECONNRESET>'],
            [{ message: '', code: 'EX' }, '<no message: object, code: EX>'],
            [mk('zz9TokQ8'), '<no message: object, code: ***>'],
            [mk('x mongodb://amy:s3cr9t-77@h1/db'), '<no message: object, code: x mongodb://***@h1/db>'],
            [mk(11000), '<no message: object>'],
            [mk(''), '<no message: object>'],
            [mk(null), '<no message: object>'],
            [mk('ECONNRESET', 'E-msg'), 'E-msg'],
        ]) {
            assert.equal(getShowErr(diag.err(e), diag), exp)
        }
        let full = getShowErr(mk('\u{1F600}'.repeat(1000)), diag)
        assert.ok(full === `<no message: object, code: ${'\u{1F600}'.repeat(1000)}>`)
        let cut = [...getShowErr(mk('\u{1F600}'.repeat(3000)), diag)].length - '<no message: object, code: >'.length
        assert.ok(cut >= 990 && cut <= 1003, String(cut)) //截短者另附省略號, 同OR69
        let acc = Object.defineProperty(new Error(''), 'code', {
            get: () => {
                throw new Error('E-getter')
            },
        })
        assert.equal(getShowErr(acc, diag), '<no message: object>')
        assert.equal(getShowErr(diag.err(acc), diag), '<no message: object>') //遮罩後之副本以標記代替存取器, 標記不是代碼
    })

    it('OR71 getShowErr: 沒有訊息者依original、parent之序取第一個訊息, 皆無者依自身、original、parent之序取第一個字串code; 各只取一層; 自身有訊息者不取', function() {
        let { getShowErr } = mDiagBrief
        let diag = genDiag(undefined)
        let mk = (o = {}, msg = '') => Object.assign(new Error(msg), o)
        let msg = (c) => new Error(c)
        for (let [e, exp] of [
            [mk({ original: msg('E-o'), parent: msg('E-p') }), 'E-o'],
            [mk({ original: mk({ code: 'EO' }), parent: msg('E-p') }), 'E-p'], //訊息優先於代碼
            [mk({ original: 'E-text' }), 'E-text'],
            [mk({ original: null, parent: undefined }), '<no message: object>'],
            [mk({ original: msg('E-o') }, 'E-self'), 'E-self'],
            [mk({ code: 'ES', original: mk({ code: 'EO' }), parent: mk({ code: 'EP' }) }), '<no message: object, code: ES>'],
            [mk({ code: 1, original: mk({ code: 'EO' }), parent: mk({ code: 'EP' }) }), '<no message: object, code: EO>'],
            [mk({ original: mk({ code: 2 }), parent: mk({ code: 'EP' }) }), '<no message: object, code: EP>'],
            [mk({ original: mk({ original: msg('E-deep'), code: 'EO' }) }), '<no message: object, code: EO>'],
            [mk({ original: mk({ parent: mk({ code: 'EDEEP' }) }) }), '<no message: object>'],
            [{ message: '', original: msg('E-o') }, 'E-o'], //自身不是Error而為一般物件者同此
            [mk({ original: new Error('E-o', { cause: msg('E-c') }) }), 'E-o'], //原錯誤有訊息者只列其自身之訊息, 不串接其cause
        ]) {
            assert.equal(getShowErr(diag.err(e), diag), exp)
        }
        //code由類別之原型存取器提供而讀取拋錯者略過, 續取下一個
        class ErrCode {
            get message() {
                return ''
            }

            get code() {
                throw new Error('E-getter')
            }
        }
        assert.equal(getShowErr(diag.err(Object.assign(new ErrCode(), { original: mk({ code: 'EO' }) })), diag), '<no message: object, code: EO>')
        assert.equal(getShowErr(diag.err(mk({ original: new ErrCode(), parent: mk({ code: 'EP' }) })), diag), '<no message: object, code: EP>')
        let self = mk({ code: 'ESELF' })
        self.original = self
        self.parent = self
        assert.equal(getShowErr(self, diag), '<no message: object, code: ESELF>')
        let long = getShowErr(mk({ parent: msg('e'.repeat(3000)) }), diag)
        assert.ok(long.length >= 990 && long.length <= 1003, String(long.length))
    })

    it('OR72 getShowErr: original、parent為存取器者不取其值, 不論在該錯誤本身或其類別之原型上: 原型存取器之值未經遮罩, 不得進入訊息', function() {
        let { getShowErr } = mDiagBrief
        let diag = genDiag(undefined)
        let n = 0
        class ErrProto extends Error {
            get original() {
                n++
                return new Error('E password=s3cr9t-77')
            }
        }
        let own = Object.defineProperty(new Error(''), 'original', {
            get: () => {
                n++
                return new Error('E password=s3cr9t-77')
            },
            enumerable: true,
        })
        for (let e of [new ErrProto(''), own]) {
            assert.equal(getShowErr(diag.err(e), diag), '<no message: object>')
            e.parent = new Error('E-parent')
            assert.equal(getShowErr(diag.err(e), diag), 'E-parent')
        }
        assert.equal(n, 0)
    })

    it('OR73 getShowErr: original、parent讀不到內容(得代替內容之標記或空的JSON文字)者略過, 改取下一個訊息或代碼; code同此; 自身之文字不受此限', function() {
        let { getShowErr } = mDiagBrief
        let diag = genDiag(undefined)
        let mk = (o) => Object.assign(new Error(''), o)
        let CRED = 'password=s3cr9t-77' //帶憑證者才會改為副本
        let big = Object.fromEntries(Array.from({ length: 6000 }, (_, k) => [`k${k}`, k])) //先於其後各鍵複製, 用盡副本之節點上限
        let revoked = () => {
            let r = Proxy.revocable({}, {})
            r.revoke()
            return r.proxy
        }
        let self = () => {
            let o = { note: CRED }
            o.message = o
            return o
        }
        class Tagged { //型別名由類別自訂者
            get [Symbol.toStringTag]() {
                return 'ErrTag'
            }
        }
        for (let [mark, fn, pre] of [
            ['[Getter/Setter]', () => Object.defineProperty({}, 'message', { get: () => 'E-acc', enumerable: true })],
            ['[Proxy]', revoked],
            ['[Proxy]', () => new Proxy({ message: 'E-trap' }, {})],
            ['[Promise]', () => Promise.resolve('E-pm')],
            ['[Object]', () => new WeakMap()],
            ['[Object]', () => new Headers({ a: '1' })],
            ['[Object]', () => mk({ message: { note: CRED } })],
            ['[Function]', () => () => {}],
            ['[RegExp]', () => Object.assign(/ab/, { note: CRED })],
            ['[Invalid Date]', () => Object.assign(new Date(NaN), { note: CRED })],
            ['[Circular]', self],
            ['[Truncated]', () => ({ note: CRED }), { big }],
            ['[Binary 12 bytes]', () => new Uint8Array(12)],
            ['[object Map]', () => new Map([['a', 1]])],
            ['[object Set]', () => new Set([1])],
            ['[object ErrTag]', () => new Tagged()],
            ['{}', () => ({})],
            ['[]', () => []],
            ['""', () => Object('')],
            ['null', () => ({ message: null })],
        ]) {
            //前提: wsemi實裝版對該值確實給此標記(改字樣者於此轉紅)
            assert.equal(getErrorMessage(diag.err(mk({ ...pre, original: fn() })).original), mark)
            for (let [o, exp] of [
                [{ original: fn(), parent: new Error('E-p') }, 'E-p'],
                [{ original: fn(), code: 'ES' }, '<no message: object, code: ES>'],
                [{ original: fn(), parent: mk({ code: 'EP' }) }, '<no message: object, code: EP>'],
                [{ original: mk({ code: 'EO' }), parent: fn() }, '<no message: object, code: EO>'],
                [{ code: fn(), original: mk({ code: 'EO' }) }, '<no message: object, code: EO>'],
                [{ original: fn() }, '<no message: object>'],
            ]) {
                assert.equal(getShowErr(diag.err(mk({ ...pre, ...o })), diag), exp, `${mark} ${Object.keys(o)}`)
            }
        }
        //只是含有標記, 或形似者, 為錯誤之內容
        for (let c of ['read [Proxy] failed', 'invalid input syntax for json: [object Object]', '[ECONNRESET]', '[1]', '[object A] is not a function [x]', '[Binary]', '{"a":1}', 'nullable', 'NULL', '[proxy]', 'null\n']) {
            assert.equal(getShowErr(diag.err(mk({ original: new Error(c), parent: new Error('E-p') })), diag), c)
        }
        //自身之文字原樣列出
        for (let [v, exp] of [[{}, '{}'], [[], '[]'], [() => {}, '[Function]'], [Promise.resolve(1), '[Promise]'], [new Map(), '[object Map]'], [{ message: null, code: 'ES' }, 'null'], [new Error('[Proxy]'), '[Proxy]']]) {
            assert.equal(getShowErr(diag.err(v), diag), exp)
        }
    })

    //文字由類別之原型提供而取自私有欄位者: 遮罩物件時看不到, 須於取得文字後再遮
    class ByMessage {
        #c
        constructor(c) {
            this.#c = c
        }

        get message() {
            return this.#c
        }
    }
    class ByToJSON {
        #o
        constructor(c, key = 'reason') {
            this.#o = { [key]: c }
        }

        toJSON() {
            return this.#o
        }
    }
    class ByToString {
        #c
        constructor(c) {
            this.#c = c
        }

        toString() {
            return this.#c
        }
    }
    class ByCode {
        #c
        constructor(c) {
            this.#c = c
        }

        get message() {
            return ''
        }

        get code() {
            return this.#c
        }
    }
    let PLACES = {
        self: (v) => v,
        cause: (v) => new Error('', { cause: v }),
        original: (v) => Object.assign(new Error(''), { original: v }),
        parent: (v) => Object.assign(new Error(''), { parent: v }),
    }
    //NONE, 遮罩後沒有內容者(空物件)之文字: 於錯誤本身與cause由getErrorMessage()序列化, 於original、parent則同沒有訊息
    let NONE = { self: '{}', cause: '{}', original: '<no message: object>', parent: '<no message: object>' }

    it('OR74 getShowErr: 訊息由原型之存取器、toJSON或toString提供, 或代碼由原型之存取器提供者, 不論為錯誤本身或在cause、original、parent, 憑證皆遮罩(由toJSON、toString提供而含憑證者, wsemi之diag.err回傳不含該兩函數之一般副本, 故只剩空物件之文字或只含型別之固定字樣); 已遮罩之文字不因再遮而改變', function() {
        let { getShowErr } = mDiagBrief
        let diag = genDiag(undefined, ['zz9TokQ8']) //zz9TokQ8只能由秘密清單認出
        let c = 'auth zz9TokQ8 of postgres://amy:s3cr9t-77@h1:5432/db failed'
        let m = 'auth *** of postgres://***@h1:5432/db failed'
        for (let [place, put] of Object.entries(PLACES)) {
            let none = NONE[place]
            for (let [C, exp] of [[ByMessage, m], [ByToJSON, none], [ByToString, none]]) {
                assert.equal(getShowErr(diag.err(put(new C(c))), diag), exp, `${place} ${C.name}`)
            }
            if (place !== 'cause') { //cause之代碼不取
                assert.equal(getShowErr(diag.err(put(new ByCode(c))), diag), `<no message: object, code: ${m}>`, place)
            }
            //憑證字不在鍵名結尾者: 值本身沒有可辨識之形式, 只能由鍵名認出; 一般物件逐值遮罩, 由toJSON提供者同上
            for (let key of ['secretAccessKey', 'secretKey', 'tokenValue', 'passwordHash']) {
                assert.equal(getShowErr(diag.err(put(new ByToJSON('s3cr9t-77', key))), diag), NONE[place], `${place} ${key}`)
                assert.equal(getShowErr(diag.err(put({ [key]: 's3cr9t-77' })), diag), `{"${key}":"***"}`, `${place} ${key}`)
            }
        }
        for (let t of [c, 'password=s3cr9t-77 tail', 'x {"password":"s3cr9t-77","n":1}', 'Server=h;Pwd=s3cr9t-77;Db=d', 'token: s3cr9t-77\nline two', 'relation "tests" does not exist']) {
            assert.equal(getShowErr(diag.err(new Error(t)), diag), diag.err(t))
            for (let mk of [(v) => ({ reason: v, n: 1 }), (v) => [v, 1]]) {
                assert.equal(getShowErr(diag.err(mk(t)), diag), JSON.stringify(mk(diag.err(t))))
            }
        }
    })

    it('OR75 getShowErr: 先遮罩再截短: 憑證跨在長度上限之切點上者, 其任何片段皆不出現(訊息與代碼)', function() {
        let { getShowErr } = mDiagBrief
        let diag = genDiag(undefined)
        let url = 'postgres://amy:s3cr9t-77@h1:5432/db'
        let head = 'e'.repeat(1000 - 'postgres://amy:s3c'.length)
        let c = `${head}${url}${' tail'.repeat(10)}`
        assert.ok(c.slice(0, 1000).endsWith(':s3c')) //前提: 切點在密碼內
        let exp = `${`${head}postgres://***@h1:5432/db${' tail'.repeat(10)}`.slice(0, 1000)}...`
        for (let [place, put] of Object.entries(PLACES)) {
            assert.equal(getShowErr(diag.err(put(new ByMessage(c))), diag), exp, place)
            assert.equal(getShowErr(diag.err(put(new ByToString(c))), diag), NONE[place], place)
            assert.ok(!getShowErr(diag.err(put(new ByToJSON(c))), diag).includes('s3c'), place)
            if (place !== 'cause') {
                assert.equal(getShowErr(diag.err(put(new ByCode(c))), diag), `<no message: object, code: ${exp}>`, place)
            }
        }
    })

    it('OR76 getShowErr: 訊息本身為JSON之物件或陣列之文字者逐值遮罩: 沒有可遮者維持原文字(含空白), 有者為其JSON文字; 巢狀過深者亦不漏出憑證', function() {
        let { getShowErr } = mDiagBrief
        let diag = genDiag(undefined, ['zz9TokQ8'])
        let get1 = (c) => getShowErr(diag.err(new Error(c)), diag)
        let deep = '{ "a": {"a": {"a": {"a": {"a": {"a": {"a": 1}}}}}}, "b": [1,  2] }' //深於遮罩檢查物件之層數而仍在副本之層數內: 結果為副本而內容相同
        for (let c of ['{ "a": 1,  "b": [1, 2] }', '[ 1, {"a": "x"} ]', '{\n  "a": null\n}', deep]) {
            assert.equal(get1(c), c)
        }
        for (let [c, exp] of [
            ['{"cookieCount": "s3cr9t-77", "a":  1}', '{"cookieCount":"***","a":1}'], //物件之鍵含cookie即遮, 文字則須以cookie結尾: 由逐值遮罩遮去
            ['[ {"cookieCount": "s3cr9t-77"},  1 ]', '[{"cookieCount":"***"},1]'],
            ['{"secretAccessKey": "s3cr9t-77", "a":  1}', '{"secretAccessKey": "***", "a":  1}'], //遮罩錯誤物件時(以文字)已遮者, 維持原文字之空白
            ['[ {"secretKey": "s3cr9t-77"},  1 ]', '[ {"secretKey": "***"},  1 ]'],
            ['{ "a": "auth zz9TokQ8" }', '{ "a": "auth ***" }'], //遮罩錯誤物件時已遮者, 逐值遮罩不再改變
        ]) {
            assert.equal(get1(c), exp)
        }
        //鍵名重複者解析後只留後一個, 前一個之憑證不得隨原文字列出(文字由類別之原型提供者, 遮罩錯誤物件時看不到)
        let genByProto = (c) => Object.create({
            get message() {
                return c
            },
        })
        for (let [c, exp] of [
            ['{"password":"s3cr9t-77","password":null}', '{"password":null}'],
            ['{"a":"postgres://u:s3cr9t-77@h/db","a":1}', '{"a":1}'],
        ]) {
            assert.equal(getShowErr(diag.err(genByProto(c)), diag), exp)
        }
        //深於副本之層數者, 其內容以標記代替, 憑證不出現
        let r = get1(`${'{"a": '.repeat(12)}{"secretKey": "s3cr9t-77"}${'}'.repeat(12)}`)
        assert.ok(r.startsWith('{"a":{"a":') && !r.includes('s3cr9t'), r)
    })

})
