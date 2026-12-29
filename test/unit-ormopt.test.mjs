import assert from 'assert/strict'
import WServOrm from '../src/WServOrm.mjs'
import getWoItems from '../src/getWoItems.mjs'


//規則帳本 R-ORMOPT-01: opt.ormOpt 為交給各資料表之ORM建構之其他選項(如逾時); 須為一般物件, 給了而不是者於建立任何ORM之前同步拋錯; 只於建構時取一次淺層快照; url、db、cl不被覆寫


let DS = { a: { keys: ['id'] }, b: { keys: ['id'] } }
let ERR = 'invalid opt.ormOpt: must be a plain object'

//mk, 以記錄建構選項之替身建立實例
function mk(opt) {
    let got = []
    let so = WServOrm(DS, function(o) {
        got.push(o)
    }, 'the-url', 'the-db', opt)
    return { so, got }
}

function getThrow(fn) {
    try {
        fn()
    }
    catch (err) {
        return err
    }
    throw new Error('預期拋錯而未拋')
}


describe('交給各資料表之ORM建構之選項(R-ORMOPT-01)', function() {

    it('OO01 給予者各鍵併入每一張表之建構選項, 未給、undefined、null、空物件者只有url、db、cl', function() {
        let hook = () => {}
        assert.deepEqual(mk({ ormOpt: { timeout: 50, nested: { x: 1 }, hook } }).got, ['a', 'b'].map((cl) => ({ timeout: 50, nested: { x: 1 }, hook, url: 'the-url', db: 'the-db', cl })))
        for (let opt of [undefined, {}, { ormOpt: undefined }, { ormOpt: null }, { ormOpt: {} }, { ormOpt: Object.create(null) }]) {
            assert.deepEqual(mk(opt).got, ['a', 'b'].map((cl) => ({ url: 'the-url', db: 'the-db', cl })))
        }
    })

    it('OO02 url、db、cl不被覆寫', function() {
        assert.deepEqual(mk({ ormOpt: { url: 'x', db: 'x', cl: 'x', k: 1 } }).got, ['a', 'b'].map((cl) => ({ url: 'the-url', db: 'the-db', cl, k: 1 })))
    })

    it('OO03 給了而不是一般物件者同步拋Error(固定訊息), 一個ORM都不建立', function() {
        class Cfg {
            constructor() {
                this.timeout = 1
            }
        }
        for (let v of [[], 'x', 1, 0, false, true, '', () => {}, new Cfg(), new Map(), new Date(), Symbol('s'), Object.create({ timeout: 1 })]) {
            let n = 0
            let e = getThrow(() => WServOrm(DS, function() {
                n++
            }, 'u', 'd', { ormOpt: v }))
            assert.ok(e instanceof Error)
            assert.equal(e.message, ERR, typeof v)
            assert.equal(n, 0)
        }
    })

    it('OO04 讀取ormOpt或其內之鍵即拋錯者為同一固定訊息, 不外流讀取時之錯誤', function() {
        let bad = () => {
            throw new Error('secret-text')
        }
        for (let opt of [Object.defineProperty({}, 'ormOpt', { enumerable: true, get: bad }), { ormOpt: Object.defineProperty({}, 'k', { enumerable: true, get: bad }) }]) {
            assert.equal(getThrow(() => mk(opt)).message, ERR)
        }
    })

    it('OO05 只讀取一次: ormOpt與其內各鍵各讀一次, 各表得到相同之值; 其後改動不影響', function() {
        let nOpt = 0
        let nKey = 0
        let inner = Object.defineProperty({}, 'k', {
            enumerable: true,
            get: () => {
                nKey++
                return nKey
            },
        })
        let opt = Object.defineProperty({}, 'ormOpt', {
            enumerable: true,
            get: () => {
                nOpt++
                return inner
            },
        })
        assert.deepEqual(mk(opt).got.map((v) => v.k), [1, 1])
        assert.deepEqual([nOpt, nKey], [1, 1])
    })

    it('OO06 每張表各收一個新物件: 一張表之ORM改動所收之選項不影響其他表與使用端', function() {
        let ormOpt = { k: 1 }
        let got = []
        WServOrm(DS, function(o) {
            got.push({ ...o })
            o.k = 'changed'
        }, 'u', 'd', { ormOpt })
        assert.deepEqual(got.map((v) => v.k), [1, 1])
        assert.deepEqual(ormOpt, { k: 1 })
    })

    it('OO07 opt本身不是一般物件者照舊視為未給: 不拋錯, 只有url、db、cl', function() {
        class Cfg {
            constructor() {
                this.ormOpt = { k: 1 }
            }
        }
        for (let opt of [new Cfg(), [], 'x', Object.create({ ormOpt: { k: 1 } })]) {
            assert.deepEqual(mk(opt).got.map((v) => Object.keys(v)), [['url', 'db', 'cl'], ['url', 'db', 'cl']])
        }
    })

    it('OO08 直接使用getWoItems而未給者同未給', function() {
        let got = []
        getWoItems(DS, function(o) {
            got.push(o)
        }, 'u', 'd')
        assert.deepEqual(got, [{ url: 'u', db: 'd', cl: 'a' }, { url: 'u', db: 'd', cl: 'b' }])
    })

})
