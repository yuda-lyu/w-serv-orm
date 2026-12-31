import assert from 'assert/strict'
import WServOrm from '../src/WServOrm.mjs'
import getProc from '../src/getProc.mjs'
import getMapOrm from '../src/getMapOrm.mjs'
import { buildBaseline } from '../src/baseline.mjs'
import { createMemOrm } from './tools/memOrm.mjs'
import { createStub, getReject } from './tools/ormStub.mjs'


//檢查之值即使用之值: 呼叫端之物件於任何等候(擴充函數、取鎖、讀取、ORM呼叫)之前取快照, 其後之改動不影響本次呼叫
//規則帳本 R-SNAP-01; 各案皆以「等候期間原地改動」為輸入, 並以「不改動」為對照, 證明結果只由呼叫當下之值決定

let KEYS = ['id', 'name', 'order']
let mkDs = (type) => ({ a: { keys: KEYS, settings: { id: { pk: true, type } } }, b: { keys: KEYS } })
let OPT = { funLog: () => {} }

//mkMem, 記憶體ORM之實例與預存之列
function mkMem(rows = []) {
    let m = createMemOrm()
    let so = WServOrm(mkDs('STRING'), m.WOrmMem, 'u', 'd', OPT)
    for (let r of rows) {
        m.tables.a.set(r.id, { ...r })
    }
    return { m, so, ids: () => [...m.tables.a.keys()] }
}

//mkStub, 替身ORM之實例
function mkStub(type, plan = {}) {
    let stub = createStub()
    Object.assign(stub.plan, plan)
    let so = WServOrm(mkDs(type), stub.WOrmStub, 'u', 'd', OPT)
    return { so, stub, dels: () => stub.calls.filter((v) => v.fn === 'del').map((v) => v.data) }
}

//mkWide, 稀疏巨陣列, 讀取或查詢其元素逾1000次即拋錯: 逐格走訪者立即以錯誤現形, 不致懸置測試
function mkWide() {
    let n = 0
    let hit = () => {
        n++
        if (n > 1000) {
            throw new Error('逐格走訪稀疏巨陣列')
        }
    }
    return new Proxy(new Array(2 ** 32 - 1), {
        has: (t, k) => {
            hit()
            return Reflect.has(t, k)
        },
        get: (t, k, r) => {
            hit()
            return Reflect.get(t, k, r)
        },
        getOwnPropertyDescriptor: (t, k) => {
            hit()
            return Reflect.getOwnPropertyDescriptor(t, k)
        },
    })
}

//defTag, 於o定義型別標籤(Symbol.toStringTag)之存取器, 每執行一次即計於c.n; v為函數者以其結果為值(可拋錯)
function defTag(o, c, v) {
    return Object.defineProperty(o, Symbol.toStringTag, {
        configurable: true,
        get: () => {
            c.n++
            return typeof v === 'function' ? v() : v
        },
    })
}

//TAGS, 標籤存取器之各種結果
let TAGS = {
    text: 'T',
    object: 'Object',
    none: undefined,
    toss: () => {
        throw new Error('tag')
    },
}

let CG = { table: 'a', pk: 'id', fields: ['name'], orderKey: 'order' }


describe('R-SNAP-01 檢查之值即使用之值', function() {

    describe('procOrm第5參數', function() {

        it('SN01 mustExist、keepUserId於擴充檢查期間被改動者, 仍依呼叫當下之值執行', async function() {
            //R-ONLYMOD-01 規則2: 驗證先於擴充函數, 驗得之值即其後使用之值
            for (let when of ['none', 'check', 'pre']) {
                let opt = { mustExist: true }
                let { m, so, ids } = mkMem([])
                so.addFunCheck(async () => {
                    if (when === 'check') {
                        opt.mustExist = false
                    }
                    return true
                })
                so.addFunPreProcessing(async ({ input }) => {
                    if (when === 'pre') {
                        delete opt.mustExist
                    }
                    return { input }
                })
                assert.equal(await getReject(so.procOrm('u1', 'a', 'save', { id: 'x1', name: 'n' }, opt)), 'rowNotFound', when)
                assert.deepEqual(ids(), [], when)
                assert.equal(m.calls.filter((v) => v.fn === 'save').length, 0, when)
            }
            //反向: 呼叫當下未開啟者, 其後改為開啟亦不生效
            let opt = { mustExist: false }
            let { so, ids } = mkMem([])
            so.addFunCheck(async () => {
                opt.mustExist = true
                return true
            })
            await so.procOrm('u1', 'a', 'save', { id: 'x1', name: 'n' }, opt)
            assert.deepEqual(ids(), ['x1'])
        })

        it('SN02 keepUserId同; 交給mapOrm者為新物件, 第5參數未給者照舊不給', async function() {
            let got = []
            let p = getProc(async (...args) => {
                got.push(args)
                return 'r'
            })
            let opt = { keepUserId: true }
            p.addFunCheck(async () => {
                opt.keepUserId = false
                return true
            })
            await p.procOrm('u1', 'a', 'insert', { id: 'x' }, opt)
            await p.procOrm('u1', 'a', 'insert', { id: 'x' })
            assert.deepEqual(got[0], ['u1', 'a', 'insert', { id: 'x' }, { mustExist: false, keepUserId: true }])
            assert.notEqual(got[0][4], opt)
            assert.deepEqual(got[1].slice(0, 4), ['u1', 'a', 'insert', { id: 'x' }])
            assert.equal(got[1][4], undefined)
        })

    })


    describe('刪除之列', function() {

        it('SN03 mix之del陣列於新增期間被加入一筆: 只刪除呼叫當下所列者, 回傳亦同', async function() {
            //R-MIX-01: 新增與刪除同鍵者於寫入前整批拒絕; 其後加入者不屬於已檢查之輸入
            for (let [type, i1, i2] of [['STRING', 'a1', 'b1'], ['INTEGER', 1, 2]]) {
                for (let change of [false, true]) {
                    let input = { add: [{ id: i1, name: 'n' }], del: [{ id: i2 }] }
                    let { so, dels } = mkStub(type, {
                        insert: () => {
                            if (change) {
                                input.del.push({ id: i1 })
                            }
                            return { n: 1, nInserted: 1, ok: 1 }
                        },
                    })
                    let r = await so.procOrm('u1', 'a', 'mix', input)
                    assert.deepEqual(dels(), [[{ id: i2 }]], `${type} ${change}`)
                    assert.deepEqual(r, [{ id: i1 }, { id: i2 }], `${type} ${change}`)
                }
            }
        })

        it('SN04 mix之del列於新增期間被改動主鍵: 刪除與回傳皆依呼叫當下之主鍵', async function() {
            for (let [type, i1, i2] of [['STRING', 'a1', 'b1'], ['INTEGER', 1, 2]]) {
                let input = { add: [{ id: i1, name: 'n' }], del: [{ id: i2, name: 'old' }] }
                let { so, dels } = mkStub(type, {
                    insert: () => {
                        input.del[0].id = i1
                        return { n: 1, nInserted: 1, ok: 1 }
                    },
                })
                let r = await so.procOrm('u1', 'a', 'mix', input)
                assert.deepEqual(dels(), [[{ id: i2, name: 'old' }]], type)
                assert.deepEqual(r, [{ id: i1 }, { id: i2 }], type)
            }
        })

        it('SN16 mix之diff陣列於前面步驟期間被清空或加入一筆: 寫入與回傳皆依呼叫當下之內容', async function() {
            //R-SNAP-01: 清空者不得漏寫而回報成功; 原為空者不得改為執行寫入
            for (let [type, i1, i2] of [['STRING', 'a1', 'b1'], ['INTEGER', 1, 2]]) {
                for (let step of ['insert', 'del']) {
                    for (let n of [1, 0]) {
                        let input = { diff: n === 1 ? [{ id: i2, name: 'v' }] : [] }
                        input[step === 'insert' ? 'add' : 'del'] = [{ id: i1, name: 'n' }]
                        let { so, stub } = mkStub(type, {
                            [step]: () => {
                                if (n === 1) {
                                    input.diff.length = 0
                                }
                                else {
                                    input.diff.push({ id: i2, name: 'late' })
                                }
                                return step === 'insert' ? { n: 1, nInserted: 1, ok: 1 } : [{ n: 1, nDeleted: 1, ok: 1 }]
                            },
                        })
                        let r = await so.procOrm('u1', 'a', 'mix', input)
                        let saves = stub.calls.filter((v) => v.fn === 'save').map((v) => v.data.map(({ id, name }) => ({ id, name })))
                        assert.deepEqual(saves, n === 1 ? [[{ id: i2, name: 'v' }]] : [], `${type} ${step} ${n}`)
                        assert.deepEqual(r, n === 1 ? [{ id: i1 }, { id: i2 }] : [{ id: i1 }], `${type} ${step} ${n}`)
                    }
                }
            }
        })

        it('SN05 del加mustExist: 存在檢查期間改動輸入(加入一筆、改主鍵; 陣列與單一物件)者, 刪除恰為已檢查之列', async function() {
            //R-ONLYMOD-01: 任一列不存在即零刪除, 故刪除者須為已確認存在者
            let acts = {
                push: (v) => v.push({ id: 'z9' }),
                row: (v) => {
                    v[0].id = 'z9'
                },
                one: (v) => {
                    v.id = 'z9'
                },
            }
            for (let [k, act] of Object.entries(acts)) {
                let input = k === 'one' ? { id: 'a1' } : [{ id: 'a1' }]
                let { so, dels } = mkStub('STRING', {
                    select: () => {
                        act(input)
                        return [{ id: 'a1' }]
                    },
                })
                await so.procOrm('u1', 'a', 'del', input, { mustExist: true })
                assert.deepEqual(dels(), [k === 'one' ? { id: 'a1' } : [{ id: 'a1' }]], k)
            }
        })

        it('SN06 快照不改變交給ORM之內容: 自有屬性(含Symbol鍵與不可列舉者)與原型照舊, 存取器不執行, 非物件之列與陣列列、函數列為原值; 不改呼叫端之物件', async function() {
            class Row {
                constructor(id) {
                    this.id = id
                }
            }
            let sy = Symbol('s')
            let n = 0
            let acc = { id: 'k2' }
            let read = () => {
                n++
                return 1
            }
            Object.defineProperty(acc, 'x', { enumerable: true, get: read })
            let fn = () => {}
            let arr = ['k9']
            let hid = Object.defineProperty({ id: 'k6' }, 'note', { value: 'h', enumerable: false })
            let rows = [new Row('k1'), acc, { id: 'k3', [sy]: 5 }, true, 'k4', 7, arr, fn, Object.assign(Object.create(null), { id: 'k5' }), hid]
            let { so, dels } = mkStub('INTEGER')
            await so.procOrm('u1', 'a', 'mix', { del: rows })
            let d = dels()[0]
            assert.equal(d.length, rows.length)
            assert.ok(d !== rows)
            assert.ok(d[0] !== rows[0] && d[0] instanceof Row && d[0].id === 'k1')
            assert.ok(d[1] !== acc && typeof Object.getOwnPropertyDescriptor(d[1], 'x').get === 'function')
            assert.equal(n, 0)
            assert.equal(d[2][sy], 5)
            assert.deepEqual(d.slice(3, 6), [true, 'k4', 7])
            assert.equal(d[6], arr)
            assert.equal(d[7], fn)
            assert.equal(Object.getPrototypeOf(d[8]), null)
            assert.equal(d[8].id, 'k5')
            assert.ok(d[9] !== hid)
            assert.deepEqual(Object.getOwnPropertyDescriptors(d[9]), Object.getOwnPropertyDescriptors(hid))
            assert.equal(rows[0].id, 'k1')
        })

        it('SN17 帶主鍵而不是一般物件之列(Date、Error、Map、陣列等)於等候期間被改動主鍵: 仍依呼叫當下之主鍵刪除', async function() {
            let kinds = {
                date: () => new Date(0),
                error: () => new Error('e'),
                regexp: () => /x/,
                arr: () => ['z'],
                str: () => Object('s'),
                map: () => new Map(),
                set: () => new Set(),
                u8: () => new Uint8Array(2),
                tag: () => ({ [Symbol.toStringTag]: 'T' }),
            }
            for (let [k, f] of Object.entries(kinds)) {

                //del加mustExist: 存在檢查期間改為庫內另一列之主鍵; 陣列與單一物件
                for (let one of [false, true]) {
                    if (one && k === 'arr') {
                        continue //陣列即批次
                    }
                    let { m, so, ids } = mkMem([{ id: 'a1' }, { id: 'b1' }])
                    let row = Object.assign(f(), { id: 'b1' })
                    m.plan.select = (args, tb) => {
                        row.id = 'a1'
                        return [...tb.values()]
                    }
                    await so.procOrm('u1', 'a', 'del', one ? row : [row], { mustExist: true })
                    assert.deepEqual(ids(), ['a1'], `del ${k} ${one}`)
                }

                //mix: 新增期間改為剛新增之主鍵; 帶標籤者於此入口整批拒收
                if (['map', 'set', 'u8', 'tag'].includes(k)) {
                    continue
                }
                let { m, so, ids } = mkMem([{ id: 'b1' }])
                let row = Object.assign(f(), { id: 'b1' })
                m.plan.delay = 1
                let pm = so.procOrm('u1', 'a', 'mix', { add: [{ id: 'n1' }], del: [row] })
                await new Promise((resolve) => setTimeout(resolve, 0))
                row.id = 'n1'
                assert.deepEqual(await pm, [{ id: 'n1' }, { id: 'b1' }], `mix ${k}`)
                assert.deepEqual(ids(), ['n1'], `mix ${k}`)
            }
        })

        it('SN18 不是一般物件之列: 讀得到主鍵者交給ORM之複本只含主鍵(陣列仍為陣列), 讀不到主鍵者為原值', async function() {
            let withId = (v, id = 'k1') => Object.assign(v, { id, note: 'x' })
            let hide = (v) => Object.defineProperty(v, 'id', { value: 'k1', enumerable: false })
            let olds = [new Date(0), hide(new Date(0)), withId(() => {})]
            let rows = [withId(new Date(0)), withId(['z']), withId(new Date(0), null), withId(new Date(0), 7), ...olds]
            let { so, dels } = mkStub('INTEGER')
            await so.procOrm('u1', 'a', 'mix', { del: rows.filter((v) => v !== olds[1]) })
            let d = dels()[0]
            assert.deepEqual(d.slice(0, 4), [{ id: 'k1' }, Object.assign([], { id: 'k1' }), { id: null }, { id: 7 }])
            assert.ok(Array.isArray(d[1]))
            assert.ok(d[4] === olds[0] && d[5] === olds[2])
            assert.ok(rows[0] instanceof Date && rows[0].note === 'x')

            //帶mustExist之del, 主鍵不可列舉者讀不到, 不視為存在
            let o = mkStub('INTEGER', { select: () => [{ id: 'k1' }] })
            assert.equal(await getReject(o.so.procOrm('u1', 'a', 'del', [olds[1]], { mustExist: true })), 'rowNotFound')
            assert.deepEqual(o.dels(), [])
        })

        it('SN22 刪除列之標籤以存取器提供(自有、原型上、經Proxy包裝)者, 不執行該存取器: 帶mustExist者交ORM之複本只含主鍵, 未帶者為原物件(其單一列除外: 刪除之後核對結果時會讀取, 不影響刪除與回傳)', async function() {
            let places = {
                own: (c, v, id) => defTag({ id, note: 'x' }, c, v),
                proto: (c, v, id) => Object.assign(Object.create(defTag({}, c, v)), { id, note: 'x' }),
                proxy: (c, v, id) => new Proxy(defTag({ id, note: 'x' }, c, v), {}),
            }
            for (let [p, mk] of Object.entries(places)) {
                for (let [t, v] of Object.entries(TAGS)) {
                    for (let id of ['k1', 7]) {
                        for (let one of [false, true]) {
                            let name = [p, t, id, one].join()
                            let c = { n: 0 }
                            let row = mk(c, v, id)
                            let a = mkStub('STRING', { select: () => [{ id: 'k1' }, { id: '7' }] })
                            await a.so.procOrm('u1', 'a', 'del', one ? row : [row], { mustExist: true })
                            assert.equal(c.n, 0, name)
                            assert.deepEqual(a.dels(), [one ? { id: String(id) } : [{ id: String(id) }]], name)

                            let b = mkStub('STRING')
                            await b.so.procOrm('u1', 'a', 'del', one ? row : [row])
                            if (!one) { //單一列之標籤由w-data-collector之getItemsFail於刪除之後讀取, 不屬R-SNAP-01
                                assert.equal(c.n, 0, name)
                            }
                            assert.ok((one ? b.dels()[0] : b.dels()[0][0]) === row, name)
                        }
                    }
                }
            }
        })

        it('SN23 刪除列之標籤為資料屬性或沒有標籤者之複本: 標籤稱他種類者只含主鍵, 稱Object、不是字串與沒有標籤者(類別實例、Proxy包裝、原型鏈很長者)含全部自有屬性', async function() {
            class Row {
                constructor() {
                    Object.assign(this, { id: 'k1', note: 'x' })
                }
            }
            let tag = (v) => ({ id: 'k1', note: 'x', [Symbol.toStringTag]: v })
            let long = null
            for (let k = 0; k < 200; k++) {
                long = Object.create(long)
            }
            //nested, 每次取原型皆得另一個Proxy: 走訪須有上限
            let nested = () => new Proxy({ id: 'k1', note: 'x' }, { getPrototypeOf: nested })
            //proxies, 原型鏈上恰有n個Proxy之列: 上限為64個, 逾者不算一般物件
            let proxies = (n) => {
                let p = Object.prototype
                for (let k = 0; k < n; k++) {
                    p = new Proxy(Object.create(p), {})
                }
                return Object.assign(Object.create(p), { id: 'k1', note: 'x' })
            }
            let cases = {
                other: [tag('T'), false],
                object: [tag('Object'), true],
                number: [tag(5), true],
                protoOther: [Object.assign(Object.create({ [Symbol.toStringTag]: 'T' }), { id: 'k1', note: 'x' }), false],
                protoFirst: [Object.assign(Object.create(Object.create({ [Symbol.toStringTag]: 'T' }, { [Symbol.toStringTag]: { value: 'Object' } })), { id: 'k1', note: 'x' }), true],
                row: [new Row(), true],
                proxy: [new Proxy({ id: 'k1', note: 'x' }, {}), true],
                protoProxy: [Object.assign(Object.create(new Proxy({}, {})), { id: 'k1', note: 'x' }), true],
                long: [Object.assign(Object.create(long), { id: 'k1', note: 'x' }), true],
                nested: [nested(), false],
                proxies64: [proxies(64), true],
                proxies65: [proxies(65), false],
            }
            for (let [k, [row, all]] of Object.entries(cases)) {
                let { so, dels } = mkStub('STRING', { select: () => [{ id: 'k1' }] })
                await so.procOrm('u1', 'a', 'del', [row], { mustExist: true })
                let r = dels()[0][0]
                assert.ok(r !== row, k)
                assert.deepEqual([r.id, r.note], ['k1', all ? 'x' : undefined], k)
                if (all) {
                    assert.ok(Object.getPrototypeOf(r) === Object.getPrototypeOf(row), k)
                    assert.deepEqual(Reflect.ownKeys(r), Reflect.ownKeys(row), k)
                }
                else {
                    assert.deepEqual(Reflect.ownKeys(r), ['id'], k)
                }
            }
        })

        it('SN24 不是一般物件之列而主鍵為有限數字: mix之del與帶mustExist之del交給ORM者相同, 字串型主鍵欄為其字串形式, 整數型主鍵欄為原值; 存在檢查用同一值', async function() {
            //R-ID-02 規則2: del與mix.del之有限數字主鍵以字串形式處置
            let kinds = { date: () => new Date(0), error: () => new Error('e'), regexp: () => /x/, plain: () => ({ note: 'x' }), arr: () => ['z'] }
            for (let type of ['STRING', 'INTEGER']) {
                for (let [k, f] of Object.entries(kinds)) {
                    let got = []
                    for (let mode of ['mix', 'del']) {
                        let row = Object.assign(f(), { id: 7 })
                        let { so, stub, dels } = mkStub(type, { select: () => [{ id: type === 'STRING' && k !== 'arr' ? '7' : 7 }] })
                        await so.procOrm('u1', 'a', mode, mode === 'mix' ? { del: [row] } : [row], mode === 'mix' ? undefined : { mustExist: true })
                        let r = dels()[0][0]
                        got.push(r)
                        assert.equal(r.id, type === 'STRING' && k !== 'arr' ? '7' : 7, `${type} ${k} ${mode}`)
                        assert.equal(row.id, 7)
                        if (mode === 'del') {
                            assert.deepEqual(stub.calls.filter((v) => v.fn === 'select').map((v) => v.data), [{ id: { $in: [r.id] } }], `${type} ${k}`)
                        }
                    }
                    assert.deepEqual(got[0], got[1], `${type} ${k}`)
                }
            }
        })

    })


    describe('guardWrite之輸入', function() {

        //run, 於取鎖等候與read期間改動輸入; when為lock時先由他人持有該表之鎖
        let run = async (act, when, useBaseline = true) => {
            let { m, so } = mkMem([{ id: 'r1', name: 'now', order: 1 }])
            let old = buildBaseline([{ id: 'r1', name: 'old', order: 1 }], CG)
            let now = buildBaseline([{ id: 'r1', name: 'now', order: 1 }], CG)
            let p = {
                tables: ['a'],
                baseline: useBaseline === 'now' ? now : old,
                contract: { ...CG, fields: [...CG.fields] },
                wrote: 0,
            }
            let input = {
                tables: p.tables,
                baseline: p.baseline,
                contract: p.contract,
                read: async () => {
                    if (when === 'read') {
                        act(p, { old, now })
                    }
                    return [...m.tables.a.values()]
                },
                write: async () => {
                    p.wrote++
                    return 'written'
                },
            }
            let hold = null
            if (when === 'lock') {
                hold = so.withTabLocks(['a'], async () => {
                    await new Promise((resolve) => setTimeout(resolve, 5))
                    act(p, { old, now })
                })
            }
            let r
            try {
                r = await so.guardWrite(input)
            }
            catch (err) {
                r = err.key
            }
            await hold
            return [r, p.wrote]
        }

        it('SN07 baseline於等鎖或read期間被改成相符者(整份換掉、換掉一項、改一項之摘要): 仍以呼叫當下者比對而拒收, 零寫入', async function() {
            let acts = {
                none: () => {},
                splice: (p, { now }) => p.baseline.splice(0, p.baseline.length, ...now),
                item: (p, { now }) => {
                    p.baseline[0] = now[0]
                },
                digest: (p, { now }) => {
                    p.baseline[0][1] = now[0][1]
                },
            }
            for (let when of ['lock', 'read']) {
                for (let [k, act] of Object.entries(acts)) {
                    assert.deepEqual(await run(act, when), ['baselineMismatch', 0], `${when} ${k}`)
                }
            }
        })

        it('SN08 baseline呼叫當下相符而其後被改成不符或格式不合者: 照常寫入', async function() {
            for (let when of ['lock', 'read']) {
                assert.deepEqual(await run((p) => p.baseline.push('bad'), when, 'now'), ['written', 1], when)
                assert.deepEqual(await run((p) => {
                    p.baseline[0].length = 0
                }, when, 'now'), ['written', 1], when)
            }
        })

        it('SN09 contract於等鎖或read期間被改動者(換scope使比對範圍變空、改fields): 仍依呼叫當下之契約比對', async function() {
            let scope = (p) => {
                p.contract.scope = () => false
                p.baseline.length = 0
            }
            let fields = (p) => {
                p.contract.fields[0] = 'id'
            }
            for (let when of ['lock', 'read']) {
                assert.deepEqual(await run(scope, when), ['baselineMismatch', 0], when)
                assert.deepEqual(await run(fields, when, 'now'), ['written', 1], when)
            }
        })

        it('SN10 不合格之baseline照舊於read之後以baselineFormat拒收(含空洞與稀疏巨陣列, 不逐格走訪), 契約錯誤照舊先於取鎖', async function() {
            let { so } = mkMem([])
            let sparse = [['r1', 'h1:00000000000000']]
            sparse[2] = ['r2', 'h1:00000000000000']
            let bads = [null, 'x', {}, [1], [null], [['r1']], [['r1', 'h1:00000000000000', 1]], sparse, mkWide(), [mkWide()]]
            for (let [k, baseline] of bads.entries()) {
                let nRead = 0
                let e = await getReject(so.guardWrite({
                    tables: ['a'],
                    read: async () => {
                        nRead++
                        return []
                    },
                    baseline,
                    contract: CG,
                    write: async () => assert.fail('不應寫入'),
                }))
                assert.equal(e.key, 'baselineFormat', String(k))
                assert.equal(nRead, 1, String(k))
            }
            let e = await getReject(so.guardWrite({ tables: ['a'], read: async () => assert.fail('不應讀取'), baseline: [], contract: { ...CG, fields: [] }, write: async () => {} }))
            assert.equal(e.message, 'invalid contract: fields needs a non-empty array')
        })

        it('SN19 contract各鍵只讀一次: 檢查與比對用同一份, 每次讀取之值不同者以第一次為準', async function() {
            //本案只驗有效之鍵之讀取次數; 拒收者不執行存取器由SN20、SN25驗
            //mkCt, 各鍵皆為存取器, 第一次之後給bad之值
            let mkCt = (good, bad, n) => {
                let c = {}
                for (let k of Object.keys(good)) {
                    n[k] = 0
                    Object.defineProperty(c, k, {
                        enumerable: true,
                        get: () => {
                            n[k]++
                            return n[k] === 1 ? good[k] : bad[k]
                        },
                    })
                }
                return c
            }
            let old = buildBaseline([{ id: 'r1', name: 'old', order: 1 }], CG)
            let { so } = mkMem([])
            let nRead = 0
            let nWrite = 0
            let run = (contract) => getReject(so.guardWrite({
                tables: ['a'],
                read: async () => {
                    nRead++
                    return [{ id: 'r1', name: 'now', order: 1 }]
                },
                baseline: old,
                contract,
                write: async () => {
                    nWrite++
                },
            }))

            //第一次有效而其後改為不比對name者: 仍以第一次之契約比對而拒收
            let n = {}
            let e = await run(mkCt(CG, { ...CG, fields: ['id'], pk: 1, table: 'zz' }, n))
            assert.equal(e.key, 'baselineMismatch')
            assert.deepEqual(n, { table: 1, pk: 1, fields: 1, orderKey: 1 })
            assert.deepEqual([nRead, nWrite], [1, 0])

            //第一次無效而其後有效者: 於read之前拒收
            n = {}
            e = await run(mkCt({ ...CG, pk: '' }, CG, n))
            assert.equal(e.message, 'invalid contract: pk needs a non-empty string')
            assert.deepEqual([nRead, nWrite], [1, 0])
        })

        it('SN20 無效之contract以原訊息於取鎖之前拒收: 不是一般物件、未知鍵(含不可列舉與Symbol鍵)', async function() {
            class Ct {
                constructor() {
                    Object.assign(this, CG)
                }
            }
            let hide = (k) => Object.defineProperty({ ...CG }, k, { value: 1, enumerable: false })
            //toss, 該鍵為讀取即拋錯之存取器: 拒收者不執行之
            let toss = (o, k) => Object.defineProperty(o, k, {
                enumerable: true,
                get: () => {
                    throw new Error('read')
                },
            })
            let notObj = 'invalid contract: need an object'
            let badKey = 'invalid contract: unsupported key'
            let cases = [
                [null, notObj],
                ['x', notObj],
                [1, notObj],
                [Object.assign(() => {}, CG), notObj],
                [Object.assign([], CG), notObj],
                [Object.assign(new Date(0), CG), notObj],
                [Object.assign(Object.setPrototypeOf(new Date(0), null), CG), notObj],
                [new Ct(), notObj],
                [Object.create(CG), notObj],
                [{ ...CG, orderkey: 'order' }, badKey],
                [hide('orderkey'), badKey],
                [hide(Symbol('s')), badKey],
                [toss({ ...CG }, 'extra'), badKey],
                [toss({ ...CG }, Symbol('s')), badKey],
                [toss(new Ct(), 'fields'), notObj],
            ]
            let { so } = mkMem([])
            await so.withTabLocks(['a'], async () => { //他人持有該表之鎖: 於取鎖之前拒收者不必等候
                for (let [k, [contract, msg]] of cases.entries()) {
                    for (let baseline of [[], undefined]) {
                        let e = await getReject(so.guardWrite({ tables: ['a'], read: async () => assert.fail('不應讀取'), baseline, contract, write: async () => assert.fail('不應寫入') }))
                        assert.equal(e.message, msg, String(k))
                    }
                }
            })
            for (let contract of [CG, Object.assign(Object.create(null), CG), { ...CG, scope: undefined, serverOnly: null }]) {
                assert.equal(await so.guardWrite({ tables: ['a'], read: async () => [], baseline: [], contract, write: async () => 'written' }), 'written')
            }
        })

        it('SN25 contract之標籤以存取器提供者, 拒收之前不執行該存取器: 自有者為未知鍵, 原型上者不是一般物件; 標籤為資料屬性者之收拒不變', async function() {
            let notObj = 'invalid contract: need an object'
            let badKey = 'invalid contract: unsupported key'
            let mkNull = () => Object.create(null)
            let { so } = mkMem([])
            let run = (contract, baseline) => so.guardWrite({ tables: ['a'], read: async () => [], baseline, contract, write: async () => 'written' })
            for (let [t, v] of Object.entries(TAGS)) {
                for (let baseline of [[], undefined]) {
                    let places = {
                        own: [(c) => defTag({ ...CG }, c, v), badKey],
                        ownHasProto: [(c) => defTag(Object.assign(Object.create(mkNull()), CG), c, v), badKey],
                        ownNull: [(c) => defTag(Object.assign(mkNull(), CG), c, v), badKey],
                        ownProxy: [(c) => new Proxy(defTag({ ...CG }, c, v), {}), badKey],
                        proto: [(c) => Object.assign(Object.create(defTag(mkNull(), c, v)), CG), notObj],
                        protoClass: [(c) => Object.assign(Object.create(defTag({}, c, v)), CG), notObj],
                        ownClass: [(c) => defTag(Object.assign(Object.create({}), CG), c, v), notObj],
                        ownArr: [(c) => defTag(Object.assign([], CG), c, v), notObj],
                        fun: [(c) => defTag(Object.assign(() => {}, CG), c, v), notObj],
                    }
                    for (let [p, [mk, msg]] of Object.entries(places)) {
                        let c = { n: 0 }
                        let e = await getReject(run(mk(c), baseline))
                        assert.equal(e.message, msg, [t, p].join())
                        assert.equal(c.n, 0, [t, p].join())
                    }
                }
            }

            //標籤為資料屬性, 或沒有標籤
            let tag = (o, v) => Object.defineProperty(o, Symbol.toStringTag, { value: v })
            let args = (function() {
                return arguments
            })()
            let cases = [
                [tag({ ...CG }, 'T'), notObj],
                [tag({ ...CG }, 'Object'), badKey],
                [tag({ ...CG }, 5), badKey],
                [Object.assign(Object.create(tag(mkNull(), 'T')), CG), notObj],
                [Object.assign(args, CG), notObj],
                [Object.assign(Object.create(tag(mkNull(), 'Object')), CG), null],
                [Object.assign(Object.create(mkNull()), CG), null],
                [new Proxy({ ...CG }, {}), null],
            ]
            for (let [k, [contract, msg]] of cases.entries()) {
                if (msg === null) {
                    assert.equal(await run(contract, []), 'written', String(k))
                    continue
                }
                assert.equal((await getReject(run(contract, []))).message, msg, String(k))
            }
        })

        it('SN21 使用端之scope收到之this為contract之快照: 不是原物件, 各鍵與屬性特性同所給之一般物件', async function() {
            //本案只驗有效之契約; 拒收者不執行存取器由SN20、SN25驗
            let self = null
            let contract = {
                ...CG,
                scope: function() {
                    self = this
                    return true
                },
            }
            let rows = [{ id: 'r1', name: 'x', order: 1 }]
            let baseline = buildBaseline(rows, contract)
            assert.ok(self === contract, '直接呼叫者為原物件')
            let { so } = mkMem([])
            assert.equal(await so.guardWrite({ tables: ['a'], read: async () => rows, baseline, contract, write: async () => 'written' }), 'written')
            assert.ok(self !== contract)
            assert.ok(Object.getPrototypeOf(self) === Object.prototype)
            assert.deepEqual(Object.getOwnPropertyDescriptors(self), Object.getOwnPropertyDescriptors(contract))
        })

    })


    describe('前處理之回傳', function() {

        it('SN11 input只讀一次: 每次讀取之值不同者以第一次為準, 第一次為undefined者reject而不呼叫ORM', async function() {
            for (let [seq, expect] of [[[{ name: 'x' }, undefined], [{ name: 'x' }]], [[undefined, { name: 'x' }], []]]) {
                for (let mode of ['select', 'delAll']) {
                    let n = 0
                    let { so, stub } = mkStub('INTEGER')
                    so.addFunPreProcessing(async () => ({
                        get input() {
                            return seq[n++]
                        },
                    }))
                    let e = null
                    try {
                        await so.procOrm('u1', 'a', mode, { name: 'x' })
                    }
                    catch (err) {
                        e = err
                    }
                    assert.equal(e, expect.length > 0 ? null : 'invalid return of pre-processing, need an object with input', mode)
                    assert.equal(n, 1, mode)
                    assert.deepEqual(stub.calls.map((v) => v.data), expect, mode)
                }
            }
        })

        it('SN11b 讀取input拋錯者視同前處理拋錯: 轉出之錯誤已移除連線憑證, 不呼叫ORM', async function() {
            let stub = createStub()
            let so = WServOrm(mkDs('STRING'), stub.WOrmStub, 'mongodb://usr:MARKpwd@127.0.0.1:1', 'd', OPT)
            so.addFunPreProcessing(async () => ({
                get input() {
                    throw new Error('can not read mongodb://usr:MARKpwd@127.0.0.1:1')
                },
            }))
            let e = await getReject(so.procOrm('u1', 'a', 'select', {}))
            assert.ok(e instanceof Error && e.message.startsWith('can not read '), String(e))
            assert.ok(!e.message.includes('MARKpwd'), e.message)
            assert.equal(stub.calls.length, 0)
        })

    })


    describe('建構之選項', function() {

        //mkOpt, 各鍵為計次之存取器, vals[鍵]為依次回傳之值(取完後固定為最後一個)
        let mkOpt = (vals) => {
            let n = {}
            let opt = {}
            for (let [k, vs] of Object.entries(vals)) {
                n[k] = 0
                Object.defineProperty(opt, k, { enumerable: true, get: () => vs[Math.min(n[k]++, vs.length - 1)] })
            }
            return { opt, n }
        }

        it('SN12 WServOrm與getProc對opt之各鍵恰讀一次(含已移除之三鍵與debug、funLog)', function() {
            let one = { useCheckUser: [false], getUserById: [null], useExcludeWhenNotAdmin: [false], debug: [true], funLog: [() => {}], checkTimeoutMs: [1000] }
            let a = mkOpt({ ...one, logDetail: [false], lockWaitMs: [1000] })
            WServOrm(mkDs('STRING'), createStub().WOrmStub, 'u', 'd', a.opt)
            assert.deepEqual(a.n, { useCheckUser: 1, getUserById: 1, useExcludeWhenNotAdmin: 1, debug: 1, funLog: 1, checkTimeoutMs: 1, logDetail: 1, lockWaitMs: 1 })
            let b = mkOpt(one)
            getProc(getMapOrm({}, {}), b.opt)
            assert.deepEqual(b.n, { useCheckUser: 1, getUserById: 1, useExcludeWhenNotAdmin: 1, debug: 1, funLog: 1, checkTimeoutMs: 1 })
        })

        it('SN13 已移除之鍵第二次讀取才給值者不使建構中途拋錯: 建構成功, 已建立之ORM皆在回傳之實例內; 第一次即給值者於建立任何ORM之前拋錯', function() {
            for (let [vs, ok] of [[[false, true], true], [[true, false], false]]) {
                for (let k of ['useCheckUser', 'getUserById', 'useExcludeWhenNotAdmin']) {
                    let made = 0
                    let WOrm = function() {
                        made++
                    }
                    let run = () => WServOrm(mkDs('STRING'), WOrm, 'u', 'd', mkOpt({ [k]: vs, funLog: [() => {}] }).opt)
                    if (ok) {
                        assert.deepEqual(Object.keys(run().woItems), ['a', 'b'], k)
                        assert.equal(made, 2, k)
                    }
                    else {
                        assert.throws(run, (e) => e.message.startsWith(`opt.${k} has been removed, `))
                        assert.equal(made, 0, k)
                    }
                }
            }
        })

        it('SN13b checkTimeoutMs經WServOrm仍生效, 且取自建構當下', async function() {
            let opt = { checkTimeoutMs: 20, funLog: () => {} }
            let so = WServOrm(mkDs('STRING'), createStub().WOrmStub, 'u', 'd', opt)
            opt.checkTimeoutMs = 100000
            so.addFunCheck(() => new Promise(() => {}))
            assert.equal(await getReject(so.procOrm('u1', 'a', 'select', {})), 'permission denied')
        })

    })


    describe('表鎖之表名', function() {

        it('SN14 withTabLocks之表名各只讀一次, 檢查與取鎖同一份; 不依陣列之迭代器', async function() {
            let { so } = mkMem([])
            let n = 0
            let names = ['b']
            Object.defineProperty(names, 0, { enumerable: true, get: () => (n++ === 0 ? 'a' : 'b') })
            let odd = ['a']
            odd[Symbol.iterator] = function* () {}
            for (let tabs of [names, odd]) {
                //他人持有a之鎖期間不得執行
                let log = []
                let hold = so.withTabLocks(['a'], async () => {
                    await new Promise((resolve) => setTimeout(resolve, 10))
                    log.push('hold')
                })
                await so.withTabLocks(tabs, async () => log.push('run'))
                await hold
                assert.deepEqual(log, ['hold', 'run'])
            }
            assert.equal(n, 1)
        })

        it('SN15 guardWrite之tables各只讀一次: contract.table之檢查與取鎖同一份; 稀疏巨陣列立即拒收', async function() {
            let { so } = mkMem([])
            let n = 0
            let tables = ['b']
            Object.defineProperty(tables, 0, { enumerable: true, get: () => (n++ === 0 ? 'a' : 'b') })
            let log = []
            let hold = so.withTabLocks(['a'], async () => {
                await new Promise((resolve) => setTimeout(resolve, 10))
                log.push('hold')
            })
            await so.guardWrite({ tables, read: async () => [], baseline: [], contract: CG, write: async () => log.push('run') })
            await hold
            assert.deepEqual(log, ['hold', 'run'])
            assert.equal(n, 1)
            let big = mkWide()
            let e1 = await getReject(so.guardWrite({ tables: big, read: async () => [], baseline: [], contract: CG, write: async () => {} }))
            assert.equal(e1.message, 'invalid tables of guardWrite, need to contain contract.table')
            let e2 = await getReject(so.guardWrite({ tables: big, read: async () => [], write: async () => {} }))
            assert.equal(e2.message, 'invalid tableNames of withTabLocks, need own table names of this instance')
        })

    })

})
