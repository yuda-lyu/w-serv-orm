import once from 'lodash-es/once.js'
import pmKeyMutex from 'wsemi/src/pmKeyMutex.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import isstr from 'wsemi/src/isstr.mjs'
import isPlainObj from 'wsemi/src/isPlainObj.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import setOwnKey from 'wsemi/src/setOwnKey.mjs'
import checkOptRemoved from './checkOptRemoved.mjs'
import { checkContract, compareBaseline } from './baseline.mjs'
import getDbBackupAndRecover from './getDbBackupAndRecover.mjs'
import getDiagSecrets from 'wsemi/src/getDiagSecrets.mjs'
import { genDiagByReader } from './getDiagBrief.mjs'
import getWoItems, { closeWoItems } from './getWoItems.mjs'
import getMapOrm from './getMapOrm.mjs'
import getProc from './getProc.mjs'


//KEYS_GUARD, guardWrite之輸入物件允許之鍵(R-GUARD-01)
const KEYS_GUARD = ['tables', 'read', 'baseline', 'contract', 'write']


function getTabsLock(woItems, tableNames, fn) {
    //withTabLocks之輸入檢查並回傳去重且依表名碼元序排序之表名: 表名須為本實例之資料表(拼錯之表名會鎖到無人使用之鍵而靜默失去互斥), fn須為函數
    //檢查與取鎖用同一份: 長度與各索引各只讀一次, 不經陣列之迭代器(R-SNAP-01)
    let n = Array.isArray(tableNames) ? tableNames.length : 0
    if (n === 0) {
        throw new Error('invalid tableNames of withTabLocks, need a non-empty array of table names')
    }
    let ts = new Set()
    for (let k = 0; k < n; k++) {
        let t = tableNames[k]
        if (!isstr(t) || !Object.prototype.hasOwnProperty.call(woItems, t)) {
            throw new Error('invalid tableNames of withTabLocks, need own table names of this instance')
        }
        ts.add(t)
    }
    if (!isfun(fn)) {
        throw new Error('invalid fn of withTabLocks, need a function')
    }
    return [...ts].sort() //預設排序為UTF-16碼元序, 不用localeCompare
}


function snapArr(v) {
    //陣列之淺層快照, 長度與各索引各只讀一次(R-SNAP-01); 不是陣列者原樣, 由其後之檢查拒收
    //遇空洞即止並留一個undefined: 含空洞者其後必被拒收, 不必逐格走訪稀疏巨陣列
    if (!Array.isArray(v)) {
        return v
    }
    let r = []
    let n = v.length
    for (let k = 0; k < n; k++) {
        if (!(k in v)) {
            r.push(undefined)
            break
        }
        r.push(v[k])
    }
    return r
}


function snapBaseline(baseline) {
    //客戶端基準[[id, digest], ...]之快照: 外層與各項皆為新陣列; 不是陣列者原樣, 由compareBaseline回報格式不合
    let r = snapArr(baseline)
    return Array.isArray(r) ? r.map(snapArr) : r
}


function isAccTag(o) {
    //o自有之型別標籤(Symbol.toStringTag)是否為存取器, 以屬性描述子判斷而不執行
    let d = Object.getOwnPropertyDescriptor(o, Symbol.toStringTag)
    return d !== undefined && !Object.prototype.hasOwnProperty.call(d, 'value')
}


function isContractObj(v) {
    //契約是否為一般物件: 收拒同checkContract之判定, 而不執行使用端之標籤存取器(R-SNAP-01 規則4b)
    //類別實例與原型之標籤為存取器者不算; 自有之標籤為存取器者算, 因標籤不是契約之鍵, 由checkContract依鍵名拒收
    //其餘之標籤為資料屬性或沒有, 讀取時不執行使用端程式, 用以分辨原型被改過之Date、陣列與arguments等
    if (typeof v !== 'object' || v === null) {
        return false
    }
    let p = Object.getPrototypeOf(v)
    if (p !== null && (Object.getPrototypeOf(p) !== null || isAccTag(p))) {
        return false
    }
    return isAccTag(v) || Object.prototype.toString.call(v) === '[object Object]'
}


function readContract(contract) {
    //寫入契約之檢查與快照, 使檢查與比對用同一份: 每鍵只讀一次(於checkContract取用時, 與呼叫同一輪), 欄位名陣列亦為新陣列
    //沿用原型並保留全部自有鍵(含Symbol鍵與不可列舉者), 使未知鍵仍被checkContract拒收, 且拒收者不執行其存取器; 不是一般物件者以null交之, 由其以同一訊息拒收
    let r = null
    if (isContractObj(contract)) {
        r = Object.create(Object.getPrototypeOf(contract))
        for (let k of Reflect.ownKeys(contract)) {
            //checkContract先讀標籤才列鍵名: 標籤只留鍵名而不給值, 使其依鍵名拒收
            let get = k === Symbol.toStringTag ? () => undefined : once(() => snapArr(contract[k]))
            Object.defineProperty(r, k, { get, enumerable: true, configurable: true })
        }
    }
    checkContract(r)
    let c = Object.create(Object.getPrototypeOf(r)) //已通過檢查者必為一般物件, 且只有契約之鍵
    for (let k of Reflect.ownKeys(r)) {
        setOwnKey(c, k, r[k])
    }
    return c
}


function getOrmOpt(rd) {
    //opt.ormOpt, 交給各資料表之ORM建構之其他選項(如逾時)之淺層快照: 給了而不是一般物件或讀取拋錯者拋錯, 不取預設(使用端會以為逾時等設定已生效)
    //opt本身不是一般物件者同其他選項視為未給
    if (rd.opt !== 'object') {
        return {}
    }
    let v = rd.strict('ormOpt', {}, isPlainObj, 'a plain object')
    try {
        return { ...v }
    }
    catch (err) {
        throw new Error('invalid opt.ormOpt: must be a plain object')
    }
}


function getInputGuard(p) {
    //guardWrite之輸入檢查(R-GUARD-01)並回傳各鍵之快照, 於取鎖與read之前
    //只收宣告之鍵: 拼錯之鍵(如baseLine)若被忽略, 會略過比對而直接寫入, 覆蓋他人之修改; 訊息不回顯鍵名; 值取自描述子, 每鍵一次
    if (!isPlainObj(p)) {
        throw new Error('invalid input of guardWrite, need an object')
    }
    let r = {}
    for (let k of Reflect.ownKeys(p)) {
        if (KEYS_GUARD.indexOf(k) < 0) {
            throw new Error('invalid input of guardWrite, unsupported key')
        }
        let d = Object.getOwnPropertyDescriptor(p, k)
        if (d === undefined || !Object.prototype.hasOwnProperty.call(d, 'value')) {
            throw new Error('invalid input of guardWrite, accessor property is not supported')
        }
        r[k] = d.value
    }

    //check, 有契約者須寫明基準: 有意不比對者給baseline: undefined
    if (r.contract !== undefined && !Object.prototype.hasOwnProperty.call(r, 'baseline')) {
        throw new Error('invalid input of guardWrite, contract needs baseline (undefined to skip the comparison)')
    }

    return r
}


function mkErrLockWait() {
    //等候表鎖逾時之reject: message與key皆為固定英文拒收鍵(格式同mkErrBaseline)
    let e = new Error('lockWaitTimeout')
    e.key = 'lockWaitTimeout'
    e.code = 'TIMEOUT'
    return e
}


function mkErrBaseline(c) {
    //baseline不符之reject: message與key皆為固定英文拒收鍵, 另附差異供使用端診斷
    let e = new Error(c.reason)
    e.key = c.reason
    e.added = c.added
    e.removed = c.removed
    e.changed = c.changed
    e.reordered = c.reordered
    return e
}


/**
 * 產生伺服器ORM的支援物件
 *
 * 每次呼叫各自建立資料表ORM、設定與擴充函數，同一行程內之多個實例互不干擾；同一url與db之資料庫資源能否並存，依所用ORM而定。
 *
 * 建構為同步(規則帳本R-CLOSE-01)：任一資料表之ORM建構拋錯時即拋出該錯誤(含本實例連線憑證者為遮罩後之副本，見下述對外錯誤值)，其後之資料表不建立；先前已建立而有close函數者於背景逐一關閉，不等候其完成，關閉失敗者各輸出一則診斷(標籤如'users.close catch')，不影響所拋之錯誤。故建構失敗後立即以同一儲存位置重新建構者，前次之關閉可能尚未完成，獨占檔案或目錄之ORM(如w-orm-level)可能暫時無法開啟。建構失敗之該資料表沒有實例可關閉，其已取得之資源須由該ORM自行釋放。
 *
 * 寫入類函數之回傳只認ORM明確回報之成功(ok為數字1)，沒有明確回報者一律視為失敗而reject或拋錯，因無法確認已寫入(規則帳本R-ORM-RESULT-01)；自製或替身ORM須依w-orm系列規格回傳：insert與delAll為{ n, ok: 1 }，save與del為與輸入等長之陣列且每筆含ok: 1。
 * save、del與mix之del、diff：ORM回傳之逐筆陣列有任一筆不是ok為1(單筆失敗、缺ok、少一筆)時reject，訊息列出該筆於輸入內之位置，如'failed to save data: data[1]'(k自0起；超過10筆者只列前10筆並附總筆數)，不回顯主鍵；主鍵與錯誤原文只在診斷輸出之細節(opt.logDetail或opt.funLog，見下述診斷輸出)。單筆失敗不中斷整批，故reject時其餘筆數已寫入。回傳不是陣列者無從逐筆確認，以固定字串'failed to save data'、'failed to delete data'、'failed to update data'reject，mix之del、diff遇此視為整批性錯誤而立即reject，後續步驟不執行(訊息見下述mix)。save之輸入為[{}]而ORM不寫入並回空陣列者，應有1筆而少1筆，故亦reject。
 * insert(含mix之新增)與delAll：ORM之錯誤皆整批reject，回傳須為聚合物件且ok為1(或非空陣列而每筆ok皆為1)，否則以固定字串'failed to insert data'、'failed to delete data'reject，已寫入或刪除之筆無從回復；mix之新增遇此視為整批性錯誤而立即reject，後續del、diff步驟不執行。略過既有主鍵(n為0、ok為1)為正常結果。備份還原(recover)之逐表insert同此判準；還原中途失敗一律於該表停止並以Error reject，訊息列出失敗之表、原因與先前已寫入之表(沒有者不列)：'failed to recover data into table[表名]: '接ORM回傳原文(逐筆陣列則列失敗筆{k,id,err}，至多前10筆並附總筆數)或insert拋出或reject之訊息，建表失敗者為'failed to create storage for table[表名]: '接createStorage拋出或reject之訊息，例如'failed to recover data into table[b]: E; tables already written: a'；拋出或reject之原值(憑證已遮罩)在該Error之cause。之後之表不寫入，先前之表與該表已被ORM寫入之筆無從回復。
 * 讀取類select之回傳為數據列(列內欄位可能名為ok)，失敗只以reject表達，不檢查ok；備份(backup)則要求各表之select resolve陣列，否則reject。
 * mix之各步驟遇單筆失敗不中斷後續步驟，待全部步驟完成後一併reject；遇整批性錯誤則立即reject，後續步驟不執行，訊息併入先前步驟已累積之逐筆失敗(依步驟之序以'; '相接)，如'failed to delete data: data[1]; failed to update data'。mix於resolve時回傳各步驟所處理之列之id(依add、del、diff之序串接，del之列不分是否命中)。
 *
 * insert、save與mix之新增、修改，數據未帶主鍵(id為undefined、null、空字串，或無id鍵)者，若資料表之主鍵欄為id且為字串型(或型別未知；型別如STRING(36)者以括號前之字判定)，由本套件產生主鍵(同各ORM之genIDSeq)並於resolve時回傳；單一空物件(不在陣列內)為沒有數據，不補主鍵亦不加稽核欄位而不寫入，resolve { id: undefined }；陣列內之空物件列(含只有一列者)為一列沒有主鍵之資料，照常加上稽核欄位而寫入，並於主鍵欄為字串型(或型別未知)之資料表補主鍵並回傳，其餘資料表(如整數型主鍵、無id欄)不補主鍵，回傳之id為undefined。主鍵給了而無效者(非空字串、非有限數字，且非上述未帶者：布林、物件、陣列、NaN、±Infinity、BigInt、Symbol、Date、函數，及new String、new Number等包裝物件)不補值，於任何寫入之前整批reject且不寫入任何一筆(含同批之有效列與未帶列)，訊息列其位置而不回顯主鍵，如'failed to insert data, invalid id: data[1]'(save為'failed to save data, invalid id: …'，mix之新增為'failed to insert data, invalid id: …'、修改為'failed to update data, invalid id: …'，同時有誤者以'; '串接；2026-11-20起，原視為未提供而補新主鍵寫入，與各w-orm-*「主鍵給了而非字串即拒絕、不得靜默換成新主鍵」一致)；del與mix之刪除不檢查(交ORM逐筆處置)，主鍵欄為整數型等(本套件不補值)之資料表亦不檢查。
 * 主鍵欄為字串型(或型別未知)之資料表，主鍵為有限數字者一律以其字串形式處置(如123視為'123')：寫入、resolve回傳、del與mix之刪除，以及select、delAll條件中主鍵之比較($eq、$ne、$gt、$gte、$lt、$lte、$in、$nin，含$and、$or之內)皆同，故以數字或其字串形式寫入、查詢與刪除者為同一筆，範圍比較依字串之字典序；主鍵欄為整數型者不轉型。轉型只作用於procOrm，經woItems直接操作者不轉型。舊版w-orm-mongodb(2025-04-29以前)保留之數字主鍵資料，以數字查詢將查不到。
 * reject時不回傳補出之主鍵，故重送未帶主鍵之數據會再產生新主鍵而重複寫入，需冪等重送者請自帶主鍵(非空字串或有限數字)；save帶主鍵者重送以主鍵覆寫，del重送時已刪除者為主鍵未命中。
 * 回傳之id為本套件依輸入(含補值與轉型)所得之主鍵，非ORM之寫入結果；ORM之比對規則較寬者(如w-orm-mdb之Jet不分大小寫、忽略尾端空白)，insert略過或save命中之對象可能與回傳之id不同。lmdb、lowdb、level、mongodb等主鍵固定為字串id之ORM，其資料表之id須為字串型pk或不標型別；本套件以id為主鍵，主鍵欄非id之ORM(如w-orm-postgresql預設為time)之回傳id不具主鍵意義。
 * 輸入之形狀：insert與save之各筆、mix之新增與修改之各筆須為物件，mix之add、del、diff若給予須為陣列，select與delAll之條件若給予須為純物件(原型為null或Object.prototype；未給、undefined與空物件{}為無條件：select回全部、delAll刪除全部；null、陣列、字串、數字、布林、函數、Date、RegExp、Map、Set與類別實例皆reject)，否則於任何寫入或查詢之前reject，如'failed to insert data, not an object: data[0]'、'invalid find of select, need an object'、'invalid find of delAll, need an object'。
 * 條件(find)：select與delAll之條件僅支援系列白名單，由各w-orm-*依相同規則檢核(須為已實作該白名單之w-orm-*版本；舊版或尚未更新者仍可能接受白名單外之運算子，不在下述保證內)，本套件不依運算子放行或攔截(僅轉型主鍵條件，見上)：欄位等值{欄:純量}(多欄為AND)、欄位運算子$eq $ne $gt $gte $lt $lte(值為純量)與$in $nin(值為純量陣列)、文件層$and $or(值為條件物件之非空陣列)；純量為字串(不含NUL字元與孤立代理字元)、有限數字、布林、有效Date，null僅可用於欄位等值、$eq、$ne。白名單外之運算子($not $nor $regex $options $exists $all $where $expr $like $ilike等)、欄位層$and/$or、undefined值、空的$nin/$and/$or等，由ORM整批reject，procOrm以固定字串回傳(select為'failed to select data'，delAll為'failed to delete data')，ORM之錯誤原文預設不輸出，只在診斷輸出之細節，delAll不刪除任何數據。select未給、為undefined或{}時回傳全部數據；select(find)命中之數據即delAll(find)刪除之數據。
 * delAll(破壞性操作，須審慎使用，非必要不用；刪除單筆請用del)：不給條件(未給、undefined或{})即刪除全部數據，不另行確認，給了條件才是部分刪除；傳了值卻不是條件物件(null、陣列含[]與[{...}]、字串、數值、布林、函數、Date、RegExp、Map、Set、類別實例等)一律整批reject，不視為{}，不刪除任何數據。經資料通道(前端直接操作資料表，如w-serv-webdata)呼叫之delAll與此語意一致，不另加通道專屬限制，以免用法歧異造成誤解；通道端若另有更窄之條件限縮，未通過者由通道端拒絕，授權仍由開放處負責；通訊內容經JSON序列化時，顯式傳入之undefined會成為null而被reject，前端須省略參數或傳{}。條件值若來自可能為undefined、null或空陣列之變數，呼叫端須先自行判斷(undefined值會reject而非被忽略，空的$nin會reject，$in:[]則為恆假而刪除0筆)；建議先以select(find)確認命中範圍再刪除(ORM啟用快取而他方已寫入時，select可能回傳快取，而delAll一律直讀資料庫，預覽不保證即實際刪除之集合)。n與nDeleted皆為實際刪除筆數，條件無命中時回{n:0,nDeleted:0,ok:1}，不視為錯誤。
 * 資料表名(procOrm之woName)須為本實例資料表之自有名稱，否則reject 'can not find table in ORM'(原型鏈上之名稱如constructor、toString與路徑字串如tests.select亦然)，mode不是六種操作之一者reject 'invalid mode: must be select, insert, save, del, delAll or mix'，兩者皆不回顯呼叫端傳入之值；select與delAll之條件之巢狀深度(物件與陣列各算一層，共用子結構與循環以最長路徑計)超過64層者reject 'invalid find of select, too deep'，共用子結構依出現次數展開後之物件總數(不含陣列)超過100000(與後端maxNodes同值，本層只計物件、為其子集)者reject 'invalid find of select, too large'(同一子條件被重用於多處之合理寫法不受影響)；物件或陣列之原型鏈長度超過65層者視為不乾淨而reject 'unsupported irregular object or array'。條件與寫入列(insert、save、mix之新增與修改)之任何深度(一般物件之值、陣列之元素)含自有__proto__鍵(JSON.parse、Object.fromEntries、structuredClone等可產生；物件字面量之__proto__為設原型而不算)或存取器屬性(getter、setter)者整批reject，如'invalid find of select, unsupported key[__proto__]'、'failed to insert data, unsupported accessor property: data[0]'，訊息不回顯客戶端之值。select與delAll之條件另拒絕複製時會被洗掉之結構，整批reject：Symbol鍵或不可列舉鍵('invalid find of select, unsupported symbol key or non-enumerable property')；Proxy(含已撤銷者、原型為Proxy者)、帶Symbol.toStringTag者(自有或繼承，含Map、Set等內建品牌物件)、內建品牌物件(含原型被改為null者)、非純物件(類別實例、偽原型等)、有空洞或額外屬性或不可列舉元素之陣列、帶自有屬性之Date、函數值與Symbol值('invalid find of select, unsupported irregular object or array')，使後端所見之條件同呼叫端所給者，且檢查期間與拒收後之診斷輸出皆不執行使用端程式(陷阱、getter、Symbol.toStringTag與util.inspect.custom；被拒條件之診斷輸出預設只列拒收原因而不含條件值，opt.logDetail為true或opt.funLog收到之細節為本層建立之純資料快照，字串長度、層數與項數有上限)；以Proxy包裝之條件(如Vue響應式物件)與Mongoose等文件須先轉為純物件(寫入列不在此限)。跨realm之純物件照常：於字串型主鍵表之複製位置(頂層、$and/$or元素、id之運算子物件)被複製為本realm物件，其餘位置原樣交後端，現行後端白名單要求本realm物件而reject。含整數length鍵之條件與寫入列本身依其自有鍵處置，不被當成陣列樣物件；欄位值內之巢狀物件之XSS清除由wsemi之clearXSS進行，不在此限(見規則帳本R-OBJ-01之已知限制)。mix之del各筆與單獨del之各筆不做上述各項檢查(交ORM逐筆處置)，惟批次容器與mix.del列之id另受下一點限制。
 * 寫入列(insert、save、mix之新增與修改)、del與批次容器(通過檢查之後，本層不再執行使用端程式：不呼叫getter、setter與Proxy陷阱，複製只取已驗證之資料)：列之主鍵(id)只認自有、可列舉之資料屬性(以屬性描述子讀取，不執行getter)，通過鍵檢查後不可列舉、繼承或經存取器者視為未提供(寫入列由本套件補主鍵，與直接呼叫ORM寫入不可列舉之id時一致)，自有可列舉之存取器id則先整批reject('unsupported accessor property: data[0]')；列本身為Proxy(含Vue響應式物件與已撤銷者)、函數(含callable Proxy與宣稱Symbol.toStringTag之函數)、原型鏈上有Symbol.toStringTag、或util.types可辨識之內建品牌物件(如原型被改為null之Map、Set；WeakRef、FinalizationRegistry、Intl.*、KeyObject、Blob、URL等宿主物件不辨識，結果與直接呼叫ORM一致)者整批reject，如'failed to insert data, unsupported irregular object or array: data[0]'，且不觸發Proxy陷阱；以Proxy包裝之列或陣列(如Vue響應式)須先轉為純物件；類別實例含自有欄位之物件、Object.create(proto)、跨realm與null原型之列照常(僅複製自有可列舉鍵)。insert、save、del之輸入陣列與mix之add、del、diff須為乾淨之真密陣列且各索引為自有資料屬性：Proxy(含已撤銷者)、原型鏈有標籤、有空洞、索引為存取器者整批reject，如'failed to insert data, unsupported sparse array: data[1]'(稀疏巨陣列如new Array(2**32-1)於首個空洞即被拒，不逐索引迴圈)，列內巢狀陣列有空洞者亦然；偽造Symbol.toStringTag為Array之類陣列物件不視為陣列。mix之輸入物件本身須為乾淨之一般物件，add、del、diff只取其自有資料屬性；mix之del列另須其id若存在為自有、可列舉之資料屬性(不得為存取器、繼承而來、不可列舉，列不得為Proxy、函數宣稱標籤或帶標籤)，否則整批reject 'failed to delete data, unsupported irregular object or array: data[0]'，使同鍵比對所見之id即ORM刪除所用之id。單獨del之各筆不做列檢查(交ORM逐筆處置)。稽核欄位(userId、timeCreate、userIdUpdate、timeUpdate)以defineProperty寫入，類別DTO原型上之setter不被執行。列內欄位值為共用子結構(DAG)者，其展開由wsemi之clearXSS進行，本套件之走訪為線性(見規則帳本R-OBJ-01規則7)。
 * mix之add與del、del與diff含同一主鍵(依上述轉型後)者，於任何步驟之前整批reject且不寫入任何一筆，訊息列其位置而不回顯主鍵，如'invalid input of mix, same id in add and del: add[0], del[1]'；因mix依add、del、diff之序執行，同鍵將使新增因已存在而略過後即被刪除。
 * insert(含mix之新增)為主鍵已存在即略過之冪等新增，回傳之id含被略過者；recover亦以insert還原，故資料表須先清空。
 * insert、save與mix之新增、修改，寫入前各欄位之字串皆經wsemi之clearXSS清除(白名單外之標籤轉義，白名單內之標籤刪除白名單外之屬性與危險網址，標籤外之文字只轉義會開始標籤之<，故'a < b'等數學式不改寫)；select與del不經清除。
 * 字串主鍵若會被清除改寫(含HTML標記，如<後緊接英文字母)，整批reject且不寫入任何一筆(mix於任何步驟之前檢查新增與修改)，訊息列其位置而不回顯主鍵，如'failed to save data, id contains HTML markup: data[1]'；否則改寫後之主鍵與呼叫端所持者不同，以原主鍵查詢與刪除皆找不到。
 *
 * 多人同時編輯之寫入契約(規格見opensrcOper之dspec；規則帳本R-BASELINE-01、R-LOCK-01、R-ONLYMOD-01、R-SNAP-01)：
 * (1)procOrm之第5參數opt(選用，既有四參數呼叫行為不變)，有兩個布林鍵：{ mustExist: true }只適用save與del，{ keepUserId: true }只適用insert(見下)；用於其餘mode、其餘鍵、非布林者於任何讀寫之前(含早於擴充函數check與前處理)reject，如'invalid opt of procOrm, mustExist supports only save and del'、'invalid opt of procOrm, keepUserId supports only insert'、'invalid opt of procOrm, keepUserId needs a boolean'。以下先述mustExist。save：寫入前以select(id $in)分批(每批至多1000個主鍵，避開各w-orm-*共用條件檢核之$in上限10000)檢查全部列(含補主鍵後)已存在，任一列不存在(含未帶主鍵者)即整批reject固定字串'rowNotFound'且零寫入，並轉傳autoInsert:false給ORM之save，使已刪除之列不復活；庫內之列只認有效主鍵(字串、有限數字、BigInt)，沒有id或id為null等之列不使任何主鍵視為存在；del：同樣先檢查，任一列不存在即整批零刪除並reject 'rowNotFound'，同批重複之主鍵整批reject 'invalid input of del, duplicate id: data[k]'(列其位置，零刪除)(未帶mustExist之del仍回ORM之逐筆結果，未命中為{n:0,nDeleted:0,ok:1}不視為錯誤)。檢查之後ORM仍回報逐筆未命中者(表鎖紀律被破壞)亦reject 'rowNotFound'，已寫入或刪除之筆無從回復。檢查與寫入非原子，呼叫端須已持有該表之表鎖(withTabLocks或guardWrite之write內)；檢查之select經ORM，ORM開啟useCache時可能非新鮮，故須同表只由同一ORM實例寫入且不開useCache，或於非快取之ORM實例執行。擴充函數(check、前後處理)之參數物件不含opt。w-orm-mdb之Jet比對不分大小寫且忽略尾端空白，而存在檢查以嚴格字串相等比對，於mdb可能把「ORM會命中」之列判為不存在而reject 'rowNotFound'(零寫入，為收嚴方向，非放寬)。keepUserId：insert預設把列上之userId(schema之keys含者)一律設為procOrm之第1參數(操作者)；當userId之語意為擁有者而非建立者(如sso之tokens.userId)，給{ keepUserId: true }則逐列保留自有、可列舉之資料屬性userId為非空字串者(單純空白字串亦屬之)，缺欄、空字串、null、非字串、繼承或不可列舉者仍以操作者補，保留之值仍經clearXSS；userIdUpdate、timeCreate、timeUpdate照現行(userIdUpdate恆為操作者)；表之keys不含userId者無效果；判定依據為前處理改寫後進入ORM之列；save現行即不覆寫列上之userId(只補userIdUpdate、timeUpdate)故不適用，mix之新增為內部步驟不開放；{ keepUserId: false }於各mode無效果。
 * (2)withTabLocks(tableNames, fn)：每個實例一個鎖管理器(wsemi之pmKeyMutex)，每表一鍵；tableNames為本實例資料表名之非空陣列(含不存在之表名者拋Error，避免拼錯而鎖到無人使用之鍵)，去重後依表名碼元序逐一取鎖(多表呼叫之取鎖順序固定，不死結)，取齊後執行fn(無參數)並回傳其結果，成敗皆釋放；fn之reject原樣轉出。等候上限為opt.lockWaitMs(預設600000毫秒，自呼叫起算，多表共用同一上限)：逾時者reject一個Error，message與key皆為'lockWaitTimeout'、code為'TIMEOUT'，其fn永不執行(沒有任何寫入，可重試)，已取得之其他表鎖隨之釋放。上限只及等候，fn、read、write之執行不設時限且無法中斷，其內之外部呼叫須由使用端自帶時限；持有者之鎖不會因他人等候逾時而被釋放(逾時不表示持有者已停止，釋放會使兩者同時寫入)，故持有者不落定期間，同表之後到者皆會得到'lockWaitTimeout'。等候中之計時器會使行程存活至上限到時。鎖內工作本來就較久者設較大之值，希望較快得到回覆者設較小之值。不可重入：fn內不得再對同表呼叫withTabLocks或guardWrite(同鍵排隊等待自己，至上限到時才失敗)，既有自行取鎖之函式不得再外包同鍵鎖；**巢狀取不同表亦有死結風險**：每次呼叫內雖依碼元序取鎖，跨層(fn內再呼叫)之次序不受控，一個呼叫先持b再等a、另一個先持a再等b即互等，至其中一方之上限到時才失敗(其外層已寫入者不回復)，此上限只使呼叫得以結束，不是支援巢狀；故須一次宣告全部要用之表(如['users','tokens'])，不得於fn內再取其他表之鎖(若必須巢狀，所有呼叫路徑須依同一全域遞增次序)；逐列實體之業務鎖與表鎖並用時，先取表鎖、後取實體鎖。同表之所有寫入者(後台存檔、逐列寫入、外部同步、系統直寫雙方欄位)須共用同一實例之withTabLocks，鎖只在同一行程之同一實例內有效(多行程部署不在支援範圍)。
 * (3)guardWrite({ tables, read, baseline, contract, write })：withTabLocks(tables)內依序read()(呼叫端之新鮮讀取，須resolve陣列，不得經ORM快取)、compareBaseline(rows, baseline, contract)、write(rows)，回傳write之結果。輸入須為純物件且只收上述五鍵，於取鎖與read之前檢查：其他鍵(如拼錯為baseLine、Symbol鍵、不可列舉之鍵)reject 'invalid input of guardWrite, unsupported key'，存取器reject 'invalid input of guardWrite, accessor property is not supported'；給了contract者須同時寫明baseline鍵(只認自有鍵)，否則reject 'invalid input of guardWrite, contract needs baseline (undefined to skip the comparison)'，使漏寫基準者不致略過比對而覆蓋他人之修改。baseline為undefined(寫明不帶基準之寫入)時跳過比對但仍取鎖與讀取，本套件無法分辨有意不帶與值算成undefined，基準必經之流程須於呼叫前自行確認其值不是undefined；null與其他非undefined之值皆比對，格式不合者reject 'baselineFormat'(不降級為不帶基準)。不符時reject一個Error：message與key皆為固定英文拒收鍵(baselineMismatch、rowNotFound、baselineFormat；等候表鎖逾時者為lockWaitTimeout)，基準不符者另附added、removed、changed(id陣列)與reordered(布林)供診斷，write不被呼叫。contract.table若有，須在tables內。write自身之reject(如procOrm之字串)原樣轉出，使用端以baseline.mjs之getRejectKey(err)取得拒收鍵(字串原樣、Error取其key、其餘為null)。同樣不可重入：write內勿再取鎖(同表重入、巢狀取他表之限制同withTabLocks)，須寫入時直接呼叫procOrm或woItems。write內寫入時，只可寫契約之pk與fields(客戶端欄位與雙方欄位)，伺服器專有欄位與系統欄位不得出現於寫入列(否則客戶端持舊列整列送出時會把系統已改之值回寫成舊值，規格V5)，可用baseline.mjs之pickWriteRow取白名單；整表存檔之刪除集合須為「基準內且在scope內之id − 送出之id」，不得用「庫內全部 − 送出」(會刪掉他人於載入後新增者，規格V8)。
 * (4)純函數子模組src/baseline.mjs(零import，可由瀏覽器端以w-serv-orm/src/baseline.mjs深層匯入)：digestRow、buildBaseline、compareBaseline、checkContract、isBaselineValid、cyrb53、pickWriteRow、getRejectKey，規則見該檔與README；不提供雜湊快取。
 * (5)輸入之取得時點：procOrm之opt、withTabLocks之tableNames，與guardWrite之tables、baseline、contract，於呼叫當下取得快照；procOrm之寫入列、mix各段之列與帶mustExist之del之列，於檢查函數與前處理完成之後、任何ORM操作之前取得快照(del之列讀不到主鍵者，與函數、原始值，原樣交ORM逐筆處置)。取得之後呼叫端改動所傳之物件者，不影響該次之檢查、寫入與刪除。
 *
 * 深層匯入：下游得深層匯入之檔(公開子模組，本檔為其主入口)之清單與穩定性承諾見README〈公開子模組〉(單一來源)，未列者為內部檔，不保證穩定；測試要在不碰資料庫下取得真實procOrm，可傳替身WOrm(建構函數，收{ url, db, cl }與opt.ormOpt之各鍵，回該表之實例)給本函數。
 *
 * 擴充函數(addFunCheck、addFunPreProcessing、addFunPostProcessing)屬於各實例，重建實例後須重新註冊；註冊時須傳入函數，否則立即拋錯(addFunCheck另令該實例之procOrm一律reject)；註冊函數返回時即生效，之後開始之procOrm呼叫皆套用，已在執行中之呼叫不套用(各階段之函數於呼叫開始時一次取定，於檢查函數、前處理內或等候ORM期間註冊者亦同)。已移除之opt.onTrace(原用於通知生效)仍以第2參數傳入者拋Error 'invalid opt.onTrace of addFunCheck: must be removed, functions take effect immediately'(函數名依實際，addFunCheck同樣令該實例之procOrm一律reject)，讀取onTrace即拋錯者視同仍給，第2參數之其他值不使用。
 * 檢查函數(addFunCheck)之契約：收{woName,userId,mode,input}，早於前處理執行，依註冊次序逐一呼叫，等候後恰為true才放行；其他任何值(undefined、null、false、1、'true'、{ state: 'error' }等)一律reject固定字串'permission denied'，自身拋錯或reject者轉出其值。每個檢查各有時限opt.checkTimeoutMs(預設10000毫秒)，逾時未落定者亦reject 'permission denied'，其後之結果捨棄。任一檢查不通過即停止，其後之檢查、前處理、ORM操作與後處理皆不執行。時限無法中斷同步執行中之函數；逾時後檢查函數仍在執行，其自身之副作用不受本套件控制，其內之外部呼叫須由使用端自帶時限。沒有註冊檢查函數者直接執行。前處理、後處理與ORM操作不設時限。
 * 前處理與後處理之契約：前處理逐一呼叫，各收新建之參數物件{woName,userId,mode,input}，input為前一個回傳之input，回傳須為含input之物件(input只讀取一次)否則reject；後處理逐一呼叫，各收新建之參數物件且其output為前一個之回傳值，最後之回傳值即為procOrm之回傳值。
 * 後處理只在check、前處理與ORM操作皆成功後執行，逐筆失敗(含del)或mix部分寫入後reject者皆不執行；後處理自身亦可reject，此時資料已寫入。後處理之input為前處理後之數據(無前處理者即呼叫端傳入之數據)，不含本套件之補值與主鍵轉型，主鍵見output。
 * 如需觀察ORM實際寫入，可另監聽woItems內各ORM之change與error事件；惟事件由ORM發出，不含userId，mix會依步驟分次發出，經woItems直接寫入者亦會發出，insert之結果為聚合計數而非逐筆。
 * 錯誤型別：procOrm由本套件產生之reject一律為英文訊息字串(供前端顯示或對應多語系；ORM之錯誤原文只在診斷輸出之細節而不轉出；檢查與轉型階段之非預期例外，如使用端物件之Proxy陷阱拋錯、遞迴爆堆疊，統一為'failed to process input')，擴充函數自身之reject或拋錯則轉出其值(含本實例連線憑證者為遮罩後之副本，見下述對外錯誤值)；建構(設定或ORM無效)、擴充函數註冊、withTabLocks、guardWrite、backup與recover由本套件產生之錯誤一律為Error，ORM之錯誤則轉出其值(同擴充函數)，惟recover寫入中途之ORM錯誤置於所拋Error之cause。
 *
 * 對外錯誤值(規則帳本R-DIAG-01，跨套件規格〈診斷輸出與遮罩〉D3)：外來值(ORM之錯誤含建構與close、擴充函數、recover之模型產生器、genTestData之funTest等使用端回呼拋出或reject之值)於本套件之catch站點經wsemi之diag.err，
 * 含本實例連線憑證(url之整串、密碼、帳:密、查詢參數之秘密值等)、網址帳密或憑證鍵值對者轉出同類別之副本(instanceof與自有屬性保留，憑證為***，原物件不改動)，無須處理者轉出原物件(身分不變)；只遮憑證，單獨帳號、儲存路徑與主鍵等識別值不遮。
 * 本套件以固定詞彙組成之reject與throw(procOrm之固定字串、逐筆失敗之位置訊息、rowNotFound、permission denied、守門函數之訊息等)一律原樣，不經遮罩；讀寫備份檔失敗者為固定文字並帶系統錯誤碼code；recover與genTestData之失敗訊息只對其中之主鍵、ORM回傳原文與ORM之錯誤訊息逐值遮罩憑證後再組成文字，無法序列化之原文改為只含型別之固定字樣(如'<cannot be serialized: object>')。withTabLocks之fn與guardWrite之read、write之reject原樣轉出(多為procOrm之固定詞彙，供getRejectKey判讀)。
 *
 * 診斷輸出(規則帳本R-DIAG-01)：寫入失敗、輸入被拒等情形本套件會輸出一行診斷，行程標準輸出常被pm2或容器log收集而主鍵可能是使用者識別，故預設不輸出主鍵、資料值與ORM錯誤原文，只輸出標籤(含表名與操作，如'users.save fail')與不含個資之摘要：逐筆失敗為{ n: 失敗筆數, ks: [前10筆之位置] }，ORM回聚合物件而ok為0者為{ ok: 0 }，回傳其他無法確認成功之值者為{ type: 型別名稱 }，ORM或後端reject或拋錯為wsemi之getDiagBriefErr之{ errType, errCode? }(errType只列內建錯誤類別名，其餘為'Error'，字串reject為'string'；errCode只收wsemi明列之代碼集合，本套件宣告sqlstate、sqlite、mysql、mssql、mongo、mongoServer、lmdb、level並讀巢狀之original、parent、cause)，被拒之條件為{ reason: 固定拒收句 }，呼叫端傳入之無效參數(ds、WOrm、url、db、woItems、fp、實例之recover之genModels與needCreateStorage，與procOrm之woName、mode)為{ type: 型別名稱 }，檢查函數未放行為{ reason: 'result is not true', type: 回傳值之型別名稱 }、逾時為{ reason: 'timeout' }，等候表鎖逾時為{ tables: 本次要取之表名 }，進度為{ table: 表名 }。
 * 出口、遮罩、細節拷貝與錯誤摘要一律由wsemi之getDiag系列處理(wsemi規則帳本R-DIAG-01；選項與細節之完整規則以wsemi各函數之JSDoc為準)，本套件只宣告秘密來源(本實例之url：連線字串之帳密，或檔案位置之儲存路徑)、代碼集合與safe之鍵(src/getDiagBrief.mjs)；src內沒有直接之console呼叫，全部站點寫console.log。procOrm之resolve與reject內容與時機不因診斷選項改變。
 * opt.logDetail(布林，預設false)為true時console輸出console.log(標籤, 細節)，細節含主鍵與錯誤原文、連線憑證已遮罩(供除錯)；opt.funLog(label, safe, detail)為使用端提供之紀錄函式，給予時診斷輸出只交給它而不寫console，label為標籤、safe為上述摘要(無則undefined)、detail為細節(無則不傳)，細節一律為wsemi之maskDiagCopy之遮罩拷貝(不交出原參照、不沿用使用端原型、有界)，使用端原地改動不影響結果；funLog帶noDetail===true者(wsemi之genDiagFunLog所產生者)只收(label, safe)；funLog同步拋錯或回傳rejected promise皆被吞下而不影響procOrm；funLog優先於logDetail。選項只於建構時讀取一次，型別錯誤者(logDetail非布林、funLog非函數、checkTimeoutMs與lockWaitMs非1至2147483647之整數)取預設值而不拋錯，opt.debug為true時各提示一次(不含其值；有funLog者以(整句提示文字, { fn, reason, key })呼叫它，此為選項提示，不是上述之(label, safe, detail)，否則寫console.warn；同一行程內同一選項只提示一次)；opt.ormOpt為例外，給了而不是一般物件者於建立任何ORM之前拋錯；opt不是一般物件者視為未給。各實例各自持有設定。實例上之backup與recover(參數不變，各實例之函數身分不同)之診斷輸出依本實例之設定，失敗者恰輸出一則(已有專屬標籤者如'users.insert fail'、'fp'不另輸出，其餘為'backup catch'、'recover catch')，getDb之backup與recover、genTestData、getSettings則依其各自opt之同名選項(型別錯誤者忽略並用預設，同其bLog)。建議會把標準輸出交給pm2或容器收集之服務(如w-web-*)以opt.funLog接管。
 *
 * 授權：procOrm不做授權，不檢查使用者，亦不依使用者過濾數據；userId只供寫入稽核欄位(userId、userIdUpdate)與交給擴充函數。procOrm開放給前端時(如讓前端經資料通道直接操作資料表)，須由開放處負責授權；addFunCheck可掛額外檢查，惟伺服端程式之呼叫亦會經過。
 * 已移除之設定：useCheckUser、getUserById、useExcludeWhenNotAdmin，未給、null或false者照常建構，給予其他值即於建構時拋錯。
 * 身分驗證責任(跨套件原則，見自有套件庫主控之 dspec「使用者身分驗證原則」)：自1.1.10起本套件不驗證token與使用者，傳入之userId一律視為使用方已完整驗證之身分；使用方(例如w-web-*之verifyConn與getUserIdByToken)須確認token有效、本系統使用者存在且啟用、通過部署方授權，並於函數層級檢查角色或成員。
 *
 * @class
 * @param {Object} ds 輸入資料表設定物件
 * @param {Object} WOrm 輸入資料庫ORM物件
 * @param {String} url 輸入資料庫連線位址字串
 * @param {String} db 輸入資料庫名稱字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}；須為一般物件，其他(類別實例、以原型繼承之選項、陣列等)整個視為未給；已移除之設定見上述
 * @param {Boolean} [opt.logDetail=false] 輸入診斷輸出是否輸出含主鍵與錯誤原文之細節(連線憑證已遮罩)，預設false(只輸出不含個資之摘要)，見上述診斷輸出
 * @param {Function} [opt.funLog] 輸入使用端提供之紀錄函式(label, safe, detail)，預設無；給予時診斷輸出只交給它而不寫console，見上述診斷輸出
 * @param {Integer} [opt.checkTimeoutMs=10000] 輸入每個檢查函數(addFunCheck)之時限毫秒整數，可為1至2147483647，逾時視為拒絕，預設10000
 * @param {Integer} [opt.lockWaitMs=600000] 輸入withTabLocks與guardWrite等候表鎖之上限毫秒整數，可為1至2147483647，逾時reject 'lockWaitTimeout'，預設600000
 * @param {Object} [opt.ormOpt={}] 輸入交給各資料表之ORM建構之其他選項物件(如後端之opt.connectTimeoutMs、opt.queryTimeoutMs，可用之鍵依所用w-orm-*)，須為一般物件，給了(非undefined、null)而不是者於建立任何ORM之前拋Error 'invalid opt.ormOpt: must be a plain object'；於建構時取一次淺層快照，各資料表各收一個新物件；其內之url、db、cl不採用，一律為本函數之引數與資料表名；連線帳密須寫於url，只有url登錄為須遮罩之秘密；預設{}
 * @param {Boolean} [opt.debug=false] 輸入選項無效而取預設時是否提示布林值，預設false；有opt.funLog者以(整句提示文字, { fn, reason, key })呼叫它，否則寫console.warn，同一行程內同一選項只提示一次
 * @returns {Object} 回傳伺服器ORM支援物件，含woItems(各資料表ORM實例)、procOrm(資料操作函數，輸入為userId、woName、mode、input，及選用之opt)、withTabLocks(tableNames, fn)與guardWrite({ tables, read, baseline, contract, write })(見上述多人同時編輯之寫入契約)、addFunCheck、addFunPreProcessing、addFunPostProcessing、closeAll(逐一關閉各資料表ORM之連線，單一資料表失敗仍繼續關閉其餘，全部嘗試後reject第一個錯誤)，以及backup(woItems)與recover(fp, woItems, genModels, needCreateStorage)；後兩者不綁定本實例，須自行傳入woItems(須為非空物件，否則reject)，其參數順序與getDb之recover(woItems, fp, opt)不同；recover之genModels(產生模型之函數，可為非同步)、needCreateStorage(是否建表之布林值，預設false)給了(非undefined、null)而型別不對者，於讀檔與任何寫入之前reject；recover於寫入前驗證備份內容(須為非空陣列，且各筆之name為woItems內之資料表、data為陣列)並等候genModels完成，失敗時reject且不寫入，逐表寫入時中途失敗則先前之表已寫入
 * @example
 *
 * // import WOrm from 'w-orm-mongodb/src/WOrmMongodb.mjs' //自行選擇引用ORM
 * import WOrm from 'w-orm-lowdb/src/WOrmLowdb.mjs' //自行選擇引用ORM
 * import ds from './schema/index.mjs' //先行建置schema
 * import WServOrm from './src/WServOrm.mjs'
 *
 * // //st
 * // let st = {
 * //     dbUsername: 'username',
 * //     dbPassword: 'password',
 * //     dbName: 'wservorm',
 * //     dbIP: 'localhost',
 * //     dbPort: 27017,
 * // }
 *
 * //url, db
 * // let url = `mongodb://${st.dbUsername}:${st.dbPassword}@${st.dbIP}:${st.dbPort}`
 * // let db = st.dbName
 * let url = './db.json'
 * let db = 'worm'
 *
 * //WServOrm
 * let r = WServOrm(ds, WOrm, url, db)
 * console.log(r) //回傳server用orm相關函數
 * // => {
 * //   backup: [AsyncFunction: backup],
 * //   recover: [AsyncFunction: recover],
 * //   woItems: {
 * //     tests: EventEmitter {
 * //       _events: [Object: null prototype] {},
 * //       _eventsCount: 0,
 * //       _maxListeners: undefined,
 * //       select: [AsyncFunction: select],
 * //       insert: [AsyncFunction: insert],
 * //       save: [AsyncFunction: save],
 * //       del: [AsyncFunction: del],
 * //       delAll: [AsyncFunction: delAll],
 * //       selectGfs: [AsyncFunction: selectGfs],
 * //       insertGfs: [AsyncFunction: insertGfs],
 * //       delGfs: [AsyncFunction: delGfs],
 * //       delAllGfs: [AsyncFunction: delAllGfs],
 * //       [Symbol(kCapture)]: false
 * //     }
 * //   },
 * //   closeAll: [AsyncFunction: closeAll],
 * //   withTabLocks: [AsyncFunction: withTabLocks],
 * //   guardWrite: [AsyncFunction: guardWrite],
 * //   addFunCheck: [Function: addFunCheck],
 * //   addFunPreProcessing: [Function: addFunPreProcessing],
 * //   addFunPostProcessing: [Function: addFunPostProcessing],
 * //   procOrm: [AsyncFunction: procOrm]
 * // }
 *
 * // export default r
 *
 */
function WServOrm(ds, WOrm, url, db, opt = {}) {

    //checkOptRemoved, 須於建立各資料表ORM之前, 否則拋錯時已開啟之ORM(如lmdb之檔案)無從關閉
    checkOptRemoved(opt)

    //rd, 選項讀取器: 每鍵只讀一次, 無效者取預設(opt.debug為true時提示)
    let rd = getOptReader('w-serv-orm WServOrm', opt)

    //optProc, 交給getProc之選項: 由rd之快照組成之新物件, 不含已移除之三鍵(上方已檢查), 使opt之各鍵只讀一次, 且建立ORM之後不再讀取opt而不會因其值改變而拋錯(R-SNAP-01)
    let optProc = {}
    for (let k of ['checkTimeoutMs', 'debug', 'funLog']) {
        if (rd.status(k) === 'unreadable') {
            //讀取拋錯者亦以讀取即拋錯之屬性交出(不再讀取opt), 使getProc取預設, 且提示之原因同為讀取拋錯而不是值無效
            Object.defineProperty(optProc, k, {
                get: () => {
                    throw new Error('unreadable option')
                },
                enumerable: true,
            })
            continue
        }
        optProc[k] = rd.read(k)
    }

    //lockWaitMs, 等候表鎖之上限毫秒
    let lockWaitMs = rd.int('lockWaitMs', 600000, { use: 'timer', min: 1 }, 'an integer from 1 to 2147483647')

    //ormOpt, 須於建立各資料表ORM之前讀取, 理由同checkOptRemoved
    let ormOpt = getOrmOpt(rd)

    //diag, 本實例之診斷出口(R-DIAG-01, opt.logDetail與opt.funLog之快照); 秘密為連線位址(連線字串之帳密, 或檔案位置之儲存路徑), 各路徑(建構、procOrm、backup、recover、closeAll)共用
    let diag = genDiagByReader(rd, getDiagSecrets({ conns: [url] }))

    //getWoItems, 任一資料表之ORM建構拋錯者, 先前已建立者由其於背景關閉(R-CLOSE-01)
    let woItems = getWoItems(ds, WOrm, url, db, diag, ormOpt)
    // console.log('woItems', woItems)

    //getMapOrm, 交本實例之diag
    let mapOrm = getMapOrm(ds, woItems, undefined, diag)
    // console.log('mapOrm', mapOrm)

    //getProc, 交本實例之diag(擴充函數之reject經diag.err)
    let proc = getProc(mapOrm, optProc, diag)
    // console.log('proc', proc)

    //closeAll, 逐一關閉woItems內各資料表ORM實例之連線(env), 釋放檔案鎖, 供測試隔離或優雅關機使用
    //單一資料表關閉失敗不中止其餘(否則其餘之檔案鎖留存), 全部嘗試後reject第一個錯誤; ORM之close拋出或reject之值為外來值, 經diag.err移除本實例之連線憑證後轉出(R-DIAG-01)
    let closeAll = async () => {
        let errs = await closeWoItems(woItems, diag)
        if (errs.length > 0) {
            throw diag.err(errs[0])
        }
    }

    //kmx, 每實例一個鎖管理器(每表一鍵), 同表之寫入者須共用(R-LOCK-01)
    let kmx = pmKeyMutex()

    //withTabLocks, 依表名碼元序逐一取鎖後執行fn; 不可重入(說明見上方JSDoc)
    //各表之等候共用同一總期限lockWaitMs(自呼叫起算), 逾時者fn永不執行, 已取得之其他表鎖隨之釋放; 不釋放持有者之鎖(等候逾時不表示持有者已停止, 釋放會使兩者同時寫入)
    let withTabLocks = async (tableNames, fn) => {
        let ts = getTabsLock(woItems, tableNames, fn)
        let t0 = performance.now()
        let started = false //fn是否已開始, 用以分辨等候逾時與fn自己reject之值
        let run = async () => {
            started = true
            return fn()
        }
        for (let k = ts.length - 1; k >= 0; k--) {
            let inner = run
            let key = ts[k]
            run = () => kmx(key, inner, { waitMs: Math.max(0, Math.ceil(lockWaitMs - (performance.now() - t0))) })
        }
        try {
            return await run()
        }
        catch (err) {
            if (started) {
                throw err
            }
            diag('lock wait timeout', { tables: ts })
            throw mkErrLockWait()
        }
    }

    //guardWrite, 取鎖 -> 新鮮讀取 -> 比對 -> 寫入, 同一表鎖內(說明見上方JSDoc)
    let guardWrite = async (p) => {
        let { tables, read, baseline, contract, write } = getInputGuard(p)

        //快照, 於取鎖與read之前: 呼叫端於等候期間原地改動不影響本次比對與取鎖(R-SNAP-01)
        tables = snapArr(tables)
        baseline = snapBaseline(baseline)

        if (!isfun(read)) {
            throw new Error('invalid read of guardWrite, need a function')
        }
        if (!isfun(write)) {
            throw new Error('invalid write of guardWrite, need a function')
        }

        //contract, 帶基準時必須有; 未帶基準而給了契約者仍驗證(及早發現使用端之錯誤)
        let useBaseline = baseline !== undefined
        if (useBaseline || contract !== undefined) {
            contract = readContract(contract) //檢查與比對用同一份(R-SNAP-01)
            if (isstr(contract.table) && !(Array.isArray(tables) && tables.indexOf(contract.table) >= 0)) {
                throw new Error('invalid tables of guardWrite, need to contain contract.table')
            }
        }

        return withTabLocks(tables, async () => {
            let rows = await read()
            if (!Array.isArray(rows)) {
                throw new Error('invalid rows of guardWrite, read needs to resolve an array')
            }
            if (useBaseline) {
                let c = compareBaseline(rows, baseline, contract)
                if (!c.ok) {
                    throw mkErrBaseline(c)
                }
            }
            return await write(rows)
        })
    }

    //backup, recover, 參數不變(不綁定本實例, 須自行傳入woItems), 僅令其診斷輸出(進度、無效參數、逐表insert失敗之ORM回傳)與對外錯誤值之遮罩依本實例之diag(R-DIAG-01)
    //以async箭頭函數包裝並保留預設參數位置, 使AsyncFunction與length(backup 1、recover 3)同原函數; 各實例之函數身分不再相同; 低階函數於建構時固定(同舊版展開時即保存)
    let brBackup = getDbBackupAndRecover.backup
    let brRecover = getDbBackupAndRecover.recover
    //失敗而低階函數尚未輸出診斷者(ORM拋錯、備份內容無效等)於此輸出一則, 標籤同getDb, 錯誤原樣轉出; 不於低階函數內輸出, 否則getDb會輸出兩則
    let runLog = async (label, fn) => {
        let logged = new Set() //本次呼叫中低階函數已輸出過診斷之錯誤
        try {
            return await fn(logged)
        }
        catch (err) {
            if (!logged.has(err)) {
                diag(label, diag.brief(err), () => err)
            }
            throw err
        }
    }
    let backup = async (woItemsIn) => runLog('backup catch', (logged) => brBackup(woItemsIn, diag, logged))
    let recover = async (fp, woItemsIn, genModels, needCreateStorage = false) => runLog('recover catch', (logged) => brRecover(fp, woItemsIn, genModels, needCreateStorage, diag, logged))

    return {
        backup,
        recover,
        woItems,
        // mapOrm,
        closeAll,
        withTabLocks,
        guardWrite,
        ...proc,
    }
}


export default WServOrm
