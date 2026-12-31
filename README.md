# w-serv-orm
An operator for orm in server.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-serv-orm.svg?style=flat)](https://npmjs.org/package/w-serv-orm) 
[![license](https://img.shields.io/npm/l/w-serv-orm.svg?style=flat)](https://npmjs.org/package/w-serv-orm) 
[![npm download](https://img.shields.io/npm/dt/w-serv-orm.svg)](https://npmjs.org/package/w-serv-orm) 
[![npm download](https://img.shields.io/npm/dm/w-serv-orm.svg)](https://npmjs.org/package/w-serv-orm) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-serv-orm.svg)](https://www.jsdelivr.com/package/npm/w-serv-orm)

## 定位
伺服端之ORM操作封裝,含稽核欄位、輸入檢查與多人編輯寫入控制

## 何時用 / 不適用
- 適用:
  - 伺服端依資料表定義(`ds`)建立各表之ORM實例,查詢與寫入統一經 `procOrm(userId, woName, mode, input, opt)`
  - 寫入時要自動補字串型主鍵 `id` 與稽核欄位(`ds` 之 `keys` 有列者)、檢查輸入列並清除字串欄位之XSS內容
  - 多位使用者可同時編輯同一資料表,開著舊畫面者存檔時須整次拒收(寫入契約、`withTabLocks`、`guardWrite`)
  - 資料表之備份與還原(`backup`、`recover`;還原以 `insert` 寫入,須先清空資料表)
- 不適用:
  - 資料庫之實際存取:由 `w-orm-lowdb`、`w-orm-mongodb`、`w-orm-reladb` 等 `w-orm-*` 提供,建構時傳入
  - 授權:`procOrm` 不做授權,開放給前端時由開放處把關
  - 提供前端呼叫之資料通道:用 `w-serv-webdata` 或 `w-serv-hapi`
  - 多行程或多實例部署之寫入互斥:鎖只在同一實例內有效(見〈部署前提〉)

## API 一覽
<!-- wpt:api:start files=WServOrm.mjs,baseline.mjs,checkOptRemoved.mjs,getDb.mjs,genTestData.mjs,safeKeys.mjs -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WServOrm | ds, WOrm, url, db, [opt], [opt.logDetail], [opt.funLog], [opt.checkTimeoutMs], [opt.lockWaitMs], [opt.ormOpt], [opt.debug] | 產生伺服器ORM的支援物件 |
| cyrb53 | str, [seed] | cyrb53: 53位元非密碼學雜湊(純JS), 用途為一致性比對, 非安全邊界; 以UTF-16碼元逐一計算, 各引擎結果相同 |
| checkContract | contract | 驗證寫入契約(不合者拋Error，不靜默) |
| digestRow | row, contract | 計算單列摘要(版本h1) |
| buildBaseline | rows, contract | 建立基準: 有序之 [[id, digest], ...] |
| isBaselineValid | baseline | 判斷基準格式是否合法(含版本) |
| compareBaseline | rowsNow, baseline, contract | 以基準比對目前之列(伺服端於表鎖內以新鮮讀取之列呼叫) |
| pickWriteRow | row, contract | 取得寫入列(存檔採用客戶端值之欄位白名單): 只含 contract.pk 與 contract.fields 內且列上自有、值非undefined之欄位 |
| getRejectKey | err | 取得拒收鍵: 同時處理 procOrm 之字串 reject(如 'rowNotFound')與 guardWrite 之 Error reject(帶 key) |
| checkOptRemoved | [opt] | 檢查opt是否帶有本套件已移除之設定(公開子模組，見README〈公開子模組〉) |
| getDb.backup | woItems, [opt], [opt.bLog], [opt.logDetail], [opt.funLog], [opt.debug] | 備份各資料表至檔案(公開子模組，見README〈公開子模組〉) |
| getDb.recover | woItems, fp, [opt], [opt.bRela], [opt.ds], [opt.genModelsByTabs], [opt.fdModels], [opt.bLog], [opt.logDetail], [opt.funLog], [opt.debug] | 由備份檔以insert還原各資料表(公開子模組，見README〈公開子模組〉) |
| genTestData | ds, woItems, [opt], [opt.mode], [opt.hookFunTestData], [opt.bLog], [opt.logDetail], [opt.funLog], [opt.debug] | 離線產製測試資料(公開子模組，見README〈公開子模組〉) |

<!-- wpt:api:end -->

## 公開子模組(Public submodules)
下游(w-web-sso、w-web-api、w-web-task、w-web-perm 等)對本套件之深層匯入(`w-serv-orm/src/<檔>.mjs`)**只限下表〈公開(可深層匯入)〉所列之檔**；`src/` 下其餘 `.mjs` 皆為**內部檔**(見〈內部檔〉表)，不保證穩定(簽名、匯出與行為可於任何版本改動，且不列入 Breaking changes)，下游不得匯入。

本節之兩張表為「公開子模組清單」之**單一來源**：測試 `test/unit-publicmods.test.mjs` 把表與 `src/*.mjs` 實際檔案逐一比對(每個檔恰屬一表、匯入路徑與匯出名稱須與實際一致、每個公開子模組須有契約案)，新增、移除或改名任一 `src/*.mjs` 須同步更新本節，否則該測試判紅。

**穩定性承諾**(適用於公開表之各檔)：匯出名稱、參數、回傳值與錯誤語意不變；須改動時先列入〈Breaking changes〉再改。僅表中「穩定性承諾」欄所載之範圍受保證(例如錯誤訊息只保證起首之固定句，其後之提示句不在內)。

### 公開(可深層匯入)

| 檔 | 匯入路徑 | 匯出 | 用途 | 穩定性承諾 |
|---|---|---|---|---|
| `src/WServOrm.mjs` | `w-serv-orm/src/WServOrm.mjs` | `default` | 主入口：`WServOrm(ds, WOrm, url, db, opt)` 建立伺服器端 ORM 支援物件(`procOrm`、`withTabLocks`、`guardWrite`、擴充函數等) | 建構參數與回傳物件之成員(`woItems`、`procOrm`、`withTabLocks`、`guardWrite`、`addFunCheck`、`addFunPreProcessing`、`addFunPostProcessing`、`closeAll`、`backup`、`recover`)穩定，`opt` 之鍵依 JSDoc；`WOrm` 可傳替身(建構函數，收 `{ url, db, cl }` 與 `opt.ormOpt` 之各鍵，回該表之實例)而不碰資料庫(測試用，見下〈測試組真實 procOrm〉) |
| `src/baseline.mjs` | `w-serv-orm/src/baseline.mjs` | `digestRow`、`buildBaseline`、`compareBaseline`、`checkContract`、`isBaselineValid`、`pickWriteRow`、`getRejectKey`、`cyrb53`、`BASELINE_VERSION`、`BASELINE_REJECT` | 純函數(零 import、前後端同構)：多人同時編輯之基準(摘要、比對)與寫入契約檢核，可由瀏覽器端深層匯入；詳見〈Concurrent editing〉 | 摘要演算法版本 `h1` 凍結(同一列同一契約算出同一摘要)；零 import 且語法限 ES2017 以內；匯出名稱與簽名穩定 |
| `src/safeKeys.mjs` | `w-serv-orm/src/safeKeys.mjs` | `SAFE_KEYS` | 本套件 funLog 所產生之 `safe` 頂層鍵名單，下游 `genDiagFunLog(write, { safeKeys: SAFE_KEYS })` 之單一來源(見〈公開 `SAFE_KEYS`〉) | 凍結之字串陣列、零 import；名單新增鍵不視為破壞，刪除或改名列入 Breaking changes |
| `src/checkOptRemoved.mjs` | `w-serv-orm/src/checkOptRemoved.mjs` | `default` | 包裝層(如 w-web-*)於建構自身之前，預先檢查 `opt` 是否帶有本套件已移除之設定(`useCheckUser`、`getUserById`、`useExcludeWhenNotAdmin`)；判準與訊息之單一擁有者為本套件(`WServOrm` 建構亦呼叫同一函數) | 同步；上述三鍵之值為 `undefined`、`null`、`false` 者通過(回傳 `undefined`)，其他值拋 `Error`，訊息起首為 `opt.<鍵> has been removed, `(其後之提示句不在承諾內)；多鍵違規時依 `useCheckUser`、`getUserById`、`useExcludeWhenNotAdmin` 之序報第一個；`opt` 須為一般物件且只看其自有屬性，每鍵只讀一次，其他情形(未給、陣列、函數、類別實例、繼承而來之鍵)視為未給而通過，與 `WServOrm` 對 `opt` 之認定相同；只看這三鍵、不改動 `opt`；受檢鍵之增減列入 Breaking changes |
| `src/getDb.mjs` | `w-serv-orm/src/getDb.mjs` | `default` | 離線維運工具(如各 w-web-* 根目錄之 `g_backupDb.mjs`)：`getDb.backup(woItems, opt)` 備份各資料表至檔案，`getDb.recover(woItems, fp, opt)` 由備份檔以 `insert` 還原(參數順序與 `WServOrm` 實例上之 `recover(fp, woItems, ...)` 不同) | `backup` 寫出 `backup-時間-亂碼.json`(時間為本機時區之 17 位數字 `YYYYMMDDHHmmssSSS`，亂碼為 8 字元英數字，同一時刻之多次備份各留一檔)，落於**模組載入時**之工作目錄(載入後改變 cwd 不影響)，成功 resolve `undefined`，失敗 reject(外來錯誤之連線憑證已遮罩，見〈對外錯誤值〉)；任一表之 `select` 不是 resolve 陣列者 reject 且不寫檔；寫檔為原子寫入，失敗之錯誤為固定文字 `failed to write backup file` 並帶系統錯誤碼 `code`；`recover` 之 `opt` 給了(不是 `undefined`、`null`)而不是一般物件者，於讀檔與寫入之前 reject `invalid opt: must be a plain object`；`opt.bRela` 給了而不是布林者，同樣於讀檔與寫入之前 reject `invalid opt.bRela: must be a boolean`；`recover` 於備份檔不存在、讀取失敗(`failed to read backup file` 並帶 `code`)或內容無效(須為非空陣列，各筆之 `name` 為 `woItems` 內之資料表、`data` 為陣列)時，於任何寫入之前 reject；寫入中途失敗者(`insert`、`createStorage`)以 `Error` reject，訊息起首為 `failed to recover data into table[表名]: ` 或 `failed to create storage for table[表名]: ` 並列出先前已寫入之表，見〈Rows〉；`opt.genModelsByTabs` 可為非同步，完成後才寫入；`opt.fdModels` 給了而無效者 reject；`opt.ds`、`opt.bLog`、`opt.logDetail`、`opt.funLog`、`opt.debug` 見 JSDoc 與〈Diagnostic output〉 |
| `src/genTestData.mjs` | `w-serv-orm/src/genTestData.mjs` | `default` | 離線產製測試資料(如各 w-web-* 根目錄之 `g_initialTestData.mjs`)：`genTestData(ds, woItems, opt)` 預設逐表呼叫 `ds[表].funTestAndSave(woItems)`；`opt.mode` 為 `'funTest'` 時改呼叫 `ds[表].funTest(woItems)` 取資料列(可經 `opt.hookFunTestData(rows)` 轉換，可為非同步)，再交 `woItems[表].save(rows)` | 逐表依 `ds` 之鍵序，任一表失敗即停止；`funTest` 模式之 `save` 須回傳與輸入等長之陣列且每一筆 `ok` 為 1，否則拋 `Error`，訊息起首為 `failed to write test data into table[表名]: `；`save` 拋錯或 reject 者亦為此起首之 `Error`，原錯誤(連線憑證已遮罩)在 `cause`；`mode` 非兩種值者同預設；`opt.bLog`、`opt.logDetail`、`opt.funLog`、`opt.debug` 見〈Diagnostic output〉 |

### 內部檔(不公開，不得深層匯入)

| 檔 | 不公開之理由 |
|---|---|
| `src/getMapOrm.mjs` | `procOrm` 之核心實作，簽名含內部參數(`diag`)且近期多次改動(2026-10-29 診斷輸出遷移曾使直接呼叫者之行為改變)；下游僅測試為組真實 `procOrm` 而匯入，改用 `WServOrm(ds, 替身WOrm, url, db)` 之 `procOrm` 即可(結果等價，見〈測試組真實 procOrm〉) |
| `src/getProc.mjs` | 擴充函數與 `procOrm` 之組裝，理由同 `getMapOrm.mjs`；下游以其建構期拋錯探測已移除之設定者，改用 `checkOptRemoved` 或 `WServOrm` 建構 |
| `src/getWoItems.mjs` | `WServOrm` 建立與關閉各資料表 ORM 實例之內部步驟，下游無匯入 |
| `src/getSettings.mjs` | 讀取設定檔之內部工具(診斷輸出行為見〈Diagnostic output〉)，下游無匯入 |
| `src/getDbBackupAndRecover.mjs` | 低階備份還原，為 `WServOrm` 實例上之 `backup`、`recover` 與 `getDb` 之內部實作，下游經此二者使用 |
| `src/getDiagBrief.mjs` | 診斷輸出之本套件設定、摘要函數與失敗訊息之逐值遮罩(`genDiag*`、`getBrief*`、`getShow*`)，下游改用 wsemi 公開 API 與 `SAFE_KEYS` |
| `src/isOrmFail.mjs` | 判定 ORM 寫入回傳是否失敗之內部共用謂詞，及取得應有結果之各筆(`getRowsExpect`)(見〈Rows〉) |

### 測試組真實 procOrm
下游測試要在不碰資料庫下取得真實 `procOrm`(含 `withTabLocks`、`guardWrite`)，傳替身 `WOrm` 給 `WServOrm` 即可，不必匯入 `getMapOrm.mjs`、`getProc.mjs`；探測「已移除之設定」用 `checkOptRemoved`(或觀察 `WServOrm` 建構之拋錯)，兩者之訊息與內部檢查逐值相同。

```js
import WServOrm from 'w-serv-orm/src/WServOrm.mjs'
import checkOptRemoved from 'w-serv-orm/src/checkOptRemoved.mjs'

// 替身 WOrm：建構函數，收 { url, db, cl }，回傳該表之替身(提供 select、insert、save、del、delAll 等)
function StubWOrm({ cl }) {
    return stubTables[cl]
}
let { procOrm, withTabLocks, guardWrite } = WServOrm(ds, StubWOrm, 'stub', 'stub', { funLog: () => {} })

checkOptRemoved({ useCheckUser: true }) // 拋 Error: opt.useCheckUser has been removed, ...
```

## Conditions (find) and delAll
`procOrm` 之 `select`、`delAll` 之條件(find)僅支援 w-orm 系列白名單，由各 `w-orm-*` 後端依相同規則檢核(須為已實作該白名單之 `w-orm-*` 版本；舊版或尚未更新者仍可能接受白名單外之運算子，不在下述保證內)，本套件不依運算子放行或攔截(僅把字串型主鍵條件中的有限數字轉為字串，見 JSDoc)：
* 欄位等值 `{ 欄: 純量 }`(多欄為 AND)；欄位運算子 `$eq $ne $gt $gte $lt $lte`(值為純量)與 `$in $nin`(值為純量陣列)；文件層 `$and $or`(值為條件物件之非空陣列)。純量為字串(不含 NUL 字元與孤立代理字元)、有限數字、布林、有效 Date，`null` 僅可用於欄位等值、`$eq`、`$ne`。欄名、清單長度與巢狀深度等另有上限，完整規則見各 `w-orm-*` 之文件。
* 白名單外之運算子(例如 `$not $nor $regex $options $exists $all $where $expr`)、欄位層 `$and/$or`、`undefined` 值、空的 `$nin/$and/$or` 等由後端整批 reject，`procOrm` 以固定字串回傳(`select` 為 `failed to select data`，`delAll` 為 `failed to delete data`)，後端錯誤原文預設不輸出，只在診斷輸出之細節(`opt.logDetail` 或 `opt.funLog`，見下節 Diagnostic output)，`delAll` 不刪除任何數據。
* `select` 未給、為 `undefined` 或 `{}` 回傳全部數據；傳了值卻不是條件物件(`null`、陣列、字串、數字、布林、函數、類別實例等)整批 reject。
* 條件內任何位置(含 `$and`/`$or` 元素與欄位運算子物件)若有 Symbol 鍵、不可列舉鍵(`invalid find of select, unsupported symbol key or non-enumerable property`)，或 Proxy(含已撤銷者、原型為 Proxy 者)、帶 `Symbol.toStringTag` 者(含 Map、Set 等內建品牌物件)、內建品牌物件(含原型被改為 `null` 者)、非純物件(類別實例、偽原型等)、有空洞或額外屬性或不可列舉元素之陣列、帶自有屬性之 Date、函數值、Symbol 值(`invalid find of select, unsupported irregular object or array`)，整批 reject(`delAll` 同)，不查詢亦不刪除，且檢查期間與拒收後之診斷輸出皆不執行使用端程式(Proxy 陷阱、getter、`Symbol.toStringTag`、`util.inspect.custom`；被拒條件之診斷輸出，預設只列拒收原因，不含條件值；`opt.logDetail` 為 `true` 或 `opt.funLog` 收到之細節為本層建立之純資料快照，字串長度、層數與項數有上限)。這些結構在字串型主鍵表之轉型複製時會被洗掉，令後端本會拒收之條件變成較寬甚至無條件；JSON 資料通道無法產生這些結構。以 Proxy 包裝之條件(如 Vue 響應式物件)或 Mongoose、Sequelize 等文件須先轉為純物件(如 `{ ...filter }` 或 `JSON.parse(JSON.stringify(filter))`)。跨 realm(如 `vm`)之純物件照常：於字串型主鍵表之複製位置(頂層、`$and`/`$or` 元素、`id` 之運算子物件)被複製為本 realm 物件，其餘位置原樣交後端，現行 `w-orm-*` 之條件白名單要求本 realm 物件，故會 reject。
* 條件內共用子結構(同一物件被多處引用，僅行程內可造，JSON 資料通道只能產生樹)：以最長路徑計深度(含循環)，超過 64 個容器層(物件與陣列各算一層)者 reject `invalid find of select, too deep`；依出現次數展開後之物件總數(不含陣列)超過 100,000 者 reject `invalid find of select, too large`(`delAll` 同)，不展開亦不查詢、不刪除；上限與後端 `cvOrmFind` 之 `maxNodes` 同值，本層只計物件(後端另計運算子物件、純量，且不計 `$and`/`$or` 之陣列)，故凡本層因此拒收者後端必也拒收；同一子條件被重用於多處之合理寫法不受影響。物件或陣列之原型鏈長度超過 65 層者視為不乾淨而 reject `unsupported irregular object or array`(合法物件之原型鏈至多數層)。
* **`delAll` 為破壞性操作，須審慎使用，非必要不用**(刪除單筆請用 `del`)：不給條件(未給、`undefined` 或 `{}`)即刪除全部數據，不另行確認；給了條件才是部分刪除。經資料通道(前端直接操作資料表)呼叫之 `delAll` 與此語意一致，不另加通道專屬限制，授權由開放處負責。條件值若來自可能為 `undefined`、`null` 或空陣列之變數，呼叫端須先自行判斷；經 JSON 傳輸時顯式傳入之 `undefined` 會成為 `null` 而被 reject，須省略參數或傳 `{}`。建議先以 `select(find)` 確認命中範圍再刪除(ORM 啟用快取而他方已寫入時，`select` 可能回傳快取，而 `delAll` 一律直讀資料庫，預覽不保證即實際刪除之集合)。

## Rows (insert, save, mix, del)
`insert`、`save`、`mix`(`add`、`del`、`diff`)與 `del` 之輸入列的檢查(皆於任何寫入之前整批 reject，訊息為固定字串，不回顯使用端之值；通過檢查之後，本層不再執行使用端程式——不呼叫 getter、setter 與 Proxy 陷阱，複製只取已驗證之資料)：
* 列之主鍵 `id` 只認**自有、可列舉之資料屬性**(以屬性描述子讀取，不執行 getter)：通過鍵檢查後，不可列舉、繼承而來或經存取器取得者視為未提供，寫入列由本套件補主鍵(與直接呼叫 ORM 寫入不可列舉之 `id` 時一致)；自有可列舉之存取器(`get id()` 定義於列本身)則先整批 reject(`unsupported accessor property: data[k]`)。字串型主鍵欄之有限數字 `id` 僅在其為自有可列舉資料屬性時轉為字串。
* **主鍵「給了而無效」者整批 reject，不補新主鍵**(2026-11-20 起，與各 `w-orm-*`「主鍵給了而非字串即拒絕、不得靜默換成新主鍵」一致)：`insert`、`save`、`mix` 之 `add` 與 `diff`，且資料表之主鍵欄為字串型或型別未知者(其餘表型態本層不補值、不檢查，原樣交後端)，列之自有可列舉 `id` 若不是下列三者即 reject `failed to insert data, invalid id: data[1]`(`save` 為 `failed to save data, invalid id: …`，`mix` 之 `add` 為 `failed to insert data, invalid id: …`、`diff` 為 `failed to update data, invalid id: …`，同時有誤者以 `; ` 串接；位置自 0 起，超過 10 筆只列前 10 筆並附總筆數；不回顯值)，ORM 一次都不被呼叫、表內容不變(含同批之有效列與未帶列)：①**未帶**——`undefined`、`null`、`''`、無 `id` 鍵(含繼承、不可列舉者)，由本套件補主鍵；②**非空字串**；③**有限數字**(轉為其字串形式，見上)。其餘一律無效：布林、物件、陣列、`NaN`、`±Infinity`、`BigInt`、`Symbol`、`Date`、函數，及 `new String`、`new Number`、`new Boolean` 等包裝物件(判斷只收原始值，不拆包——原 `new String('a')` 會被複製成 `'a'` 寫入)。其中 `true`、`false`、`{}`、`[]` 等可經 JSON 資料通道送達。`del`、`mix` 之 `del` 不補主鍵亦不檢查此項(無效主鍵由 ORM 逐筆回 `ok: 0`，本層照既有格式 reject `failed to delete data: data[0]`)；`woItems` 直接呼叫後端不經本層。
* 列本身為 Proxy(含 Vue 響應式物件與已撤銷者)、函數(含 callable Proxy 與宣稱 `Symbol.toStringTag` 之函數)、原型鏈上有 `Symbol.toStringTag` 者、或 `util.types` 可辨識之內建品牌物件(Map、Set、WeakMap、WeakSet、Promise、ArrayBuffer、TypedArray、DataView、包裝物件、RegExp、Error 等，原型被改為 `null` 時無標籤可辨而會被洗成 `{}`)者 reject `failed to insert data, unsupported irregular object or array: data[0]`。`WeakRef`、`FinalizationRegistry`、`Intl.*`、`KeyObject`、`Blob`、`URL` 等宿主物件於原型被改為 `null` 時不辨識，結果與直接呼叫 ORM 一致(得到空物件：多筆批次中補主鍵而成只含主鍵之列，其餘同下列〈沒有給任何欄位者〉)。**以 Proxy 包裝之列或陣列(如 Vue 響應式)須先轉為純物件**(如 `{ ...row }`、`[...rows]` 或 `JSON.parse(JSON.stringify(rows))`)。類別實例含自有欄位之物件、`Object.create(proto)`、跨 realm 與 `null` 原型之列照常(僅複製自有可列舉鍵)，這與條件(find)要求純物件不同：條件被洗掉會使查詢或刪除範圍變大，列被洗掉頂多得到多餘或空的列。
* **沒有給任何欄位者**：`insert`、`save` 之輸入為 `{}` 者為沒有資料：不補主鍵、不加稽核欄位、不寫入，resolve `{ id: undefined }`，有無稽核欄位之資料表相同。陣列內之空物件(`insert`、`save` 之 `[{}]`，`mix` 之 `add`、`diff` 之 `[{}]`，不論筆數)為一列沒有主鍵之資料：照常加上稽核欄位後寫入；主鍵欄為字串型或型別未知之資料表由本套件補主鍵並回傳，其餘資料表(如整數型主鍵、沒有 `id` 欄)不補主鍵，回傳之 `id` 為 `undefined`。是否為空只看自有、可列舉之字串鍵(值為 `undefined` 之鍵亦算有給)。
* 批次容器(`insert`、`save`、`del` 之輸入陣列，`mix` 之 `add`、`del`、`diff`)須為乾淨之真密陣列，且各索引須為自有資料屬性：Proxy(含已撤銷者，無法分類為陣列或單一列，不帶位置)、原型鏈有標籤、有空洞(`unsupported sparse array: data[1]`，`data[k]` 為首個空洞)、索引為存取器者 reject；稀疏巨陣列如 `new Array(2**32 - 1)` 於首個空洞即被拒，不逐索引迴圈；列內巢狀陣列有空洞者亦然。偽造 `Symbol.toStringTag` 為 `Array` 之類陣列物件不視為陣列：`insert`、`save` 視為單一列並以 irregular reject，`mix` 之三段回 `need the result object of ltdtDiffByKey`，單獨 `del` 視為單一列交 ORM(`del` 之各筆不檢查，ORM 可依其自身判準處置)。
* `mix` 之輸入物件本身須為乾淨之一般物件(Proxy、原型鏈有標籤者 reject `invalid input of mix, need the result object of ltdtDiffByKey`)，`add`、`del`、`diff` 只取其自有資料屬性(繼承而來者不取，亦不執行原型上之 getter)。`mix` 之 `del` 列另須其 `id` 若存在為自有、可列舉之資料屬性(不得為存取器、繼承而來、不可列舉，列不得為 Proxy、函數宣稱標籤或帶標籤)，否則 reject `failed to delete data, unsupported irregular object or array: data[0]`，使 `add`/`diff` 與 `del` 之同鍵比對所見之 `id` 即 ORM 刪除所用之 `id`(ORM 對不可列舉或繼承之 `id` 讀法不一)。
* `mix` 之 `del` 與帶 `mustExist` 之 `del`，交給 ORM 之列為複本，不是呼叫端之物件：一般物件(含類別實例)沿用原型並複製自有屬性，不含類別之私有欄位；其他物件(`Date`、陣列、以 `Symbol.toStringTag` 自訂標籤者等)只含主鍵。自製 ORM 之 `del` 只依列之主鍵刪除，不呼叫列之方法。
* 稽核欄位(`userId`、`timeCreate`、`userIdUpdate`、`timeUpdate`，schema 的 keys 含者)以 `defineProperty` 寫入列物件而不用賦值，故類別 DTO 原型上之 setter 不被執行；字串主鍵之列其原物件仍被寫入這些欄位(既有行為)。
* 上述各項只可能由行程內呼叫端構造，JSON 資料通道(解碼為一般物件與密陣列)不可達，通道來源之一般輸入行為不變。列內欄位值為共用子結構(DAG)者，其展開由 `wsemi` 之 `clearXSS` 進行，本套件之走訪為線性。
* ORM 回傳之結果(規則帳本 R-ORM-RESULT-01)：寫入類函數(`insert`、`save`、`del`、`delAll`，含 `mix` 各步驟、`recover`、測試數據寫入)之回傳**只認明確回報之成功(`ok` 為數字 1)**，沒有明確回報者(`undefined`、`null`、`{}`、`{ ok: true }` 等)一律視為失敗而 reject 或拋錯，因無法確認已寫入。自製或替身 ORM 須依 w-orm 系列規格回傳：`insert`、`delAll` 為 `{ n, ok: 1 }`，`save`、`del` 為與輸入等長之陣列且每筆含 `ok: 1`。`save`、`del` 與 `mix` 之 `del`、`diff` 逐筆判定：任一筆不是 `ok` 為 1(單筆失敗、缺 `ok`、少一筆)時 reject，訊息列該筆於輸入內之位置，如 `failed to save data: data[1]`(自 0 起；超過 10 筆只列前 10 筆並附總筆數)，不列主鍵；單筆失敗不中斷整批，故 reject 時其餘筆數已寫入。回傳不是陣列者(含 `{ n, ok: 1 }`)無從逐筆確認，以固定字串 reject(`failed to save data`、`failed to delete data`、`mix` 之 `diff` 為 `failed to update data`)，`mix` 之 `del`、`diff` 遇此為整批性錯誤，立即 reject，後續步驟不執行；`mix` 任一步驟整批失敗(含 ORM 函數 reject、同步拋錯、回傳不是 Promise)時，訊息併入先前步驟已累積之逐筆失敗，依步驟之序以 `; ` 相接，如 `failed to delete data: data[1]; failed to update data`。`save` 之輸入為 `[{}]` 而 ORM 不寫入並回空陣列者，應有 1 筆而少 1 筆，亦以 `failed to save data: data[0]` reject。`delAll` 不是 `ok` 為 1 者以固定字串 reject `failed to delete data`。讀取類 `select` 之回傳為數據列(列內欄位可能名為 `ok`)，失敗只以 reject 表達，不檢查 `ok`。`insert`(含 `mix` 之 `add`)與 `delAll` 之回傳須為聚合物件且 `ok` 為 1，或(他種後端)非空陣列而每一筆 `ok` 皆為 1；否則 `insert` 以固定字串 reject `failed to insert data`(ORM 回傳原文預設不輸出，見 Diagnostic output)，已寫入之筆無從回復。`mix` 之 `add` 遇此為整批性錯誤，立即 reject，`del`、`diff` 步驟不執行。`ok` 為 1 而 `n` 為 0(略過既有主鍵、條件無命中)為正常結果。備份還原 `recover`(`getDb.recover` 與 `WServOrm` 實例上之 `recover`)逐表以 `insert` 還原，同此判準。
* 還原(`recover`)寫入中途失敗者，一律於該表停止並以 `Error` reject，訊息列出失敗之表、原因，及先前已寫入之表(`; tables already written: a, b`；沒有者不列，空表不算)：
  * `insert` 沒有明確回報成功者：`failed to recover data into table[表名]: ` 接 ORM 回傳原文(逐筆陣列則列失敗筆 `{k,id,err}`，至多前 10 筆並附總筆數)。
  * `insert` 拋錯或 reject 者：同一起首，接該錯誤之訊息。
  * 建表(`createStorage`，關聯資料庫)拋錯或 reject 者：`failed to create storage for table[表名]: ` 接該錯誤之訊息。
  * 後兩者之原錯誤(連線憑證已遮罩)在 `err.cause`，其類別與 `code` 由此取得。
  * 之後之表不寫入，先前之表與該表已被 ORM 寫入之筆無從回復(取捨：不繼續寫入其餘表以免擴大不一致，營運者依訊息清空已寫入之表後重跑)。模型產生器失敗者尚未寫入任何表，轉出其原錯誤。

## ORM options (ormOpt)
`WServOrm` 為每張資料表建立一個 ORM 實例，交給它 `url`、`db` 與資料表名 `cl`。後端之其他選項(如連線與查詢之逾時)以 `opt.ormOpt` 給予，可用之鍵依所用之 `w-orm-*`：

```js
//w-orm-postgresql 與 w-orm-mongodb 之逾時選項
let so = WServOrm(ds, WOrm, url, db, { ormOpt: { connectTimeoutMs: 10000, queryTimeoutMs: 60000 } })
```
* 須為一般物件，預設 `{}`。給了(不是 `undefined`、`null`)而不是一般物件，或讀取時拋錯者，於建立任何 ORM 之前拋 `Error` `invalid opt.ormOpt: must be a plain object`，不取預設：否則使用端會以為逾時已生效。
* 於建構時取一次淺層快照，各資料表各收一個新物件；其值為物件者(如後端之 TLS 設定)為同一參考。
* 其內之 `url`、`db`、`cl` 不採用，一律為 `WServOrm` 之引數與資料表名。各鍵之檢查由後端進行，後端於建構時拋錯者，`WServOrm` 照常拋出。
* 本套件以 `id` 為主鍵；後端之主鍵欄預設不是 `id` 者(如 `w-orm-postgresql`)，給 `{ pk: 'id' }`。
* 連線帳密須寫於 `url`：只有 `url` 登錄為診斷輸出與對外錯誤值須遮罩之秘密。
* `getDb` 與 `genTestData` 收已建立之 `woItems`，不另建立 ORM，故沿用建立該 `WServOrm` 實例時所給之 `ormOpt`。

## Diagnostic output (console, logDetail, funLog)
寫入失敗、輸入被拒等情形，本套件會輸出一行診斷(原為 `console.log(標籤, 失敗列 {k, id, err} 或 ORM 錯誤原文)`)。行程標準輸出常被 pm2、容器 log 收集，而主鍵可能是使用者識別(email 等)，故**預設不輸出主鍵、資料值與錯誤原文**，改為只輸出標籤(含表名與操作)與不含個資的摘要。`genTestData` 與實例之 `backup`、`recover` 失敗時同樣輸出一行。`procOrm` 的 resolve 與 reject 內容與時機不因診斷選項改變；唯一刻意的差異：診斷輸出自身拋錯(如 console 格式化使用端物件時拋錯)時，舊版部分站點會使 `procOrm` 轉為 `failed to process input`，現一律吞下、結果不受影響。規則見規則帳本 R-DIAG-01。

**出口、遮罩、細節拷貝與錯誤摘要一律由 wsemi 之共用模組處理**(`wsemi/src/getDiag.mjs` 等，跨套件規格〈診斷輸出與遮罩〉，wsemi 規則帳本 R-DIAG-01；`logDetail`、`funLog`、`safe` 之正規化、細節之遮罩與拷貝之完整規則以 wsemi 各函數之 JSDoc 為準)，本套件只宣告其秘密來源(連線位址 `url`；`getSettings` 為讀入之設定檔帳密)、錯誤代碼集合、`safe` 會用到之鍵與各呼叫點(`src/getDiagBrief.mjs`)。對外之錯誤值(reject、throw)凡含外來值(ORM、檔案系統、擴充函數等使用端回呼拋出或 reject 之值)者，亦經 wsemi 移除本實例之連線憑證(見下〈對外錯誤值〉)。

```js
WServOrm(ds, WOrm, url, db, opt) // opt.logDetail、opt.funLog、opt.debug 皆選用
```

| 設定 | 型別 | 預設 | 行為 |
|---|---|---|---|
| (都不給) | — | — | `console.log(標籤, 摘要)`，摘要不含主鍵、資料值與錯誤原文(下表) |
| `opt.logDetail` | 布林 | `false` | `true` 時 console 輸出 `console.log(標籤, 細節)`，細節含主鍵 `id` 與錯誤原文，惟**連線憑證已遮罩**(`***`)，供除錯 |
| `opt.funLog` | 函數 `(label, safe, detail)` | 無 | 給予時診斷輸出只交給它，**本套件不寫 console**(含進度訊息、無效參數與設定檔錯誤；`logDetail` 亦不再作用)；`label` 為標籤，`safe` 為上述摘要(無則 `undefined`)，`detail` 為細節(含主鍵與錯誤原文，連線憑證已遮罩；無則不傳)，供使用端轉送至自己的 log。**細節一律為 wsemi 之 `maskDiagCopy` 所產生之遮罩拷貝**(有界之樹、不執行使用端程式、不交出原參照、不沿用使用端原型；憑證鍵名之值整體 `***`；形態與上限見 wsemi `maskDiagCopy` 之 JSDoc)，使用端原地改動不影響結果；被拒條件(find)的細節為本層建立之有上限純資料快照，再經同一拷貝。`funLog` 帶 `noDetail === true` 屬性者(wsemi `genDiagFunLog` 所產生者即是)只收 `(label, safe)`，本套件不取細節；`funLog` 同步拋錯、或回傳 rejected promise 皆被吞下(原生 Promise 標記已處理，一般 thenable 之 `then` 不被呼叫)，不影響結果。`opt.debug` 之提示亦交給它，引數不同，見下列 |
| `opt.debug` | 布林 | `false` | `true` 時，選項給了而無效(型別或範圍不符)者各提示一次(內容為選項名、應有之型別與採用之預設，不含所給之值)。沒有 `funLog` 者寫 `console.warn(提示文字)`；有 `funLog` 者以 `funLog(提示文字, { fn, reason, key })` 呼叫：第 1 引數為整句文字(如 `[w-serv-orm WServOrm] invalid opt.logDetail: must be a boolean, using default false`)而不是標籤，第 2 引數之 `fn` 為函數名、`reason` 為 `'invalid'` 或 `'unreadable'`、`key` 為選項名，沒有第 3 引數。此提示由 wsemi 之 `getOptReader` 輸出，不是上述診斷，不經 `SAFE_KEYS`；**同一行程內同一選項只提示一次**，不分實例 |

* 型別錯誤(`logDetail` 非布林、`funLog` 非函數等；`undefined` 與 `null` 視為未給)：**一律取預設，不拋錯**，`WServOrm`、`getDb`、`genTestData`、`getSettings` 皆同；要得知哪一個選項未被採用，設 `opt.debug: true`。例外為 `WServOrm` 之 `opt.ormOpt`(見〈ORM options〉)，給了而不是一般物件者拋錯；`getDb.recover` 之 `opt.bRela`(是否建表)與 `opt.fdModels`(寫入目標，須為有內容之字串)，給了而無效者 reject；`WServOrm` 實例上之 `recover` 之參數 `genModels`、`needCreateStorage` 同此，給了而型別不對者 reject。`opt` 須為一般物件，不是者(陣列、類別實例、以原型繼承之選項等)整個視為未給且沒有提示；例外為 `getDb.recover`(`opt` 決定是否建表與寫入範圍)，給了而不是一般物件者 reject `invalid opt: must be a plain object`。選項只讀取一次(固定快照)，各實例各自持有，互不干擾。
* **`src/` 內所有診斷輸出都經 wsemi 之 `getDiag` 出口**(`src/` 內沒有任何直接的 `console` 呼叫，測試 S01 鎖定)，包含無效參數、進度、完成訊息與錯誤，一律寫 `console.log`(stdout)。摘要 `safe` 只保留本套件宣告之鍵(`n ks skipped ok type reason msgs table tables keys nOther`，恆含 `errType`、`errCode`)，值依 wsemi 之 safe 正規化(字串至多 200 字元、陣列至多 20 項等)。摘要的形狀(標籤沿用舊版，如 `users.save fail`)：

| 情形 | 摘要 `safe` |
|---|---|
| 逐筆未確認成功(`save`、`del`、`mix` 的 `del`/`diff`)、列不是物件、`del` 同批重複主鍵、主鍵會被 `clearXSS` 改寫 | `{ n: 失敗筆數, ks: [前 10 筆的位置 k] }` |
| ORM 之整批回傳沒有明確回報成功(`insert`、`delAll`，與 `save`、`del` 之回傳不是陣列者) | `ok` 為 0 之聚合物件：`{ ok: 0 }`；陣列：`{ n, ks }`(不是 `ok` 為 1 之筆數與前 10 個位置；元素為 Proxy、`ok` 或索引為存取器者不執行，不計入並加 `skipped: 個數`)；其餘：`{ type: 型別名稱 }` |
| ORM 或後端 reject / 拋錯(`catch`)、`adjustData` 失敗、邊界保證 | wsemi `getDiagBriefErr` 之 `{ errType, errCode? }`：`errType` 只列內建錯誤類別名(`Error`、`TypeError` 等)，其餘(含驅動之類別名如 `MongoServerError`)為 `'Error'`，字串 reject 為 `'string'`；`errCode` 只收明列之代碼集合(系統與 Node 代碼恆含，本套件另宣告 `sqlstate sqlite mysql mssql mongo mongoServer lmdb level`，並讀巢狀之 `original`、`parent`、`cause`)，不用樣式，訊息文字與其他值不列；標籤中的 mode 只放行固定清單、表名只放行 `woItems` 的自有鍵(**前提：資料表名由部署者於 schema 定義，視為非個資**) |
| 被拒的條件(find) | `{ reason: 固定的拒收句 }`，不含條件值 |
| 呼叫端傳入之無效參數(`ds`、`WOrm`、`url`、`db`、`woItems`、備份檔路徑 `fp`、`WServOrm` 實例上之 `recover` 之 `genModels`(標籤 `invalid genModels`)、`needCreateStorage`(標籤 `invalid needCreateStorage`)，與 `procOrm` 之表名 `procOrm invalid table`、模式 `procOrm invalid mode`) | `{ type: 型別名稱 }`，不列值(`url` 可含連線帳密) |
| 檢查函數未放行(`addFunCheck denied`)、逾時(`addFunCheck timeout`) | `{ reason: 'result is not true', type: 回傳值之型別名稱 }`、`{ reason: 'timeout' }`，標籤與摘要皆不含表名與回傳值 |
| 等候表鎖逾時(`lock wait timeout`) | `{ tables: 本次要取之表名 }` |
| 關閉連線失敗(`<表>.close catch`，每個失敗之表各一則；`closeAll`，與建構中途失敗時於背景關閉先前已建立者皆同) | 同 `catch` 之 `{ errType, errCode? }` |
| 測試資料產製失敗(`genTestData catch`，不受 `bLog` 影響)；`WServOrm` 實例上之備份、還原失敗(`backup catch`、`recover catch`) | 同 `catch` 之 `{ errType, errCode? }`。實例上之備份、還原每次失敗恰一則：已有專屬標籤者(如 `<表>.insert fail`、`fp`、`invalid genModels`)不另輸出 |
| 本就只含固定句型與位置者(`data has unsupported key`、`same id across steps`) | `{ msgs: [訊息] }`(訊息不含主鍵) |
| 只有標籤者(`invalid batch container`、`row not found`、`backup finish`) | 無(`console.log(標籤)`) |
| 備份還原進度(`backup...`、`recover...`，表名取自 `woItems` 的自有鍵) | `{ table: 表名 }` |

* 工具路徑同樣處理，選項寫在各函數既有的 `opt`，**型別錯誤者忽略並用預設**(與同處的 `bLog` 一致)：`getDb.backup(woItems, opt)`、`getDb.recover(woItems, fp, opt)` 失敗時預設只輸出 `{ errType }`(`logDetail` 為 `true` 時為 `console.log('backup catch'或'recover catch', 細節)`)；`getDb.recover` 的 `bRela` 路徑傾印 schema 預設只列表名 `{ n, tables }`；`WServOrm(...)` 實例上的 `backup(woItems)`、`recover(fp, woItems, genModels, needCreateStorage)` 參數不變(各實例的函數身分不同)，診斷輸出依該實例的 `opt`；`genTestData(ds, woItems, opt)` 於 `bLog` 為真(預設)時預設只輸出 `{ n: 筆數 }`(非真陣列為 `null`)而不列資料列；`getSettings(opt)` 欄位無效時(拋 `invalid st.<欄位名>`)預設只輸出已知設定鍵名與未知鍵的個數 `{ keys, nOther }`，不傾印設定值，`logDetail`/`funLog` 之細節中之資料庫帳號、密碼與連線網址遮罩(秘密由讀入之設定導出)，讀取或解析錯誤(拋 `failed to read settings file`；原文可含檔案路徑)預設只列錯誤類別。工具路徑(`getDb`、`genTestData`)無連線網址可宣告，其細節與對外錯誤值只依 wsemi 之網址帳密、憑證鍵值對與 Bearer 樣式遮罩；實例上之 `backup`、`recover` 依該實例之 `url`。
* 使用端建議：**w-web-* 等會把行程標準輸出交給 pm2 或容器收集的服務，建議以 `opt.funLog` 接管**，伺服端以 wsemi `genDiagFunLog(write)` 之 `funLog` 傳入即只寫安全摘要(`{ event: 'orm-diag', label, safe }`，不取細節)；不需要細節者不傳任何選項即可，預設已不含個資。`procOrm` 之 reject 訊息只含位置與固定文字，不含主鍵、表名、模式與資料值；逐筆失敗者以訊息之位置 `data[k]` 對回送出之列，主鍵與錯誤原文由 `funLog` 之細節取得。

### 公開 `SAFE_KEYS`(本套件 funLog 所產生之安全摘要的鍵名單)

下游伺服端(w-web-sso、w-web-api、w-web-task、w-web-perm 等)以 wsemi 之 `genDiagFunLog(write, { safeKeys })` 接管本套件之 `opt.funLog` 時，`safeKeys` 應傳本套件公開的 `SAFE_KEYS`：它是本套件 `safe`（上表）頂層鍵的**單一來源**（本套件自身的 `getDiag` 亦以它為白名單），使轉寫至伺服器日誌的 `safe` 只含本套件宣告之鍵（`errType`、`errCode` 由 wsemi 恆含，不列於名單）。**下游不得深層匯入本套件的內部檔**（如 `src/getDiagBrief.mjs`；可深層匯入之檔見〈公開子模組〉）。

```js
import genDiagFunLog from 'wsemi/src/genDiagFunLog.mjs'
import { SAFE_KEYS } from 'w-serv-orm/src/safeKeys.mjs'

let { funLog } = genDiagFunLog(write, { safeKeys: SAFE_KEYS }) // write(o)：o 為 { event, label, safe }
let so = WServOrm(ds, WOrm, url, db, { funLog })
```

* `SAFE_KEYS` 為凍結的字串陣列（目前為 `n ks skipped ok type reason msgs table tables keys nOther`），模組零 import（`w-serv-orm/src/safeKeys.mjs`，與 `baseline.mjs` 同為深層匯入之公開子模組）；名單內容以測試（`test/unit-diagsafe.test.mjs`）對本套件各站點**實際產出**之鍵雙向比對，新增 `safe` 鍵須同步登錄於此，否則該測試判紅。
* 名單外的鍵（含憑證鍵名與巢狀物件之鍵）於產生端與轉寫端皆被丟棄，不會進入伺服器日誌。`opt.debug` 之提示經 `genDiagFunLog` 轉寫者，`label` 為提示文字，`safe` 只留名單內之 `reason`。

### 對外錯誤值(reject、throw)不含連線憑證

* **外來值**(ORM、檔案系統、ORM 建構子、擴充函數〔check、前處理、後處理〕、`genTestData` 之 `funTest`/`funTestAndSave`/`hookFunTestData`、`recover` 之模型產生器拋出或 reject 之值)於本套件之 catch 站點經 wsemi `diag.err`：含本實例連線憑證(連線字串整串、密碼、`帳:密`、查詢參數之秘密值等)、網址帳密或憑證鍵值對者，改為**同類別之副本**(`instanceof` 與 `code` 等自有屬性保留，訊息之憑證為 `***`，呼叫端原物件不被改動)；無須處理者回**原物件**(身分不變)。`recover` 寫入中途之 ORM 錯誤、`genTestData` 之 `funTest` 模式之 `save` 錯誤，同此處理後置於所拋 `Error` 之 `cause`(見〈Rows〉與〈公開子模組〉)。只遮憑證：單獨帳號、儲存路徑(`err.path`)、主鍵等識別值不遮。
* **本套件以固定詞彙組成之 reject 與 throw 一律原樣**(如 `failed to save data`、`failed to save data: data[k]`、`permission denied`、`lockWaitTimeout`、`rowNotFound`、`invalid woItems`、`addFunCheck needs a function, but got ...`)：即使密碼為其子字串也不挖空(挖空會反推短密碼)。`procOrm` 之 ORM 錯誤本即只以固定字串轉出，不受影響。
* 工具路徑之失敗訊息(`recover` 之 `failed to recover data into table[表名]: ...` 與 `failed to create storage for table[表名]: ...`、`genTestData` 之 `failed to write test data into table[表名]: ...`)，其中之主鍵、ORM 回傳原文(含逐筆 `err`)與 ORM 之錯誤訊息**各值先經 wsemi `diag.err` 遮罩，再組成文字**(先序列化再遮罩者，多出之跳脫字元會使憑證遮罩不全)；ORM 之錯誤於取得其訊息或代碼後再遮一次，遮罩後才截短(文字由錯誤類別之原型提供者，如不是 `Error` 而以存取器給文字者，遮罩物件時看不到；不是 `Error` 而以 `toJSON`、`toString` 給文字且其中含憑證者，1.1.95 之後之版本不列該文字，為 `{}` 或只含型別之固定字樣)，該文字為 JSON 之物件或陣列者逐值遮罩，沒有可遮者維持原文字，有者改列遮罩後之 JSON 文字(原有之空白與換行不保留)，巢狀過深者(物件約 10 層以上)之深處列為 `[Truncated]`；一般錯誤之訊息為 JSON 文字而其中憑證鍵之值不是字串者，只作整段遮罩；固定前綴與表名原樣；每筆之主鍵與 `err`、ORM 之錯誤訊息各至多 1,000 字元，聚合回傳之原文至多 20,000 字元；原文無法序列化(`BigInt`、循環、`toJSON` 拋錯)或錯誤沒有訊息者，改為只含型別之固定字樣(如 `<cannot be serialized: object>`、`<no message: undefined>`)；訊息為空而有 `errors` 者(如連線失敗之 `AggregateError`)，列其各項之訊息，以 `; ` 相接；自身取不到訊息者(如 sequelize 包裝之連線錯誤)，依序改取其 `original`、`parent` 之訊息(讀不到內容者略過，如 Proxy、Promise、函數、Map、空物件)；皆沒有訊息者，依自身、`original`、`parent` 之序附上第一個字串 `code`(如 `<no message: object, code: ECONNREFUSED>`)。`original`、`parent` 只取一層，為存取器者不取。
* `withTabLocks` 之 `fn` 與 `guardWrite` 之 `read`、`write` 之 reject 原樣轉出(其多為 `procOrm` 之固定詞彙，須原樣供 `getRejectKey` 判讀)。

## Concurrent editing (write contract, withTabLocks, guardWrite, mustExist, keepUserId)
供「多位使用者可同時編輯、且可能開著舊畫面存檔」之後台使用：舊畫面存檔整次拒收(先動先贏、零寫入)，看著最新資料改者與不帶基準之寫入(外部同步、外部應用)照常寫入，已刪之列不復活，不部分寫入。規格見 opensrcOper 之 `dspec/多人同時編輯之寫入契約.md`；以下為本套件提供之部分。

### 部署前提
* **單一行程**；**同表只由同一個 `WServOrm` 實例與同一個 `withTabLocks` 寫入**(鎖只在該實例內有效，多行程部署不在支援範圍，須另採資料庫交易或條件寫入)。
* **比對用之讀取不得經 ORM 快取**：`guardWrite` 之 `read` 由呼叫端提供，須直讀資料庫；`mustExist` 之存在檢查為 ORM 之 `select`，故同表須只由同一 ORM 實例寫入且不開 `useCache`(各 `w-orm-*` 之快取只反映本實例之寫入，且寫入後即作廢)。
* 不提供雜湊快取與 `getTabHash`：基準由使用端對「畫面所見之列」自算，伺服端於鎖內以新鮮讀取重算。

### 純函數子模組 `w-serv-orm/src/baseline.mjs`(零 import，前後端同構)
```alias
import { digestRow, buildBaseline, compareBaseline, checkContract, isBaselineValid, pickWriteRow, getRejectKey, cyrb53, BASELINE_VERSION, BASELINE_REJECT } from 'w-serv-orm/src/baseline.mjs'
```
使用端以深層匯入打包至瀏覽器；檔內只用標準全域、語法限 ES2017 以內，測試於只有標準全域之 `vm` 驗證算出與 Node 相同之摘要。

每張表一份**寫入契約**(前後端 import 同一檔)：
```alias
export default {
    table: 'users',
    pk: 'id',
    fields: ['account', 'name', 'timeBlocked'], //入基準之欄位(白名單)＝存檔採用客戶端值之欄位；含後台可改且系統亦會寫之雙方欄位
    serverOnly: ['password'],                    //伺服器專有欄位：不入基準，存檔不採用客戶端值
    orderKey: 'order',                           //只限「存檔依列序重編 order」之表；其餘不設
    scope: null,                                 //函式；有則基準只含 scope 回傳真值之列，例 (r) => r.isApp === 'y'
}
```
`checkContract` 驗證契約：只允許 `table`、`pk`、`fields`、`serverOnly`、`orderKey`、`scope` 六鍵(含不可列舉鍵與 Symbol 鍵，拼錯之鍵拋錯)；`pk` 為非空字串；`fields` 為非空、不重複之非空字串陣列；`serverOnly` 與 `fields` 不得有交集；`orderKey` 不得在 `fields` 內亦不得等於 `pk`；`scope` 為函數。三個函數皆先驗證，不合者拋 `Error`，不靜默。

| 函數 | 說明 |
|---|---|
| `digestRow(row, contract)` | 依 `fields` 之宣告序取值，正規化後序列化取 cyrb53，回 `'h1:' + 14 位 16 進位`。欄位頂層之 `undefined`、`null`、`''`(含缺欄)為同一空值；`Date` 轉 ISO 字串；`BigInt` 轉十進位字串；物件鍵遞迴依碼元序排序，陣列保序；**數字與字串不互轉**(`1` 與 `'1'` 不同)；巢狀值只依 JSON 語意(物件鍵之值為 `undefined` 者略去、陣列內 `undefined` 為 `null`、巢狀之 `null` 與 `''` 不等價)；其餘非 JSON 值(function、symbol、`NaN`、`±Infinity`、無效 `Date`、`Map`、`Set`、類別實例、帶自有可列舉非索引屬性之陣列如 `toJSON` 等)與深度超過 100、單列節點超過 10 萬者拋 `Error`；列本身須為物件，只讀其自有屬性(類別實例與以原型繼承之物件亦收，其原型上之欄位視為缺欄；陣列、函數、`Map`、`Set`、`Date` 等拋 `Error`)。 |
| `buildBaseline(rows, contract)` | 先依 `scope` 過濾；主鍵(非空字串、有限數字與 `BigInt` 轉字串)缺漏或同批重複拋帶 `key: 'baselineFormat'` 之 `Error`；排序：有 `orderKey` 依(order 數值, 主鍵碼元序)，order 之有限數字、`BigInt`、十進位整數字串作精確比較(超過 2^53 不轉 `Number`)，其他非空白字串依 `Number()` 轉換，得有限數字者依該值(故 `'0x10'` 為 16)，缺漏與轉換後不是有限數字者(如 `'-0x10'`)排最後；否則依主鍵碼元序，不用 `localeCompare`；回 `[[id, digest], ...]`，**陣列之序即名次**：他人重排會被偵測，系統重編號(名次不變)不會。逐列存檔之基準即只含該列。 |
| `compareBaseline(rowsNow, baseline, contract)` | 相符回 `{ ok: true }`；不符回 `{ ok: false, reason, added, removed, changed, reordered }`：`reason` 為 `'baselineMismatch'`、`'rowNotFound'`(基準只含一列且該列已不在、無新增列：逐列存檔時該列已被刪)或 `'baselineFormat'`(基準格式或版本不識，未比對)；`added`、`removed`、`changed` 為 id 陣列，`reordered` 為布林。不識之格式或版本一律 `baselineFormat`，**不得降級為不帶基準**。`rowsNow` 之主鍵缺漏或重複屬庫內資料異常，拋 `key` 為 `'rowsInvalid'` 之 `Error`(不與客戶端基準格式錯誤之 `baselineFormat` 混為一類，使用端應視為伺服端錯誤)。 |
| `isBaselineValid(baseline)` | 基準格式是否合法：`[[非空字串 id, 'h1:' 加 14 位小寫 16 進位], ...]`、id 不重複，空陣列合法。 |
| `pickWriteRow(row, contract)` | 存檔寫入列之白名單：只留 `pk` 與 `fields` 內、列上自有且非 `undefined` 之欄位(新物件)；伺服器專有欄位、系統欄位與 `orderKey` 不輸出(`orderKey` 由使用端依列序補)。客戶端持舊列整列送出時，若不經此白名單，系統已改之伺服器專有欄位(如密碼、游標)會被回寫成舊值(規格 V5)。 |
| `getRejectKey(err)` | 統一取拒收鍵：字串原樣(`procOrm` 之 `'rowNotFound'`)、帶字串 `key` 之 `Error`(`guardWrite`)取其 `key`，其餘(一般例外)回 `null`。 |

### `withTabLocks(tableNames, fn)` 與 `guardWrite(...)`(`WServOrm(...)` 回傳物件之方法)
```alias
import WServOrm from 'w-serv-orm/src/WServOrm.mjs'
import { buildBaseline, pickWriteRow } from 'w-serv-orm/src/baseline.mjs'
import contract from './contractUsers.mjs'

let so = WServOrm(ds, WOrm, url, db)
let { procOrm, woItems, withTabLocks, guardWrite } = so

//逐列修改(只改不增): baseline 為前端開啟編輯時以 buildBaseline 對該列自算之 [[id, digest]]
async function saveUser(userId, row, baseline) {
    return guardWrite({
        tables: ['users'],
        read: () => woItems.users.select({ id: { $in: [row.id] } }), //新鮮讀取, 不經快取；逐列存檔只讀該列
        baseline, //undefined 為不帶基準之寫入(外部應用), 仍取鎖
        contract,
        write: async () => {
            //同一表鎖內: 該列已被刪則 reject 'rowNotFound'(零寫入), 不會復活; 只寫白名單欄位(pk 與 fields), 伺服器專有欄位不回寫舊值
            return procOrm(userId, 'users', 'save', [pickWriteRow(row, contract)], { mustExist: true })
        },
    })
}

//整表存檔: read 讀整表(或 scope 內之列), baseline 為載入時所見之整表；write 內依基準內且在 scope 內之 id 計算刪除集合
//(不得用「庫內全部 − 送出」，會刪掉他人於載入後新增者)，再以 procOrm 之 mix 寫入
async function saveUsersAll(userId, diff, baseline) {
    return guardWrite({
        tables: ['users'],
        read: () => woItems.users.select({}),
        baseline,
        contract,
        write: async (rowsNow) => procOrm(userId, 'users', 'mix', diff),
    })
}

//外部同步、系統直寫雙方欄位: 不帶基準, 但取同一表鎖
await withTabLocks(['users'], async () => {
    await procOrm('sync', 'users', 'delAll', {})
    await procOrm('sync', 'users', 'insert', rowsFromExternal)
})
```
* `withTabLocks`：每個實例一個鎖管理器(`wsemi` 之 `pmKeyMutex`)，每表一鍵；`tableNames` 為本實例資料表名之非空陣列(拼錯之表名拋 `Error`)，去重後依表名碼元序取鎖(多表呼叫之順序固定，不死結)；回傳 `fn` 之結果，`fn` 拋錯亦釋放。**等候上限**為 `opt.lockWaitMs`(建構 `WServOrm` 時給，毫秒整數 1 至 2147483647，預設 600000，自呼叫起算，多表共用同一上限)：逾時者 reject 一個 `Error`，`message` 與 `key` 皆為 `'lockWaitTimeout'`、`code` 為 `'TIMEOUT'`，其 `fn` 永不執行(沒有任何寫入，可重試)，已取得之其他表鎖隨之釋放。上限只及等候：`fn`、`read`、`write` 之執行不設時限且無法中斷，其內之外部呼叫須自帶時限；持有者不落定期間不會被強制釋放，同表之後到者皆會得到 `lockWaitTimeout`。鎖內工作本來就較久者設較大之值。**不可重入**：`fn` 內不得再對同表呼叫 `withTabLocks` 或 `guardWrite`(排隊等自己，至上限到時才失敗)；**巢狀取不同表亦有死結風險**(每次呼叫內雖依碼元序取鎖，跨層次序不受控：一個呼叫先持 `b` 再等 `a`、另一個先持 `a` 再等 `b` 即互等，至其中一方之上限到時才失敗，其外層已寫入者不回復)，故須**一次宣告全部要用之表**(如 `['users', 'tokens']`)，不得於 `fn` 內再取其他表之鎖；若必須巢狀，所有呼叫路徑須依同一全域遞增次序。與逐列實體之業務鎖並用時先取表鎖、後取實體鎖。
* `guardWrite({ tables, read, baseline, contract, write })`：取鎖 → `read()`(須 resolve 陣列) → `compareBaseline` → 不符即 reject → `write(rows)`；比對與寫入在同一表鎖內，其間插不進其他寫入。輸入須為純物件且**只收上述五鍵**，於取鎖與 `read` 之前檢查：其他鍵(如拼錯為 `baseLine`)reject `invalid input of guardWrite, unsupported key`，存取器(getter、setter)reject `invalid input of guardWrite, accessor property is not supported`；**給了 `contract` 者須同時寫明 `baseline` 鍵**(只認自有鍵)，否則 reject `invalid input of guardWrite, contract needs baseline (undefined to skip the comparison)`，使漏寫基準者不致略過比對而覆蓋他人之修改。`baseline` 為 `undefined`(寫明不帶基準)才跳過比對(仍取鎖與讀取)，本套件無法分辨有意不帶與值算成 `undefined`，基準必經之流程須於呼叫前自行確認；`null` 與其他值皆比對，格式不合即 `baselineFormat`。不符時 reject 一個 `Error`：`message` 與 `key` 皆為固定英文拒收鍵(`baselineMismatch`、`rowNotFound`、`baselineFormat`)，另附 `added`、`removed`、`changed`、`reordered`，`write` 不被呼叫。`write` 自身之 reject(如 `procOrm` 之字串)原樣轉出，使用端以 `getRejectKey(err)` 取拒收鍵(含等候表鎖逾時之 `lockWaitTimeout`)。`rowsNow`(`read` 之回傳)之主鍵缺漏或重複為庫內資料異常，reject 之 `Error` 其 `key` 為 `'rowsInvalid'`，非 `baselineFormat`。`contract.table` 若有須在 `tables` 內。
* **輸入之取得時點**：`procOrm` 之 `opt`、`withTabLocks` 之 `tableNames`，與 `guardWrite` 之 `tables`、`baseline`、`contract`，於呼叫當下取得快照；`procOrm` 之寫入列、`mix` 各段之列與帶 `mustExist` 之 `del` 之列，於檢查函數與前處理完成之後、任何 ORM 操作之前取得快照。`del` 之列凡讀得到主鍵者皆取快照：一般物件複製全部自有屬性，其他物件(`Date`、`Error`、陣列等)只取主鍵；讀不到主鍵者，與函數、原始值，原樣交 ORM 逐筆處置。`contract` 先取快照再檢查，無效者於取鎖之前 reject。取得之後呼叫端改動所傳之物件者，不影響該次之檢查、寫入與刪除。

### `procOrm(userId, woName, mode, input, opt)` 之 `opt.mustExist`(只改不增、刪除回報未命中)
`opt` 為選用之第 5 參數，既有四參數呼叫之行為不變。目前有兩個布林鍵：`mustExist`(只適用 `save` 與 `del`，本節)與 `keepUserId`(只適用 `insert`，見下一節)；用於不適用之 mode、未知鍵、非布林者於任何讀寫之前(含早於擴充函數)以固定字串 reject，如 `invalid opt of procOrm, mustExist supports only save and del`。以下為 `{ mustExist: true }`：
* `save`：寫入前以 `select({ id: { $in: [...] } })` 分批(每批至多 1000 個主鍵，避開各 `w-orm-*` 共用條件檢核之 `$in` 上限 10000)檢查全部列(含補主鍵後)皆已存在，任一列不存在(含未帶主鍵者)即整批 reject `'rowNotFound'` 且**零寫入**；並轉傳 `autoInsert: false` 給 ORM 之 `save`，已被刪除之列不會復活。庫內之列只認有效主鍵(字串、有限數字、`BigInt`)，沒有 `id` 或 `id` 為 `null` 等之列不使任何主鍵視為存在(`del` 同)。
* `del`：先檢查全部列皆存在，任一列不存在(含無有效主鍵者)即整批零刪除並 reject `'rowNotFound'`；同批重複之主鍵整批 reject `'invalid input of del, duplicate id: data[k]'`(列其位置，零刪除；否則第 1 筆刪除後第 2 筆必未命中)。未帶 `mustExist` 之 `del` 仍回 ORM 之逐筆結果，未命中為 `{ n: 0, nDeleted: 0, ok: 1 }`，不視為錯誤。
* 檢查之後 ORM 仍回報逐筆未命中者(表鎖紀律被破壞)亦 reject `'rowNotFound'`，已寫入或刪除之筆無從回復。
* **存在檢查與寫入非原子，須於該表之表鎖內呼叫**(`withTabLocks` 或 `guardWrite` 之 `write` 內)；`procOrm` 本身不取鎖。擴充函數(`addFunCheck`、前後處理)之參數物件不含 `opt`。
* **w-orm-mdb**：其 Jet 比對不分大小寫(且忽略尾端空白)，而存在檢查以嚴格字串相等比對，故於 mdb 可能把「ORM 會命中」之列判為不存在而 reject `'rowNotFound'`(零寫入)——這是**收嚴方向**(寧可誤拒、不誤寫)，不是放寬；使用端若以 mdb 為後端，主鍵之大小寫與尾端空白須與庫內一致。

### `opt.keepUserId`(insert 保留列上之 `userId`，如權杖之擁有者)
預設 `procOrm` 於 `insert` 把列上之 `userId`(schema 之 keys 含者)一律設為第 1 參數(操作者)，`userIdUpdate` 亦同。當 `userId` 之語意是「擁有者」而非「建立者」(例如 w-web-sso 之 `tokens.userId` 為權杖擁有者，而寫入者為代為建立之操作者)，以 `{ keepUserId: true }` 保留擁有者，並讓稽核欄位仍記操作者：

```js
//操作者'admin-1'替擁有者'owner-1'建立權杖: 庫內 userId 為 'owner-1'，userIdUpdate 為 'admin-1'
await procOrm('admin-1', 'tokens', 'insert', [{ id: 't1', userId: 'owner-1', name: 'tk' }], { keepUserId: true })
```
* 只適用 `insert`；用於 `save`、`del`、`select`、`delAll`、`mix` 或無效 mode 者於任何讀寫之前 reject `invalid opt of procOrm, keepUserId supports only insert`，非布林者 reject `invalid opt of procOrm, keepUserId needs a boolean`，未知鍵(含拼錯，如 `keepuserid`)reject `invalid opt of procOrm, unsupported key`，皆零讀寫、擴充函數(check、前處理)亦 0 次呼叫。`{ keepUserId: false }` 於各 mode 無效果，等同未給。
* **逐列判定**：該列自有、可列舉之資料屬性 `userId` 為**非空字串**者保留(單純空白字串亦屬非空字串)；缺欄、空字串、`null`、`undefined`、非字串、繼承而來或不可列舉者視為未提供，照現行以操作者補。保留之值與其他字串欄位同，仍經 `clearXSS` 清除。
* `userIdUpdate`、`timeCreate`、`timeUpdate` 照現行(`userIdUpdate` 恆為操作者；呼叫端給之值皆被覆寫)。schema 之 keys 不含 `userId` 之表，`keepUserId` 無效果。判定之依據是前處理(`addFunPreProcessing`)改寫後、進入 ORM 之列。
* `save` 現行即不覆寫列上之 `userId`(只補 `userIdUpdate`、`timeUpdate`)，擁有者語意之欄不被操作者覆寫，故 `save` 不需此選項；`mix` 之新增為內部步驟，不開放。
* 兩鍵可同物件給予，惟 `mustExist: true`(限 `save`、`del`)與 `keepUserId: true`(限 `insert`)無任何 mode 可同時為真：於 `insert` 以 `mustExist` 之句 reject，於 `save`、`del` 以 `keepUserId` 之句 reject；型別檢查先於 mode 檢查。

### 使用端之職責(本核心不代為處理)
* **所有寫入者取同一把表鎖**：後台存檔、逐列寫入、外部同步、系統直寫雙方欄位皆經同一實例之 `withTabLocks`／`guardWrite`；未取鎖之寫入者可插入比對與寫入之間。
* **寫入列只含白名單欄位**：用 `pickWriteRow`(或等效)，伺服器專有欄位與系統欄位不入寫入列。
* **整表存檔之刪除集合**＝基準內且在 `scope` 內之 id − 送出之 id；**不得**以「庫內全部 − 送出」(會刪掉他人於載入後新增者)。
* **外部同步沿用穩定 id**(依明確且唯一之來源識別)，內容不變則摘要不變；`withTabLocks` 只保證互斥。
* **前端**：以 `buildBaseline` 對畫面所見之同一快照自算基準；草稿保護(推播時不重建、凍結基準)屬前端；基準經實際傳輸路徑(資料通道或 RPC)後須仍等於伺服端新鮮讀取所算(型別漂移，如數字被傳成字串，會使摘要不同)，各使用端須以其實際傳輸路徑驗證。
* **同表只由同一 ORM 實例寫入、`read` 不經快取、單一行程**(部署前提)。

## Extension functions
`addFunCheck(f)`、`addFunPreProcessing(f)`、`addFunPostProcessing(f)` 註冊之擴充函數屬於各實例(重建實例後須重新註冊)，可為同步或非同步。**註冊函數返回時即生效**：之後開始之 `procOrm` 呼叫皆套用，已在執行中之呼叫不套用(三種函數於呼叫開始時一次取定，故於檢查函數、前處理內或等候 ORM 期間註冊者，只及於其後開始之呼叫)。執行次序為檢查、前處理、ORM 操作、後處理，同類者依註冊次序逐一執行。

```js
let so = WServOrm(ds, WOrm, url, db, { checkTimeoutMs: 5000 })

//檢查函數: 允許者須回傳 true，其他任何值皆為拒絕
so.addFunCheck(async ({ woName, userId, mode, input }) => {
    let user = await findUser(userId) //其內之外部呼叫須自帶時限
    return user.isAdmin === true || mode === 'select'
})

await so.procOrm('id-of-guest', 'users', 'save', [{ id: 'u1', name: 'n1' }]) //reject 'permission denied'
```
* **檢查函數恰回 `true`(或 resolve `true`)才放行**：其他任何值(`undefined`、`null`、`false`、`1`、`'true'`、`{ state: 'error' }` 等)一律 reject 固定字串 `permission denied`，忘記 `return` 者亦然；自身拋錯或 reject 者轉出其值。任一檢查不通過即停止，其後之檢查、前處理、ORM 操作與後處理皆不執行。沒有註冊檢查函數者直接執行(`procOrm` 本身不做授權)。
* **檢查函數之時限** `opt.checkTimeoutMs`(建構 `WServOrm` 時給，毫秒整數 1 至 2147483647，預設 10000，每個檢查函數各自計時)：逾時未落定者 reject `permission denied`，其後之結果捨棄。時限無法中斷同步執行中之函數(整個行程此時被佔住)；逾時後該檢查函數仍在執行，其自身之副作用不受本套件控制，故其內之外部呼叫(查詢、HTTP 請求等)須由使用端自帶時限。前處理、後處理與 ORM 操作不設時限。
* 註冊時傳入之 `f` 不是函數者拋 `Error`(如 `addFunCheck needs a function, but got undefined`)；`addFunCheck` 另令該實例之 `procOrm` 一律 reject 該訊息，使註冊失敗不致成為沒有檢查。
* 已移除之 `opt.onTrace`(原用於通知生效)仍以第 2 參數傳入者拋 `Error` `invalid opt.onTrace of addFunCheck: must be removed, functions take effect immediately`(函數名依實際；`addFunCheck` 同樣令該實例之 `procOrm` 一律 reject)；讀取 `onTrace` 即拋錯者視同仍給，讀取時之錯誤不轉出。第 2 參數之其他值不使用，故可寫 `[f1, f2].forEach(so.addFunCheck)`。

## Installation

### Using npm(ES6 module):
```alias
npm i w-serv-orm
```

#### Example for server:
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-serv-orm/blob/master/g-mOrm.mjs)]
```alias
// import WOrm from 'w-orm-mongodb/src/WOrmMongodb.mjs' //自行選擇引用ORM
import WOrm from 'w-orm-lowdb/src/WOrmLowdb.mjs' //自行選擇引用ORM
import ds from './schema/index.mjs' //先行建置schema
import WServOrm from './src/WServOrm.mjs'

// //st
// let st = {
//     dbUsername: 'username',
//     dbPassword: 'password',
//     dbName: 'wservorm',
//     dbIP: 'localhost',
//     dbPort: 27017,
// }

//url, db
// let url = `mongodb://${st.dbUsername}:${st.dbPassword}@${st.dbIP}:${st.dbPort}`
// let db = st.dbName
let url = './db.json'
let db = 'worm'

//WServOrm
let r = WServOrm(ds, WOrm, url, db)
console.log(r) //回傳server用orm相關函數
// => {
//   backup: [AsyncFunction: backup],
//   recover: [AsyncFunction: recover],
//   woItems: {
//     tests: EventEmitter {
//       _events: [Object: null prototype] {},
//       _eventsCount: 0,
//       _maxListeners: undefined,
//       select: [AsyncFunction: select],
//       insert: [AsyncFunction: insert],
//       save: [AsyncFunction: save],
//       del: [AsyncFunction: del],
//       delAll: [AsyncFunction: delAll],
//       selectGfs: [AsyncFunction: selectGfs],
//       insertGfs: [AsyncFunction: insertGfs],
//       delGfs: [AsyncFunction: delGfs],
//       delAllGfs: [AsyncFunction: delAllGfs],
//       [Symbol(kCapture)]: false
//     }
//   },
//   closeAll: [AsyncFunction: closeAll],
//   withTabLocks: [AsyncFunction: withTabLocks],
//   guardWrite: [AsyncFunction: guardWrite],
//   addFunCheck: [Function: addFunCheck],
//   addFunPreProcessing: [Function: addFunPreProcessing],
//   addFunPostProcessing: [Function: addFunPostProcessing],
//   procOrm: [AsyncFunction: procOrm]
// }

// export default r
```

## 用法
以Node.js執行ES module;資料庫後端用 `w-orm-lowdb`(須另行安裝),於工作目錄寫出 `db.json`.

```alias
import WOrm from 'w-orm-lowdb/src/WOrmLowdb.mjs' //自行選擇w-orm系列之後端
import WServOrm from 'w-serv-orm/src/WServOrm.mjs'

//ds: 各資料表之欄位清單(keys); 欄位含userId、timeCreate、userIdUpdate、timeUpdate者寫入時自動填稽核值
let ds = {
    users: {
        keys: ['id', 'name', 'userId', 'timeCreate', 'userIdUpdate', 'timeUpdate'],
    },
}

let { procOrm, closeAll } = WServOrm(ds, WOrm, './db.json', 'demo')

//procOrm(操作者, 表名, 操作, 數據); 本套件不做授權, 開放給前端時由開放處把關
await procOrm('amy', 'users', 'insert', [{ id: 'u1', name: 'peter' }]) //主鍵已存在者略過
await procOrm('bob', 'users', 'save', [{ id: 'u1', name: 'rosemary' }])
let [r] = await procOrm('amy', 'users', 'select', { id: 'u1' })
console.log(r.name, r.userId, r.userIdUpdate)

await closeAll()

// => rosemary amy bob
```

## Breaking changes

* **2026-12-31(自訂型別標籤之契約與刪除列、選項提示之原因；晚於 1.1.100)**。原因：下列行為與本文件所寫不符。
  * **`guardWrite` 之 `contract` 以存取器提供 `Symbol.toStringTag` 者**：
    * Before：執行該存取器，依其值 reject `invalid contract: unsupported key` 或 `invalid contract: need an object`；存取器拋錯者 reject 該錯誤。
    * Now：不執行該存取器。存取器在 `contract` 本身者 reject `invalid contract: unsupported key`，在其原型上者 reject `invalid contract: need an object`。
    * What to do：契約只給文件所列之鍵；以整句比對錯誤者改用新文字。
  * **帶 `mustExist` 之 `del`，不是一般物件之列(`Date`、`Error` 等)而主鍵為有限數字**(主鍵欄為字串型或型別未知之資料表)：
    * Before：交 ORM 與存在檢查所用之主鍵為數字。
    * Now：為該數字之字串形式，與 `mix` 之 `del` 相同。
    * What to do：不必修改。
  * **刪除列以存取器提供 `Symbol.toStringTag` 者**(`del`)：
    * Before：執行該存取器；其值為 `'Object'` 或不是字串者視為一般物件，帶 `mustExist` 時複製全部自有屬性。
    * Now：刪除之前不執行該存取器，一律不視為一般物件：帶 `mustExist` 時交 ORM 者只含主鍵。未帶 `mustExist` 而給單一物件(不在陣列內)者，刪除之後核對結果時仍會執行，不影響刪除與回傳。
    * What to do：不必修改；自製 ORM 之 `del` 讀取主鍵以外之欄位者，改傳沒有自訂標籤之物件。
  * **`opt.checkTimeoutMs` 讀取時拋錯者之提示**(`opt.debug` 為 `true`)：
    * Before：交 `opt.funLog` 之 `reason` 為 `'invalid'`。
    * Now：為 `'unreadable'`。
    * What to do：依 `reason` 分類提示者改列入 `'unreadable'`。

* **2026-12-29(沒有給任何欄位之列、執行中註冊之擴充函數、失敗之診斷；晚於 1.1.98)**。原因：下列行為與本文件所寫不符。
  * **沒有給任何欄位之新增與更新**(`insert`、`save` 之 `{}` 與 `[{}]`，`mix` 之 `add`、`diff` 之 `[{}]`)：
    * Before：資料表之 `keys` 含稽核欄位者，`{}` 亦加上稽核欄位與主鍵而寫入一列；沒有稽核欄位者，`[{}]` 由 ORM 自補主鍵寫入一列(如 `w-orm-lowdb`)，而回傳之 `id` 為 `undefined`。
    * Now：有無稽核欄位之資料表相同。`{}` 為沒有資料，不寫入，resolve `{ id: undefined }`；`[{}]` 為一列沒有主鍵之資料，加上稽核欄位後寫入，主鍵欄為字串型或型別未知之資料表並補主鍵而回傳之(其餘資料表不補，回傳之 `id` 為 `undefined`)。
    * What to do：以 `{}` 建立只有稽核欄位之列者改給 `[{}]`，或自帶主鍵，或給 `{ id: undefined }`。
  * **執行中註冊之擴充函數**(`addFunPreProcessing`、`addFunPostProcessing`)：
    * Before：於檢查函數、前處理內或等候 ORM 期間註冊者，套用於同一次呼叫之後續階段。
    * Now：只套用於註冊之後開始之 `procOrm` 呼叫。
    * What to do：於呼叫之前註冊；依該次呼叫而異之處理，寫在已註冊之函數內。
  * **`mix` 之 `del` 含 `null` 或 `undefined`**：
    * Before：reject `failed to process input`，`diff` 不執行。
    * Now：同其他無效之列，`diff` 照常執行，其後以位置 reject，如 `failed to delete data: data[0]`。
    * What to do：比對舊文字者改用新文字。
  * **帶主鍵而不是一般物件之刪除列**(`Date`、`Error`、陣列等，用於 `mix` 之 `del` 與帶 `mustExist` 之 `del`)：
    * Before：原物件交 ORM，等候期間改動其 `id` 者刪除改動後之主鍵。
    * Now：交 ORM 者為只含主鍵之新物件(陣列則為只帶主鍵之空陣列)，依取得時點之主鍵刪除。
    * What to do：不必修改；自製 ORM 之 `del` 讀取主鍵以外之欄位者，改傳一般物件。
  * **`guardWrite` 之 `contract`**：
    * Before：檢查與比對各讀取一次；以存取器提供之欄位每次讀取之值不同者，比對所用不是檢查過之契約。
    * Now：各鍵只讀取一次。
    * What to do：不必修改。
  * **失敗之診斷輸出**：
    * Before：`genTestData` 失敗，與 `WServOrm` 實例上之 `backup`、`recover` 因 ORM 拋錯或備份內容無效而失敗者，沒有診斷輸出。
    * Now：各輸出一行 `genTestData catch`、`backup catch`、`recover catch`；所拋之錯誤不變。
    * What to do：以診斷則數判斷者須計入新增之標籤。
  * **`getSettings`**(內部檔)：
    * Before：設定檔之欄位無效者，一律拋 `failed to read settings file`；`dbIP` 為 IPv6 位址者組出無法解析之網址。
    * Now：欄位無效者拋 `invalid st.<欄位名>`(如 `invalid st.dbPort`)，只有讀檔與解析失敗才拋 `failed to read settings file`；帳號或密碼含無法編碼之字元(孤立代理字元)者為該欄位無效。IPv6 位址(如 `::1`)加方括號組入網址，已帶方括號者不重複加。
    * What to do：比對舊文字者改用新文字。
  * **`opt.ormOpt`**(新增，見〈ORM options〉)：
    * Before：不採用。
    * Now：交給各資料表之 ORM 建構；給了而不是一般物件者拋錯。
    * What to do：不必修改。

* **2026-12-28(檢查過之輸入即執行所用之輸入；晚於 1.1.97)**。原因：原於檢查之後仍讀取呼叫端之物件，呼叫端於等候期間改動者，實際執行之內容與檢查過之內容不同。
  * **輸入之取得時點**(`procOrm` 之 `opt`、`mix` 之 `del` 與 `diff`、帶 `mustExist` 之 `del`、`withTabLocks` 之 `tableNames`、`guardWrite` 之 `tables`、`baseline`、`contract`)：
    * Before：等候期間(檢查函數執行中、等候表鎖、`read` 讀取中、`mix` 之新增、刪除執行中)原地改動這些物件者，採用改動後之內容；`mix` 之 `diff` 於此期間被清空者，不寫入而仍回報成功。
    * Now：依取得時點之內容執行(見〈`withTabLocks` 與 `guardWrite`〉之〈輸入之取得時點〉)，其後之改動不影響該次呼叫。
    * What to do：一般用法不必修改；有意於等候期間改動者，改為呼叫之前備妥，資料列則於 `addFunPreProcessing` 改寫。
  * **`checkOptRemoved` 與 `WServOrm` 對已移除設定之檢查**：
    * Before：`opt` 為類別實例、函數、陣列，或以原型繼承而得 `useCheckUser`、`getUserById`、`useExcludeWhenNotAdmin` 者亦拋 `Error`。
    * Now：只看一般物件之自有屬性，其餘視為未給而不拋錯，與 `WServOrm` 對其他選項之認定相同。
    * What to do：包裝層之 `opt` 改用一般物件；不是一般物件者，其全部選項原本就不被 `WServOrm` 採用。
  * **`getDb.recover` 之 `opt.fdModels` 為純空白字串**：
    * Before：以該空白字串為資料夾名輸出模型檔。
    * Now：於讀檔與寫入之前 reject `invalid opt.fdModels: must be a non-blank string`。
    * What to do：給有內容之路徑，或不給而採預設 `./models`。
  * **條件(find)內之函數值與 Symbol 值**：
    * Before：條件之字串總長超過 4,000,000 碼元，或執行環境沒有 `structuredClone` 時，由後端拒絕而得 `failed to select data`、`failed to delete data`。
    * Now：一律於查詢與刪除之前 reject `invalid find of select, unsupported irregular object or array`(`delAll` 同)。
    * What to do：以整句比對者改用新文字。
  * **`mustExist` 之存在檢查**：
    * Before：庫內有沒有 `id` 或 `id` 為 `null` 之列時，主鍵為字串 `'undefined'`、`'null'` 之輸入視為存在。
    * Now：庫內之列只認有效主鍵，上述輸入 reject `rowNotFound`。
    * What to do：不必修改。
  * **前處理回傳物件之 `input`**：
    * Before：讀取兩次；讀取時拋錯者原樣轉出。
    * Now：只讀取一次；讀取時拋錯者同前處理拋錯，錯誤內之連線憑證已遮罩。
    * What to do：不必修改。
  * **模型產生器(`opt.genModelsByTabs`)所收之 `tabs`**：
    * Before：資料表名為 `__proto__` 者不在其內。
    * Now：各資料表皆在其內。
    * What to do：不必修改。

* **2026-12-24(沒有明確放行、沒有明確回報成功者一律拒絕；晚於 1.1.94)**。原因：原行為於「檢查函數忘記回傳」「鍵名拼錯」「ORM 沒有回報結果」時當成通過，呼叫端得不到任何錯誤。
  * **檢查函數之結果**：
    * Before：只有拋錯或 reject 才擋，其他回傳值皆放行。
    * Now：等候後恰為 `true` 才放行，其餘 reject `permission denied`。
    * What to do：每個 `addFunCheck` 之函數於放行時 `return true`。
  * **檢查函數之時限**：
    * Before：無時限。
    * Now：`opt.checkTimeoutMs`，預設 10000 毫秒，逾時視為拒絕(`permission denied`)。
    * What to do：檢查需較久者設較大之值。
  * **擴充函數之生效**：
    * Before：註冊約 1 毫秒後生效，以 `opt.onTrace` 通知。
    * Now：註冊函數返回即生效；帶 `opt.onTrace` 者拋 `Error`。
    * What to do：刪除 `onTrace` 與等待；註冊要放在希望生效之呼叫之前。
  * **`guardWrite` 之鍵**：
    * Before：未知鍵忽略；有 `contract` 而沒有 `baseline` 者不比對；存取器屬性照常讀取。
    * Now：三者皆 reject。
    * What to do：改正鍵名；有意不比對者寫 `baseline: undefined`。
  * **等候表鎖**(`withTabLocks`、`guardWrite`)：
    * Before：無上限。
    * Now：`opt.lockWaitMs`，預設 600000 毫秒，逾時 reject `lockWaitTimeout`，該次沒有寫入。
    * What to do：處理 `lockWaitTimeout`(可重試)；鎖內工作較久者設較大之值；鎖內之外部呼叫自帶時限。
  * **ORM 之回傳**：
    * Before：只有 `ok` 為 0 才算失敗。
    * Now：沒有回報 `ok` 為 1 即失敗；`save` 只收到 `[{}]` 而該表無稽核欄位可補者(沒有寫入任何一筆)亦為失敗。
    * What to do：自製或替身 ORM 依 w-orm 規格回傳：`insert`、`delAll` 為 `{ n, ok: 1 }`，`save`、`del` 為等長之陣列且每筆含 `ok: 1`。
  * **`procOrm` 之失敗訊息**：
    * Before：含主鍵、表名、模式(如 `failed to save data: id[<主鍵>]`、`can not find table[<表名>] in ORM`、`invalid mode: <值>`)。
    * Now：只含位置 `data[k]` 與固定文字(`failed to save data: data[1]`、`can not find table in ORM`、`invalid mode: must be select, insert, save, del, delAll or mix`)。
    * What to do：以位置對回送出之列；比對舊文字者改用新文字；主鍵由 `funLog` 之細節取得。
  * **`mix` 之整批失敗**：
    * Before：只列該步驟(如 `failed to update data`)，先前步驟之逐筆失敗不列；ORM 函數同步拋錯者為 `failed to process input`。
    * Now：併入先前步驟之逐筆失敗，依步驟之序以 `; ` 相接(如 `failed to delete data: data[1]; failed to update data`)；ORM 函數同步拋錯或回傳不是 Promise 者，同為該步驟之整批失敗(`failed to insert data`、`failed to delete data`、`failed to update data`)。
    * What to do：以整句比對者改為以 `; ` 切開後逐段判斷。
  * **`logDetail`、`funLog` 型別不對**：
    * Before：`WServOrm` 建構時拋 `Error`。
    * Now：取預設。
    * What to do：設 `opt.debug: true` 可得提示。
  * **`opt` 不是一般物件**(`WServOrm`、`getDb`、`genTestData`、`getSettings`)：
    * Before：類別實例與以原型繼承之選項可讀到。
    * Now：`opt` 須為一般物件，否則整個視為未給且沒有提示；`getDb.recover` 則於讀檔與寫入之前 reject `invalid opt: must be a plain object`。
    * What to do：改傳一般物件。`{ ...cfg }` 只含 `cfg` 自有之可列舉鍵，由類別方法、getter 或原型提供者會遺失而不報錯，須逐鍵寫出，函數以箭頭函數包住以保留 `this`：`{ ...cfg, logDetail: cfg.logDetail, funLog: (...args) => cfg.funLog(...args) }`。由 `cfg` 提供之檢查函數亦須逐一寫出：`addFunCheck((...args) => cfg.check(...args))`；漏列檢查函數者等於未註冊檢查，請求不經檢查即執行。
  * **備份檔**(`getDb.backup`)：
    * Before：檔名到秒，同秒覆寫；表讀不到資料仍寫檔。
    * Now：檔名到毫秒加亂碼(`backup-YYYYMMDDHHmmssSSS-亂碼.json`)；`select` 不是陣列者 reject 且不寫檔；寫檔錯誤為固定文字加 `code`。
    * What to do：以檔名規則解析時間者改規則；比對原錯誤文字者改看 `code`。
  * **還原**(`getDb.recover` 與實例上之 `recover`)：
    * Before：備份內 `data` 不是陣列者略過或原樣寫入；不等非同步之模型產生器，其失敗成為未處理之拒絕而照常寫入；讀檔失敗轉出系統錯誤之原文(含路徑)。
    * Now：`data` 不是陣列者寫入前 reject；等模型產生器完成才寫入，其失敗者不寫入任何一表；讀檔失敗改為固定文字 `failed to read backup file` 加 `code`。
    * What to do：`data` 不是陣列者重新產生該備份檔；比對讀檔錯誤之原文者改看 `code`。
  * **還原寫入中途之 ORM 錯誤**(`getDb.recover` 與實例上之 `recover`)：
    * Before：`insert`、`createStorage` 拋出或 reject 之值原樣轉出，看不出是哪一張表、先前寫入了哪些表。
    * Now：一律為 `Error`，訊息列出失敗之表與先前已寫入之表(`failed to recover data into table[<表名>]: ...`、`failed to create storage for table[<表名>]: ...`)，原錯誤在 `cause`。
    * What to do：以原錯誤之類別、`code` 或訊息判斷者改讀 `err.cause`。
  * **測試資料寫入之 ORM 錯誤**(`genTestData` 之 `funTest` 模式)：
    * Before：`save` 拋出或 reject 之值原樣轉出，看不出是哪一張表。
    * Now：一律為 `Error`，訊息列出失敗之表(`failed to write test data into table[<表名>]: ...`)，原錯誤在 `cause`。
    * What to do：以原錯誤之類別、`code` 或訊息判斷者改讀 `err.cause`。
  * **`closeAll`**：
    * Before：首個失敗即停止，其餘連線未關閉。
    * Now：全部嘗試關閉後 reject 首個錯誤。
    * What to do：無。
  * **`WServOrm` 建構中途失敗**(某張資料表之 ORM 建構時拋錯)：
    * Before：先前已建立之各表 ORM 沒有關閉，且呼叫端拿不到實例而無從關閉，其檔案鎖或連線留存。
    * Now：所拋之錯誤與拋出時機不變；先前已建立而有 `close` 函數者於背景逐一關閉，關閉失敗者各輸出一則診斷(`<表>.close catch`)。
    * What to do：一般無須處理。失敗後要以同一儲存位置重新建構者，前次之關閉可能尚未完成，獨占檔案或目錄之 ORM 若無法開啟須稍後重試；自製 ORM 之 `close` 若會關閉與他處共用之連線，須自行排除。
  * **`getSettings`**(內部檔)：
    * Before：帳密原樣組入網址；埠只查是否為數字。
    * Now：帳密自動編碼；埠須為 1～65535 之整數。
    * What to do：設定檔內已自行編碼者改回原文，或改給 `dbUrl`。含 `@ : / ? # %` 等字元之帳密，使用 `w-orm-reladb` 者須為 1.1.104 以上（該版起解碼網址內之帳密）；`w-orm-mdb` 1.0.124 與更早之版本不解碼，請改給 `dbUrl`。
  * **`getDb.recover` 之 `opt.fdModels`**：
    * Before：無效時用 `./models`。
    * Now：給了而無效者 reject。
    * What to do：改正或不給。
  * **`getDb.recover` 之 `opt.bRela`**：
    * Before：不是布林者(如字串 `'true'`、數字 `1`)當成 `false`，不建表而直接寫入。
    * Now：給了而不是布林者，於讀檔與寫入之前 reject `invalid opt.bRela: must be a boolean`；`undefined`、`null` 仍為未給(`false`)。
    * What to do：給 `true` 或 `false`，或不給。
  * **實例上之 `recover` 之 `genModels`、`needCreateStorage`**：
    * Before：`needCreateStorage` 不是布林者(如字串 `'true'`、數字 `1`)當成 `false`，不建表而直接寫入；`genModels` 不是函數者當成未給，不產生模型。
    * Now：給了而型別不對者，於讀檔與寫入之前 reject `invalid needCreateStorage: must be a boolean`、`invalid genModels: must be a function`；`undefined`、`null` 仍為未給。
    * What to do：`needCreateStorage` 給 `true` 或 `false`，`genModels` 給函數，或不給。
* **2026-11-20(主鍵給了而無效者整批拒絕，不再補新主鍵；對齊 `w-orm-*` 全族規則)**：
  * `procOrm` 之 `insert`、`save`、`mix`(`add`、`diff`)，資料表之主鍵欄為字串型或型別未知者，列之 `id` 若為**給了而無效**(布林、物件、陣列、`NaN`、`±Infinity`、`BigInt`、`Symbol`、`Date`、函數、包裝物件)，原視為未提供而補新主鍵寫入(`new String('a')` 經複製成 `'a'` 寫入)，**改為於任何寫入之前整批 reject** `failed to insert data, invalid id: data[k]`(`save`、`mix` 之訊息起首見〈Rows〉)，不寫入任何一筆(含同批之有效列與未帶列)。使用端經 JSON 資料通道可送達 `true`、`false`、`{}`、`[]` 等；呼叫端若依賴「給了無效主鍵即被補新主鍵」(如把不明型別之欄位值直接當 `id` 送入)須於送入前自行改為未帶(省略 `id` 或 `undefined`/`null`/`''`)或有效主鍵。
  * **不變**：未帶者(`undefined`、`null`、`''`、無 `id` 鍵、繼承或不可列舉之 `id`)照補主鍵；有限數字依字串型主鍵欄轉為字串；非空字串原樣；主鍵欄為整數型等(本層不補值之表)原樣交後端；`del`、`mix` 之 `del`、`select`、`delAll` 不變；`woItems` 直接呼叫後端不經本層。
* **2026-10-31(公開子模組清單)**：
  * 新增公開子模組(純新增，既有行為不變)：`src/checkOptRemoved.mjs`、`src/getDb.mjs`、`src/genTestData.mjs`，連同既有之 `src/WServOrm.mjs`、`src/baseline.mjs`、`src/safeKeys.mjs`，用途、匯入路徑、匯出與穩定性承諾見〈公開子模組〉。
  * 明定 `src/` 下其餘 `.mjs` 為內部檔，不再保證穩定、不列入 Breaking changes：`getMapOrm.mjs`、`getProc.mjs` 不公開，原直接匯入此二檔以組真實 `procOrm` 者(僅下游測試)，改用 `WServOrm(ds, 替身WOrm, url, db)` 之 `procOrm`(結果等價)，探測已移除之設定改用 `checkOptRemoved`；本套件之程式行為未變。
* **2026-10-30(診斷輸出收斂為 wsemi 公開 API;wsemi ≥ 1.9.33)**：
  * **刪除 `src/getDiagBrief.mjs` 匯出之 `getUrlSecrets(url)`**：改為 wsemi 的 `getDiagSecrets({ conns: [url] })`（連線字串〔含 `://` 或 `@`〕列為網址，其餘〔檔案型資料庫之位置〕列為儲存路徑，與舊函數結果相同）。原深層匯入 `w-serv-orm/src/getDiagBrief.mjs` 取 `getUrlSecrets` 者（w-web-task 之 `server/genDiag.mjs`、w-web-perm 之 `server/maskRaw.mjs`）須改用 `getDiagSecrets({ conns })`；`getDiagBrief.mjs` 為本套件內部檔，不再提供給下游。
  * **公開 `SAFE_KEYS`**：`import { SAFE_KEYS } from 'w-serv-orm/src/safeKeys.mjs'`（用途與用法見〈公開 `SAFE_KEYS`〉）。
  * 本套件不再匯入 wsemi 之底線內部檔（`_diagKit.mjs`）：`isProxy` 改用 wsemi 公開之 `wsemi/src/isProxy.mjs`，描述子與自有鍵判斷改用內建 `Object.getOwnPropertyDescriptor`、`Object.prototype.hasOwnProperty.call`。
* **2026-10-29(診斷輸出改用 wsemi 共用模組;wsemi ≥ 1.9.31)**：
  * `opt.logDetail`、`opt.funLog` 之細節**開始遮罩連線憑證**(舊版原樣，含 `getSettings` 之 `dbPassword`)，且一律為拷貝(舊版部分站點交 `funLog` 原參照)；拷貝不再沿用使用端之原型(類別實例之副本為一般物件，錯誤之副本為內建錯誤類別)，形態標記依 wsemi `maskDiagCopy`(如 `Promise` 為 `[Promise]`、無法讀取之 `stack` 為 `[Stack unavailable]`)。
  * `logDetail` 之輸出一律為 `console.log(標籤, 細節)`：舊版 `getDb.backup`/`getDb.recover` 失敗、`getSettings` 讀取失敗之 `console.log(err)`(無標籤)改為帶標籤(`backup catch`、`recover catch`、`getSettings catch`)。
  * 摘要 `safe` 之形狀：備份還原進度由表名字串改為 `{ table: 表名 }`；`data has unsupported key`、`same id across steps` 由訊息陣列改為 `{ msgs: [...] }`；白名單外之鍵丟棄。
  * `errType` 只列內建錯誤類別名(驅動之類別名如 `MongoServerError` 改為 `Error`)；`errCode` 由樣式白名單改為 wsemi 明列之代碼集合(未明列之整數與字串不再列出，如 `ERR_DUP_KEY`、`987654321`)。
  * 對外錯誤值：外來值含本實例之連線憑證者改為副本(見〈對外錯誤值〉)；含憑證之擴充函數 reject、ORM 之 `close`/建構錯誤、`backup`/`recover`/`genTestData` 之外來錯誤，其訊息之憑證為 `***`。`recover`、`genTestData` 失敗訊息中之 ORM 回傳原文經遮罩。
  * 移除 `src/getDiag.mjs`(`getOptLog`、`getOptLogLoose`、`getDiag`、`getBriefErr`、`cpDetail` 等)；摘要函數 `getBriefFails`、`getBriefResult`、`getBriefType`、`getBriefCount` 移至 `src/getDiagBrief.mjs`。直接使用 `getMapOrm(ds, woItems, opt)` 者之 `opt.logDetail`/`opt.funLog` 型別錯誤不再拋錯(依 wsemi `getDiag` 之寬鬆讀取；型別檢核留在 `WServOrm` 建構子)。

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-serv-orm/WServOrm.html).
