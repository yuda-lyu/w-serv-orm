import fs from 'fs'
import path from 'path'
import util from 'util'
import assert from 'assert/strict'
import { spawnSync } from 'child_process'
import { pathToFileURL } from 'url'
import WServOrm from '../src/WServOrm.mjs'
import getProc from '../src/getProc.mjs'
import getSettings from '../src/getSettings.mjs'
import genTestData from '../src/genTestData.mjs'
import getDb from '../src/getDb.mjs'
import { createStub, getReject } from './tools/ormStub.mjs'


//規則帳本 R-DIAG-01 規則3(診斷選項)、R-COMPAT-01(已移除之設定), 跨套件規格〈輸入參數之檢測機制〉: 選項無效取預設, opt.debug為true時各提示一次且不含其值
//wsemi getOptReader之提示同一行程內同一鍵只輸出一次, 故各案以不同之函數或鍵驗證, 不重複斷言同一鍵


let fd = path.resolve('./test/_tmp/unit-options')
let DS = { t: { keys: ['id'] } }

//capture, 執行fn期間收集console.log與console.warn之引數
async function capture(fn) {
    let logs = []
    let warns = []
    let l = console.log
    let w = console.warn
    console.log = (...a) => logs.push(a)
    console.warn = (...a) => warns.push(a)
    try {
        await fn()
    }
    finally {
        console.log = l
        console.warn = w
    }
    return { logs, warns }
}


describe('getSettings之埠與帳密', function() {

    before(function() {
        fs.rmSync(fd, { recursive: true, force: true })
        fs.mkdirSync(fd, { recursive: true })
    })

    after(function() {
        fs.rmSync(fd, { recursive: true, force: true })
    })

    let n = 0
    let base = { dbType: 'mongodb', dbUsername: 'user', dbPassword: 'pw-9931-xyz', dbIP: 'db.example.com', dbPort: 27017, dbName: 'app' }
    let run = (st, opt = {}) => {
        n++
        let fn = path.join(fd, `s${n}.json`)
        fs.writeFileSync(fn, util.inspect(st), 'utf8') //JSON5可讀之物件字面值(保留Infinity)
        return getSettings({ fn, ...opt })
    }

    it('OP01 埠收1至65535之整數與其數字字串, 組入網址者為數值', function() {
        for (let [v, exp] of [[27017, 27017], ['27017', 27017], [1, 1], [65535, 65535], [' 27017 ', 27017]]) {
            assert.equal(run({ ...base, dbPort: v }).url, `mongodb://user:pw-9931-xyz@db.example.com:${exp}`)
        }
    })

    it('OP02 埠不是1至65535之整數者拋invalid st.dbPort', async function() {
        await capture(() => {
            for (let v of [0, 65536, -1, 1.5, '0x10', Infinity, '', 'abc', null, true, 70000]) {
                assert.throws(() => run({ ...base, dbPort: v }), (e) => e instanceof Error && e.message === 'invalid st.dbPort', String(v))
            }
        })
    })

    it('OP03 帳密含網址保留字元與中文者編碼後組入: 網址可解析, 主機不變, 解碼後等於原值; st之原值不改動', function() {
        let u = 'us@er:/#?%中'
        let p = 'p@:/#?%文 w'
        let st = run({ ...base, dbUsername: u, dbPassword: p })
        let url = new URL(st.url)
        assert.deepEqual([url.hostname, url.port, decodeURIComponent(url.username), decodeURIComponent(url.password)], ['db.example.com', '27017', u, p])
        assert.deepEqual([st.dbUsername, st.dbPassword, st.db], [u, p, 'app'])
    })

    it('OP04 直接給dbUrl者原樣, 不編碼', function() {
        let dbUrl = 'mongodb://a%40b:c@h:1'
        assert.equal(run({ dbUrl, dbName: 'x' }).url, dbUrl)
    })

    it('OP05 讀取失敗之診斷: 預設與logDetail之細節皆不含密碼原文與編碼後之密碼', async function() {
        let p = 'p@9:x/y#z'
        for (let logDetail of [false, true]) {
            let { logs } = await capture(() => {
                assert.throws(() => run({ ...base, dbPassword: p, dbName: '', note: `see mongodb://user:${encodeURIComponent(p)}@h and ${p}` }, { logDetail }))
            })
            let c = util.inspect(logs, { depth: 9 })
            assert.ok(c.includes('st'), c)
            assert.ok(!c.includes(p) && !c.includes(encodeURIComponent(p)), c)
        }
    })

    it('OP06 設定檔以dbUrl或url給連線網址者, 其內之密碼於細節之其他欄位單獨出現亦遮罩', async function() {
        for (let k of ['dbUrl', 'url']) {
            let got = []
            assert.throws(() => run({ [k]: 'mongodb://us-7:pw-5521-abc@db.example.com:27017', note: 'x pw-5521-abc y' }, { funLog: (label, safe, detail) => got.push([label, detail]) }))
            assert.deepEqual(got[0], ['st', { [k]: '***', note: 'x *** y' }])
        }
    })

    it('OP08 欄位無效者拋該欄位之訊息(invalid st.<欄位名>), 不改為讀取失敗; 只輸出一則st診斷, 訊息不含欄位值', async function() {
        let must = { dbType: ['', 5], dbUsername: ['', null, 'u\ud800'], dbPassword: ['', 1, '\udc00p'], dbIP: ['', 0], dbPort: [0, 65536, 'x', 1.5], dbName: ['', {}] }
        for (let [k, vs] of Object.entries(must)) {
            for (let v of [...vs, undefined]) {
                let got = []
                let st = { ...base, [k]: v }
                if (v === undefined) {
                    delete st[k]
                }
                n++
                let fn = path.join(fd, `s${n}.json`)
                fs.writeFileSync(fn, JSON.stringify(st), 'utf8')
                assert.throws(() => getSettings({ fn, funLog: (...a) => got.push(a) }), (e) => e instanceof Error && e.message === `invalid st.${k}`, `${k} ${JSON.stringify(v)}`)
                assert.deepEqual(got.map((a) => a[0]), ['st'], k)
            }
        }
    })

    it('OP09 給dbUrl者只另檢查dbName; 解析結果不是物件者報第一個缺少之欄位', function() {
        assert.throws(() => run({ dbUrl: 'mongodb://h:1' }), { message: 'invalid st.dbName' })
        assert.equal(run({ dbUrl: 'mongodb://h:1', dbName: 'app', dbPort: 'x' }).db, 'app')
        for (let c of ['null', '5', '[]', '{}']) {
            n++
            let fn = path.join(fd, `s${n}.json`)
            fs.writeFileSync(fn, c, 'utf8')
            assert.throws(() => getSettings({ fn, funLog: () => {} }), { message: 'invalid st.dbType' }, c)
        }
    })

    it('OP10 dbIP為IPv6位址者加方括號組入網址而可解析, 已帶方括號者不重複加; IPv4與主機名原樣; st之原值不改動', function() {
        for (let [dbIP, host] of [['::1', '[::1]'], ['[::1]', '[::1]'], ['2001:db8::7', '[2001:db8::7]'], ['::ffff:10.0.0.1', '[::ffff:10.0.0.1]'], ['10.0.0.1', '10.0.0.1'], ['db.example.com', 'db.example.com']]) {
            let st = run({ ...base, dbIP })
            assert.equal(st.url, `mongodb://user:pw-9931-xyz@${host}:27017`)
            assert.equal(new URL(st.url).port, '27017')
            assert.equal(st.dbIP, dbIP)
        }
    })

    it('OP07 未給fn者讀模組載入時之工作目錄下之settings.json', function() {
        let dir = path.join(fd, 'cwd')
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ dbUrl: 'mongodb://h:1', dbName: 'by-default' }), 'utf8')
        fs.writeFileSync(path.join(dir, 'run.mjs'), `import getSettings from '${pathToFileURL(path.resolve('./src/getSettings.mjs')).href}'\nprocess.stdout.write(getSettings().db)\n`, 'utf8')
        let r = spawnSync(process.execPath, ['run.mjs'], { cwd: dir, encoding: 'utf8', windowsHide: true, timeout: 30000 })
        assert.equal(r.stdout, 'by-default', r.stderr)
    })

})


describe('選項之讀法: 無效取預設, opt.debug為true時提示', function() {

    it('OP11 WServOrm之logDetail與funLog型別不對者取預設而不拋錯: 診斷只寫console.log之標籤與摘要', async function() {
        for (let bad of [{ logDetail: 'true' }, { logDetail: 1 }, { funLog: 1 }, { funLog: 'x' }, { logDetail: {}, funLog: {} }]) {
            let stub = createStub()
            stub.plan.save = () => [{ ok: 0, err: 'E-raw' }]
            let { logs, warns } = await capture(async () => {
                let so = WServOrm(DS, stub.WOrmStub, 'u', 'd', bad)
                await getReject(so.procOrm('u1', 't', 'save', [{ id: 'MARK-id' }]))
            })
            assert.deepEqual(logs, [['t.save fail', { n: 1, ks: [0] }]], JSON.stringify(bad))
            assert.deepEqual(warns, [])
        }
    })

    it('OP12 opt不是一般物件(陣列、類別實例、字串、繼承之屬性)者各鍵視為未給, 建構成功', async function() {
        class C {
            constructor() {
                this.funLog = () => {
                    throw new Error('不應被使用')
                }
            }
        }
        for (let opt of [[], new C(), 'x', 1, Object.create({ logDetail: true })]) {
            let { logs } = await capture(async () => {
                let so = WServOrm(DS, createStub().WOrmStub, 'u', 'd', opt)
                await getReject(so.procOrm('u1', 'none', 'select', {}))
            })
            assert.deepEqual(logs, [['procOrm invalid table', { type: 'string' }]])
        }
    })

    it('OP13 opt.debug為true時, 無效之logDetail、funLog、lockWaitMs、checkTimeoutMs各提示一次且不含其值; 有效者與未給者不提示', async function() {
        let bad = { logDetail: 'MARK-1', funLog: 'MARK-2', lockWaitMs: 'MARK-3', checkTimeoutMs: 'MARK-4', debug: true }
        let { warns } = await capture(() => {
            WServOrm(DS, createStub().WOrmStub, 'u', 'd', { debug: true })
            WServOrm(DS, createStub().WOrmStub, 'u', 'd', bad)
        })
        let msgs = warns.map((a) => String(a[0]))
        assert.deepEqual(msgs.sort(), [
            '[w-serv-orm WServOrm] invalid opt.funLog: must be a function, using default none',
            '[w-serv-orm WServOrm] invalid opt.lockWaitMs: must be an integer from 1 to 2147483647, using default 600000',
            '[w-serv-orm WServOrm] invalid opt.logDetail: must be a boolean, using default false',
            '[w-serv-orm getProc] invalid opt.checkTimeoutMs: must be an integer from 1 to 2147483647, using default 10000',
        ])
        assert.ok(!util.inspect(warns).includes('MARK'), util.inspect(warns))
    })

    it('OP14 opt.debug為true而funLog為函數者, 提示交funLog而不寫console', async function() {
        let got = []
        let { warns } = await capture(() => {
            genTestData({}, {}, { mode: 'MARK-mode', bLog: 'MARK-b', hookFunTestData: 'MARK-h', logDetail: 'MARK-l', debug: true, funLog: (msg) => got.push(msg) })
        })
        assert.deepEqual(warns, [])
        assert.deepEqual(got.sort(), [
            '[w-serv-orm genTestData] invalid opt.bLog: must be a boolean, using default true',
            '[w-serv-orm genTestData] invalid opt.hookFunTestData: must be a function, using default none',
            '[w-serv-orm genTestData] invalid opt.logDetail: must be a boolean, using default false',
            '[w-serv-orm genTestData] invalid opt.mode: must be one of \'funTestAndSave\', \'funTest\', using default \'funTestAndSave\'',
        ])
    })

    it('OP15 getDb.backup、getDb.recover、getSettings之無效選項亦各提示, 名稱依函數; getDb.recover之bRela為嚴格讀取, 無效即拒而不提示取預設', async function() {
        let got = []
        let funLog = (msg) => got.push(String(msg))
        await capture(async () => {
            await getReject(getDb.backup(null, { bLog: 'x', debug: true, funLog }))
            assert.equal((await getReject(getDb.recover(null, 'none', { bLog: 'x', bRela: 'x', debug: true, funLog }))).message, 'invalid opt.bRela: must be a boolean')
            await getReject(getDb.recover(null, 'none', { bRela: true, ds: 'x', genModelsByTabs: 'x', debug: true, funLog }))
            assert.throws(() => getSettings({ fn: 1, debug: true, funLog }))
        })
        assert.deepEqual(got.filter((v) => v.startsWith('[')).sort(), [
            '[w-serv-orm getDb.backup] invalid opt.bLog: must be a boolean, using default true',
            '[w-serv-orm getDb.recover] invalid opt.bLog: must be a boolean, using default true',
            '[w-serv-orm getDb.recover] invalid opt.ds: must be a non-empty object, using default none',
            '[w-serv-orm getDb.recover] invalid opt.genModelsByTabs: must be a function, using default none',
            '[w-serv-orm getSettings] invalid opt.fn: must be a non-empty string, using default \'settings.json\'',
        ])
    })

    it('OP16 選項只於建構時讀取一次: getter各1次, 其後改動opt不影響', async function() {
        let n = {}
        let opt = {}
        for (let [k, v] of [['logDetail', false], ['lockWaitMs', 1000], ['funLog', undefined]]) {
            n[k] = 0
            Object.defineProperty(opt, k, {
                get: () => {
                    n[k]++
                    return v
                },
                enumerable: true,
            })
        }
        await capture(async () => {
            let so = WServOrm(DS, createStub().WOrmStub, 'u', 'd', opt)
            await getReject(so.procOrm('u1', 'none', 'select', {}))
            await so.withTabLocks(['t'], () => 1)
        })
        assert.deepEqual(n, { logDetail: 1, lockWaitMs: 1, funLog: 1 })
    })

    it('OP17 已移除之三鍵照舊於建構時拋Error, 先於選項之讀取與ORM之建立(WServOrm與getProc)', function() {
        let created = 0
        let WOrm = function() {
            created++
            return {}
        }
        for (let k of ['useCheckUser', 'getUserById', 'useExcludeWhenNotAdmin']) {
            assert.throws(() => WServOrm(DS, WOrm, 'u', 'd', { [k]: true, logDetail: 'x' }), (e) => e.message.startsWith(`opt.${k} has been removed, `))
            assert.throws(() => getProc(() => {}, { [k]: true }), (e) => e.message.startsWith(`opt.${k} has been removed, `))
        }
        assert.equal(created, 0)
    })

    it('OP18 genTestData之mode不在兩者之內者用funTestAndSave; bLog預設輸出進度, false不輸出', async function() {
        let seen = []
        let ds = {
            t: {
                funTestAndSave: async () => seen.push('A'),
                funTest: () => {
                    seen.push('B')
                    return [{ id: 'a' }]
                }
            }
        }
        let items = { t: { save: async (d) => d.map(() => ({ ok: 1 })) } }
        let r1 = await capture(() => genTestData(ds, items, { mode: 'nope' }))
        let r2 = await capture(() => genTestData(ds, items, { mode: 'funTest' }))
        let r3 = await capture(() => genTestData(ds, items, { mode: 'funTest', bLog: false }))
        assert.deepEqual(seen, ['A', 'B', 'B'])
        assert.deepEqual([r1, r2, r3].map((v) => v.logs.map((a) => a[0])), [['t.funTestAndSave'], ['t.funTest and save'], []])
    })

    it('OP19 讀取拋錯之選項取預設並於opt.debug為true時各提示一次而原因為unreadable, 建構成功(子行程: 提示以整個行程去重)', function() {
        //R-SNAP-01 規則3: WServOrm交getProc者為快照組成之新物件, 讀取拋錯之鍵仍須由getProc提示, 原因與值無效者不同
        let url = pathToFileURL(path.resolve('./src/WServOrm.mjs')).href
        let code = `
            import WServOrm from '${url}'
            let got = []
            let bad = { enumerable: true, get: () => { throw new Error('MARK') } }
            let opt = Object.defineProperties({ debug: true, funLog: (msg, info) => got.push(info.reason + ' ' + msg) }, { checkTimeoutMs: bad, lockWaitMs: bad })
            let r = WServOrm({ t: { keys: ['id'] } }, function() {}, 'u', 'd', opt)
            WServOrm({ t: { keys: ['id'] } }, function() {}, 'u', 'd', Object.defineProperties({}, { funLog: bad, debug: bad }))
            process.stdout.write(JSON.stringify([typeof r.procOrm, got.sort()]))
        `
        let r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', windowsHide: true, timeout: 30000 })
        assert.equal(r.status, 0, r.stderr)
        assert.deepEqual(JSON.parse(r.stdout), ['function', [
            'unreadable [w-serv-orm WServOrm] invalid opt.lockWaitMs: must be an integer from 1 to 2147483647, using default 600000',
            'unreadable [w-serv-orm getProc] invalid opt.checkTimeoutMs: must be an integer from 1 to 2147483647, using default 10000',
        ]])
    })

    it('OP20 值無效之選項經WServOrm提示之原因為invalid(子行程: 提示以整個行程去重)', function() {
        let url = pathToFileURL(path.resolve('./src/WServOrm.mjs')).href
        let code = `
            import WServOrm from '${url}'
            let got = []
            WServOrm({ t: { keys: ['id'] } }, function() {}, 'u', 'd', { debug: true, funLog: (msg, info) => got.push([info.key, info.reason]), checkTimeoutMs: NaN, lockWaitMs: 'x' })
            process.stdout.write(JSON.stringify(got.sort()))
        `
        let r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', windowsHide: true, timeout: 30000 })
        assert.equal(r.status, 0, r.stderr)
        assert.deepEqual(JSON.parse(r.stdout), [['checkTimeoutMs', 'invalid'], ['lockWaitMs', 'invalid']])
    })

})
