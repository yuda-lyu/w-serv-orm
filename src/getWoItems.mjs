import each from 'lodash-es/each.js'
import keys from 'lodash-es/keys.js'
import iseobj from 'wsemi/src/iseobj.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import pmSeries from 'wsemi/src/pmSeries.mjs'
import setOwnKey from 'wsemi/src/setOwnKey.mjs'
import getDiagSecrets from 'wsemi/src/getDiagSecrets.mjs'
import { genDiag, getBriefType } from './getDiagBrief.mjs'


async function closeWoItems(woItems, diag) {
    //逐一關閉woItems內各資料表ORM實例之連線(R-CLOSE-01), WServOrm之closeAll與建構中途失敗時共用; ORM未實作close時(如lowdb)自動略過
    //單一資料表關閉失敗不中止其餘(否則其餘之檔案鎖留存), 每個失敗經diag輸出一則; 本函數不reject, 回傳各失敗之原值(依序, 為外來值, 轉出前須經diag.err)
    let errs = []
    await pmSeries(woItems, async (wo, k) => {
        try {
            if (wo && isfun(wo.close)) {
                await wo.close()
            }
        }
        catch (err) {
            diag(`${k}.close catch`, diag.brief(err), () => err)
            errs.push(err)
        }
    })
    return errs
}


function getWoItems(ds, WOrm, url, db, diag = undefined, ormOpt = {}) {
    //diag(選用, 內部): WServOrm之診斷出口, 無效參數之診斷輸出依其設定(R-DIAG-01): 預設只列型別, 不列呼叫端傳入之無效值(可能含連線字串帳密等); 未給者以預設設定與url之秘密建立
    //ormOpt(選用, 內部): 交給各資料表之ORM建構之其他選項(如逾時), 為WServOrm已檢查之快照

    //diag
    if (!isfun(diag)) {
        diag = genDiag(undefined, getDiagSecrets({ conns: [url] }))
    }

    //check ds
    if (!iseobj(ds)) {
        diag('ds', getBriefType(ds), () => ds)
        throw new Error('invalid ds')
    }

    //check WOrm
    if (!isfun(WOrm)) {
        diag('WOrm', getBriefType(WOrm), () => WOrm)
        throw new Error('invalid WOrm')
    }

    //check url
    if (!isestr(url)) {
        diag('url', getBriefType(url), () => url)
        throw new Error('invalid url')
    }

    //check db
    if (!isestr(db)) {
        diag('db', getBriefType(db), () => db)
        throw new Error('invalid db')
    }

    //woItems
    let woItems = {}
    each(keys(ds), (v) => {

        //useOpt, 每表各一新物件; url、db、cl置於其後, 不被ormOpt覆寫
        let useOpt = { ...ormOpt, url, db, cl: v }

        //wo, ORM建構拋出之值為外來值(可能回顯連線字串), 經diag.err移除連線憑證後轉出(R-DIAG-01)
        let wo = null
        try {
            wo = new WOrm(useOpt)
        }
        catch (err) {
            closeWoItems(woItems, diag) //先前已建立者於背景逐一關閉, 不等候(建構為同步, 呼叫端拿不到實例而無從關閉); 其失敗只輸出診斷, 不取代本錯誤(R-CLOSE-01)
            throw diag.err(err)
        }

        //save, 以setOwnKey建立自有屬性: 不用woItems[v]=wo, ds之鍵為__proto__時會改設woItems之原型而該表不可用(R-INPUT-01 規則5)
        setOwnKey(woItems, v, wo)

        // //change, 當數據有改變時清除快取
        // wo.on('change', (mode) => {
        //     //console.log(`${v} change`, mode)
        //     cache.clear(`${v}.select`) //變更後會馬上重撈資料, 故需直接清除快取
        // })

    })

    return woItems
}


export { closeWoItems }
export default getWoItems
