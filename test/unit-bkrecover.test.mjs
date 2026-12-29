import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { spawn } from 'child_process'
import { pathToFileURL } from 'url'
import WServOrm from '../src/WServOrm.mjs'
import getDb from '../src/getDb.mjs'
import br from '../src/getDbBackupAndRecover.mjs'
import getWoItems from '../src/getWoItems.mjs'
import { getReject, quiet } from './tools/ormStub.mjs'
import { flush, mkGate, watchUnhandled } from './tools/waitKit.mjs'
import { WRAPPED, DriverErr } from './tools/wrappedErrs.mjs'


//規則帳本 R-DB-01(備份與還原不假成功)、R-CLOSE-01(closeAll之全部嘗試、建構中途失敗時關閉先前已建立者)
//會寫出備份檔之案一律以子行程執行並以本案暫存夾為工作目錄(getDb之輸出目錄於模組載入時取cwd), 不寫入套件根


let fd = path.resolve('./test/_tmp/unit-bkrecover')
let urlOf = (f) => pathToFileURL(path.resolve('./src', f)).href

//runChild, 於暫存夾之子行程執行code(可用getDb、fs、path、dir), 回傳最後一行JSON與備份檔、全部檔名
function runChild(name, code) {
    let dir = path.join(fd, name)
    fs.mkdirSync(dir, { recursive: true })
    let fp = path.join(dir, 'run.mjs')
    fs.writeFileSync(fp, `import fs from 'fs'\nimport path from 'path'\nimport getDb from '${urlOf('getDb.mjs')}'\nlet dir = process.cwd()\nconsole.log = () => {}\nlet out = (v) => process.stdout.write(JSON.stringify(v))\nlet rej = (pm) => pm.then(() => ({ ok: true }), (e) => ({ name: e.constructor.name, message: e.message, code: e.code }))\n${code}\n`, 'utf8')
    return new Promise((resolve, reject) => {
        let so = ''
        let se = ''
        let p = spawn(process.execPath, [fp], { cwd: dir, windowsHide: true })
        let tm = setTimeout(() => p.kill(), 30000)
        p.stdout.on('data', (d) => {
            so += d
        })
        p.stderr.on('data', (d) => {
            se += d
        })
        p.on('close', (code) => {
            clearTimeout(tm)
            let files = fs.readdirSync(dir).filter((v) => v !== 'run.mjs')
            try {
                resolve({ code, out: JSON.parse(so), files, dir })
            }
            catch (e) {
                reject(new Error(`子行程無有效輸出 code=${code}: ${so} ${se}`))
            }
        })
    })
}

let write = (name, c) => {
    let fp = path.join(fd, name)
    fs.writeFileSync(fp, typeof c === 'string' ? c : JSON.stringify(c), 'utf8')
    return fp
}

//mkItems, 兩表之替身, log記各操作
function mkItems(log, ins = {}) {
    let r = {}
    for (let t of ['t1', 't2']) {
        r[t] = {
            insert: async (d) => {
                log.push(`${t}.insert`)
                return ins[t] ? ins[t](d) : { n: d.length, ok: 1 }
            },
            createStorage: async () => {
                log.push(`${t}.createStorage`)
            },
        }
    }
    return r
}


describe('備份(R-DB-01)', function() {

    before(function() {
        fs.rmSync(fd, { recursive: true, force: true })
        fs.mkdirSync(fd, { recursive: true })
    })

    after(function() {
        fs.rmSync(fd, { recursive: true, force: true })
    })

    it('BR01 任一表之select不是resolve陣列者reject且不寫檔; 低階backup相同', async function() {
        let r = await runChild('bad-rows', `
let rs = []
for (let v of [undefined, null, {}, 'x', { length: 0 }]) {
    rs.push(await rej(getDb.backup({ a: { select: async () => [{ id: '1' }] }, b: { select: async () => v } }, { bLog: false })))
}
out(rs)`)
        for (let v of r.out) {
            assert.deepEqual(v, { name: 'Error', message: 'invalid rows of backup, select of table[b] needs to resolve an array' })
        }
        assert.equal(r.out.length, 5)
        assert.deepEqual(r.files, [])
        let e = await quiet(() => getReject(br.backup({ b: { select: async () => null } })))
        assert.equal(e.message, 'invalid rows of backup, select of table[b] needs to resolve an array')
    })

    it('BR02 同一輪內兩次備份各留一檔且內容各為其一, 檔名為17位時間加亂碼, 皆可還原', async function() {
        let r = await runChild('two', `
let mk = (id) => ({ t1: { select: async () => [{ id }] } })
await Promise.all([getDb.backup(mk('A'), { bLog: false }), getDb.backup(mk('B'), { bLog: false })])
out(1)`)
        assert.equal(r.files.length, 2, r.files.join(','))
        let got = []
        for (let f of r.files) {
            assert.match(f, /^backup-\d{17}-[0-9a-zA-Z]{8}\.json$/)
            let items = mkItems([], {
                t1: (d) => {
                    got.push(d[0].id)
                    return { ok: 1 }
                }
            })
            await quiet(() => getDb.recover(items, path.join(r.dir, f), { bLog: false }))
        }
        assert.deepEqual(got.sort(), ['A', 'B'])
    })

    it('BR03 寫檔失敗(寫入暫存檔時、就位時)reject固定文字並帶系統錯誤碼, 訊息無路徑, 不留任何檔', async function() {
        let r = await runChild('no-write', `
let bk = () => rej(getDb.backup({ t1: { select: async () => [{ id: 'a' }] } }, { bLog: false }))
let mkErr = (code) => () => { throw Object.assign(new Error(code + ': denied, ' + dir), { code }) }
let rs = []
let w = fs.writeFileSync
fs.writeFileSync = mkErr('ENOSPC')
rs.push(await bk())
fs.writeFileSync = w
let rn = fs.renameSync
fs.renameSync = mkErr('EXDEV')
rs.push(await bk())
fs.renameSync = rn
out(rs)`)
        assert.deepEqual(r.out, [
            { name: 'Error', message: 'failed to write backup file', code: 'ENOSPC' },
            { name: 'Error', message: 'failed to write backup file', code: 'EXDEV' },
        ])
        assert.deepEqual(r.files, [])
    })

    it('BR04 bLog未給者輸出完成訊息, false者不輸出, 兩者皆寫出備份檔', async function() {
        let r = await runChild('blog', `
let items = { t1: { select: async () => [{ id: 'a' }] } }
let rs = []
for (let o of [{}, { bLog: false }]) {
    let got = []
    await getDb.backup(items, { ...o, funLog: (msg) => got.push(msg) })
    rs.push(got)
}
out(rs)`)
        //逐表之進度(backup...)由低階backup輸出, 不受bLog控制
        assert.deepEqual(r.out, [['backup...', 'backup finish'], ['backup...']])
        assert.equal(r.files.length, 2)
    })

})


describe('還原(R-DB-01)', function() {

    before(function() {
        fs.rmSync(fd, { recursive: true, force: true })
        fs.mkdirSync(fd, { recursive: true })
    })

    after(function() {
        fs.rmSync(fd, { recursive: true, force: true })
    })

    it('BR11 任一表之data不是陣列(缺漏、null、數字、字串、物件)者於任何寫入之前reject, 訊息列其位置', async function() {
        for (let bad of [{}, { data: null }, { data: 0 }, { data: 'abc' }, { data: { id: '1' } }]) {
            let log = []
            let fp = write('bad-data.json', [{ name: 't1', data: [{ id: 'a' }] }, { name: 't2', ...bad }])
            for (let run of [() => getDb.recover(mkItems(log), fp, { bLog: false }), () => br.recover(fp, mkItems(log))]) {
                let e = await quiet(() => getReject(run()))
                assert.ok(e instanceof Error)
                assert.equal(e.message, 'invalid backup data, rs[1].data is not an array', JSON.stringify(bad))
            }
            assert.deepEqual(log, [])
        }
    })

    it('BR12 空陣列為空表而略過; 檔首一個BOM與前後空白照常解析; 壞JSON與空檔reject固定訊息', async function() {
        let log = []
        await quiet(() => getDb.recover(mkItems(log), write('empty-tab.json', [{ name: 't1', data: [] }, { name: 't2', data: [{ id: 'b' }] }]), { bLog: false }))
        assert.deepEqual(log, ['t2.insert'])
        log.length = 0
        await quiet(() => getDb.recover(mkItems(log), write('bom.json', `\uFEFF  ${JSON.stringify([{ name: 't1', data: [{ id: 'a' }] }])}\r\n `), { bLog: false }))
        assert.deepEqual(log, ['t1.insert'])
        log.length = 0
        for (let c of ['{bad', '', ' ']) {
            assert.equal((await quiet(() => getReject(getDb.recover(mkItems(log), write('bad.json', c), { bLog: false })))).message, 'invalid backup data, need a non-empty array')
        }
        assert.deepEqual(log, [])
    })

    it('BR13 讀檔失敗(非內容問題)reject固定文字並帶系統錯誤碼, 訊息無路徑, 不寫入', async function() {
        let r = await runChild('no-read', `
fs.writeFileSync(path.join(dir, 'in.json'), '[]')
let n = 0
let rd = fs.readFileSync
let bad = () => { throw Object.assign(new Error('EBUSY: busy, ' + dir), { code: 'EBUSY' }) }
fs.readFileSync = bad
fs.openSync = bad
let r1 = await rej(getDb.recover({ t1: { insert: async () => { n++ } } }, path.join(dir, 'in.json'), { bLog: false }))
out([r1, n])`)
        assert.deepEqual(r.out, [{ name: 'Error', message: 'failed to read backup file', code: 'EBUSY' }, 0])
    })

    it('BR14 insert沒有明確回報ok為1者於該表停止並reject, 訊息列原文與已寫入之表; 逐筆err先遮罩再序列化(巢狀JSON之密碼不漏出, 第一筆之未閉合引號不影響其他筆); insert取空傳入陣列者應有筆數以呼叫前計', async function() {
        let bk = [{ name: 't1', data: [{ id: 'a' }] }, { name: 't2', data: [{ id: 'b' }, { id: 'c' }] }]
        let run = (f) => quiet(() => getReject(getDb.recover(mkItems([], { t2: f }), write('ins.json', bk), { bLog: false })))
        let PRE = 'failed to recover data into table[t2]: '
        let TAIL = '; tables already written: t1'
        assert.equal((await run(() => undefined)).message, `${PRE}undefined${TAIL}`)
        assert.equal((await run(() => ({ n: 2 }))).message, `${PRE}{"n":2}${TAIL}`)
        assert.ok((await run(() => [{ ok: 1 }, {}])).message.startsWith(`${PRE}[{"k":1,"id":"c","err":`))
        let e = await run(() => [{ ok: 0, err: `x ${JSON.stringify({ password: 's3cr9t-77' })} "open` }, { ok: 0, err: 'E-2' }])
        assert.ok(!e.message.includes('s3cr9t'), e.message)
        let list = JSON.parse(e.message.slice(PRE.length, -TAIL.length))
        assert.deepEqual(list[1], { k: 1, id: 'c', err: 'E-2' })
        let e2 = await run((d) => {
            d.length = 0
            return [{ ok: 0, err: 'E-1' }]
        })
        assert.deepEqual(JSON.parse(e2.message.slice(PRE.length, -TAIL.length)).map((v) => [v.k, v.id]), [[0, 'b'], [1, 'c']])
    })

    it('BR15 genModelsByTabs可為非同步: 完成之後才建表與寫入; 拋錯或reject者reject該值, 建表與寫入0次, 無unhandledRejection', async function() {
        let ds = { t1: { settings: { id: { pk: true, type: 'STRING' } } } }
        let fp = write('rela.json', [{ name: 't1', data: [{ id: 'a' }] }])
        let run = (log, f) => quiet(() => getDb.recover(mkItems(log), fp, { bRela: true, ds, genModelsByTabs: f, bLog: false }))
        let log = []
        await run(log, async () => {
            await flush()
            log.push('models')
            return 'ignored'
        })
        assert.deepEqual(log, ['models', 't1.createStorage', 't1.insert'])
        let un = watchUnhandled()
        let E = new Error('E-models')
        try {
            for (let f of [() => {
                throw E
            }, async () => {
                await flush()
                throw E
            }]) {
                let log2 = []
                assert.equal(await getReject(run(log2, f)), E)
                await flush()
                assert.deepEqual(log2, [])
            }
            //低階recover之genModels(WServOrm實例之recover)相同
            let log3 = []
            assert.equal(await quiet(() => getReject(br.recover(fp, mkItems(log3), () => Promise.reject(E), true))), E)
            assert.deepEqual(log3, [])
        }
        finally {
            un.stop()
        }
        assert.deepEqual(un.list, [])
    })

    it('BR16 bRela為true而opt.fdModels給了而無效者reject, 先於讀檔、模型產生與任何寫入; bRela不成立者不讀', async function() {
        let ds = { t1: { settings: { id: {} } } }
        let log = []
        let gen = () => log.push('models')
        for (let fdModels of ['', 1, {}, null]) {
            let run = () => quiet(() => getDb.recover(mkItems(log), path.join(fd, 'not-exist.json'), { bRela: true, ds, genModelsByTabs: gen, fdModels, bLog: false }))
            let e = await getReject(run())
            //null視為未給而取預設, 故進到讀檔而得檔案不存在
            assert.equal(e.message, fdModels === null ? 'fp is not exist' : 'invalid opt.fdModels: must be a non-empty string', String(fdModels))
        }
        assert.deepEqual(log, [])
        let fp = write('norela.json', [{ name: 't1', data: [{ id: 'a' }] }])
        await quiet(() => getDb.recover(mkItems(log), fp, { fdModels: '', bLog: false }))
        assert.deepEqual(log, ['t1.insert'])
    })

    it('BR38 bRela為true而opt.fdModels只含空白字元者reject, 先於模型產生與任何寫入; 前後帶空白而有內容者照收', async function() {
        let ds = { t1: { settings: { id: { pk: true } } } }
        let fp = write('rela-blank.json', [{ name: 't1', data: [{ id: 'a' }] }])
        let log = []
        let gen = (fdm) => log.push(fdm)
        for (let fdModels of [' ', '   ', '\t', '\n', '\u3000']) {
            let e = await getReject(quiet(() => getDb.recover(mkItems(log), fp, { bRela: true, ds, genModelsByTabs: gen, fdModels, bLog: false })))
            assert.equal(e.message, 'invalid opt.fdModels: must be a non-blank string', JSON.stringify(fdModels))
        }
        assert.deepEqual(log, [])
        await quiet(() => getDb.recover(mkItems([]), fp, { bRela: true, ds, genModelsByTabs: gen, fdModels: './m 3', bLog: false }))
        assert.deepEqual(log, [path.resolve('./m 3')])
    })

    it('BR17 fdModels為相對路徑者以模組載入時之工作目錄解析, 未給者為./models; 只交有settings之表', async function() {
        let ds = { t1: { settings: { id: { pk: true } } }, x: {}, y: { settings: {} } }
        let fp = write('rela2.json', [{ name: 't1', data: [] }])
        let got = []
        let gen = (fdm, tabs) => got.push([fdm, Object.keys(tabs)])
        await quiet(() => getDb.recover(mkItems([]), fp, { bRela: true, ds, genModelsByTabs: gen, bLog: false }))
        await quiet(() => getDb.recover(mkItems([]), fp, { bRela: true, ds, genModelsByTabs: gen, fdModels: './m2/sub', bLog: false }))
        assert.deepEqual(got, [[path.resolve('./models'), ['t1']], [path.resolve('./m2/sub'), ['t1']]])
    })

    it('BR18 bRela為true而opt.ds、opt.genModelsByTabs只要缺一或無效即reject並輸出一則診斷(類別為摘要, 錯誤為細節), 不產生模型、不建表、不寫入', async function() {
        let ds = { t1: { settings: { id: { pk: true } } } }
        let fp = write('rela3.json', [{ name: 't1', data: [{ id: 'a' }] }])
        let log = []
        let gen = () => log.push('models')
        for (let o of [{ ds }, { genModelsByTabs: gen }, { ds, genModelsByTabs: 'x' }, { ds: {}, genModelsByTabs: gen }, {}]) {
            let diags = []
            let funLog = (label, safe, detail) => diags.push([label, safe, detail instanceof Error ? detail.message : detail])
            let e = await getReject(getDb.recover(mkItems(log), fp, { bRela: true, bLog: false, funLog, ...o }))
            assert.equal(e.message, 'bRela needs opt.ds and opt.genModelsByTabs', Object.keys(o).join(','))
            assert.deepEqual(diags, [['recover catch', { errType: 'Error' }, e.message]])
        }
        assert.deepEqual(log, [])
    })

    it('BR19 opt給了而不是一般物件者(類別實例、繼承之選項、陣列、原始值、函數、無法判讀之Proxy)reject, 先於讀檔、建表與寫入, 診斷一則; undefined、null、一般物件、無原型物件照常', async function() {
        class Cfg {
            constructor() {
                this.bRela = true
            }
        }
        let revoked = Proxy.revocable({}, {})
        revoked.revoke()
        let bads = {
            instance: new Cfg(),
            inherited: Object.create({ bLog: false }),
            array: [],
            string: 'x',
            number: 1,
            boolean: false,
            function: () => {},
            map: new Map(),
            revoked: revoked.proxy,
        }
        let fp = write('opt.json', [{ name: 't1', data: [{ id: 'a' }] }])
        for (let k of Object.keys(bads)) {
            //檔案存在者不寫入; 檔案不存在者亦得同一訊息, 即先於讀檔
            for (let f of [fp, path.join(fd, 'not-exist.json')]) {
                let log = []
                let logs = []
                let ol = console.log
                console.log = (...a) => logs.push(a)
                let e = null
                try {
                    e = await getReject(getDb.recover(mkItems(log), f, bads[k]))
                }
                finally {
                    console.log = ol
                }
                assert.ok(e instanceof Error, k)
                assert.equal(e.message, 'invalid opt: must be a plain object', k)
                assert.deepEqual(log, [], k)
                assert.deepEqual(logs, [['recover catch', { errType: 'Error' }]], k)
            }
        }
        for (let o of [undefined, null, {}, { bLog: false }, Object.assign(Object.create(null), { bLog: false })]) {
            let log = []
            await quiet(() => getDb.recover(mkItems(log), fp, o))
            assert.deepEqual(log, ['t1.insert'])
        }
    })

    it('BR19b opt.bRela給了而不是布林者(字串、數字、物件、包裝物件、讀取即拋錯)reject固定訊息, 先於讀檔、模型產生、建表與寫入, 診斷一則; undefined、null為未給', async function() {
        //bRela決定是否建表: 當成未給會略過建表而直接寫入
        let ds = { t1: { settings: { id: { pk: true, type: 'STRING' } } } }
        let fp = write('brela.json', [{ name: 't1', data: [{ id: 'a' }] }])
        let bads = ['true', 'false', '', 'y', 1, 0, NaN, {}, [], new Boolean(true), () => true] // eslint-disable-line no-new-wrappers
        let mkOpts = [
            ...bads.map((v) => () => ({ bRela: v })),
            () => Object.defineProperty({}, 'bRela', {
                get: () => {
                    throw new Error('E-getter s3cr9t-77')
                },
                enumerable: true,
            }),
        ]
        for (let [k, mkOpt] of mkOpts.entries()) {
            //檔案不存在者亦得同一訊息, 即先於讀檔
            for (let f of [fp, path.join(fd, 'not-exist.json')]) {
                let log = []
                let diags = []
                let opt = Object.assign(mkOpt(), { ds, genModelsByTabs: () => log.push('models'), funLog: (label, safe, detail) => diags.push([label, safe, detail.message]) })
                let e = await getReject(getDb.recover(mkItems(log), f, opt))
                assert.ok(e instanceof Error, String(k))
                assert.equal(e.message, 'invalid opt.bRela: must be a boolean', String(k))
                assert.deepEqual(log, [], String(k))
                assert.deepEqual(diags, [['recover catch', { errType: 'Error' }, 'invalid opt.bRela: must be a boolean']], String(k))
            }
        }
        for (let [bRela, exp] of [[undefined, ['t1.insert']], [null, ['t1.insert']], [false, ['t1.insert']], [true, ['models', 't1.createStorage', 't1.insert']]]) {
            let log = []
            await quiet(() => getDb.recover(mkItems(log), fp, { bRela, ds, genModelsByTabs: () => log.push('models'), bLog: false }))
            assert.deepEqual(log, exp, String(bRela))
        }
    })

    it('BR19c 實例之recover: needCreateStorage給了而不是布林者、genModels給了而不是函數者reject固定訊息, 先於讀檔、模型產生、建表與寫入, 診斷各一則且只列型別; undefined、null為未給', async function() {
        //兩者決定是否建表與產生模型: 當成未給會略過而直接寫入
        let fp = write('inst.json', [{ name: 't1', data: [{ id: 'a' }] }])
        let diags = []
        let so = WServOrm({ t1: { keys: ['id'] } }, function() {}, './unused', 'db', { funLog: (...a) => diags.push(a) })
        let typeOf = (v) => (Array.isArray(v) ? 'array' : typeof v)
        let revoked = Proxy.revocable({}, {})
        revoked.revoke()
        let cases = [
            ...['true', 'false', '', 1, 0, NaN, {}, [], new Boolean(true), () => true, Symbol('s')].map((v) => ['needCreateStorage', v, typeOf(v)]), // eslint-disable-line no-new-wrappers
            ...['x', '', 1, 0, true, false, {}, [], Promise.resolve()].map((v) => ['genModels', v, typeOf(v)]),
            ['needCreateStorage', revoked.proxy, 'Proxy'],
            ['genModels', revoked.proxy, 'Proxy'],
        ]
        let must = { needCreateStorage: 'a boolean', genModels: 'a function' }
        for (let [k, [key, v, type]] of cases.entries()) {
            //檔案不存在者亦得同一訊息, 即先於讀檔; 另一參數有效而未被呼叫
            for (let f of [fp, path.join(fd, 'not-exist.json')]) {
                let log = []
                diags.length = 0
                let args = key === 'genModels' ? [v, true] : [() => log.push('models'), v]
                let e = await getReject(so.recover(f, mkItems(log), ...args))
                assert.ok(e instanceof Error, String(k))
                assert.equal(e.message, `invalid ${key}: must be ${must[key]}`, String(k))
                assert.deepEqual(log, [], String(k))
                assert.deepEqual(diags, [[`invalid ${key}`, { type }]], String(k))
            }
        }
        for (let create of [undefined, null, false, true]) {
            for (let gen of [undefined, null, 'sync', 'async']) {
                let log = []
                let fn = () => log.push('models')
                let genModels = gen === 'sync' ? fn : gen === 'async' ? async () => fn() : gen
                await so.recover(fp, mkItems(log), genModels, create)
                assert.deepEqual(log, [...(typeof genModels === 'function' ? ['models'] : []), ...(create === true ? ['t1.createStorage'] : []), 't1.insert'], `${create} ${gen}`)
            }
        }
    })

    it('BR20 backup之opt不是一般物件者仍視為未給(照常備份)', async function() {
        let r = await runChild('opt-backup', `
class Cfg { constructor() { this.bLog = false } }
let items = { t1: { select: async () => [{ id: 'a' }] } }
let rs = []
for (let o of [new Cfg(), [], 'x']) {
    rs.push(await rej(getDb.backup(items, o)))
}
out(rs)`)
        assert.deepEqual(r.out, [{ ok: true }, { ok: true }, { ok: true }])
        assert.equal(r.files.length, 3)
    })

})


describe('還原中途失敗一律列出失敗之表與已寫入之表(R-DB-01規則3)', function() {

    before(function() {
        fs.rmSync(fd, { recursive: true, force: true })
        fs.mkdirSync(fd, { recursive: true })
    })

    after(function() {
        fs.rmSync(fd, { recursive: true, force: true })
    })

    let NS = ['t1', 't2', 't3']
    let DSR = Object.fromEntries(NS.map((v) => [v, { settings: { id: { pk: true, type: 'STRING' } } }]))
    let PW = 's3cr9t-77'
    let HEADS = { insert: 'failed to recover data into', createStorage: 'failed to create storage for' }

    //mkThree, 三表之替身, fs1[表][步驟]為該步驟改用之函數; log記各操作
    let mkThree = (log, fs1 = {}) => {
        let r = {}
        for (let t of NS) {
            r[t] = {}
            for (let step of ['insert', 'createStorage']) {
                r[t][step] = (d) => {
                    log.push(`${t}.${step}`)
                    if (fs1[t] && fs1[t][step]) {
                        return fs1[t][step](d)
                    }
                    return step === 'insert' ? Promise.resolve({ n: d.length, ok: 1 }) : Promise.resolve('ok')
                }
            }
        }
        return r
    }
    let bkOf = (sizes) => NS.map((name, k) => ({ name, data: Array.from({ length: sizes[k] }, (_, i) => ({ id: `${name}-${i}` })) }))

    //RUNS, 建表並寫入之兩個入口: getDb.recover(bRela)與低階recover(即WServOrm實例之recover)
    let RUNS = {
        getDb: (items, fp, funLog) => getDb.recover(items, fp, { bRela: true, ds: DSR, genModelsByTabs: () => {}, bLog: false, funLog }),
        low: (items, fp) => br.recover(fp, items, null, true),
    }

    it('BR41 第一、二、三張表各於insert與createStorage之reject、同步拋錯: 訊息以固定詞彙分辨步驟並列失敗之表、原錯誤之訊息與已寫入之表(無則不列), 原錯誤之遮罩副本在cause且code不變, 其後之表零呼叫', async function() {
        let fp = write('three.json', bkOf([1, 1, 1]))
        let n = 0
        for (let entry of Object.keys(RUNS)) {
            for (let [k, t] of NS.entries()) {
                for (let step of ['insert', 'createStorage']) {
                    for (let how of ['reject', 'throw']) {
                        let lab = `${entry} ${t} ${step} ${how}`
                        let log = []
                        let e = Object.assign(new RangeError(`E mongodb://amy:${PW}@h1:27017/db`), { code: 'ECONNRESET' })
                        let bad = how === 'reject'
                            ? () => Promise.reject(e)
                            : () => {
                                throw e
                            }
                        let err = await quiet(() => getReject(RUNS[entry](mkThree(log, { [t]: { [step]: bad } }), fp)))
                        let tail = k === 0 ? '' : `; tables already written: ${NS.slice(0, k).join(', ')}`
                        assert.ok(err instanceof Error, lab)
                        assert.equal(err.message, `${HEADS[step]} table[${t}]: E mongodb://***@h1:27017/db${tail}`, lab)
                        assert.ok(err.cause instanceof RangeError && err.cause !== e, lab)
                        assert.deepEqual([err.cause.message, err.cause.code], ['E mongodb://***@h1:27017/db', 'ECONNRESET'], lab)
                        assert.ok(!`${err.stack} ${err.cause.stack}`.includes(PW), lab)
                        assert.ok(e.message.includes(PW), `${lab} 呼叫端之原物件不變`)
                        let done = NS.slice(0, k).flatMap((v) => [`${v}.createStorage`, `${v}.insert`])
                        assert.deepEqual(log, [...done, `${t}.createStorage`, ...(step === 'insert' ? [`${t}.insert`] : [])], lab)
                        n++
                    }
                }
            }
        }
        assert.equal(n, 24)
    })

    it('BR42 沒有憑證之錯誤為同一物件置於cause; 所拋不是Error者亦同(字串遮罩; 沒有訊息者列型別); ORM實例缺該函數者亦列表名', async function() {
        let fp = write('two.json', bkOf([1, 1, 0]))
        let run = (bad) => quiet(() => getReject(RUNS.low(mkThree([], { t2: { insert: bad } }), fp)))
        let PRE = 'failed to recover data into table[t2]: '
        let TAIL = '; tables already written: t1'
        let e = new TypeError('E-plain')
        let r = await run(() => Promise.reject(e))
        assert.ok(r.cause === e && r.message === `${PRE}E-plain${TAIL}`, r.message)
        for (let [v, text, cause] of [
            ['auth failed token=zz9TokQ8', 'auth failed token=***', 'auth failed token=***'],
            [undefined, '<no message: undefined>', undefined],
            [null, '<no message: null>', null],
            ['', '<no message: string>', ''],
        ]) {
            let r2 = await run(() => Promise.reject(v))
            assert.ok(r2 instanceof Error)
            assert.equal(r2.message, `${PRE}${text}${TAIL}`)
            assert.ok('cause' in r2 && r2.cause === cause, text)
        }
        let items = mkThree([])
        delete items.t2.createStorage
        let r3 = await quiet(() => getReject(RUNS.low(items, fp)))
        assert.ok(r3.message.startsWith('failed to create storage for table[t2]: ') && r3.message.endsWith(TAIL) && r3.cause instanceof TypeError, r3.message)
    })

    it('BR43 首表為空而次表失敗: 空表仍建表但不列入已寫入; 次序為models、t1.createStorage、t2.createStorage、t2.insert', async function() {
        let fp = write('first-empty.json', bkOf([0, 1, 1]))
        let log = []
        let items = mkThree(log, { t2: { insert: () => Promise.reject(new Error('E-2')) } })
        let gen = () => log.push('models')
        let e = await quiet(() => getReject(getDb.recover(items, fp, { bRela: true, ds: DSR, genModelsByTabs: gen, bLog: false })))
        assert.deepEqual(log, ['models', 't1.createStorage', 't2.createStorage', 't2.insert'])
        assert.equal(e.message, 'failed to recover data into table[t2]: E-2')
        //中間之表為空者: 只列確有寫入者
        let e2 = await quiet(() => getReject(RUNS.low(mkThree([], { t3: { createStorage: () => Promise.reject(new Error('E-3')) } }), write('mid-empty.json', bkOf([1, 0, 1])))))
        assert.equal(e2.message, 'failed to create storage for table[t3]: E-3; tables already written: t1')
    })

    it('BR44 insert回傳無法序列化者(BigInt、循環、toJSON拋錯): 原文改為只含型別之固定字樣, 仍列表名與已寫入之表, 不外流序列化時之錯誤', async function() {
        let fp = write('unserial.json', bkOf([1, 1, 1]))
        let circ = { ok: 0 }
        circ.self = circ
        for (let [r, type] of [[{ n: 1n, ok: 0 }, 'object'], [1n, 'bigint'], [circ, 'object'], [{
            ok: 0,
            toJSON() {
                throw new Error(`E-json password=${PW}`)
            },
        }, 'object']]) {
            let log = []
            let diags = []
            let e = await getReject(RUNS.getDb(mkThree(log, { t2: { insert: async () => r } }), fp, (...a) => diags.push(a[0])))
            assert.equal(e.message, `failed to recover data into table[t2]: <cannot be serialized: ${type}>; tables already written: t1`)
            assert.equal(e.cause, undefined)
            assert.ok(!log.includes('t3.insert'))
            assert.deepEqual(diags.filter((v) => /fail|catch/.test(v)), ['t2.insert fail', 'recover catch'])
        }
    })

    it('BR45 失敗之診斷: recover catch之安全摘要仍有原錯誤之code(由cause取得), 細節為遮罩後者', async function() {
        let fp = write('diag.json', bkOf([1, 1, 1]))
        let diags = []
        let e = Object.assign(new Error(`E password=${PW}`), { code: 'ECONNRESET' })
        await getReject(RUNS.getDb(mkThree([], { t2: { insert: () => Promise.reject(e) } }), fp, (...a) => diags.push(a)))
        let [label, safe, detail] = diags[diags.length - 1]
        assert.deepEqual([label, safe], ['recover catch', { errType: 'Error', errCode: 'ECONNRESET' }])
        assert.equal(detail.message, 'failed to recover data into table[t2]: E password=***; tables already written: t1')
        assert.ok(!detail.stack.includes(PW))
    })

    it('BR50 實例之recover於insert與createStorage失敗: 各輸出一則recover catch(類別與代碼, 不含列之內容), 錯誤原樣轉出; getDb.recover仍恰一則', async function() {
        let fp = write('inst-diag.json', bkOf([1, 1, 1]))
        let diags = []
        let funLog = (...a) => diags.push(a)
        let so = WServOrm({ t1: { keys: ['id'] } }, function() {}, './unused', 'db', { funLog })
        let count = () => diags.filter((v) => v[0] === 'recover catch').length
        for (let step of ['insert', 'createStorage']) {
            let plan = () => mkThree([], { t2: { [step]: () => Promise.reject(Object.assign(new Error('E raw'), { code: 'ECONNRESET' })) } })
            diags.length = 0
            let err = await getReject(so.recover(fp, plan(), null, true))
            assert.equal(err.message, `${HEADS[step]} table[t2]: E raw; tables already written: t1`)
            assert.deepEqual(diags.map((v) => v[0]).filter((v) => /catch|fail|invalid/.test(v)), ['recover catch'], step)
            let [label, safe, detail] = diags[diags.length - 1]
            assert.deepEqual([label, safe], ['recover catch', { errType: 'Error', errCode: 'ECONNRESET' }])
            assert.equal(detail.message, err.message)
            diags.length = 0
            await getReject(RUNS.getDb(plan(), fp, funLog))
            assert.equal(count(), 1, step)
        }
        diags.length = 0
        await so.recover(fp, mkThree([]), null, true)
        assert.equal(count(), 0)
    })

    it('BR52 實例之backup、recover之各種失敗皆恰輸出一則診斷: 已有專屬標籤者不另輸出recover catch', async function() {
        let fp = write('inst-once.json', bkOf([1, 1, 1]))
        let fpBad = write('inst-once-bad.json', '[]')
        let diags = []
        let so = WServOrm({ t1: { keys: ['id'] } }, function() {}, './unused', 'db', { funLog: (...a) => diags.push(a) })
        let boom = () => {
            throw new Error('E gen')
        }
        let cases = [
            [() => so.recover(path.join(fd, 'none.json'), mkThree([])), 'fp', 'fp is not exist'],
            [() => so.recover(fp, null), 'woItems', 'invalid woItems'],
            [() => so.recover(fp, mkThree([]), 'x'), 'invalid genModels', 'invalid genModels: must be a function'],
            [() => so.recover(fp, mkThree([]), null, 'x'), 'invalid needCreateStorage', 'invalid needCreateStorage: must be a boolean'],
            [() => so.recover(fpBad, mkThree([])), 'recover catch', 'invalid backup data, need a non-empty array'],
            [() => so.recover(fp, mkThree([]), boom), 'recover catch', 'E gen'],
            [() => so.recover(fp, mkThree([], { t1: { insert: async () => ({ ok: 0 }) } })), 't1.insert fail', 'failed to recover data into table[t1]: {"ok":0}'],
            [() => so.backup({}), 'woItems', 'invalid woItems'],
            [() => so.backup({ t1: { select: async () => 'x' } }), 'backup catch', 'invalid rows of backup, select of table[t1] needs to resolve an array'],
        ]
        for (let [k, [fn, label, msg]] of cases.entries()) {
            diags.length = 0
            let err = await getReject(fn())
            assert.equal(err.message, msg, String(k))
            assert.deepEqual(diags.map((v) => v[0]).filter((v) => !v.endsWith('...')), [label], String(k))
        }
    })

    it('BR51 實例之backup失敗: 輸出一則backup catch, 錯誤原樣轉出; 成功者沒有', async function() {
        let diags = []
        let so = WServOrm({ t1: { keys: ['id'] } }, function() {}, './unused', 'db', { funLog: (...a) => diags.push(a) })
        let raw = Object.assign(new Error('E raw'), { code: 'ECONNRESET' })
        assert.ok(await getReject(so.backup({ t1: { select: async () => Promise.reject(raw) } })) === raw)
        assert.deepEqual(diags.filter((v) => /catch/.test(v[0])).map((v) => v.slice(0, 2)), [['backup catch', { errType: 'Error', errCode: 'ECONNRESET' }]])
        diags.length = 0
        assert.deepEqual(await so.backup({ t1: { select: async () => [] } }), [{ name: 't1', data: [] }])
        assert.deepEqual(diags.filter((v) => /catch/.test(v[0])), [])
    })

    it('BR46 訊息為空之連線錯誤(localhost之各位址皆連不上: code為ECONNREFUSED, 原因在errors)於insert與createStorage: 訊息列出各項原因且憑證已遮罩; errors亦無訊息者列出code', async function() {
        let fp = write('agg.json', bkOf([1, 1, 1]))
        let mkE = (msgs) => Object.assign(new AggregateError(msgs.map((v) => new Error(v)), ''), { code: 'ECONNREFUSED' })
        for (let entry of Object.keys(RUNS)) {
            for (let step of ['insert', 'createStorage']) {
                for (let [msgs, text] of [
                    [['connect ECONNREFUSED ::1:27017', `connect ECONNREFUSED mongodb://amy:${PW}@h1:27017/db`], 'connect ECONNREFUSED ::1:27017; connect ECONNREFUSED mongodb://***@h1:27017/db'],
                    [['', ''], '<no message: object, code: ECONNREFUSED>'],
                ]) {
                    let lab = `${entry} ${step} ${text}`
                    let e = mkE(msgs)
                    assert.equal(e.message, '')
                    let err = await quiet(() => getReject(RUNS[entry](mkThree([], { t2: { [step]: () => Promise.reject(e) } }), fp)))
                    assert.equal(err.message, `${HEADS[step]} table[t2]: ${text}; tables already written: t1`, lab)
                    assert.ok(err.cause instanceof AggregateError && err.cause.code === 'ECONNREFUSED' && err.cause.errors.length === 2, lab)
                    assert.ok(!err.cause.errors.map((v) => `${v.message} ${v.stack}`).join(' ').includes(PW), lab)
                }
            }
        }
    })

    it('BR47 包裝後之連線錯誤(自身之訊息為空, 驅動之原錯誤在original、parent)於insert與createStorage: 訊息列原錯誤之各項原因且憑證已遮罩; 只有代碼者列代碼; original讀取拋錯者改取parent', async function() {
        let fp = write('wrapped.json', bkOf([1, 1, 1]))
        for (let entry of Object.keys(RUNS)) {
            for (let step of ['insert', 'createStorage']) {
                for (let { name, mk, text } of WRAPPED) {
                    let lab = `${entry} ${step} ${name}`
                    let e = mk()
                    assert.equal(e.message, '', lab)
                    let err = await quiet(() => getReject(RUNS[entry](mkThree([], { t2: { [step]: () => Promise.reject(e) } }), fp)))
                    assert.equal(err.message, `${HEADS[step]} table[t2]: ${text}; tables already written: t1`, lab)
                    assert.ok(err.cause instanceof Error && !(err.cause.parent.errors ?? []).some((v) => v.message.includes(PW)), lab)
                }
            }
        }
    })

    it('BR48 insert與createStorage所reject者不是Error: 訊息取自遮罩後之原錯誤, 自有之message存取器不執行而列標記, 憑證鍵之值已遮罩', async function() {
        let fp = write('not-error.json', bkOf([1, 1, 1]))
        let n = 0
        let acc = Object.defineProperty({}, 'message', {
            get: () => {
                n++
                return 'E-acc'
            },
            enumerable: true,
        })
        for (let entry of Object.keys(RUNS)) {
            for (let step of ['insert', 'createStorage']) {
                for (let [v, text] of [[acc, '[Getter/Setter]'], [{ secretAccessKey: PW }, '{"secretAccessKey":"***"}']]) {
                    let lab = `${entry} ${step} ${text}`
                    let err = await quiet(() => getReject(RUNS[entry](mkThree([], { t2: { [step]: () => Promise.reject(v) } }), fp)))
                    assert.equal(err.message, `${HEADS[step]} table[t2]: ${text}; tables already written: t1`, lab)
                    assert.ok(err.cause !== v, lab)
                }
            }
        }
        assert.equal(n, 0)
    })

    it('BR49 實例之recover: 原錯誤之訊息由類別之原型提供而只含密碼本身者, 依該實例之連線網址遮罩', async function() {
        let fp = write('inst-secret.json', bkOf([1, 1, 1]))
        let so = WServOrm({ t1: { keys: ['id'] } }, function() {}, `postgres://amy:${PW}@h1:5432/db`, 'db', { funLog: () => {} })
        for (let step of ['insert', 'createStorage']) {
            let e = new DriverErr(`auth failed for ${PW}`)
            let err = await getReject(so.recover(fp, mkThree([], { t2: { [step]: () => Promise.reject(e) } }), null, true))
            assert.equal(err.message, `${HEADS[step]} table[t2]: auth failed for ***; tables already written: t1`, step)
        }
    })

})


describe('closeAll', function() {

    let mk = (plan) => {
        let calls = []
        let diags = []
        let ds = {}
        for (let k of Object.keys(plan)) {
            ds[k] = { keys: ['id'] }
        }
        let so = WServOrm(ds, function({ cl }) {
            return plan[cl] === null
                ? {}
                : {
                    close: async () => {
                        calls.push(cl)
                        if (plan[cl]) {
                            throw plan[cl]
                        }
                    },
                }
        }, './unused', 'db', { funLog: (...a) => diags.push(a) })
        return { so, calls, diags }
    }

    it('BR21 部分資料表關閉失敗者其餘仍關閉, 全部嘗試後reject第一個錯誤, 每個失敗各一則診斷', async function() {
        let e1 = new Error('E-1')
        let e3 = Object.assign(new RangeError('E-3'), { code: 'EBUSY' })
        let { so, calls, diags } = mk({ t1: e1, t2: 0, t3: e3 })
        assert.equal(await getReject(so.closeAll()), e1)
        assert.deepEqual(calls, ['t1', 't2', 't3'])
        assert.deepEqual(diags.map((v) => v.slice(0, 2)), [['t1.close catch', { errType: 'Error' }], ['t3.close catch', { errType: 'RangeError', errCode: 'EBUSY' }]])
        assert.deepEqual(diags.map((v) => v[2].message), ['E-1', 'E-3'])
    })

    it('BR22 全部成功者resolve undefined且無診斷; 沒有close者略過', async function() {
        let { so, calls, diags } = mk({ t1: 0, t2: null, t3: 0 })
        assert.equal(await so.closeAll(), undefined)
        assert.deepEqual(calls, ['t1', 't3'])
        assert.deepEqual(diags, [])
    })

})


describe('建構中途失敗時關閉先前已建立者(R-CLOSE-01)', function() {

    let DS = { t1: { keys: ['id'] }, t2: { keys: ['id'] }, t3: { keys: ['id'] } }

    //mkCtor, 替身WOrm: plan[表名]為函數者為該表close之行為(calls記呼叫), 為Error者於建構時拋出, 為其他值者即該表之實例(沒有close函數)
    let mkCtor = (plan, calls) => function({ cl }) {
        if (plan[cl] instanceof Error) {
            throw plan[cl]
        }
        return typeof plan[cl] === 'function'
            ? {
                close: () => {
                    calls.push(cl)
                    return plan[cl]()
                },
            }
            : plan[cl]
    }

    //run, 以plan建構WServOrm, 回傳所拋之錯誤、其當下已呼叫之close(sync)、背景關閉完成後之close(calls)與診斷(diags), 並斷言沒有未處理之拒絕
    async function run(plan, { url = './unused', ds = DS } = {}) {
        let calls = []
        let diags = []
        let err = null
        let sync = null
        let w = watchUnhandled()
        try {
            try {
                WServOrm(ds, mkCtor(plan, calls), url, 'db', { funLog: (...a) => diags.push(a) })
            }
            catch (e) {
                err = e
                sync = [...calls]
            }
            await flush()
            assert.deepEqual(w.list, [])
        }
        finally {
            w.stop()
        }
        return { err, sync, calls, diags }
    }

    it('BR31 三張表而第三張建構失敗: 同步拋出原錯誤(身分不變), 前兩張於其後各被關閉恰一次, 沒有診斷', async function() {
        let e = Object.assign(new RangeError('E-ctor'), { code: 'EBUSY' })
        let r = await run({ t1: async () => {}, t2: () => {}, t3: e })
        assert.equal(r.err, e)
        assert.deepEqual(r.sync, []) //關閉在背景進行, 拋錯之當下尚未呼叫
        assert.deepEqual(r.calls, ['t1', 't2'])
        assert.deepEqual(r.diags, [])
    })

    it('BR32 close同步拋錯、reject者: 其餘仍關閉, 每個失敗各一則診斷, 不成為未處理之拒絕, 不取代原錯誤', async function() {
        let e = new Error('E-ctor')
        let ec = Object.assign(new RangeError('E-close'), { code: 'EBUSY' })
        let bad = () => {
            throw ec
        }
        let safe = { errType: 'RangeError', errCode: 'EBUSY' }
        for (let [plan, labels] of [
            [{ t1: bad, t2: async () => {}, t3: e }, ['t1.close catch']],
            [{ t1: () => Promise.reject(ec), t2: async () => {}, t3: e }, ['t1.close catch']],
            [{ t1: bad, t2: () => Promise.reject(ec), t3: e }, ['t1.close catch', 't2.close catch']],
        ]) {
            let r = await run(plan)
            assert.equal(r.err, e)
            assert.deepEqual(r.calls, ['t1', 't2'])
            assert.deepEqual(r.diags.map((v) => v.slice(0, 2)), labels.map((v) => [v, safe]))
            assert.deepEqual(r.diags.map((v) => v[2].message), labels.map(() => 'E-close'))
        }
        //reject之值不是Error者亦同
        for (let v of [undefined, null, 'E-text']) {
            let r = await run({ t1: () => Promise.reject(v), t2: async () => {}, t3: e }) // eslint-disable-line prefer-promise-reject-errors
            assert.equal(r.err, e)
            assert.deepEqual(r.calls, ['t1', 't2'])
            assert.deepEqual(r.diags.map((d) => d[0]), ['t1.close catch'], String(v))
        }
    })

    it('BR33 沒有close函數者略過而其餘照常關閉, 沒有診斷', async function() {
        let e = new Error('E-ctor')
        for (let wo of [{}, { close: 'x' }]) {
            let r = await run({ t1: wo, t2: async () => {}, t3: e })
            assert.equal(r.err, e)
            assert.deepEqual(r.calls, ['t2'])
            assert.deepEqual(r.diags, [])
        }
    })

    it('BR34 建構與關閉之錯誤含連線網址: 所拋為原建構錯誤之遮罩副本, 診斷細節亦遮罩, 呼叫端原物件不變', async function() {
        let PW = 's3cr9t-77'
        let url = `mongodb://amy:${PW}@h1:27017`
        let e = Object.assign(new TypeError(`ctor failed ${url}`), { code: 'ECONNREFUSED' })
        let r = await run({ t1: () => Promise.reject(new Error(`close failed ${url}`)), t2: async () => {}, t3: e }, { url })
        assert.ok(r.err !== e && r.err instanceof TypeError)
        assert.equal(r.err.code, 'ECONNREFUSED')
        assert.ok(r.err.message.startsWith('ctor failed ') && r.err.message.includes('***') && !r.err.message.includes(PW), r.err.message)
        assert.ok(e.message.includes(PW))
        assert.deepEqual(r.calls, ['t1', 't2'])
        assert.equal(r.diags.length, 1)
        assert.ok(r.diags[0][2].message.startsWith('close failed ') && !r.diags[0][2].message.includes(PW), r.diags[0][2].message)
    })

    it('BR35 只關閉失敗之前已建立者: 第一張失敗者0次, 第二張失敗者只關第一張且不建立第三張; 全部建立成功者不關閉', async function() {
        let e = new Error('E-ctor')
        let ok = async () => {}
        assert.deepEqual((await run({ t1: e, t2: ok, t3: ok })).calls, [])
        let e3 = new Error('不應建立第三張')
        let r = await run({ t1: ok, t2: e, t3: e3 })
        assert.equal(r.err, e)
        assert.deepEqual(r.calls, ['t1'])
        let r3 = await run({ t1: ok, t2: ok, t3: ok })
        assert.equal(r3.err, null)
        assert.deepEqual(r3.calls, [])
    })

    it('BR36 逐一關閉: 前一張之關閉落定後才關下一張', async function() {
        let g = mkGate()
        let calls = []
        assert.throws(() => WServOrm(DS, mkCtor({ t1: () => g.pm, t2: async () => {}, t3: new Error('E-ctor') }, calls), './unused', 'db', { funLog: () => {} }), /^Error: E-ctor$/)
        await flush()
        assert.deepEqual(calls, ['t1'])
        g.resolve()
        await flush()
        assert.deepEqual(calls, ['t1', 't2'])
    })

    it('BR37 直接使用getWoItems(未給diag)者相同: 關閉失敗以預設診斷輸出一則, 只含錯誤類別', async function() {
        let calls = []
        let logs = []
        let e = new Error('E-ctor')
        let ol = console.log
        console.log = (...a) => logs.push(a)
        try {
            assert.throws(() => getWoItems(DS, mkCtor({ t1: () => Promise.reject(new Error('E-close')), t2: async () => {}, t3: e }, calls), './unused', 'db'), (v) => v === e)
            await flush()
        }
        finally {
            console.log = ol
        }
        assert.deepEqual(calls, ['t1', 't2'])
        assert.deepEqual(logs, [['t1.close catch', { errType: 'Error' }]])
    })

})
