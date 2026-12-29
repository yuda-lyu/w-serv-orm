import path from 'path'
import each from 'lodash-es/each.js'
import keys from 'lodash-es/keys.js'
import size from 'lodash-es/size.js'
import iseobj from 'wsemi/src/iseobj.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import o2j from 'wsemi/src/o2j.mjs'
import nowms2strp from 'wsemi/src/nowms2strp.mjs'
import genID from 'wsemi/src/genID.mjs'
import haskey from 'wsemi/src/haskey.mjs'
import setOwnKey from 'wsemi/src/setOwnKey.mjs'
import fsWriteTextAtomic from 'wsemi/src/fsWriteTextAtomic.mjs'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import br from './getDbBackupAndRecover.mjs'
import { genDiagByReader } from './getDiagBrief.mjs'


let fdSrv = path.resolve()


async function genModels(ds, genModelsByTabs, fdModels, bLog, diag) {
    //由recover呼叫, fdModels、bLog、diag為其已讀取之選項; 等候genModelsByTabs完成(可為非同步), 其拋錯或reject之值原樣轉出, 由低階recover經diag.err

    //names
    let names = keys(ds)

    //tabs
    let tabs = {}
    each(names, (name) => {

        //check
        if (!haskey(ds[name], 'settings')) {
            diag(`table[${name}] has no settings`)
            return true //跳出換下一個
        }

        //check
        if (!iseobj(ds[name].settings)) {
            diag(`invalid ds[${name}].settings`)
            return true //跳出換下一個
        }

        //save, 以setOwnKey寫入: 表名為__proto__時賦值會改設原型而遺漏該表(同getWoItems)
        setOwnKey(tabs, name, ds[name].settings)

    })
    if (bLog) {
        diag('tabs', { n: size(tabs), tables: keys(tabs) }, () => tabs) //預設只列表名, 完整schema設定(可含預設值等)為細節; diag一律交出遮罩後之拷貝, 使用端原地改動不影響其後傳給模型產生器之tabs
    }

    //fd
    let fd = path.resolve(fdSrv, fdModels) //fdSrv + '/models'

    //genModelsByTabs
    await genModelsByTabs(fd, tabs)

}


/**
 * 備份各資料表至檔案(公開子模組，見README〈公開子模組〉)
 *
 * 各表以select取全部數據，寫入「模組載入時之工作目錄」(載入後改變cwd不影響)下之backup-時間-亂碼.json(時間為本機時區之17位數字YYYYMMDDHHmmssSSS，亂碼為8字元英數字，故同一時刻之多次備份各留一檔；依檔名排序即時間序，同一毫秒者除外)，內容為[{ name, data }, ...]；任一資料表之select不是resolve陣列者reject且不寫檔；檔案先寫暫存檔再就位，中途中止不會留下不完整之備份檔，寫檔失敗之錯誤為固定文字'failed to write backup file'並帶系統錯誤碼code；各表依序讀取，不是同一時點之快照；成功resolve undefined，失敗印診斷輸出後reject(外來錯誤之連線憑證已遮罩)，令呼叫端(含未await之頂層腳本)可偵測。
 * 診斷輸出依opt.bLog、opt.logDetail、opt.funLog(型別錯誤者忽略並用預設)，見README〈Diagnostic output〉。
 *
 * @param {Object} woItems 輸入各資料表ORM實例物件(如WServOrm回傳物件之woItems)；本函數不建立ORM，後端之逾時等選項於建立該實例時以WServOrm之opt.ormOpt給予
 * @param {Object} [opt={}] 輸入設定物件，預設{}；須為一般物件，其他視為未給
 * @param {Boolean} [opt.bLog=true] 輸入是否輸出完成訊息，逐表之進度不受此選項控制，預設true
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時是否輸出含細節(連線憑證已遮罩)之診斷，預設false
 * @param {Function} [opt.funLog] 輸入使用端提供之紀錄函式(label, safe, detail)，給予時診斷輸出只交給它
 * @param {Boolean} [opt.debug=false] 輸入選項無效而取預設時是否提示布林值，預設false；有opt.funLog者以(整句提示文字, { fn, reason, key })呼叫它，否則寫console.warn，同一行程內同一選項只提示一次
 * @returns {Promise<undefined>} 回傳Promise，成功resolve undefined，失敗reject
 * @example
 *
 * import getDb from 'w-serv-orm/src/getDb.mjs'
 *
 * await getDb.backup(woItems) //寫出./backup-時間-亂碼.json
 *
 */
async function backup(woItems, opt = {}) {
    //備份各資料表至cwd(模組載入時之工作目錄)下之backup-時間-亂碼.json; 失敗時印log後reject原錯誤, 令呼叫端(含未await之頂層腳本)可偵測

    //rd, 選項讀取器: 每鍵只讀一次, 無效者取預設(opt.debug為true時提示)
    let rd = getOptReader('w-serv-orm getDb.backup', opt)

    //bLog
    let bLog = rd('bLog', true, isbol, 'a boolean', 'true')

    //diag, 失敗時之診斷輸出預設只列錯誤類別(原文含ORM回傳, 為細節), opt.logDetail為true輸出遮罩後之細節, opt.funLog收遮罩後之細節(R-DIAG-01); 型別錯誤者忽略, 同bLog
    let diag = genDiagByReader(rd)

    //backup, 低階backup之外來值(ORM)已於該處經diag.err; 本函數之錯誤皆以固定詞彙組成, 不經遮罩
    await br.backup(woItems, diag)
        .then((res) => {

            //o2j
            let j = o2j(res)

            //check, o2j無法序列化時回空字串, 不得寫出空備份而回報成功
            if (!isestr(j)) {
                throw new Error('backup data can not be serialized')
            }

            //fn, 時間到毫秒另加亂碼: 兩次備份可能落在同一毫秒, 或由不同行程執行
            let fn = `backup-${nowms2strp()}-${genID(8)}.json`

            //fp
            let fp = path.resolve(fdSrv, fn)

            //write, 原子寫入, 中途中止不留不完整之備份檔; 失敗者為固定文字並帶系統錯誤碼code, 不含路徑
            chkFsResult(fsWriteTextAtomic(fp, j), 'failed to write backup file')

            if (bLog) {
                diag('backup finish')
            }
        })
        .catch((err) => {
            diag('backup catch', diag.brief(err), () => err) //diag交出遮罩後之拷貝, 使用端原地遮罩不改變拋給呼叫端之錯誤
            throw err
        })

}


/**
 * 由備份檔以insert還原各資料表(公開子模組，見README〈公開子模組〉)
 *
 * 參數順序(woItems, fp, opt)與WServOrm實例上之recover(fp, woItems, genModels, needCreateStorage)不同。逐表寫入，主鍵已存在者略過，故資料表須先清空；備份檔不存在、讀取失敗(錯誤為固定文字'failed to read backup file'並帶系統錯誤碼code)或內容無效(須為非空陣列，且各筆之name為woItems內之資料表、data為陣列，空陣列為空表)於任何寫入之前reject；寫入中途失敗於該表停止，先前之表已寫入、之後之表不寫入，所拋Error之訊息列出失敗之表、原因與先前已寫入之表(沒有者不列)：insert沒有明確回報ok為1、拋錯或reject者為`failed to recover data into table[表名]: `起首，建表(createStorage)失敗者為`failed to create storage for table[表名]: `起首，ORM拋出或reject之原值(憑證已遮罩)在cause，見README〈Rows〉。
 * opt決定是否建表與寫入範圍，故給了(非undefined、null)而不是一般物件者(類別實例、以原型繼承之選項、陣列等)不視為未給，於讀檔與任何寫入之前reject 'invalid opt: must be a plain object'；opt.bRela決定是否建表，給了而不是布林者同樣於讀檔與任何寫入之前reject 'invalid opt.bRela: must be a boolean'。
 * 關聯資料庫(opt.bRela為true)須提供opt.ds與opt.genModelsByTabs以產生model，缺則於任何寫入之前reject；genModelsByTabs可為非同步，完成後才寫入各表，其拋錯或reject者不寫入任何一表並reject該值；opt.fdModels為寫入目標，給了而無效者於讀檔與任何寫入之前reject。診斷輸出依opt.bLog、opt.logDetail、opt.funLog(型別錯誤者忽略並用預設)，見README〈Diagnostic output〉。
 *
 * @param {Object} woItems 輸入各資料表ORM實例物件(如WServOrm回傳物件之woItems)；本函數不建立ORM，後端之逾時等選項於建立該實例時以WServOrm之opt.ormOpt給予
 * @param {String} fp 輸入備份檔路徑字串
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件，給了而不是者reject，預設{}
 * @param {Boolean} [opt.bRela=false] 輸入是否為關聯資料庫，給了而不是布林者reject，預設false
 * @param {Object} [opt.ds] 輸入資料表設定物件，bRela為true時必給
 * @param {Function} [opt.genModelsByTabs] 輸入依資料表設定產生model之函數(fd, tabs)，可回傳Promise，bRela為true時必給
 * @param {String} [opt.fdModels='./models'] 輸入model輸出資料夾，有內容之字串，給了而無效(含空字串與純空白)者reject，bRela為true時才讀取，預設'./models'
 * @param {Boolean} [opt.bLog=true] 輸入是否輸出資料表名單(bRela為true時)與完成訊息，逐表之進度不受此選項控制，預設true
 * @param {Boolean} [opt.logDetail=false] 輸入失敗時是否輸出含細節(連線憑證已遮罩)之診斷，預設false
 * @param {Function} [opt.funLog] 輸入使用端提供之紀錄函式(label, safe, detail)，給予時診斷輸出只交給它
 * @param {Boolean} [opt.debug=false] 輸入選項無效而取預設時是否提示布林值，預設false；有opt.funLog者以(整句提示文字, { fn, reason, key })呼叫它，否則寫console.warn，同一行程內同一選項只提示一次
 * @returns {Promise<undefined>} 回傳Promise，成功resolve undefined，失敗reject
 * @example
 *
 * import getDb from 'w-serv-orm/src/getDb.mjs'
 *
 * await getDb.recover(woItems, './backup-20260101000000000-aB3dE5fG.json')
 *
 */
async function recover(woItems, fp, opt = {}) {
    //由備份檔以insert還原各資料表; 主鍵已存在者略過, 故資料表須先清空; 逐表寫入, 中途失敗(含insert沒有明確回報成功, 見isOrmFail)時先前之表已寫入, 之後之表不寫入
    //失敗時印log後reject該錯誤; bRela為true時須提供opt.ds與opt.genModelsByTabs以產生model

    //rd, 選項讀取器, 同backup
    let rd = getOptReader('w-serv-orm getDb.recover', opt)

    //bLog
    let bLog = rd('bLog', true, isbol, 'a boolean', 'true')

    //diag, 同backup(R-DIAG-01); 外來值(模型產生器、ORM)已於低階recover經diag.err
    let diag = genDiagByReader(rd)

    //funGenModels and bNeedCreateStorage, 若為關聯資料庫則需使用genModels與needCreateStorage=true
    //genModels須以ds與genModelsByTabs產生model, 低階recover則以無參數呼叫, 故以閉包帶入; 缺則於任何寫入之前reject
    let funGenModels = null
    let bNeedCreateStorage = false
    try {

        //check, opt給了而不是一般物件者不視為未給: 其決定是否建表與寫入範圍, 靜默當成非關聯資料庫會略過建表而寫入
        if (rd.opt === 'invalid' || rd.opt === 'unreadable') {
            throw new Error('invalid opt: must be a plain object')
        }

        //bRela, 是否為關聯資料庫: 決定是否建表, 給了而不是布林(含讀取即拋錯)者不視為未給, 理由同上
        let bRela = rd.strict('bRela', false, isbol, 'a boolean')

        if (bRela) {
            let ds = rd('ds', null, iseobj, 'a non-empty object', 'none')
            let genModelsByTabs = rd('genModelsByTabs', null, isfun, 'a function', 'none')
            if (ds === null || genModelsByTabs === null) {
                throw new Error('bRela needs opt.ds and opt.genModelsByTabs')
            }
            let fdModels = rd.strictPath('fdModels', './models', { nonBlank: true }) //寫入目標, 給了而無效(含純空白)即拒, 不改寫到預設資料夾
            funGenModels = () => genModels(ds, genModelsByTabs, fdModels, bLog, diag)
            bNeedCreateStorage = true
        }

    }
    catch (err) {
        diag('recover catch', diag.brief(err), () => err)
        throw err
    }

    //recover
    await br.recover(fp, woItems, funGenModels, bNeedCreateStorage, diag)
        .then(() => {
            if (bLog) {
                diag('recover finish')
            }
        })
        .catch((err) => {
            diag('recover catch', diag.brief(err), () => err)
            throw err
        })

}


let getDb = {
    backup,
    recover,
}


export default getDb
