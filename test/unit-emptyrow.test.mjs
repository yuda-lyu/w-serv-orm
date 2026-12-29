import assert from 'assert/strict'
import WServOrm from '../src/WServOrm.mjs'
import { createStub, getReject } from './tools/ormStub.mjs'


//規則帳本 R-ID-01 規則3: 單一空物件為沒有數據, 不加稽核欄位、不補主鍵, 原樣交ORM, 結果與沒有稽核欄位之表相同;
//陣列內之空物件(含只有一列)為一列沒有主鍵之資料, 處置同較長陣列內者. 是否為空依使用端所給之列判斷, 於加稽核欄位之前決定; 真ORM版見 api-emptyrow.test.mjs


let AUDIT = ['userId', 'timeCreate', 'userIdUpdate', 'timeUpdate']
let str = { id: { pk: true, type: 'STRING' } }
let int = { id: { pk: true, type: 'INTEGER' } }
let DS = {
    plain: { keys: ['id', 'name'], settings: str },
    audit: { keys: ['id', 'name', ...AUDIT], settings: str },
    time: { keys: ['id', 'name', 'timeUpdate'], settings: str },
    int: { keys: ['id', 'name', ...AUDIT], settings: int },
    noid: { keys: ['name', ...AUDIT] },
}

//ENTRIES, 四個寫入入口: [名稱, 是否收單一物件, 由資料組出procOrm之mode與input]
let ENTRIES = [
    ['insert', true, (d) => ['insert', d]],
    ['save', true, (d) => ['save', d]],
    ['mix.add', false, (d) => ['mix', { add: d }]],
    ['mix.diff', false, (d) => ['mix', { diff: d }]],
]

function mk(opt = {}) {
    let stub = createStub()
    let so = WServOrm(DS, stub.WOrmStub, 'u', 'd', { funLog: () => {}, ...opt })
    return { so, stub }
}


describe('沒有給任何欄位之新增與更新(R-ID-01 規則3)', function() {

    it('ER01 單一空物件: 各表型態、各入口交給ORM者與回傳皆同沒有稽核欄位之表', async function() {
        for (let [name, single, toArgs] of ENTRIES) {
            for (let tab of single ? Object.keys(DS) : []) {
                let { so, stub } = mk()
                let r = await so.procOrm('u1', tab, ...toArgs({}))
                assert.deepEqual(stub.calls.map((v) => v.data), [{}], `${name} ${tab}`)
                assert.deepEqual(r, { id: undefined }, `${name} ${tab}`)
            }
        }
    })

    it('ER01b 只含一個空物件之陣列: 各表型態、各入口皆為一列, 字串型主鍵者補主鍵並回傳, 稽核欄位依該表之keys補', async function() {
        for (let [name, , toArgs] of ENTRIES) {
            let create = ['insert', 'mix.add'].includes(name)
            for (let [tab, { keys }] of Object.entries(DS)) {
                let label = `${name} ${tab}`
                let { so, stub } = mk()
                let r = await so.procOrm('u1', tab, ...toArgs([{}]))
                let [row] = stub.calls[0].data
                let needs = keys.filter((k) => AUDIT.includes(k) && (create || !['userId', 'timeCreate'].includes(k)))
                if (['plain', 'audit', 'time'].includes(tab)) {
                    assert.ok(typeof row.id === 'string' && row.id.length > 20, label)
                    needs.push('id')
                }
                assert.equal(stub.calls[0].data.length, 1, label)
                assert.deepEqual(Object.keys(row).sort(), needs.sort(), label)
                assert.deepEqual(r, [{ ...r[0], id: row.id }], label)
            }
        }
    })

    it('ER02 單一空物件: 不改動呼叫端之物件, 交給ORM者為複本', async function() {
        for (let [name, single, toArgs] of ENTRIES) {
            if (!single) {
                continue
            }
            let { so, stub } = mk()
            let row = {}
            await so.procOrm('u1', 'audit', ...toArgs(row))
            assert.deepEqual(Object.getOwnPropertyNames(row), [], name)
            assert.ok(stub.calls[0].data !== row, name)
        }
    })

    it('ER03 自有可列舉之字串鍵以外者不算有給: 繼承、不可列舉、Symbol鍵之欄位皆同空物件', async function() {
        let mkRows = {
            inherit: () => Object.create({ name: 'n' }),
            hidden: () => Object.defineProperty({}, 'name', { value: 'n', enumerable: false }),
            symbol: () => ({ [Symbol('s')]: 1 }),
        }
        for (let [k, f] of Object.entries(mkRows)) {
            for (let [name, single, toArgs] of ENTRIES) {
                if (single) {
                    let { so, stub } = mk()
                    await so.procOrm('u1', 'audit', ...toArgs(f()))
                    assert.deepEqual(stub.calls[0].data, {}, `${k} ${name}`)
                    assert.deepEqual(Reflect.ownKeys(stub.calls[0].data), [], `${k} ${name}`)
                }
                let { so, stub } = mk()
                let r = await so.procOrm('u1', 'audit', ...toArgs([f()]))
                let [row] = stub.calls[0].data
                assert.ok(Reflect.ownKeys(row).every((v) => v === 'id' || AUDIT.includes(v)), `${k} ${name}`)
                assert.equal(r[0].id, row.id, `${k} ${name}`)
            }
        }
    })

    it('ER04 有給任一欄位者(值為undefined亦是)與陣列內之空物件(不論筆數): 加稽核欄位並補主鍵, 回傳與交給ORM者一致', async function() {
        let isId = (v) => typeof v === 'string' && v.length > 20
        for (let [name, , toArgs] of ENTRIES) {
            let create = ['insert', 'mix.add'].includes(name)
            for (let rows of [[{}], [{ name: undefined }], [{ id: undefined }], [{}, {}], [{ name: 'n' }, {}]]) {
                let { so, stub } = mk()
                let r = await so.procOrm('u1', 'audit', ...toArgs(rows))
                let got = stub.calls[0].data
                assert.equal(got.length, rows.length, name)
                assert.deepEqual(r.map((v) => v.id), got.map((v) => v.id), name)
                for (let v of got) {
                    assert.ok(isId(v.id), name)
                    assert.equal(v.userIdUpdate, 'u1', name)
                    assert.equal(typeof v.timeUpdate, 'string', name)
                    assert.equal(v.userId, create ? 'u1' : undefined, name)
                }
            }
        }
    })

    it('ER05 save之ORM回空陣列者: 單一空物件為正常(沒有列), 只含一個空物件之陣列列其位置而reject; 有無稽核欄位相同', async function() {
        for (let tab of ['plain', 'audit']) {
            let { so, stub } = mk()
            stub.plan.save = () => []
            assert.deepEqual(await so.procOrm('u1', tab, 'save', {}), { id: undefined }, tab)
            assert.equal(await getReject(so.procOrm('u1', tab, 'save', [{}])), 'failed to save data: data[0]', tab)
        }
    })

    it('ER06 insert之opt.keepUserId: 單一空物件不加使用者欄位, 陣列內之空物件沒有自帶者以操作者補', async function() {
        let { so, stub } = mk()
        await so.procOrm('u1', 'audit', 'insert', {}, { keepUserId: true })
        await so.procOrm('u1', 'audit', 'insert', [{}], { keepUserId: true })
        assert.deepEqual(stub.calls[0].data, {})
        assert.equal(stub.calls[1].data[0].userId, 'u1')
    })

})
