import iseobj from 'wsemi/src/iseobj.mjs'


function isItemOk(v) {
    //單一結果是否明確回報成功: 只認ok為數字1之物件
    return v !== null && typeof v === 'object' && v.ok === 1
}


/**
 * 判斷ORM寫入類函數(insert、delAll)之回傳結果是否為失敗(沒有明確回報成功)
 *
 * 依w-orm系列規格，insert與delAll回傳聚合物件且ok為1，錯誤皆整批reject，故只有下列兩者算成功，其餘一律視為失敗，因無法確認已寫入：
 * 1. 物件(非null、非陣列)而ok為數字1，其餘鍵不看(略過既有主鍵或條件無命中者之n為0，仍為成功)；
 * 2. 非空陣列而每一筆皆為ok為數字1之物件(非insert與delAll之規格形狀，他種後端可能如此回傳)。
 * 視為失敗者含undefined、null、原始值、函數、無ok鍵之物件、ok為0或其他值或型別(true、'1')者、空陣列，以及任一筆不符第2點之陣列(含空洞)。
 * 逐筆函數(save、del)須知道是哪一筆失敗，改以w-data-collector之getItemsFail依輸入之筆數逐筆判定，不用本函數。
 * 讀取函數(select)之回傳為數據列，列內欄位可能名為ok，不得以本函數判讀。
 * 供procOrm之insert、delAll、mix之新增，以及備份還原共用。診斷摘要(getDiagBrief.mjs之getBriefResult)之判準須與本函數一致。
 *
 * @param {*} r 輸入ORM寫入類函數之回傳結果
 * @returns {Boolean} 回傳是否為失敗
 */
function isOrmFail(r) {

    //check, 陣列, 以索引逐一檢查: every會略過空洞
    if (Array.isArray(r)) {
        for (let k = 0; k < r.length; k++) {
            if (!isItemOk(r[k])) {
                return true
            }
        }
        return r.length === 0
    }

    return !isItemOk(r)
}


/**
 * 取得寫入前應有結果之各筆，供寫入後以getItemsFail判定
 *
 * 須於呼叫ORM之前取得：ORM可能改動傳入者(例如逐筆取出而使陣列變空)，事後才取則應有筆數為0而當成全部成功。
 * 陣列依length逐一取出，不用展開或slice(兩者依陣列之迭代器與constructor，被覆寫時所得筆數可能少於實際)；非空物件為1筆；其餘(空物件、undefined等，ORM視為無效輸入)原樣回傳，getItemsFail視為0筆。
 *
 * @param {*} data 輸入即將交給ORM之數據物件或陣列
 * @returns {*} 回傳各筆數據陣列，元素為原參照；非陣列且非有效物件者原樣回傳
 */
function getRowsExpect(data) {
    if (Array.isArray(data)) {
        return Array.from({ length: data.length }, (_, k) => data[k])
    }
    return iseobj(data) ? [data] : data
}


export { getRowsExpect }
export default isOrmFail
