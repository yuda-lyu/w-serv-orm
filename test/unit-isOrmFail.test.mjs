import assert from 'assert'
import isOrmFail from '../src/isOrmFail.mjs'


//R-ORM-RESULT-01(原R-PERITEM-01 規則4, orm-run03、run04): ORM寫入類函數之回傳結果是否回報失敗之判準; procOrm各寫入模式與mix各步驟、備份還原、測試數據寫入共用
describe('isOrmFail', function() {

    it('V01 聚合物件ok為0為失敗', function() {
        //規則: 聚合物件ok恆等於0(違約之ORM或他種後端)
        for (let r of [{ n: 2, nInserted: 0, ok: 0 }, { n: 2, nInserted: 1, ok: 0, err: 'E' }, { n: 0, nDeleted: 0, ok: 0 }, { ok: 0 }]) {
            assert.strict.equal(isOrmFail(r), true, JSON.stringify(r))
        }
    })

    it('V02 逐筆陣列任一筆沒有明確回報ok為1者, 以及空陣列與空洞, 為失敗', function() {
        //規則: 只認明確之成功, 每筆皆須ok恆等於1; 空洞(未賦值之索引)為undefined
        for (let r of [[{ ok: 0 }], [{ ok: 1 }, { ok: 0 }], [{ ok: 1 }, null, { ok: 0, err: 'E' }], [1, 'x', { ok: 0 }], [], [{ n: 1 }], [{ ok: 1 }, {}], [null, 1, 'x', {}], [{ ok: false }, { ok: '0' }], [{ ok: '1' }], [{ ok: true }], new Array(1), [{ ok: 1 }, , { ok: 1 }]]) { // eslint-disable-line no-sparse-arrays
            assert.strict.equal(isOrmFail(r), true, JSON.stringify(r))
        }
    })

    it('V03 只有明確回報ok為1者(任意n)與每筆皆ok為1之非空陣列為成功, 其餘形狀皆為失敗', function() {
        //規則: 略過既有主鍵或未命中(n為0、ok為1)為正常結果; ok不恆等於1者與非物件者沒有明確回報成功
        for (let r of [{ n: 2, nInserted: 2, ok: 1 }, { n: 0, nInserted: 0, ok: 1 }, { n: 0, nDeleted: 0, ok: 1 }, { ok: 1 }, [{ ok: 1 }], [{ ok: 1 }, { n: 0, ok: 1 }]]) {
            assert.strict.equal(isOrmFail(r), false, JSON.stringify(r))
        }
        for (let r of [{}, { n: 1 }, { ok: false }, { ok: true }, { ok: '0' }, { ok: '1' }, { ok: null }, { ok: undefined }, { ok: 2 }, undefined, null, 0, 1, '', 'x', true, false]) {
            assert.strict.equal(isOrmFail(r), true, JSON.stringify(r) + ' ' + typeof r)
        }
    })

})
