import path from 'path'
import fs from 'fs'
import net from 'net'
import JSON5 from 'json5'
import get from 'lodash-es/get.js'
import iseint from 'wsemi/src/iseint.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import iseobj from 'wsemi/src/iseobj.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import getDiagSecrets from 'wsemi/src/getDiagSecrets.mjs'
import { genDiagByReader } from './getDiagBrief.mjs'


let fdSrv = path.resolve()

//設定檔的已知鍵: 診斷輸出的預設摘要只列這些鍵是否存在(設定檔的鍵名由部署者撰寫, 未知鍵不列, R-DIAG-01)
const KEYS_KNOWN = ['dbUrl', 'dbType', 'dbUsername', 'dbPassword', 'dbIP', 'dbPort', 'dbName']


function isCred(v) {
    //帳號與密碼須為非空字串, 且不含孤立之代理字元(無法編碼而組入網址)
    return isestr(v) && !/\p{Surrogate}/u.test(v)
}


function getSettings(opt = {}) {

    //rd, 選項讀取器: 每鍵只讀一次, 無效者取預設(opt.debug為true時提示)
    let rd = getOptReader('w-serv-orm getSettings', opt)

    //fn
    let fn = rd('fn', 'settings.json', isestr, 'a non-empty string', '\'settings.json\'')

    //fp
    let fp = path.resolve(fdSrv, fn) //`${fdSrv}/${fn}`

    //st
    let st = {}

    //diag, 設定檔無效時之診斷輸出預設只列設定檔有哪些鍵(設定值含資料庫帳號與密碼), opt.logDetail為true輸出遮罩後之傾印, opt.funLog收遮罩後之細節(R-DIAG-01); 型別錯誤者忽略
    //秘密以函數形式宣告: 讀設定檔之後才有連線網址與帳密, 每次輸出時由當下之st導出(與連線網址並列)
    let diag = genDiagByReader(rd, () => getDiagSecrets({ urls: [get(st, 'dbUrl'), get(st, 'url')], username: get(st, 'dbUsername'), password: get(st, 'dbPassword') }))
    let logSt = () => {
        let ks = iseobj(st) ? Object.keys(st) : []
        diag('st', { keys: ks.filter((v) => KEYS_KNOWN.indexOf(v) >= 0), nOther: ks.filter((v) => KEYS_KNOWN.indexOf(v) < 0).length }, () => st)
    }

    //讀檔與解析, 只有此兩步之失敗為讀取失敗
    try {
        st = JSON5.parse(fs.readFileSync(fp, 'utf8'))
    }
    catch (err) {
        //err可為檔案系統錯誤(含檔案路徑)或JSON5解析錯誤, 預設只列錯誤類別; 舊版為console.log(err)
        diag('getSettings catch', diag.brief(err), () => err)
        throw new Error('failed to read settings file')
    }

    //chk, 檢查設定檔之欄位, 無效者輸出診斷後拋錯; 訊息只列欄位名, 不列其值(可含帳號與密碼)
    let chk = (k, check) => {
        if (!check(get(st, k))) {
            logSt()
            throw new Error(`invalid st.${k}`)
        }
    }

    //url
    let url = ''
    if (isestr(get(st, 'dbUrl'))) {
        url = st.dbUrl
    }
    else {
        chk('dbType', isestr)
        chk('dbUsername', isCred)
        chk('dbPassword', isCred)
        chk('dbIP', isestr)
        chk('dbPort', (v) => iseint(v, { use: 'port' }))

        //host, IPv6位址須以方括號括住才能與埠區隔; 已帶方括號者不是IPv6位址之字面, 原樣
        let host = net.isIPv6(st.dbIP) ? `[${st.dbIP}]` : st.dbIP

        //帳密可含@:/#?%等字元, 須編碼後才組入網址, 否則無法解析或解析出不同之主機
        url = `${st.dbType}://${encodeURIComponent(st.dbUsername)}:${encodeURIComponent(st.dbPassword)}@${host}:${Number(st.dbPort)}`
    }

    //db
    chk('dbName', isestr)

    //merge
    return {
        ...st,
        url,
        db: st.dbName,
    }
}


export default getSettings
