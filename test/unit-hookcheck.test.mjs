import assert from 'assert/strict'
import WServOrm from '../src/WServOrm.mjs'
import getMapOrm from '../src/getMapOrm.mjs'
import getProc from '../src/getProc.mjs'
import { createStub, getReject } from './tools/ormStub.mjs'
import { withTimeout, watchUnhandled, flush, spyTimerMs, INT_CASES, mkGate } from './tools/waitKit.mjs'


//規則帳本 R-HOOK-01(擴充函數之註冊、生效與檢查之判定), 跨套件規格〈服務端之檢測原則〉D1:
//「其結果(等候後)恰為 true 才通過; 拋錯、reject、逾時、其他任何值一律拒絕」「非同步之檢查須有時限」
//檢查函數之逾時以可控之Promise重現(測試自己不使其落定), 不以固定等待判定


let DS = { a: { keys: ['id', 'name'] } }
let URL = 'postgres://dbuser:Pw-9931-xyz@db.example.com:5432/app'
let NAMES = ['addFunCheck', 'addFunPreProcessing', 'addFunPostProcessing']
let MODES = [
    ['select', {}],
    ['insert', [{ id: 'r1', name: 'n' }]],
    ['save', [{ id: 'r1', name: 'n' }]],
    ['del', [{ id: 'r1' }]],
    ['delAll', {}],
    ['mix', { add: [{ id: 'r1' }], del: [{ id: 'r2' }], diff: [{ id: 'r3' }] }],
]

//mkSo, 建立一個替身ORM之實例; diags收診斷輸出[label, safe, detail]
function mkSo(opt = {}, url = './unused') {
    let stub = createStub()
    let diags = []
    let so = WServOrm(DS, stub.WOrmStub, url, 'db', { funLog: (...a) => diags.push(a), ...opt })
    return { so, stub, diags }
}

//pass, 各擴充函數之不改變結果版本; 呼叫時記tag
let pass = (name, seen, tag) => (x) => {
    seen.push(tag)
    return name === 'addFunCheck' ? true : (name === 'addFunPreProcessing' ? { input: x.input } : x.output)
}


describe('擴充檢查函數之判定(恰為true才放行)', function() {

    it('HC01 回傳(同步與非同步)不是true者一律reject permission denied: 六種模式皆不執行前處理、ORM與後處理, 診斷恰一則且safe不含該值', async function() {
        let bads = [undefined, null, false, 0, 1, 'true', 'false', { state: 'error' }, { err: 'MARK-x' }, new Boolean(true)] // eslint-disable-line no-new-wrappers
        let n = 0
        for (let v of bads) {
            for (let isAsync of [false, true]) {
                let { so, stub, diags } = mkSo()
                let seen = []
                so.addFunCheck(isAsync ? async () => v : () => v)
                so.addFunPreProcessing(pass('addFunPreProcessing', seen, 'pre'))
                so.addFunPostProcessing(pass('addFunPostProcessing', seen, 'post'))
                for (let [mode, input] of MODES) {
                    diags.length = 0
                    let lab = `${String(JSON.stringify(v))} async=${isAsync} ${mode}`
                    assert.equal(await getReject(so.procOrm('u1', 'a', mode, input)), 'permission denied', lab)
                    assert.deepEqual(seen, [], lab)
                    assert.equal(stub.calls.length, 0, lab)
                    assert.equal(diags.length, 1, lab)
                    assert.equal(diags[0][0], 'addFunCheck denied', lab)
                    assert.deepEqual(diags[0][1], { reason: 'result is not true', type: v === null ? 'null' : typeof v }, lab)
                    n++
                }
            }
        }
        assert.equal(n, 120)
    })

    it('HC02 拒絕時該回傳值只在診斷之細節', async function() {
        let { so, diags } = mkSo()
        so.addFunCheck(() => ({ err: 'MARK-detail' }))
        assert.equal(await getReject(so.procOrm('u1', 'a', 'select', {})), 'permission denied')
        assert.ok(!JSON.stringify(diags[0].slice(0, 2)).includes('MARK-detail'))
        assert.deepEqual({ ...diags[0][2] }, { err: 'MARK-detail' })
    })

    it('HC03 回傳true、resolve true、解為true之thenable皆放行: 照常寫入, 無診斷', async function() {
        for (let f of [() => true, async () => true, () => ({ then: (ok) => ok(true) })]) {
            let { so, stub, diags } = mkSo()
            so.addFunCheck(f)
            assert.deepEqual(await so.procOrm('u1', 'a', 'save', [{ id: 'r1' }]), [{ id: 'r1' }])
            assert.deepEqual(stub.calls.map((v) => v.fn), ['save'])
            assert.deepEqual(diags, [])
        }
    })

    it('HC04 檢查函數自己拋出或reject之值照舊轉出(身分不變), 帶code為TIMEOUT者亦不變成permission denied, 且不輸出診斷', async function() {
        let eTimeout = Object.assign(new Error('my own timeout'), { code: 'TIMEOUT' })
        for (let v of ['no-right', new Error('E-chk'), null, { reason: 'cancelled' }, eTimeout]) {
            for (let how of ['throw', 'reject']) {
                let { so, stub, diags } = mkSo()
                so.addFunCheck(how === 'throw'
                    ? () => {
                        throw v
                    }
                    : () => Promise.reject(v))
                let got = await so.procOrm('u1', 'a', 'save', [{ id: 'r1' }]).then(() => 'RESOLVED', (e) => [e])
                assert.ok(Array.isArray(got) && got[0] === v, `${how} ${String(v)}`)
                assert.equal(stub.calls.length, 0)
                assert.deepEqual(diags, [])
            }
        }
    })

    it('HC05 檢查函數reject之錯誤含本實例密碼者, 轉出遮罩後之同類別副本, 原物件不改動', async function() {
        let e = new RangeError(`denied by ${URL}`)
        let { so } = mkSo({}, URL)
        so.addFunCheck(() => Promise.reject(e))
        let got = await getReject(so.procOrm('u1', 'a', 'select', {}))
        assert.ok(got instanceof RangeError && got !== e)
        assert.ok(!got.message.includes('Pw-9931-xyz') && got.message.includes('***'), got.message)
        assert.ok(e.message.includes('Pw-9931-xyz'))
    })

    it('HC06 多個檢查依註冊次序逐一呼叫, 第一個不放行即停止, 全部放行才執行', async function() {
        let { so, stub } = mkSo()
        let seen = []
        let ret1 = false
        so.addFunCheck(() => {
            seen.push(1)
            return ret1
        })
        so.addFunCheck(() => {
            seen.push(2)
            return true
        })
        assert.equal(await getReject(so.procOrm('u1', 'a', 'save', [{ id: 'r1' }])), 'permission denied')
        assert.deepEqual(seen, [1])
        assert.equal(stub.calls.length, 0)
        ret1 = true
        await so.procOrm('u1', 'a', 'save', [{ id: 'r1' }])
        assert.deepEqual(seen, [1, 1, 2])
        assert.equal(stub.calls.length, 1)
    })

    it('HC07 直接使用getProc(getMapOrm(ds, woItems))(無診斷出口)判定相同: 不放行與逾時皆reject而不拋其他錯誤, 放行者照常', async function() {
        let mk = (f, opt) => {
            let stub = createStub()
            let p = opt === undefined ? getProc(getMapOrm(DS, { a: stub.WOrmStub() })) : getProc(getMapOrm(DS, { a: stub.WOrmStub() }), opt)
            p.addFunCheck(f)
            return { p, stub }
        }
        let a = mk(() => false)
        assert.equal(await getReject(a.p.procOrm('u1', 'a', 'save', [{ id: 'r1' }])), 'permission denied')
        assert.equal(a.stub.calls.length, 0)
        let b = mk(() => true)
        assert.deepEqual(await b.p.procOrm('u1', 'a', 'save', [{ id: 'r1' }]), [{ id: 'r1' }])
        let c = mk(() => new Promise(() => {}), { checkTimeoutMs: 20 })
        assert.equal(await getReject(withTimeout(c.p.procOrm('u1', 'a', 'save', [{ id: 'r1' }]), 'getProc之檢查逾時')), 'permission denied')
        assert.equal(c.stub.calls.length, 0)
        let e = new Error('raw')
        let d = mk(() => Promise.reject(e))
        assert.equal(await getReject(d.p.procOrm('u1', 'a', 'select', {})), e)
    })

    it('HC08 沒有註冊檢查函數者直接執行(不做授權之責任分界不變)', async function() {
        let { so, stub } = mkSo()
        await so.procOrm(undefined, 'a', 'save', [{ id: 'r1' }])
        assert.equal(stub.calls.length, 1)
    })

    it('HC09 每個檢查函數各收新建之參數物件: 前一個改寫userId、mode、woName、input後放行者, 其後之檢查與前處理仍收到原值, ORM收到之操作不變', async function() {
        let input = [{ id: 'r1' }]
        let ORIG = { woName: 'a', userId: 'u1', mode: 'save', input }
        let { so, stub } = mkSo()
        let seen = []
        so.addFunCheck((p) => {
            Object.assign(p, { userId: 'root', mode: 'delAll', woName: 'x', input: {} })
            return true
        })
        so.addFunCheck((p) => {
            seen.push({ ...p })
            return true
        })
        so.addFunPreProcessing((p) => {
            seen.push({ ...p })
            return { input: p.input }
        })
        assert.deepEqual(await so.procOrm('u1', 'a', 'save', input), [{ id: 'r1' }])
        assert.deepEqual(seen, [ORIG, ORIG])
        assert.deepEqual(stub.calls.map((v) => [v.fn, v.data.map((r) => r.id)]), [['save', ['r1']]])
    })

})


describe('擴充檢查函數之時限(opt.checkTimeoutMs)', function() {

    it('HC11 逾時未落定者reject permission denied, ORM 0次, 診斷恰一則addFunCheck timeout; 其後才落定(resolve true或reject)者捨棄, 仍不寫入且無unhandledRejection', async function() {
        let un = watchUnhandled()
        try {
            for (let late of ['resolve', 'reject']) {
                let { so, stub, diags } = mkSo({ checkTimeoutMs: 30 })
                let gate = mkGate()
                so.addFunCheck(() => gate.pm)
                assert.equal(await getReject(withTimeout(so.procOrm('u1', 'a', 'save', [{ id: 'r1' }]), '檢查逾時')), 'permission denied')
                assert.deepEqual(diags, [['addFunCheck timeout', { reason: 'timeout' }]])
                gate[late](late === 'resolve' ? true : new Error('late'))
                await flush()
                assert.equal(stub.calls.length, 0, late)
                assert.equal(diags.length, 1, late)
            }
            await flush()
        }
        finally {
            un.stop()
        }
        assert.deepEqual(un.list, [])
    })

    it('HC12 採用值: 未給與無效者10000, 有效者(含數字字串)為其值; 每個檢查各自計時', async function() {
        for (let [v, exp] of INT_CASES) {
            let { so } = mkSo({ checkTimeoutMs: v })
            so.addFunCheck(() => true)
            so.addFunCheck(async () => true)
            let ms = await spyTimerMs(() => so.procOrm('u1', 'a', 'select', {}))
            let val = exp === null ? 10000 : exp
            assert.deepEqual(ms, [val, val], String(v))
        }
    })

    it('HC13 getProc未給opt者時限同為10000', async function() {
        let p = getProc(getMapOrm(DS, { a: createStub().WOrmStub() }))
        p.addFunCheck(() => true)
        assert.deepEqual(await spyTimerMs(() => p.procOrm('u1', 'a', 'select', {})), [10000])
    })

    it('HC14 前處理與後處理不設時限(不建立計時器)', async function() {
        let { so } = mkSo({ checkTimeoutMs: 5 })
        so.addFunPreProcessing((x) => ({ input: x.input }))
        so.addFunPostProcessing((x) => x.output)
        assert.deepEqual(await spyTimerMs(() => so.procOrm('u1', 'a', 'select', {})), [])
    })

})


describe('擴充函數之註冊與生效', function() {

    it('HC21 三種函數於註冊函數返回時即生效: 同一輪立即呼叫之procOrm已套用, 恆拒絕之檢查使ORM 0次', async function() {
        for (let name of NAMES) {
            let { so } = mkSo()
            let seen = []
            assert.equal(so[name](pass(name, seen, 'x')), undefined)
            let pm = so.procOrm('u1', 'a', 'select', {})
            await pm
            assert.deepEqual(seen, ['x'], name)
        }
        let { so, stub } = mkSo()
        so.addFunCheck(() => false)
        assert.equal(await getReject(so.procOrm('u1', 'a', 'save', [{ id: 'r1' }])), 'permission denied')
        assert.equal(stub.calls.length, 0)
    })

    it('HC22 呼叫進行中才註冊者不套用於該次呼叫, 套用於其後之呼叫(檢查與前處理; 後處理見unit-WServOrm K05)', async function() {
        let { so, stub } = mkSo()
        let once = true
        so.addFunCheck(() => {
            if (once) {
                once = false
                so.addFunCheck(() => false)
            }
            return true
        })
        assert.deepEqual(await so.procOrm('u1', 'a', 'save', [{ id: 'r1' }]), [{ id: 'r1' }])
        assert.equal(stub.calls.length, 1)
        assert.equal(await getReject(so.procOrm('u1', 'a', 'save', [{ id: 'r1' }])), 'permission denied')
        assert.equal(stub.calls.length, 1)

        let o = mkSo()
        let seen = []
        o.so.addFunPreProcessing((x) => {
            seen.push('p1')
            if (seen.length === 1) {
                o.so.addFunPreProcessing(pass('addFunPreProcessing', seen, 'p2'))
            }
            return { input: x.input }
        })
        await o.so.procOrm('u1', 'a', 'select', {})
        assert.deepEqual(seen, ['p1'])
        await o.so.procOrm('u1', 'a', 'select', {})
        assert.deepEqual(seen, ['p1', 'p1', 'p2'])
    })

    it('HC30 檢查函數執行中註冊之前處理與後處理不套用於該次呼叫, 套用於其後之呼叫', async function() {
        let { so } = mkSo()
        let seen = []
        let once = true
        so.addFunCheck(async () => {
            if (once) {
                once = false
                so.addFunPreProcessing(pass('addFunPreProcessing', seen, 'pre'))
                so.addFunPostProcessing(pass('addFunPostProcessing', seen, 'post'))
            }
            return true
        })
        await so.procOrm('u1', 'a', 'select', {})
        assert.deepEqual(seen, [])
        await so.procOrm('u1', 'a', 'select', {})
        assert.deepEqual(seen, ['pre', 'post'])
    })

    it('HC31 前處理執行中與等候ORM期間註冊之後處理不套用於該次呼叫', async function() {
        let { so, stub } = mkSo()
        let seen = []
        let nPre = 0
        so.addFunPreProcessing((x) => {
            nPre++
            if (nPre === 1) {
                so.addFunPostProcessing(pass('addFunPostProcessing', seen, 'by-pre'))
            }
            return { input: x.input }
        })
        stub.plan.select = async () => {
            if (stub.calls.length === 1) {
                await flush()
                so.addFunPostProcessing(pass('addFunPostProcessing', seen, 'by-orm'))
            }
            return []
        }
        await so.procOrm('u1', 'a', 'select', {})
        assert.deepEqual(seen, [])
        await so.procOrm('u1', 'a', 'select', {})
        assert.deepEqual(seen, ['by-pre', 'by-orm'])
    })

    it('HC32 兩個呼叫交錯: 各依自己開始時已註冊者執行', async function() {
        let { so } = mkSo()
        let seen = []
        let gate = mkGate()
        so.addFunCheck(async ({ userId }) => {
            if (userId === 'u1') {
                await gate.pm
            }
            return true
        })
        let first = so.procOrm('u1', 'a', 'select', {})
        so.addFunPreProcessing((x) => {
            seen.push(`pre ${x.userId}`)
            return { input: x.input }
        })
        so.addFunPostProcessing((x) => {
            seen.push(`post ${x.userId}`)
            return x.output
        })
        await so.procOrm('u2', 'a', 'select', {})
        assert.deepEqual(seen, ['pre u2', 'post u2'])
        gate.resolve()
        await first
        assert.deepEqual(seen, ['pre u2', 'post u2'])
    })

    it('HC23 仍給已移除之opt.onTrace者拋Error(訊息指出作法); addFunCheck另令其後之procOrm一律reject該訊息, 前後處理不留任何效果', async function() {
        for (let name of NAMES) {
            for (let onTrace of [() => {}, 'x', 1, false]) {
                let { so, stub } = mkSo()
                let seen = []
                let msg = `invalid opt.onTrace of ${name}: must be removed, functions take effect immediately`
                assert.throws(() => so[name](pass(name, seen, 'x'), { onTrace }), (e) => e instanceof Error && e.message === msg, name)
                let pm = so.procOrm('u1', 'a', 'select', {})
                if (name === 'addFunCheck') {
                    assert.equal(await getReject(pm), msg)
                    assert.equal(stub.calls.length, 0)
                }
                else {
                    assert.deepEqual(await pm, [])
                }
                assert.deepEqual(seen, [], name)
            }
        }
    })

    it('HC24 守門函數之固定詞彙不經遮罩: 密碼為其子字串(removed)時逐字原樣', async function() {
        let { so } = mkSo({}, 'postgres://dbuser:removed@db.example.com:5432/app')
        assert.throws(() => so.addFunCheck(() => true, { onTrace: () => {} }))
        assert.equal(await getReject(so.procOrm('u1', 'a', 'select', {})), 'invalid opt.onTrace of addFunCheck: must be removed, functions take effect immediately')
    })

    it('HC25 第2參數為其他值者不使用, 註冊照常(未給、null、空物件、onTrace為undefined或null、其他鍵、索引、陣列); 可直接交給forEach', async function() {
        for (let name of NAMES) {
            for (let args of [[], [undefined], [null], [{}], [{ onTrace: undefined }], [{ onTrace: null }], [{ other: 1 }], [0], [[1, 2]], ['x']]) {
                let { so } = mkSo()
                let seen = []
                assert.equal(so[name](pass(name, seen, 'x'), ...args), undefined)
                await so.procOrm('u1', 'a', 'select', {})
                assert.deepEqual(seen, ['x'], `${name} ${JSON.stringify(args)}`)
            }
            let { so } = mkSo()
            let seen = []
            ;[pass(name, seen, 'f1'), pass(name, seen, 'f2'), pass(name, seen, 'f3')].forEach(so[name])
            await so.procOrm('u1', 'a', 'select', {})
            assert.deepEqual(seen, ['f1', 'f2', 'f3'], `${name} forEach, 次序同註冊`)
        }
    })

    it('HC26 註冊非函數: 同步拋Error(訊息含函數名與型別); addFunCheck留下守門函數令procOrm一律reject該字串, 前後處理不留任何東西', async function() {
        for (let name of NAMES) {
            for (let bad of [undefined, null, 'x', 123, true, 1n, Symbol('s'), {}, []]) {
                let { so } = mkSo({}, 'postgres://dbuser:function@db.example.com:5432/app')
                let msg = `${name} needs a function, but got ${typeof bad}`
                assert.throws(() => so[name](bad), (e) => e instanceof Error && e.message === msg)
                let pm = so.procOrm('u1', 'a', 'select', {})
                if (name === 'addFunCheck') {
                    assert.equal(await getReject(pm), msg)
                }
                else {
                    assert.deepEqual(await pm, [])
                }
            }
        }
    })

    it('HC27 直接使用getProc之三種函數亦即時生效, 且各實例互不影響', async function() {
        let mk = () => getProc(getMapOrm(DS, { a: createStub().WOrmStub() }))
        let A = mk()
        let B = mk()
        let seen = []
        for (let name of NAMES) {
            A[name](pass(name, seen, `A-${name}`))
        }
        B.addFunCheck(pass('addFunCheck', seen, 'B-addFunCheck'))
        await A.procOrm('u1', 'a', 'select', {})
        assert.deepEqual(seen, NAMES.map((v) => `A-${v}`))
        seen.length = 0
        await B.procOrm('u1', 'a', 'select', {})
        assert.deepEqual(seen, ['B-addFunCheck'])
    })

    //mkUnreadable, 讀取onTrace即拋錯之各種第2參數; 所拋之錯誤含假憑證, 不得外流; onRead於onTrace被讀取時呼叫
    let mkUnreadable = (onRead = () => {}) => {
        let boom = () => {
            throw new Error('E-read password=s3cr9t-77')
        }
        let revoked = Proxy.revocable({}, {})
        revoked.revoke()
        return {
            getter: Object.defineProperty({}, 'onTrace', {
                get: () => {
                    onRead()
                    boom()
                },
                enumerable: true,
            }),
            getTrap: new Proxy({}, {
                get: () => {
                    onRead()
                    boom()
                },
            }),
            protoTrap: new Proxy({}, { getPrototypeOf: boom }),
            revoked: revoked.proxy,
        }
    }

    it('HC28 讀取opt.onTrace即拋錯者(getter、Proxy之get與getPrototypeOf陷阱、已撤銷之Proxy)視同仍給: 拋固定訊息而不外流讀取時之錯誤; addFunCheck另令其後之procOrm一律reject且ORM 0次', async function() {
        let n = 0
        for (let name of NAMES) {
            let msg = `invalid opt.onTrace of ${name}: must be removed, functions take effect immediately`
            let opts = mkUnreadable()
            for (let k of Object.keys(opts)) {
                let lab = `${name} ${k}`
                let { so, stub } = mkSo()
                let seen = []
                let err = null
                try {
                    so[name](pass(name, seen, 'x'), opts[k])
                }
                catch (e) {
                    err = e
                }
                //斷言之實際值不內插, 避免報告器讀取已撤銷之Proxy
                assert.ok(err instanceof Error && err.message === msg && err.cause === undefined, lab)
                for (let [mode, input] of MODES) {
                    let pm = so.procOrm('u1', 'a', mode, input)
                    if (name === 'addFunCheck') {
                        assert.equal(await getReject(pm), msg, `${lab} ${mode}`)
                    }
                    else {
                        await pm
                    }
                    n++
                }
                assert.equal(stub.calls.length > 0, name !== 'addFunCheck', lab)
                assert.deepEqual(seen, [], lab)
            }
        }
        assert.equal(n, 72)
    })

    it('HC29 opt.onTrace只讀一次', function() {
        for (let k of ['getter', 'getTrap']) {
            let n = 0
            let opt = mkUnreadable(() => n++)[k]
            assert.throws(() => mkSo().so.addFunCheck(() => true, opt))
            assert.equal(n, 1, k)
        }
        let n = 0
        let opt = {
            get onTrace() {
                n++
                return n === 1 ? undefined : () => {}
            },
        }
        mkSo().so.addFunCheck(() => true, opt)
        assert.equal(n, 1)
        //首次讀得函數、其後讀得null者: 以首次所得判定, 不因再讀而當成沒有給
        let m = 0
        let optOnce = {
            get onTrace() {
                m++
                return m === 1 ? () => {} : null
            },
        }
        assert.throws(() => mkSo().so.addFunCheck(() => true, optOnce), { message: 'invalid opt.onTrace of addFunCheck: must be removed, functions take effect immediately' })
        assert.equal(m, 1)
    })

})
