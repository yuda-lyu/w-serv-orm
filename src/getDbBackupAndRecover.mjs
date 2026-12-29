import size from 'lodash-es/size.js'
import get from 'lodash-es/get.js'
import each from 'lodash-es/each.js'
import join from 'lodash-es/join.js'
import pmSeries from 'wsemi/src/pmSeries.mjs'
import fsIsFile from 'wsemi/src/fsIsFile.mjs'
import iseobj from 'wsemi/src/iseobj.mjs'
import isearr from 'wsemi/src/isearr.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import fsReadJson from 'wsemi/src/fsReadJson.mjs'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import getItemsFail from 'w-data-collector/src/getItemsFail.mjs'
import isOrmFail, { getRowsExpect } from './isOrmFail.mjs'
import { genDiag, getBriefResult, getBriefType, getShowErr, getShowFails, getShowRaw } from './getDiagBrief.mjs'


//還原失敗訊息之起首, 分辨失敗之步驟: 寫入、建表
const HEAD_INSERT = 'failed to recover data into'
const HEAD_STORAGE = 'failed to create storage for'


function markLogged(err, logged) {
    //記錄err已輸出過診斷並回傳err; logged為呼叫端(WServOrm實例之backup、recover)每次呼叫自帶之集合, 供其只對其餘之失敗輸出, 使每次失敗恰一則(R-DIAG-01), 未給者不記
    if (logged) {
        logged.add(err)
    }
    return err
}


function getMsgRecover(head, name, detail, written) {
    //還原中途失敗之訊息(Error.message, 伺服器端工具, 同genTestData含ORM原文), 各種失敗共用同一格式: 失敗之步驟與表名, 原因, 先前已寫入之表(無則不列)
    //固定詞彙與表名(部署者宣告之識別字)不經遮罩, detail內之外來值須已由呼叫端移除連線憑證(R-DIAG-01)
    let msg = `${head} table[${name}]: ${detail}`
    if (size(written) > 0) {
        msg += `; tables already written: ${join(written, ', ')}`
    }
    return msg
}


function getErrRecover(head, name, err, written, diag) {
    //ORM於還原中途拋出或reject之值, 包成Error而使訊息含失敗之表與已寫入之表; 原值(移除連線憑證後)置於cause, 其code等由cause取得
    let cause = diag.err(err)
    return new Error(getMsgRecover(head, name, getShowErr(cause, diag), written), { cause })
}


function getMsgFail(name, r, rows, written, diag) {
    //insert沒有明確回報成功之訊息: 聚合物件則列其原文, 逐筆陣列則列失敗筆{k,id,err}(有上限並附總筆數); 主鍵與ORM回傳原文為外來值, 由getShowFails、getShowRaw逐值移除連線憑證
    let detail = Array.isArray(r) ? getShowFails(getItemsFail(r, rows), diag) : getShowRaw(r, diag)
    return getMsgRecover(HEAD_INSERT, name, detail, written)
}


async function backup(woItems, diag = undefined, logged = undefined) {
    //diag(選用, 內部): 診斷出口(WServOrm實例或getDb之diag), 令進度與無效參數之診斷輸出及對外錯誤值之遮罩依其設定(R-DIAG-01); 直接呼叫者未給即預設(安全摘要, 無登錄之秘密)

    //diag
    if (!isfun(diag)) {
        diag = genDiag(undefined)
    }

    //check, 同recover; 否則無效值由pmSeries以字串reject, 而空物件或空陣列會產出recover拒收之空備份
    if (!iseobj(woItems)) {
        diag('woItems', getBriefType(woItems), () => woItems)
        throw markLogged(new Error('invalid woItems'), logged)
    }

    //rs, 進度輸出表名(為woItems之自有鍵, 即資料表名)
    let rs = await pmSeries(woItems, async (v, k) => {
        diag('backup...', { table: k }, () => k)
        let r = null
        try {
            r = await v.select()
        }
        catch (err) {
            throw diag.err(err) //ORM之錯誤為外來值, 移除連線憑證後轉出(R-DIAG-01)
        }

        //check, 不是陣列者無從備份該表, 不得產出缺該表資料之備份而回報成功
        if (!Array.isArray(r)) {
            throw new Error(`invalid rows of backup, select of table[${k}] needs to resolve an array`)
        }

        return {
            name: k,
            data: r,
        }
    })
    // console.log('backup rs', rs)

    return rs
}


async function recover(fp, woItems, genModels, needCreateStorage = false, diag = undefined, logged = undefined) {
    //diag(選用, 內部): 診斷出口(WServOrm實例或getDb之diag), 令逐表insert失敗之診斷輸出及對外錯誤值之遮罩依其設定(R-DIAG-01); 直接呼叫者未給即預設(安全摘要, 無登錄之秘密)
    //外來值經diag.err移除連線憑證: 模型產生器拋出或reject之值(尚未寫入任何表)原樣轉出; ORM之createStorage與insert拋出或reject之值置於cause, 所拋為列出失敗之表與已寫入之表之Error; 本函數以固定詞彙組成之Error不經遮罩

    //diag
    if (!isfun(diag)) {
        diag = genDiag(undefined)
    }

    //genModels, needCreateStorage, undefined與null為未給; 給了而型別不對者不視為未給: 略過產生模型或建表而直接寫入, 結果不同而沒有提示(同getDb.recover之opt.bRela)
    //診斷只列型別; 標籤帶invalid, 與建表進度之標籤needCreateStorage區別
    if (genModels !== undefined && genModels !== null && !isfun(genModels)) {
        diag('invalid genModels', getBriefType(genModels))
        throw markLogged(new Error('invalid genModels: must be a function'), logged)
    }
    if (needCreateStorage !== undefined && needCreateStorage !== null && !isbol(needCreateStorage)) {
        diag('invalid needCreateStorage', getBriefType(needCreateStorage))
        throw markLogged(new Error('invalid needCreateStorage: must be a boolean'), logged)
    }

    //check
    if (!fsIsFile(fp)) {
        diag('fp', getBriefType(fp), () => fp)
        throw markLogged(new Error('fp is not exist'), logged)
    }
    if (!iseobj(woItems)) {
        diag('woItems', getBriefType(woItems), () => woItems)
        throw markLogged(new Error('invalid woItems'), logged)
    }

    //rj, 讀檔並解析(檔首之BOM由fsReadJson移除); 讀檔失敗者為固定文字並帶系統錯誤碼code, 解析失敗者與內容不合者同一訊息
    let rj = fsReadJson(fp)
    let rs = rj.error instanceof SyntaxError ? null : chkFsResult(rj, 'failed to read backup file')

    //check, 備份內容須為非空陣列, 且各筆之name為woItems內之資料表、data為陣列(空陣列為空表); 於任何寫入之前驗證, 避免空檔或壞檔假成功, 亦避免部分還原
    if (!isearr(rs)) {
        throw new Error('invalid backup data, need a non-empty array')
    }
    each(rs, (v, k) => {
        let name = get(v, 'name')
        if (!isestr(name)) {
            throw new Error(`invalid backup data, rs[${k}].name is not a string`)
        }
        if (!Object.prototype.hasOwnProperty.call(woItems, name)) { //自有屬性, 不用haskey(in運算含原型鏈, constructor、toString等通過驗證後才在寫入時失敗)
            throw new Error(`invalid backup data, table[${name}] is not in woItems`)
        }
        if (!Array.isArray(get(v, 'data'))) {
            throw new Error(`invalid backup data, rs[${k}].data is not an array`)
        }
    })

    //genModels, 可為非同步, 等其完成才寫入, 失敗即不寫入任何一表; 其回傳值不使用
    if (isfun(genModels)) {
        try {
            await genModels()
        }
        catch (err) {
            throw diag.err(err)
        }
    }

    //written, 已完成insert之資料表(逐表寫入, 中途失敗時先前之表已寫入, 失敗訊息列出供營運者清理)
    let written = []

    //funTest
    await pmSeries(rs, async (v) => {
        diag('recover...', { table: v.name }, () => v.name)
        if (needCreateStorage) {
            diag('needCreateStorage')
            try {
                await woItems[v.name].createStorage()
            }
            catch (err) {
                throw getErrRecover(HEAD_STORAGE, v.name, err, written, diag)
            }
        }
        // await woItems[v.name].delAll() //清空資料庫
        let r = null
        if (size(v.data) > 0) {

            //rows, 應有結果之各筆, 於交給ORM之前取得(ORM可能改動傳入之陣列)
            let rows = getRowsExpect(v.data)

            let fail = false
            try {
                r = await woItems[v.name].insert(v.data) //需人工先清空資料庫, 用insert匯入比較快
                fail = isOrmFail(r)
            }
            catch (err) {
                throw getErrRecover(HEAD_INSERT, v.name, err, written, diag)
            }

            //check, ORM沒有明確回報成功(見isOrmFail)不得當成功: 於此表停止, 之後之表不寫入; 此表已被ORM寫入之筆與先前之表無從回復
            if (fail) {
                //先組出錯誤再交診斷輸出, 使用端之紀錄函式原地改動r不致改變訊息; 讀取逐筆結果而拋錯者(元素之err為拋錯之存取器), 以該錯誤為原因, 仍列出表名與已寫入之表
                let err = null
                try {
                    err = new Error(getMsgFail(v.name, r, rows, written, diag))
                }
                catch (e) {
                    err = getErrRecover(HEAD_INSERT, v.name, e, written, diag)
                }
                diag(`${v.name}.insert fail`, getBriefResult(r), () => r)
                throw markLogged(err, logged)
            }

            written.push(v.name)
        }
        return r
    })

}


let getDbBackupAndRecover = {
    backup,
    recover,
}


export default getDbBackupAndRecover
