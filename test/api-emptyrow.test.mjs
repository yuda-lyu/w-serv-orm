import fs from 'fs'
import assert from 'assert/strict'
import WOrm from 'w-orm-lowdb/src/WOrmLowdb.mjs'
import WServOrm from '../src/WServOrm.mjs'
import { getReject } from './tools/ormStub.mjs'


//以真ORM(w-orm-lowdb)驗證: 規則帳本 R-ID-01 規則3(單一空物件為沒有數據, 陣列內之空物件為一列資料)、R-PERITEM-01(mix之del含非物件之列)、R-SNAP-01(刪除之列)
//替身ORM版見 unit-emptyrow、unit-mapOrm、unit-snapshot


let fd = './test/_tmp/api-emptyrow'
let settings = { id: { pk: true, type: 'STRING' } }
let DS = {
    plain: { keys: ['id', 'name'], settings },
    audit: { keys: ['id', 'name', 'userId', 'timeCreate', 'userIdUpdate', 'timeUpdate'], settings },
}


describe('空物件與非一般物件之列接w-orm-lowdb', function() {

    let n = 0
    let mk = () => WServOrm(DS, WOrm, `${fd}/db${n++}.json`, 'worm', { funLog: () => {} })

    before(function() {
        fs.rmSync(fd, { recursive: true, force: true })
        fs.mkdirSync(fd, { recursive: true })
    })

    after(function() {
        fs.rmSync(fd, { recursive: true, force: true })
    })

    it('EL01 單一空物件: 有無稽核欄位之表皆不寫入任何一列', async function() {
        for (let tab of ['plain', 'audit']) {
            for (let mode of ['insert', 'save']) {
                let so = mk()
                assert.deepEqual(await so.procOrm('u1', tab, mode, {}), { id: undefined }, `${tab} ${mode}`)
                assert.deepEqual(await so.procOrm('u1', tab, 'select', {}), [], `${tab} ${mode}`)
            }
        }
    })

    it('EL02 只含一個空物件之陣列: 寫入一列, 回傳之主鍵即庫內之主鍵, 有稽核欄位之表並有稽核欄位', async function() {
        for (let tab of ['plain', 'audit']) {
            for (let [mode, input] of [['insert', [{}]], ['save', [{}]], ['mix', { add: [{}] }], ['mix', { diff: [{}] }]]) {
                let label = `${tab} ${mode} ${JSON.stringify(input)}`
                let so = mk()
                let r = await so.procOrm('u1', tab, mode, input)
                let rows = await so.procOrm('u1', tab, 'select', {})
                assert.equal(rows.length, 1, label)
                assert.ok(typeof rows[0].id === 'string' && rows[0].id !== '', label)
                assert.deepEqual(r.map((v) => v.id), [rows[0].id], label)
                assert.equal(rows[0].userIdUpdate, tab === 'audit' ? 'u1' : undefined, label)
            }
        }
    })

    it('EL03 mix之del含null、undefined、原始值、陣列者: 訊息列其位置, 其餘各筆與修改照常執行', async function() {
        for (let v of [null, undefined, 'b1', 7, true, ['b1']]) {
            let so = mk()
            await so.procOrm('u1', 'plain', 'insert', [{ id: 'a1', name: 'x' }, { id: 'b1', name: 'x' }, { id: 'c1', name: 'x' }])
            let e = await getReject(so.procOrm('u1', 'plain', 'mix', { del: [{ id: 'a1' }, v], diff: [{ id: 'c1', name: 'y' }] }))
            assert.equal(e, 'failed to delete data: data[1]', String(v))
            assert.deepEqual(await so.procOrm('u1', 'plain', 'select', {}), [{ id: 'b1', name: 'x' }, { id: 'c1', name: 'y' }], String(v))
        }
    })

    it('EL04 帶主鍵而不是一般物件之列(日期、錯誤、Map、Set、位元組陣列、正則): 帶mustExist之刪除照常刪除該列', async function() {
        let mkRows = [() => new Date(0), () => new Error('e'), () => new Map(), () => new Set(), () => new Uint8Array(2), () => /x/]
        for (let [k, f] of mkRows.entries()) {
            let so = mk()
            await so.procOrm('u1', 'plain', 'insert', [{ id: 'a1' }, { id: 'b1' }])
            let r = await so.procOrm('u1', 'plain', 'del', [Object.assign(f(), { id: 'b1' })], { mustExist: true })
            assert.deepEqual(r.map((v) => [v.nDeleted, v.ok]), [[1, 1]], String(k))
            assert.deepEqual((await so.procOrm('u1', 'plain', 'select', {})).map((v) => v.id), ['a1'], String(k))
        }
    })

})
