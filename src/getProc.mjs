import iseobj from 'wsemi/src/iseobj.mjs'
import pmTimeout from 'wsemi/src/pmTimeout.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import isstr from 'wsemi/src/isstr.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import checkOptRemoved from './checkOptRemoved.mjs'
import { getBriefType } from './getDiagBrief.mjs'
import { getOptProc } from './getMapOrm.mjs'


function getMsgNotFun(name, type) {
    //註冊非函數之訊息, type為該值之typeof
    return `${name} needs a function, but got ${type}`
}


function getMsgOnTrace(name) {
    //註冊時仍給opt.onTrace(已移除)之訊息
    return `invalid opt.onTrace of ${name}: must be removed, functions take effect immediately`
}


//GUARD_MSGS, addFunCheck註冊失敗時守門函數之固定詞彙reject(非函數者為typeof之全部結果), 不經遮罩(R-DIAG-01)
const GUARD_MSGS = [
    ...['undefined', 'object', 'boolean', 'number', 'bigint', 'string', 'symbol'].map((type) => getMsgNotFun('addFunCheck', type)),
    getMsgOnTrace('addFunCheck'),
]


function extErr(st, err) {
    //擴充函數(使用端回呼)拋出或reject之值為外來值, 經本實例之diag.err移除連線憑證後轉出(無應處理者為原值, 身分不變); 守門函數之固定詞彙原樣; 未給diag者(直接使用getProc)原樣
    if (st.diag === null || (isstr(err) && GUARD_MSGS.indexOf(err) >= 0)) {
        return err
    }
    return st.diag.err(err)
}


function hasOnTrace(opt) {
    //註冊時是否仍給已移除之opt.onTrace; opt只在為一般物件時看: 以Array.prototype.forEach等註冊者第2參數為索引
    //無從得知者(opt無法判型、讀取onTrace拋錯)一律視為仍給: 讀取時之錯誤不得外流, 亦不得使addFun中途離開而沒有留下守門函數
    let kind = getOptReader('w-serv-orm getProc', opt).opt
    if (kind !== 'object') {
        return kind === 'unreadable'
    }
    try {
        let v = opt.onTrace //只讀一次
        return v !== undefined && v !== null
    }
    catch (err) {
        return true
    }
}


function addFun(fs, f, name, useGuard, opt) {
    //由外部添加擴充函數至該實例之陣列, 本函數返回時即生效(R-HOOK-01 規則2)

    //msg, 註冊失敗之訊息: 非函數, 或仍給已移除之opt.onTrace(使用端會永遠等不到其通知, 故拋錯而不靜默忽略; R-COMPAT-01 規則3)
    let msg = null
    if (!isfun(f)) {
        msg = getMsgNotFun(name, typeof f)
    }
    else if (hasOnTrace(opt)) {
        msg = getMsgOnTrace(name)
    }

    //check, 於註冊時即拋錯; useGuard(check用)另推入恆reject之守門函數, 令拋錯被呼叫端攔下時該實例仍維持fail-closed
    //註冊時拋錯屬建構期錯誤故為Error; 守門函數於procOrm內reject, 與procOrm其餘拒絕一致為字串
    if (msg !== null) {
        if (useGuard) {
            fs.push(() => {
                return Promise.reject(msg)
            })
        }
        throw new Error(msg)
    }

    fs.push(f)
}


async function runCheck(st, f, params) {
    //執行一個擴充檢查: 等候後恰為true才放行, 其他任何值與逾時一律reject 'permission denied', 檢查函數自己拋出或reject之值則照舊轉出(R-HOOK-01 規則3)
    //時限只能停止等候: 無法中斷同步執行中之函數, 逾時後檢查函數仍在執行, 其後之結果捨棄

    //late, 以觀察回調分辨「逾時」與「檢查函數自己reject帶code為TIMEOUT之錯誤」
    let late = false
    let ret
    try {
        ret = await pmTimeout((async () => f(params))(), st.checkTimeoutMs, {
            onTrace: (e) => {
                if (e.type === 'timeout') {
                    late = true
                }
            },
        })
    }
    catch (err) {
        if (!late) {
            throw extErr(st, err)
        }
    }
    if (ret === true) {
        return
    }

    //標籤不含woName: 此時表名尚未驗證, 為呼叫端之輸入
    if (st.diag !== null) {
        if (late) {
            st.diag('addFunCheck timeout', { reason: 'timeout' })
        }
        else {
            st.diag('addFunCheck denied', { reason: 'result is not true', ...getBriefType(ret) }, () => ret)
        }
    }
    return Promise.reject('permission denied')
}


async function procOrm(st, userId, woName, mode, input, opt) {
    //封裝mapOrm, 依序執行擴充檢查、前處理、ORM操作與後處理, st為該實例之狀態
    //不做授權: 不檢查使用者亦不依使用者過濾數據, userId只供寫入稽核欄位與交給擴充函數; 開放給前端時須由開放處負責授權
    //st.mapOrm已於getProc建立st時驗證為函數, 且st不外露, 故此處不再檢查

    //opt(第5參數: mustExist, R-ONLYMOD-01; keepUserId, R-KEEPUSER-01)先於任何擴充函數驗證: 無效之opt以固定字串拒收, 不得先執行擴充函數(其可能有寫入等副作用, 且check拋錯會遮蔽固定拒收字串);
    //mapOrm內仍會再驗(直接使用getMapOrm者), 結果相同; opt不交給擴充函數(其參數物件形狀維持)
    //optOrm, 交給mapOrm者為驗得之值所組之新物件: 擴充函數執行期間呼叫端改動opt不影響本次呼叫(R-SNAP-01); 未給者照舊不給
    let optProc = getOptProc(mode, opt)
    if (optProc.err !== null) {
        return Promise.reject(optProc.err)
    }
    let optOrm = opt === undefined ? undefined : { mustExist: optProc.mustExist, keepUserId: optProc.keepUserId }

    //funs, 三階段擴充函數之快照, 於呼叫開始時一次取得: 其後註冊者(不論於哪一階段)不套用於本次呼叫, 只套用於之後開始之呼叫(R-HOOK-01 規則3)
    let funs = {
        checks: [...st.funChecks],
        pres: [...st.funPreProcessing],
        posts: [...st.funPostProcessing],
    }

    //funChecks, 擴充檢查, 提供給各 mOrm[OOO].mjs 檢查; 逐一執行, 任一不通過即停止
    for (let f of funs.checks) {
        await runCheck(st, f, { woName, userId, mode, input })
    }

    //funPreProcessing, 擴充前處理input, 提供給各 mOrm[OOO].mjs 前處理
    //逐一呼叫, 各前處理皆收新建之參數物件, input為前一個回傳之input; 回傳須為含input之物件, 否則reject, 避免input成為undefined而令select回全表
    for (let f of funs.pres) {
        let inputOut
        try {
            let paramsOut = await f({ woName, userId, mode, input })
            inputOut = iseobj(paramsOut) ? paramsOut.input : undefined //只讀一次(R-SNAP-01), 讀取拋錯同前處理拋錯
        }
        catch (err) {
            throw extErr(st, err)
        }
        if (inputOut === undefined) {
            return Promise.reject(`invalid return of pre-processing, need an object with input`)
        }
        input = inputOut
    }

    //output
    //optOrm(第5參數之快照, R-ONLYMOD-01、R-KEEPUSER-01)交給mapOrm使用
    let output = await st.mapOrm(userId, woName, mode, input, optOrm)

    //funPostProcessing, 擴充後處理output, 提供給各 mOrm[OOO].mjs 後處理
    //逐一呼叫, 各後處理皆收新建之參數物件, output為前一個之回傳值, 回傳值成為新output
    for (let f of funs.posts) {
        try {
            output = await f({ woName, userId, mode, input, output })
        }
        catch (err) {
            throw extErr(st, err)
        }
    }

    return output
}


function getProc(mapOrm, opt = {}, diag = undefined) {
    //mapOrm為getMapOrm之回傳函數, opt讀checkTimeoutMs(擴充檢查之時限), 並檢查已移除之設定, 檢查與WServOrm一致; 本檔為內部檔, 不屬公開子模組(README〈公開子模組〉): 下游測試組真實procOrm請傳替身WOrm給WServOrm, 探測已移除之設定請用checkOptRemoved
    //diag(選用, 內部)為WServOrm實例之診斷出口, 擴充函數之reject經其diag.err(R-DIAG-01); 未給者原樣轉出
    //建構期之錯誤一律為Error, 與procOrm之字串reject區隔

    //checkOptRemoved
    checkOptRemoved(opt)

    //check
    if (!isfun(mapOrm)) {
        throw new Error(`invalid mapOrm`)
    }

    //checkTimeoutMs, 每個擴充檢查各自之時限毫秒
    let rd = getOptReader('w-serv-orm getProc', opt)
    let checkTimeoutMs = rd.int('checkTimeoutMs', 10000, { use: 'timer', min: 1 }, 'an integer from 1 to 2147483647')

    //st, 各實例之狀態, 每次呼叫各自建立, 令同一行程內之多個實例互不干擾
    let st = {
        funChecks: [],
        funPreProcessing: [],
        funPostProcessing: [],
        checkTimeoutMs,
        mapOrm,
        diag: isfun(diag) ? diag : null,
    }

    //回傳函數綁定st而不依賴this, 使用端可解構取用並當裸函數傳遞
    return {
        addFunCheck: (f, opt) => {
            //由外部添加擴充檢查函數
            addFun(st.funChecks, f, 'addFunCheck', true, opt)
        },
        addFunPreProcessing: (f, opt) => {
            //由外部添加擴充前處理函數
            addFun(st.funPreProcessing, f, 'addFunPreProcessing', false, opt)
        },
        addFunPostProcessing: (f, opt) => {
            //由外部添加擴充後置處理函數
            addFun(st.funPostProcessing, f, 'addFunPostProcessing', false, opt)
        },
        procOrm: async (userId, woName, mode, input, opt) => {
            return procOrm(st, userId, woName, mode, input, opt)
        },
    }
}


export default getProc
