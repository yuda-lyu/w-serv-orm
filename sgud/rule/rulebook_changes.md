# 規則帳本(破壞性變更紀錄、其他已知限制與 delAll 使用須知)

本檔為 `rulebook.md` 之分檔(2026-10-22 依全域 §14 整理: 各節原文逐字搬移,節號與標題不變,未刪改)。索引與共通事項(系列規格、測試與 lint 指令、站點之寫法)見 `rulebook.md`。

## 破壞性變更紀錄

- 1.1.7(`2f90d77`,2026-10-11): save、del、mix 之逐筆失敗(ok 為 0)由靜默 resolve 改為 reject;genTestData 遇逐筆失敗即拋錯.
- 1.1.8(`f42cf8e`,2026-10-12):
  - 訊息改為英文;使用端之 spec、測試若引用中文字串須同步.
  - 字串主鍵會被 clearXSS 改寫者整批拒絕.
  - 依賴 wsemi ^1.9.13: clearXSS 不再轉義數學式之 `<`、`>`,已存資料不還原.
  - 未帶主鍵者於 resolve 時回傳補出之主鍵.
  - 前處理回傳須為含 input 之物件;擴充函數註冊須為函數.
  - getDb 之 backup、recover 失敗改為 reject;backup、recover 驗證輸入與內容.
  - w-data-collector 移至 dependencies(^1.0.46).
- 1.1.9(`9b3417d`,2026-10-13):
  - 移除 useCheckUser、getUserById、useExcludeWhenNotAdmin,給予非預設值即建構拋錯.
  - procOrm 不再檢查使用者,select 不再依使用者過濾.
  - 擴充函數之參數不含 isAdmin.
  - `getProc(mapOrm)` 不再收 opt(其後恢復收 opt 以檢查已移除之設定,見下).
- 1.1.9 之後(未發布,2026-10-13):
  - 刪除 `src/getItemsFail.mjs`.深層引用者改引 w-data-collector 之 `src/getItemsFail.mjs`.
  - `getProc(mapOrm, opt)`: opt 含已移除之設定且值非未給、null、false 者拋 Error,訊息同 WServOrm(1.1.9 為靜默忽略).
  - getProc 收到非函數之 mapOrm 改為拋 Error(原回字串之 rejected Promise).
  - 新增 `src/checkOptRemoved.mjs`,可由使用端直接引用.
- 1.1.10 之後(未發布,2026-10-14;審計 run01、主控裁示 D1-D6):
  - 字串型主鍵欄(或型別未知)之有限數字主鍵改以其字串形式處置(R-ID-02): 寫入與刪除轉為字串,回報之 id 由數字變為字串(如 `123` → `'123'`);lmdb、lowdb、level、mongodb 上以數字寫入者改存為 `'123'`(原被換成 genIDSeq);select、delAll 之條件中 id 之比較運算子一併轉型(範圍比較改依字典序).
  - mix 之 add 與 del、del 與 diff 同鍵者改為整批 reject(R-MIX-01),原 resolve 而遺失資料.
  - insert、save、mix.add、mix.diff 之元素非一般物件者改為整批 reject;mix 之 add、del、diff 非陣列者 reject;delAll 之 find 非物件(且非 undefined)者 reject(R-INPUT-01).原分別寫入垃圾紀錄、回報錯亂、刪除全表.
  - 多筆批次中之空物件列改為由本套件補值並回報(R-ID-01 規則 3).
  - isPkIdString 之型別字串去參數後比對(`STRING(36)` 視為字串型).
  - 後處理之 input 之描述更正為「前處理後之 input」(行為不變).
- 1.1.11 之後(未發布,2026-10-17;審計 run01、主控裁示 D1-D4,另依外審 opus、sol 之核對結果收緊):
  - **select 之 find 若給予(非 undefined)而非純物件者改為 reject `invalid find of select, need an object`**(R-INPUT-01 規則 3).原行為: 原樣交後端,多數後端視為無條件而回全表(`null`、陣列、字串、數字、布林皆然).新行為: `null`、陣列、字串、數字、布林、函數、Date、RegExp、Map、Set、包裝物件、類別實例、`Object.create(proto)` 等 reject; `undefined`(含未給)與 `{}` 照舊為無條件.影響: 庫內盤點(w-web-api、w-web-perm、w-web-sso、w-web-task 非 dist 程式與測試,並含 w-serv-webdata、w-serv-hapi、w-runq-ws)0 處以非物件 find 呼叫真實 procOrm 之 select(w-web-api `server/procApis.mjs:23` 傳 `{}`;w-web-perm `test/unit-dataChannel.test.mjs:42` 傳 `'x'` 者為替身 procOrm);須留意者為經 JSON 傳輸之資料通道: 前端明示傳 `undefined` 者因陣列內之 `undefined` 成為 `null` 而被 reject(不帶參數或僅帶回調函數者不受影響).
  - **delAll 之 find 同改為純物件**(原為 isobj;R-INPUT-01 規則 3): 類別實例、`Object.create(proto)`、偽造 `Symbol.toStringTag` 之物件原通過而在字串型主鍵表被複製成 `{}` 刪全表,現 reject `invalid find of delAll, need an object`.
  - **find 或寫入列(insert、save、mix 之 add 與 diff)任何深度含自有 `__proto__` 鍵、存取器屬性(getter、setter)或不可讀者改為整批 reject**(R-OBJ-01 規則 3).原行為: find 之頂層 `__proto__` 鍵被靜默丟棄(經 castIdFind 複製時改設複本之原型),寫入列頂層之 `__proto__` 鍵被靜默丟棄,**巢狀之 `__proto__` 鍵則原樣存入**(wsemi 之 cloneDeep 以 defineProperty 保留);存取器屬性被呼叫 getter 讀取(讀兩次令檢查與使用之值可不同,getter 拋錯時以原例外 reject 並回顯其值).影響: 正常呼叫端(JSON 資料)0 影響;已存入含巢狀 `__proto__` 之資料者,select 後修改再 save 會整批 reject;行程內以 getter/setter 定義欄位之物件改為 reject.
  - 具非負整數 `length` 鍵之 find 與寫入列改為依其自有鍵處置(R-OBJ-01 規則 1、2): 修正缺陷,非破壞性變更; 原行為見該規則.曾依賴「`length` 欄之列被改寫、find 之條件被丟棄」者(不應存在)行為改變.
  - **woName 非 woItems 之自有字串屬性者改為以固定字串 reject `can not find table[<woName>] in ORM`**(R-INPUT-01 規則 5,run02).原行為: `__proto__`、`constructor`、`toString`、含 `.` 之路徑(如 `tests.select`)取到非 ORM 之值,以 TypeError 物件 reject;非字串之 woName(數字、陣列等)依 lodash get 之強制轉換可能命中同名資料表(如數字 1 命中表 `'1'`),現一律 reject(`can not find table[] in ORM`).影響: 資料表名恆為 ds 之字串鍵,正常呼叫端 0 影響;ds 之鍵含 `.` 者照常.
  - **mapOrm 之非字串例外一律轉為固定字串 `failed to process input`**(R-ERR-01 規則 5,run02 外審後).原行為: 使用端物件之 Proxy 陷阱拋錯、已撤銷之 Proxy、`mode` 為物件(`invalid mode: ${mode}` 之字串轉換拋 TypeError)、`util.inspect.custom` 拋錯、循環或共用子結構使遞迴爆堆疊、woItems 之非 ORM 值等,以 Error 物件(或被拋出之字串等原值)reject.影響: 僅行程內非常規輸入,正常呼叫端 0 影響.
  - **isPlainObj 改為 lodash isPlainObject 式判準**(R-INPUT-01 規則 3): `Object.create(Object.create(null))` 等原型為 null 原型之一般物件原通過而在字串型主鍵表被複製成 `{}`(delAll 刪全表,外審 opus 二輪 F2 以真 lowdb 實測),現 reject.insert、save 之輸入陣列與 mix 之 add/del/diff 屬性為存取器者 reject(R-OBJ-01 規則 3).recover 以自有屬性驗證 name(R-DB-01).getWoItems 以 defineProperty 建表.
  - **find 之巢狀深度超過 64 個容器層者改為以固定字串 reject `invalid find of <mode>, too deep`**(R-OBJ-01 規則 5,run02).原行為: 字串型主鍵表約 1173 層 `$and`(約 2346 個容器)起以 RangeError 物件 reject,其餘表型態原樣交後端.影響: 合理查詢最深約 7 個容器,0 影響.

- 1.1.13 之後(未發布,2026-10-19;第 33 項批 3,w-orm 系列條件白名單):
  - **select、delAll 之條件中 `$not`、`$all`、`$nor` 內之數字主鍵不再轉為字串**(R-WL-01 規則 3,R-ID-02 規則 2).此三者在系列白名單外,w-orm-lmdb、level、lowdb、mongodb、postgresql、reladb(及 mdb 發布後)皆整批 reject,經本套件則以固定字串 `failed to select data`、`failed to delete data` 回傳,原轉型分支不可達而移除.影響: 使用端若仍以這些運算子查詢,於各後端收緊後本來就被 reject;尚未收緊之後端(舊版)上,字串型主鍵表以數字查詢 `$not` 內之 id 將對不上.庫內呼叫端 0 處使用(dspec〈一之二〉).
  - 其餘行為不變: 錯誤型別、訊息、轉型範圍(白名單內 `$eq $ne $gt $gte $lt $lte $in $nin` 與 `$and`、`$or` 巢狀)、find 之純物件、`__proto__`、存取器、深度檢查皆同.
  - 文件: `WServOrm.mjs` 類別 JSDoc 與 README 增「條件(find)」與 delAll 使用須知(使用者 2026-10-17 裁示).
  - **select、delAll 之 find 內有下列者,改為以固定字串整批 reject**(R-OBJ-01 規則 6,2026-10-19 第 2 次執行,主控裁示修 F1;經 sol 與 Argon 三輪外審修正): Symbol 鍵、不可列舉鍵(`invalid find of <mode>, unsupported symbol key or non-enumerable property`);Proxy(含已撤銷者、原型為 Proxy 者)、帶 `Symbol.toStringTag` 者(自有或繼承,含 Map、Set 等內建品牌物件)、內建品牌物件(含原型被改為 null 者)、巢狀之非純物件(類別實例、偽原型)、有空洞/額外屬性/不可列舉元素之陣列、帶自有屬性之 Date、函數值、Symbol 值(`invalid find of <mode>, unsupported irregular object or array`).原行為: 字串型主鍵表之複本洗掉這些結構,令白名單版後端本會 reject 之條件變成較寬或無條件(頂層既有鍵全為不可列舉者 delAll 刪全表;原型改為 null 之 Map 作 find delAll 刪全表;空洞陣列之繼承索引、帶標籤之函數、繼承之標籤 getter 使查詢與刪除對象改變;檢查途中之 Proxy 陷阱或 constructor getter 可清空已檢查之條件);其餘表型態原樣交後端,由後端 reject.影響: 僅行程內非常規輸入,JSON 資料通道無法產生,正常呼叫端 0 影響.**注意行為變更**: ①Proxy(陷阱不拋錯者)原通過(後端亦接受),現一律 reject(無法保證檢查之值即使用之值)——以 Proxy 包裝之條件(如 Vue 響應式物件)與 Mongoose/Sequelize 文件等類別實例須先轉為純物件(如展開運算子或 `JSON.parse(JSON.stringify(…))`); ②稀疏陣列、函數值、Symbol 值、帶自有屬性之 Date 原由後端 `failed to select data` 拒收或通過,現以上述固定字串; ③`Array.isArray` 為真但原型帶標籤或原型為 Proxy 之陣列、標籤為 getter 之陣列,後端本接受,現 reject(fail-closed 超集).跨 realm 之純物件照常(字串型主鍵表之複製位置被複製為本 realm 物件,其餘位置由後端決定).寫入列不變.
- 1.1.15 之後(未發布,2026-10-20;第 82 項,Argon 外審第三輪 A-07、B-02 與核實時另發現之 F5、F6;主控裁示 Q1(a)、Q2(a)、Q3(a)、Q5 100,000、Q6 修、Q7 獨立發布): **全部僅行程內(直呼)呼叫端可達,JSON 資料通道不可達; JSON 來源之一般輸入零差異**(以 HEAD 與修正後對 180,000 組隨機 JSON 輸入逐組比對 reject/resolve 值與 ORM 實收實參,0 diffs).
  - **寫入列(insert、save、mix.add、mix.diff)與 del、mix.del 列之 `id` 只認自有可列舉之資料屬性**(R-OBJ-01 規則 7 ①、R-ID-02 規則 4 續): 不可列舉/繼承/經存取器之有限數字 id 原被轉為自有字串 id 寫入(字串型/未知型主鍵表),getter 於檢查後被執行(可寫入含巢狀自有 `__proto__` 之欄位); 現視為未提供 → 寫入列補主鍵(當時同直呼後端; 2026-11-20 w-orm-lowdb 1.0.72 起後端對繼承之非字串 id 曾改為拒絕,見 R-OBJ-01 規則 7 之第 557 項之註; 1.0.73 起後端亦視為未帶而補主鍵,與本層同口徑,見第 569 項之註),getter 不被執行; del 與 mix.del 列之此類 id 不再被本層轉字串,原樣交後端.mix 同鍵比對不再誤拒不可列舉/繼承之 id.
  - **寫入列頂層為 Proxy、原型鏈有 `Symbol.toStringTag`、內建品牌物件者,改為整批 reject `failed to <insert|save|update> data, unsupported irregular object or array: data[k]`**(R-OBJ-01 規則 7 ②; 取代: Proxy 列通過〔陷阱被執行 14~17 次〕或陷阱拋錯時 `unreadable value`/`failed to process input`; 帶標籤之列 `not an object`; 原型為 null 之 Map 等通過並寫入垃圾列).類別實例含自有欄位之 DTO、`Object.create(proto)`、跨 realm 之列照收(主控裁示 Q1(a)).測試 P04、C02 預期隨之更新.
  - **批次容器(insert、save、del 之輸入陣列,mix 之 add、del、diff)為 Proxy、原型鏈有標籤、或有空洞者,改為整批 reject**(`unsupported irregular object or array` / `unsupported sparse array: data[k]`,R-INPUT-01 規則 1、2): 原空洞容器於 insert、save 為 `not an object: data[k…]`〔並為每個空洞配置物件,稀疏巨陣列 OOM〕、於 del 原樣交後端; 偽造標籤之類陣列容器與空洞索引在原型上帶資料之陣列原可繞過 R-OBJ-01 規則 3(含巢狀自有 `__proto__` 之列被寫入).偽造標籤之類陣列物件改視為單一列(insert、save、del)或回 `need the result object of ltdtDiffByKey`(mix).
  - **列內巢狀陣列有空洞者,改為整批 reject `unsupported sparse array: data[k]`**(R-OBJ-01 規則 7 ⑤): 原通過(並於 clearXSS 被展成密陣列),稀疏巨陣列使逐索引迴圈近乎不終止.
  - **mix.del 列之 id 為存取器、繼承、或列為 Proxy/帶標籤者,改為整批 reject `failed to delete data, unsupported irregular object or array: data[k]`**(R-MIX-01 規則 6).
  - **find: 最長路徑超過 64 個容器(共用子結構)、有循環、展開後容器數超過 100,000 者,改為固定字串 reject `too deep` / `too large`**(R-OBJ-01 規則 5 續,所有表型態): 原共用子結構通過(指數型 DAG 於字串型主鍵表展開 2^k 個物件,`--max-old-space-size=256` 下 k=22 即 exit 134); 原循環於字串型主鍵表為 `failed to process input`、其餘表型態原樣交後端.合理之重用同一子條件於多處不受影響.
  - **(外審 sol 與 minimax 第一輪後追加)**批次容器之索引為存取器者、函數型列(自有標籤之函數、callable Proxy)、mix 之 input 為 Proxy 或帶標籤者、mix.del 列之 id 為不可列舉者,皆改為整批 reject(固定字串); 已撤銷之 Proxy 作批次容器改為容器層固定訊息(原 `failed to process input` 或放行至 ORM); mix 之 add、del、diff 只取 input 之自有資料屬性(繼承者不取); 原型鏈長度逾 65 個物件之物件或陣列於 find 與寫入列視為不乾淨; 稽核欄位改以 defineProperty 寫入(類別 DTO 原型上之 setter 不再被執行); mix 之 diff 先於 del 步驟 adjustData(整批性之 `failed to adjust data` 改為發生於任何寫入之前); find 之展開上限改計物件數(不含陣列). 皆為病態/非 JSON 輸入,JSON 來源之一般輸入零差異(S08、以 HEAD 與最終程式對 180,000 組隨機 JSON 輸入逐組比對 0 diffs).
  - 影響與盤點: 以上皆為病態/非 JSON 輸入,庫內無此用法; 下游 w-web-sso、w-web-perm、w-web-api、w-web-task 之直呼輸入盤點(2026-10-20 子代理 Explore 對各 repo 之 `server/`、`src/`、g_ 腳本、`test/`、`spec/` 取證腳本 Grep 與追溯輸入來源): Proxy、`Object.create(` 作列、Array 子類別、稀疏陣列、getter/Symbol.toStringTag 之列或容器、共用/循環結構作 find,於會進入 ORM 之輸入皆 **0 筆**(輸入來源為字面量、`funNew`/ltdtmapping/`pick` 重鑄之純物件、DB select 讀出之列、前端 JSON; perm `test/unit-validateRows.test.mjs:204,211` 之偽陣列只餵檢查函數、不入 ORM); 由 select 讀出之列原樣回灌 procOrm(perm `procCore.mjs:198`、sso `procCore.mjs:1650`)以 w-orm-lowdb 實測為純物件且 save/del 回灌通過(其餘後端之反序列化未實測).
  - 文件: README 與 `WServOrm.mjs` 類別 JSDoc 增 `too large`、`unsupported sparse array` 與寫入列的乾淨判準; 列內共用子結構之展開依賴 wsemi 第 62 項(R-OBJ-01 規則 7).

- 2026-11-20 第 568 項(未提交、未發布; 與 w-orm-* 全族第 557 項規則一對齊, 共同規則 `common-rules.md` 規則一): **主鍵「給了而無效」者整批 reject, 不再補新主鍵寫入**(R-ID-01 規則 5).
  - 修前: 字串型/未知型主鍵表之 insert、save、mix.add、mix.diff, 主鍵為布林、物件、陣列、NaN、±Infinity、BigInt、Symbol、Date、函數、包裝物件(`new Number` 等)者, 本層視為未提供而補新主鍵寫入(回報補出之 id);`new String('a')` 經複製(wsemi clearXSS 拆包)成原始值 `'a'` 當成有效主鍵寫入.其中 `true`、`false`、`{}`、`[]`、`{"a":1}`、`[1]` 可經 JSON 資料通道送達.
  - 修後: 於任何寫入之前整批 reject, 訊息 `failed to insert data, invalid id: data[k]`(save 為 `failed to save data, …`;mix 之 add 為 `failed to insert data, …`、diff 為 `failed to update data, …`,同時有誤者以 `; ` 串接), 只列位置不回顯值, ORM 一次都不被呼叫, 表內容不變(含同批之有效列與未帶列).
  - 不變: 未帶者(`undefined`、`null`、`''`、無 id 鍵、繼承或不可列舉之 id)照補主鍵; 有限數字依 R-ID-02 轉字串; 非空字串原樣; 主鍵欄為整數型等(本層不補值之表)原樣交後端; del、mix.del、select、delAll 不變(無效主鍵之刪除仍由後端逐筆 `ok:0`、本層以 `failed to delete data: <位置>` reject); `woItems` 直呼後端不經本層.
  - 影響與盤點(2026-11-20, 唯讀 Grep 對使用端之 `server/`、`src/`、`test/`): 經資料通道(JSON)可達之布林、物件、陣列, 使用端於寫入前已有前置檢查(回 `idInvalid` 類錯誤)而到不了 `procOrm`; NaN、±Infinity 無法經 JSON 送達(序列化為 null); 使用端測試中經真 `procOrm` 而送無效主鍵並期望寫入成功者 0 筆; 使用端之前置純函數與註解有「NaN、±Infinity 視為未給而由本套件補主鍵」之口徑, 於本版後不再成立(只影響直呼之 JS 呼叫端), 由使用端於其輪次處理.

- 2026-11-20 第 569 項下游配合(osv568b,未提交、未發布; `package.json` 版本與 `script.txt` 未動): `devDependencies` 之 `w-orm-lowdb` 升為 `^1.0.73`(後端主鍵只認自有可列舉之資料屬性,繼承或自有不可列舉者視為未帶而補新主鍵).**產品碼 0 改動**,只改測試期望與文件.升版後全套修前 1 案紅(`api-objcopy` A27 之直呼 reject 對照塊: 後端對繼承數字 id 不再 reject),已把「繼承數字 id」「繼承字串 id」放回以直呼為預言機並移除該對照塊,見 R-OBJ-01 規則 7 之第 569 項之註.

- 2026-12-01 第 789 項(so789,未提交、未發布; `package.json` 版本與 `script.txt` 未動): `dependencies` 之 `wsemi` 升為 `^1.9.91`(Verdaccio;lock 同步).**產品行為 0 改動**(只於 `src/baseline.mjs`、`src/getMapOrm.mjs` 之 `isPlainObj` 既有註解行尾補「不改用 wsemi 之 `isPlainObj`」之理由,行數不變).1.9.90 → 1.9.91 之核對: 本套件與共用頂層 wsemi 之 w-data-collector、w-orm-lowdb、w-package-tools 被載入之檔共用到 88 個 wsemi 檔,其中有程式改動者只有 `_fsLink.mjs`,被載入者(`fsIsFileCore`、`fsIsFolderCore`)只用其未改之 `rePipe`、`lstatOrFalse`、`isRedirectDir`;寫入類函數之路徑拒收、原子寫入家族、`getOptReader` 之改讀法皆未被本套件使用.兩處 `isPlainObj` 不換之理由見 R-BASELINE-01 規則 1 與 R-OBJ-01 規則 6 ④.

- 2026-12-01 第 798 項①(sv798,未提交、未發布; `package.json` 版本與 `script.txt` 未動): **只增測試與文件,`src/` 0 改動、h1 與匯出不變**.`test/unit-baseline.test.mjs` 新增 V00-V08(9 案)釘住 `isPlainObj` 之凍結收拒向量(欄位值與契約兩處呼叫點;7 類與 wsemi 語意不同之輸入),補 so789 所列之缺口;R-BASELINE-01 補〈凍結之收拒向量〉表並改寫已知限制.測試內新增一行 `import * as nsMod from '../src/safeKeys.mjs'`(取模組命名空間物件為輸入).

- 2026-12-24 第 1533、1538、1058 項屬本套件之部分(so1533;晚於 1.1.94;版本與 `script.txt` 未動): **沒有明確放行、沒有明確回報成功者一律拒絕**.逐條之 Before、Now、What to do 見 README〈Breaking changes〉最前一節,規則見 R-HOOK-01 規則 2、3(檢查恰為 `true` 才放行、時限、即時生效)、R-GUARD-01 規則 6-8(未知鍵、存取器、`baseline` 鍵必寫)、R-LOCK-01 規則 5(等候上限)、R-ORM-RESULT-01 規則 1、2(只認 `ok === 1`)、R-MSG-01 規則 2、3(不回顯表名、mode、主鍵)、R-DB-01 規則 2、3(備份還原).
  - 改變先前裁定者兩處: 「非契約形狀之 ORM 回傳維持不檢查」(2026-10-23)改為一律失敗;「備份檔格式外之 `data` 不修」(2026-10-17)改為寫入前 reject.
  - 選項之型別錯誤: `WServOrm` 之 `logDetail`、`funLog` 由建構時拋錯改為取預設,`opt.debug` 可得提示;例外為 `getDb.recover` 之 `fdModels`(寫入目標)與 `bRela`(是否建表,見次項),給了而無效者 reject.
  - 關閉: `closeAll` 逐一嘗試全部;`WServOrm` 建構中途失敗時於背景關閉先前已建立者,所拋之錯誤與時機不變(R-CLOSE-01).

- 2026-12-25 前項之續(晚於 1.1.94;版本與 `script.txt` 未動): 逐條之 Before、Now、What to do 見 README〈Breaking changes〉同一節.
  - 還原中途失敗一律列出失敗之表與已寫入之表: `insert`、`createStorage` 之 reject 與同步拋錯由原樣轉出改為包成 Error,原錯誤在 `cause`,讀 `err.code` 者改讀 `err.cause.code`(R-DB-01 規則 3).
  - `genTestData` 之 funTest 模式: `save` 之 reject、同步拋錯與判讀其回傳而拋錯者,由原樣轉出改為列出失敗之表之 Error,原錯誤在 `cause`(R-ORM-RESULT-01 規則 3).
  - `mix` 某步驟整批失敗而立即 reject 者,訊息併入先前步驟之逐筆失敗;ORM 函數同步拋錯或回傳不是 Promise 者同為該步驟之整批失敗(原為 `failed to process input`)(R-PERITEM-01 規則 3).
  - `getDb.recover` 之 `opt` 給了而不是一般物件者,於讀檔與寫入之前 reject;其他進入點之 `opt` 不是一般物件者(類別實例、繼承之選項)視為未給(R-DB-01 規則 3).`opt.bRela` 給了而不是布林者同樣 reject(原當成 `false` 而不建表即寫入).實例之 `recover` 之 `needCreateStorage` 不是布林、`genModels` 不是函數者同理(原當成 `false`、未給).
  - 工具路徑之原錯誤沒有訊息者,改取其 `original`、`parent` 之訊息或代碼(原只列型別),讀不到內容者略過;取得之文字再遮罩一次後才截短,其為 JSON 之物件或陣列者逐值遮罩(R-DIAG-01).
  - 讀取 `opt.onTrace` 即拋錯者視同仍給(R-HOOK-01 規則 2);ORM 回傳無法序列化者於工具路徑之訊息以固定字樣代替(R-ORM-RESULT-01 規則 3).
  - 帳本之站點改以「檔名＋函數名」書寫,不寫行號.

- 2026-12-28 so1727(晚於 1.1.97;版本與 `script.txt` 未動): **檢查過之輸入即執行所用之輸入**.逐條之 Before、Now、What to do 見 README〈Breaking changes〉最前一節.
  - 呼叫端於等候期間改動所傳物件者不再影響該次呼叫: procOrm 之 `opt`、mix 之 `del` 與 `diff`、帶 `mustExist` 之 `del`、withTabLocks 與 guardWrite 之輸入(R-SNAP-01、R-LOCK-01 規則 2、R-GUARD-01 規則 9、R-MIX-01 規則 7).
  - 放寬: `checkOptRemoved`(及 WServOrm、getProc)只看一般物件之自有屬性,類別實例、函數、陣列與繼承而來之已移除設定不再拋錯(R-AUTH-01 規則 2).
  - 收嚴: `getDb.recover` 之 `opt.fdModels` 為純空白者 reject(R-DB-01 規則 3);`mustExist` 之存在檢查只認有效主鍵(R-ONLYMOD-01 規則 3).
  - 訊息: 逾字元預算或無 `structuredClone` 時,條件內函數值與 Symbol 值由本層之固定字串拒收(原為後端拒絕之 `failed to select data`)(R-OBJ-01 規則 6 ⑥).
  - 前處理回傳之 `input` 只讀一次,讀取拋錯經 `diag.err`(R-HOOK-01 規則 3);模型產生器所收之 `tabs` 不再遺漏名為 `__proto__` 之表(R-DB-01 規則 3).
  - 判定不改程式者: `buildBaseline` 之 `order` 為 `'0x10'` 等字樣(規格字面且 h1 凍結,R-BASELINE-01 規則 5);`digestRow` 收類別實例(同上,只改 README 與 JSDoc 之敘述).

- 2026-12-29 so1838(晚於 1.1.98;版本與 `script.txt` 未動): 外審 8 條與併入之待辦.逐條之 Before、Now、What to do 見 README〈Breaking changes〉最前一節.
  - `{}` 為沒有數據,不加稽核欄位、不補主鍵、不寫入;`[{}]` 為一列資料,補主鍵與稽核欄位並回報主鍵(R-ID-01 規則 3).
  - 執行中註冊之擴充函數不套用於同一次呼叫之任何階段(R-HOOK-01 規則 3).
  - mix 之 del 含 `null`、`undefined` 者回逐筆失敗之訊息,diff 照常執行(R-PERITEM-01 規則 7).
  - 帶主鍵而不是一般物件之刪除列、`guardWrite` 之 `contract` 改為先取快照(R-SNAP-01 規則 4、4b).
  - 新增之診斷標籤: `genTestData catch`、實例之 `backup catch`、`recover catch`(R-DB-01 規則 1、R-DIAG-01 規則 1).
  - 新增 `opt.ormOpt`(R-ORMOPT-01).
  - 內部檔 `getSettings`: 欄位無效者拋 `invalid st.<欄位名>`(原一律成為 `failed to read settings file`);`dbIP` 為 IPv6 位址者加方括號組入網址;帳號或密碼含孤立代理字元者為欄位無效.
  - 判定不改程式者: `opt.debug` 之提示交 `funLog` 之引數(wsemi 之共用輸出,全庫一致),只改 README 與 JSDoc.

## 其他已知限制

- insert(含 mix 之 add 與 recover)為主鍵已存在即略過之冪等新增,回傳之 id 含被略過者.
- mix 非交易: 逐筆失敗或後段步驟整批失敗而 reject 時,前段步驟已寫入.
- procOrm 之訊息不回顯呼叫端提供之 woName、mode、主鍵與資料值(2026-12-24 so1533 起;原回顯前三者),只含位置與固定文字;工具路徑(recover、genTestData)之 Error 含表名與 ORM 回傳原文(憑證已遮罩),為伺服器端使用.
- 回報之 id 為本套件依輸入(含補值與 R-ID-02 之轉型)所得之預測,非後端之寫入結果(規格 T2 之回傳不含主鍵);後端比對規則較寬者(w-orm-mdb 之 Jet 不分大小寫、忽略尾端空白),insert 略過或 save 命中之對象可能與回報不同.
- 本套件以 id 為主鍵: 主鍵欄預設不是 id 之後端(w-orm-postgresql 預設 time)須以 `opt.ormOpt` 給 `{ pk: 'id' }`(R-ORMOPT-01),否則回報之 id 不具主鍵意義.
- schema 須與後端一致: lmdb、lowdb、level、mongodb 之資料表 id 須為字串型 pk 或不標型別;標為整數型或非 pk 者本套件不補值、不轉型,由後端自行產生主鍵,回報與實際不同.整數主鍵欄(reladb、mdb)須於 schema 標型別,否則數字會被轉為字串.
- mix 之回報為各步驟所處理之列之 id(add、del、diff 依序串接),不分是否命中.

## 〔delAll 使用須知(使用者裁示)〕

- 使用者 2026-10-17:delAll 須審慎使用、非必要不用;`procOrm`/`mapOrm` 之 delAll 相關 JSDoc 須載明:不給條件(未給、`undefined`、`{}`)即刪除全部;傳非條件物件會 reject(R-INPUT-01);各 ORM 之白名單外運算子會 reject(系列白名單,主控 dspec `w-orm系列條件語法支援盤點.md`〈一之三〉).狀態: 已套(2026-10-19,第 33 項批 3): `src/WServOrm.mjs` 類別 JSDoc 之「條件(find)」與「delAll(破壞性操作…)」兩段,及 README「Conditions (find) and delAll」節;規則見 R-WL-01 規則 5.經資料通道(w-serv-webdata)呼叫之 delAll 與此一致,不另加通道專屬限制.盤點指令: Grep `src/WServOrm.mjs`、`README.md` 搜 `delAll\(破壞性|審慎使用`.
