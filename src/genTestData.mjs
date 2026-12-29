import size from 'lodash-es/size.js'
import isbol from 'wsemi/src/isbol.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import pmSeries from 'wsemi/src/pmSeries.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import getItemsFail from 'w-data-collector/src/getItemsFail.mjs'
import { getRowsExpect } from './isOrmFail.mjs'
import { genDiagByReader, getBriefCount, getShowErr, getShowFails, getShowRaw } from './getDiagBrief.mjs'


function getMsgWrite(name, detail) {
    //寫入失敗之訊息(Error.message, 離線工具, 含ORM原文), 各種失敗共用同一格式; 固定詞彙與表名不經遮罩, detail內之外來值須已由呼叫端移除連線憑證(R-DIAG-01)
    return `failed to write test data into table[${name}]: ${detail}`
}


function getErrWrite(name, err, diag) {
    //save拋出或reject之值, 或判讀其回傳時所拋之值(元素之ok、err為拋錯之存取器), 包成Error而使訊息含失敗之表; 原值(移除連線憑證後)置於cause, 其code等由cause取得(同recover之getErrRecover)
    let cause = diag.err(err)
    return new Error(getMsgWrite(name, getShowErr(cause, diag)), { cause })
}


/**
 * 離線產製測試資料(公開子模組，見README〈公開子模組〉)
 *
 * 逐表(依ds之鍵序，一次一表)處理，任一表失敗即停止、之後之表不執行。預設mode為'funTestAndSave'：呼叫ds[表].funTestAndSave(woItems)；mode為'funTest'：呼叫ds[表].funTest(woItems)取資料列，經opt.hookFunTestData(rows)(選用，可為非同步)轉換後交woItems[表].save(rows)，save須回傳與rows等長之陣列且每一筆之ok為1，否則拋Error，訊息起首為`failed to write test data into table[表名]: `，其後列未確認成功之各筆(至多10筆並附總筆數，每筆含位置k、主鍵id與err，憑證已遮罩，id與err各至多1000字元)，回傳不是陣列者列其原文(無法序列化者為只含型別之固定字樣，如`<cannot be serialized: object>`)；save拋錯或reject者亦為此起首之Error，其後列原錯誤之訊息，原值(憑證已遮罩)在cause；mode非此二值者同預設。
 * 使用端函數(funTestAndSave、funTest、hookFunTestData)拋出或reject之值原樣轉出，含連線憑證者為遮罩後之副本，見README〈對外錯誤值〉；失敗者另輸出一則標籤為'genTestData catch'之診斷(不含列之內容，不受opt.bLog影響)；診斷輸出依opt.bLog、opt.logDetail、opt.funLog(型別錯誤者忽略並用預設)，見README〈Diagnostic output〉。
 *
 * @param {Object} ds 輸入資料表設定物件，各表含funTestAndSave或funTest函數
 * @param {Object} woItems 輸入各資料表ORM實例物件(如WServOrm回傳物件之woItems)
 * @param {Object} [opt={}] 輸入設定物件，預設{}；須為一般物件，其他視為未給
 * @param {String} [opt.mode='funTestAndSave'] 輸入模式字串，可為'funTestAndSave'或'funTest'，預設'funTestAndSave'
 * @param {Function} [opt.hookFunTestData] 輸入mode為'funTest'時轉換資料列之函數(rows)，回傳轉換後之資料列或resolve為其之Promise，預設無
 * @param {Boolean} [opt.bLog=true] 輸入是否輸出進度訊息，預設true
 * @param {Boolean} [opt.logDetail=false] 輸入是否輸出含細節(連線憑證已遮罩)之診斷，預設false
 * @param {Function} [opt.funLog] 輸入使用端提供之紀錄函式(label, safe, detail)，給予時診斷輸出只交給它
 * @param {Boolean} [opt.debug=false] 輸入選項無效而取預設時是否提示布林值，預設false；有opt.funLog者以(整句提示文字, { fn, reason, key })呼叫它，否則寫console.warn，同一行程內同一選項只提示一次
 * @returns {Promise<undefined>} 回傳Promise，成功resolve undefined，失敗reject
 * @example
 *
 * import genTestData from 'w-serv-orm/src/genTestData.mjs'
 *
 * await genTestData(ds, woItems)
 * await genTestData(ds, woItems, { mode: 'funTest', hookFunTestData: (rows) => rows })
 *
 */
async function genTestData(ds, woItems, opt = {}) {

    //rd, 選項讀取器: 每鍵只讀一次, 無效者取預設(opt.debug為true時提示)
    let rd = getOptReader('w-serv-orm genTestData', opt)

    //bLog
    let bLog = rd('bLog', true, isbol, 'a boolean', 'true')

    //diag, bLog為true時之輸出預設只列筆數而不列資料列(含主鍵), opt.logDetail為true輸出遮罩後之細節, opt.funLog收遮罩後之細節(R-DIAG-01); 型別錯誤者忽略, 同bLog
    //外來值經diag.err: ds之funTestAndSave、funTest與hookFunTestData拋出或reject之值原樣轉出; ORM之save拋出或reject之值置於cause, 所拋為列出失敗之表之Error; 寫入失敗之Error訊息只對其中之外來值(主鍵、ORM回傳原文、原錯誤之訊息)遮罩
    let diag = genDiagByReader(rd)

    //ext, 呼叫外部函數, 其拋出或reject之值經diag.err
    let ext = async (fn) => {
        try {
            return await fn()
        }
        catch (err) {
            throw diag.err(err)
        }
    }

    //mode
    let mode = rd.enum('mode', 'funTestAndSave', ['funTestAndSave', 'funTest'])

    //hookFunTestData
    let hookFunTestData = rd('hookFunTestData', null, isfun, 'a function', 'none')

    //pmSeries, 失敗者輸出一則診斷後原樣轉出; 不受bLog影響(其只管進度), 同getDb
    try {
        await pmSeries(ds, async (v, k) => {

            if (mode === 'funTestAndSave') {

                //funTestAndSave
                let rs = await ext(() => v.funTestAndSave(woItems))

                if (bLog) {
                    diag(`${k}.funTestAndSave`, { n: getBriefCount(rs) }, () => rs)
                }
            }
            else {

                //funTest
                let rs = await ext(() => v.funTest(woItems))

                //hookFunTestData
                if (hookFunTestData !== null) {
                    let rsIn = rs
                    rs = await ext(() => hookFunTestData(rsIn))
                }

                //rows, 應有結果之各筆, 於交給ORM之前取得(ORM可能改動傳入之陣列)
                let rows = getRowsExpect(rs)

                //err, 寫入失敗之錯誤, 一律列出失敗之表
                let err = null
                try {

                    //save
                    let rss = await woItems[k].save(rs)

                    if (!Array.isArray(rss)) {

                        //check, 不是陣列者無從確認任何一筆, 內文列ORM回傳原文(R-ORM-RESULT-01)
                        err = new Error(getMsgWrite(k, getShowRaw(rss, diag)))
                    }
                    else {

                        //check, 逐筆檢查, 沒有明確回報ok為1者(含少一筆)皆列為失敗
                        let fails = getItemsFail(rss, rows)
                        if (size(fails) > 0) {
                            err = new Error(getMsgWrite(k, getShowFails(fails, diag)))
                        }
                    }
                }
                catch (e) {
                    err = getErrWrite(k, e, diag)
                }
                if (err !== null) {
                    throw err
                }

                if (bLog) {
                    diag(`${k}.funTest and save`, { n: getBriefCount(rs) }, () => rs)
                }
            }

        })
    }
    catch (err) {
        diag('genTestData catch', diag.brief(err), () => err)
        throw err
    }

}


export default genTestData
