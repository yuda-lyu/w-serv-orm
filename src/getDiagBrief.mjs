import get from 'lodash-es/get.js'
import size from 'lodash-es/size.js'
import take from 'lodash-es/take.js'
import map from 'lodash-es/map.js'
import getDiag from 'wsemi/src/getDiag.mjs'
import isProxy from 'wsemi/src/isProxy.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import iseobj from 'wsemi/src/iseobj.mjs'
import isearr from 'wsemi/src/isearr.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import getErrorMessage from 'wsemi/src/getErrorMessage.mjs'
import o2j from 'wsemi/src/o2j.mjs'
import j2o from 'wsemi/src/j2o.mjs'
import strTruncate from 'wsemi/src/strTruncate.mjs'
import { SAFE_KEYS } from './safeKeys.mjs'


//本套件之診斷宣告(R-DIAG-01, 規格為主控dspec〈診斷輸出與遮罩〉, 實作為wsemi之getDiag系列): 遮罩、細節拷貝、錯誤摘要與出口一律由wsemi處理, 本檔只宣告與提供本套件語意之摘要

//錯誤摘要之代碼集合: 本套件可搭配任一w-orm-*, 故宣告wsemi之全部具名集合(SYS、NODE恆含)
const CODES = ['sqlstate', 'sqlite', 'mysql', 'mssql', 'mongo', 'mongoServer', 'lmdb', 'level']

//另讀其code之巢狀錯誤鍵: original、parent為sequelize之錯誤(經w-orm-reladb等轉出), cause為包裝後之原錯誤(如recover之失敗)
const NESTED = ['original', 'parent', 'cause']

//摘要中列出之失敗位置數上限, 同getMapOrm之getMsgFail
const N_SHOW = 10

//逐筆結果摘要至多掃描的元素數
const N_SCAN = 100000

//工具函數(recover、genTestData)之失敗訊息內, 每筆之主鍵與錯誤原文各自之長度上限, 以及ORM回傳原文整段之長度上限(字元): 使訊息有界, 且一筆過長不影響其他筆
const N_LEN = 1000
const N_LEN_RAW = 20000

//錯誤沒有訊息時另取其訊息與代碼之鍵, 依此次序: sequelize之連線錯誤以兩者持有驅動之原錯誤, 其自身之訊息取自原錯誤而可能為空
const WRAPS = ['original', 'parent']

//自original、parent取得之文字, 與各代碼, 恰為下列者不是錯誤之內容, 視同讀取拋錯而略過: diag.err之副本或getErrorMessage代替讀不到之內容之標記, 以及空的JSON文字
//依wsemi實裝版之實際輸出盤點, 測試OR73逐一核對
const MARKS = ['[Getter/Setter]', '[Proxy]', '[Promise]', '[Object]', '[Function]', '[RegExp]', '[Invalid Date]', '[Circular]', '[Truncated]', '{}', '[]', '""', 'null']
const RE_MARK = /^\[(?:Binary \d+ bytes|object [^\]]+)\]$/ //位元組數與型別名(如Map、Set)不固定者


function genDiag(opt, secrets) {
    //產生本套件之診斷出口: opt為使用端設定(讀其logDetail與funLog, 任何值皆可, 建構時取快照), secrets為秘密清單(getDiagSecrets之結果, 或回傳其之函數, 未給為無)
    //回傳wsemi之diag(label, safe, getDetail, level), 另帶brief、mask、copy、err、with
    //safeKeys為safe會用到之鍵(白名單外之鍵由wsemi丟棄; errType、errCode恆含), 單一來源為公開之safeKeys.mjs
    return getDiag(opt, { secrets, codes: CODES, nested: NESTED, safeKeys: SAFE_KEYS })
}


function genDiagByReader(rd, secrets) {
    //以選項讀取器rd(wsemi之getOptReader)讀logDetail與funLog後產生診斷出口: 兩鍵各讀一次而交固定快照, 型別不對者取預設(opt.debug為true時由rd提示)
    return genDiag({
        logDetail: rd('logDetail', false, isbol, 'a boolean', 'false'),
        funLog: rd('funLog', null, isfun, 'a function', 'none'),
    }, secrets)
}


function getShowValue(v, diag) {
    //外來值於失敗訊息內之值: 先取其JSON資料, 再逐值遮罩連線憑證(diag.err, 只遮憑證), 過長者截短為文字
    //不可先序列化再整段遮罩: 遮罩之樣式看引號與跳脫, 序列化多加之一層跳脫使巢狀JSON或含引號之密碼漏出, 未閉合之引號則吞掉其後各筆
    //無值與無法序列化者(循環、toJSON拋錯等)回傳undefined, 使該筆不列此鍵
    let c = o2j(typeof v === 'bigint' ? String(v) : v)
    if (!isestr(c)) {
        return undefined
    }
    let r = diag.err(JSON.parse(c))
    let t = isestr(r) ? r : JSON.stringify(r)
    let s = strTruncate(t, N_LEN, { byCodePoint: true })
    return s === t ? r : s
}


function getShowFails(fails, diag) {
    //工具函數之失敗訊息內之失敗清單([{k,id,err}], getItemsFail之結果): 列前N_SHOW筆, 超過者附總筆數
    let c = JSON.stringify(map(take(fails, N_SHOW), (v) => {
        return { k: v.k, id: getShowValue(v.id, diag), err: getShowValue(v.err, diag) }
    }))
    if (size(fails) > N_SHOW) {
        c += `, ... (${size(fails)} in total)`
    }
    return c
}


function getShowRaw(r, diag) {
    //工具函數之失敗訊息內之ORM回傳原文(非陣列, 無從逐筆列出): 遮罩次序同getShowValue; 沒有JSON文字者(undefined、函數、Symbol)為undefined字樣
    //無法序列化者(BigInt、循環、toJSON拋錯)為只含型別之固定字樣, 不拋錯: 拋錯會使訊息失去表名與已寫入之表
    try {
        let c = JSON.stringify(r)
        if (c === undefined) {
            return 'undefined'
        }
        return strTruncate(JSON.stringify(diag.err(JSON.parse(c))), N_LEN_RAW, { byCodePoint: true })
    }
    catch (err) {
        return `<cannot be serialized: ${getBriefType(r).type}>`
    }
}


function getShowErr(err, diag) {
    //工具函數之失敗訊息內之原錯誤, err為ORM拋出或reject之值經diag.err遮罩後者: 列其訊息(無訊息之物件為其JSON文字, 空訊息而有cause或errors者為其內之訊息), 過長者截短
    //沒有文字者改取其original、parent之訊息(各只取一層, 讀不到內容者略過); 仍沒有文字者(undefined、空訊息等)為只含型別之固定字樣, 該錯誤、original、parent任一有字串code者附上第一個: 連線錯誤可能訊息為空而原因只在code
    let c = getErrorMessage(err)
    if (c === '') {
        c = getFirstText(WRAPS.map((k) => () => getErrorMessage(getOwnVal(err, k))))
    }
    if (c !== '') {
        return getShowText(c, diag)
    }
    let code = getFirstText([() => get(err, 'code'), ...WRAPS.map((k) => () => get(getOwnVal(err, k), 'code'))])
    return `<no message: ${getBriefType(err).type}${code === '' ? '' : `, code: ${getShowText(code, diag)}`}>`
}


function getShowText(c, diag) {
    //取自原錯誤之文字(訊息或代碼): 再遮一次連線憑證, 遮罩後才截短(先截短會把憑證切在一半而認不出)
    //原錯誤雖已經diag.err, 其文字仍可能由類別之原型提供(不是Error而以存取器給message或code者), 不在遮罩物件時之檢查範圍; 以toJSON、toString給文字而含憑證者, wsemi 1.9.128起於遮罩物件時即以不含該兩函數之副本取代
    //文字為JSON之物件或陣列者(沒有訊息之物件之序列化結果, 或訊息本身即JSON文字)一律解析後逐值遮罩(同getShowValue): 整段遮罩只認得部分憑證鍵名, 且會因跳脫字元而多遮其後之文字
    //整段與逐值兩種遮罩皆無改變者維持原文字, 否則為逐值遮罩後之JSON文字(原有之空白與換行不保留): 同一物件內鍵名重複者解析後只留後一個, 只看逐值之結果會把前一個之憑證隨原文字列出
    let t = diag.err(c)
    let v = j2o(c) //不是JSON文字者為空物件
    if (iseobj(v) || isearr(v)) {
        let r = o2j(diag.err(v))
        t = t === c && r === o2j(v) ? c : r
    }
    return strTruncate(t, N_LEN, { byCodePoint: true })
}


function getFirstText(fns) {
    //依序執行各取值函數, 回傳第一個非空字串, 皆無者為空字串; 拋錯者與讀不到內容之標記略過: 拋錯會使訊息失去表名與已寫入之表, 標記會擋住其後之訊息與代碼
    for (let fn of fns) {
        try {
            let c = fn()
            if (isestr(c) && !MARKS.includes(c) && !RE_MARK.test(c)) {
                return c
            }
        }
        catch (e) {
            //略過, 取下一個
        }
    }
    return ''
}


function getOwnVal(o, k) {
    //自有資料屬性之值, 沒有者為undefined; 不讀原型上之存取器: diag.err不檢查original、parent之原型存取器, 其回傳值未經遮罩
    return get(gd(Object(o), k), 'value')
}


function getBriefFails(fails) {
    //失敗清單([{k, ...}])的摘要: 筆數與前N_SHOW筆的位置k, 不含主鍵與錯誤原文
    return {
        n: size(fails),
        ks: map(take(fails, N_SHOW), (v) => {
            return v !== null && typeof v === 'object' && Number.isInteger(v.k) ? v.k : null
        }),
    }
}


//取描述子與判斷自有鍵一律用內建函數(不執行getter、不觸發陷阱; Proxy由呼叫端先以isProxy排除)
const gd = Object.getOwnPropertyDescriptor


function hasOwn(o, k) {
    return Object.prototype.hasOwnProperty.call(o, k)
}


const UNSAFE = Symbol('unsafe')


function readOk(v) {
    //逐筆結果元素的ok: 沿原型鏈只讀資料屬性; 遇存取器或Proxy(元素本身或其原型鏈上)無從安全判讀, 回UNSAFE; 無ok回undefined
    for (let x = v; x !== null; x = Object.getPrototypeOf(x)) {
        if (isProxy(x)) {
            return UNSAFE
        }
        let d = gd(x, 'ok')
        if (d !== undefined) {
            return hasOwn(d, 'value') ? d.value : UNSAFE
        }
    }
    return undefined
}


function getBriefResult(r) {
    //ORM寫入類函數的回傳結果(呼叫端已判為失敗者)的摘要, 判準同isOrmFail(只認ok為1): 逐筆陣列列ok不為1之筆數與位置(空陣列為0筆)
    //聚合物件以描述子讀自有之ok, 為0者{ ok: 0 }, 其餘(無ok、ok為他值或存取器)只列型別; Proxy不探測
    try {
        if (isProxy(r)) {
            return { type: 'Proxy' }
        }
        if (Array.isArray(r)) {
            let ks = []
            let n = 0
            let nScan = Math.min(r.length, N_SCAN) //掃描筆數上限(稀疏或巨大陣列不使診斷無限耗時), 超過者計入skipped
            let skipped = r.length - nScan
            let protoNonStd = Object.getPrototypeOf(r) !== Array.prototype
            for (let k = 0; k < nScan; k++) {
                let d = gd(r, k)
                if (d !== undefined && !hasOwn(d, 'value')) {
                    skipped++ //索引為存取器: 不執行, 以skipped標示摘要不完整
                    continue
                }
                if (d === undefined && protoNonStd) {
                    skipped++ //空洞且陣列的原型不是標準原型: 該索引可能由原型提供, 無從安全判讀
                    continue
                }
                let v = d !== undefined ? d.value : undefined
                let ok = v !== null && typeof v === 'object' ? readOk(v) : undefined
                if (ok === UNSAFE) {
                    skipped++ //元素為Proxy、其原型鏈有Proxy或ok為存取器: 不執行, 不計入
                    continue
                }
                if (ok !== 1) {
                    n++
                    if (ks.length < N_SHOW) {
                        ks.push(k)
                    }
                }
            }
            return skipped > 0 ? { n, ks, skipped } : { n, ks }
        }
        if (r !== null && typeof r === 'object') {
            let d = gd(r, 'ok')
            return d !== undefined && d.value === 0 ? { ok: 0 } : { type: 'object' }
        }
        return getBriefType(r)
    }
    catch (e) {
        return { type: 'unknown' }
    }
}


function getBriefType(v) {
    //任意值的型別摘要(不含值): 供呼叫端傳入之無效參數(ds、WOrm、url、db、woItems、fp, 實例recover之genModels、needCreateStorage, procOrm之表名與模式)的預設輸出
    try {
        if (v === null) {
            return { type: 'null' }
        }
        if (isProxy(v)) {
            return { type: 'Proxy' }
        }
        return { type: Array.isArray(v) ? 'array' : typeof v }
    }
    catch (e) {
        return { type: 'unknown' }
    }
}


function getBriefCount(v) {
    //資料列清單的筆數: 只認非Proxy之真陣列(不讀其length以外, 不執行getter), 其餘為null
    try {
        return Array.isArray(v) && !isProxy(v) ? v.length : null
    }
    catch (e) {
        return null
    }
}


export { genDiag, genDiagByReader, getShowFails, getShowRaw, getShowErr, getBriefFails, getBriefResult, getBriefType, getBriefCount }
