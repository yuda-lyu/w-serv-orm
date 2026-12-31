# 規則帳本(擴充函數、授權、實例、備份還原與相容)

本檔為 `rulebook.md` 之分檔(2026-10-22 依全域 §14 整理: 各節原文逐字搬移,節號與標題不變,未刪改)。索引與共通事項(系列規格、測試與 lint 指令、站點之寫法)見 `rulebook.md`。

## R-HOOK-01 擴充函數之註冊與呼叫契約

- 狀態: 已套(1.1.8;1.1.9 參數移除 isAdmin;2026-12-24 so1533 改為即時生效與「恰為 `true` 才放行」,晚於 1.1.94).
- 單一擁有者: `src/getProc.mjs` addFun(`opt.onTrace` 之判定為 hasOnTrace)、runCheck、procOrm.
- 規則:
  1. 屬於各實例;註冊須為函數,否則註冊時拋 Error(addFunCheck 另見 R-ERR-01 規則 4).
  2. **註冊函數返回時即生效**(同步推入該實例之陣列,不經計時器): 之後開始之 procOrm 呼叫皆套用,已在執行中者不套用(規則 3 之快照).原延後 1 ms 生效: 註冊後立即到來之請求不受檢查而放行,且沒有任何訊息.已移除之 `opt.onTrace` 仍以第 2 參數(一般物件)傳入者拋 Error(R-COMPAT-01 規則 3;靜默忽略會使等待其通知者永遠等不到),`addFunCheck` 另推入恆 reject 之守門函數(同註冊非函數);`undefined`、`null` 與非一般物件之第 2 參數(如 `forEach` 之索引)不看.`opt.onTrace` 只讀一次;**讀取拋錯(getter、Proxy 之陷阱)或 `opt` 無法判讀者(已撤銷之 Proxy 等,wsemi `getOptReader(…).opt` 為 `unreadable`)視同仍給了 `onTrace`**,走同一分支: `addFunCheck` 先推入守門函數,再拋同一固定訊息,不外流讀取時之錯誤(原樣拋出者守門函數未推入,使用端吞掉註冊之例外時該實例即沒有檢查).
  3. 呼叫順序:
     - check(`runCheck`): 依註冊次序逐一呼叫,任一不通過即停止,其後之 check、前處理、mapOrm、後處理皆 0 次.三要件: ①**等候後恰為 `true` 才放行**,其他任何值(`undefined`、`null`、`false`、`1`、`'true'`、`{ state: 'error' }`、`new Boolean(true)` 等)一律 reject 固定字串 `permission denied`;②**時限** `opt.checkTimeoutMs`(每個 check 各自計時,wsemi `pmTimeout`,預設 10000,1 至 2147483647 之整數,無效者取預設),逾時亦 reject `permission denied`,其後之結果捨棄;③自身拋錯或 reject 者轉出其值(經 `diag.err`),帶 `code: 'TIMEOUT'` 者亦然,以 `pmTimeout` 之觀察回調分辨是否為本套件之逾時,不看錯誤之代碼.時限無法中斷同步執行中之函數,逾時後該函數仍在執行,使用端須於其內自帶時限(README、JSDoc 已載明).診斷 `addFunCheck denied`、`addFunCheck timeout` 之標籤與摘要不含表名(此時尚未驗證,為呼叫端輸入)與回傳值.
     - 前處理: 逐一呼叫;回傳須為含 input 之物件,否則 reject.回傳物件之 `input` 只讀取一次,讀取即拋錯者同前處理拋錯(經 `diag.err`)(R-SNAP-01).
     - mapOrm.
     - 後處理: 逐一呼叫;output 為前一個之回傳值.
     - **三階段之函數清單於 procOrm 開始時一次取快照**(2026-12-29 so1838,晚於 1.1.98): 其後註冊者,不論於檢查函數、前處理內或等候 ORM 期間,皆不套用於該次呼叫,只套用於之後開始之呼叫.原於各階段開始時各取一次,較早階段內註冊者會套用於同一次呼叫之後續階段.
  4. 各函數收到新建之參數物件: check、前處理為 `{woName, userId, mode, input}`;後處理另含 `output`.每個 check 亦各收一個新建者: 前一個 check 改寫 `userId`、`mode`、`woName`、`input` 不影響其後之 check、前處理與交給 ORM 之操作.
  5. 後處理之 input 為前處理後之 input(無前處理者即呼叫端傳入者),不含本套件之補值與 R-ID-02 之轉型;output 為 mapOrm 之回報(含補出與轉型後之主鍵).1.1.10 之前之 JSDoc 與本條原寫「呼叫端傳入者」,與 `src/getProc.mjs` 之前處理迴圈(input 依序被前處理之回傳取代)不符,1.1.10 之後更正.
- 測試: `test/unit-WServOrm.test.mjs` I05、I06、I08、I09、K01-K07、H01;`test/unit-hookcheck.test.mjs` HC01-HC08(放行判準、拋錯轉出、時限)、HC09(各 check 之參數物件互不影響)、HC11-HC14(時限採用值)、HC21-HC27(即時生效、快照、`onTrace`、`forEach`、非函數)、HC28、HC29(讀取 `onTrace` 拋錯、只讀一次)、HC30-HC32(執行中註冊: 檢查函數內、前處理內與等候 ORM 期間、兩個呼叫交錯).
- 變更紀錄:
  - 2026-12-29 so1838(晚於 1.1.98): 規則 3 之快照由各階段各取改為呼叫開始時一次取(README〈Breaking changes〉).
  - 2026-12-24 so1533(晚於 1.1.94): 規則 2 由延後 1 ms 改為即時,移除 `opt.onTrace`;規則 3 之 check 由「reject 或拋錯才擋,回傳值不影響結果」改為恰為 `true` 才放行並加時限(不相容,README〈Breaking changes〉).
  - 2026-12-25(晚於 1.1.94): 規則 2 補讀取 `opt.onTrace` 拋錯者視同仍給.
  - 1.1.8: 前、後處理改為逐一呼叫並取快照(原以 pmChain 串接,多個後處理時回 undefined);註冊須為函數.
  - 1.1.9: 參數移除 isAdmin.

## R-AUTH-01 procOrm 不做授權

- 狀態: 已套(1.1.9;getProc 之檢查於 1.1.9 之後補齊).
- 單一擁有者: `src/checkOptRemoved.mjs` checkOptRemoved.收 opt 之進入點皆呼叫: `src/WServOrm.mjs` WServOrm(於建構最前)、`src/getProc.mjs` getProc.亦供使用端包裝層以其自身之 opt 直接呼叫(只看三鍵,其他鍵不受影響),見 R-COMPAT-01.
- 規則:
  1. procOrm 不檢查使用者,也不依使用者過濾數據;userId 只供寫入稽核欄位(userId、userIdUpdate)與交給擴充函數.
  2. useCheckUser、getUserById、useExcludeWhenNotAdmin 已移除.未給、null、false 接受;其餘值拋 Error,不靜默忽略.直接呼叫 getProc 者亦同,訊息與 WServOrm 相同.**只看一般物件之自有屬性,每鍵只讀一次**(2026-12-28 so1727;跨套件規格〈輸入參數之檢測機制〉V4、V6): `opt` 不是一般物件(陣列、函數、類別實例)或鍵為繼承而來者視為未給,與 wsemi `getOptReader` 對 `opt` 之認定相同(此等 `opt` 之其餘選項本即不被採用);讀取拋錯者不攔截,無從確認未給即不得放行.
  3. WServOrm 之檢查須早於建立各資料表 ORM(`src/WServOrm.mjs` WServOrm 內,checkOptRemoved 之呼叫先於 getWoItems).否則拋錯時已開啟之 ORM(如 lmdb 之檔案)無從關閉.WServOrm 交 getProc 者為讀取器快照組成之新物件,不含已移除之三鍵,故建立 ORM 之後不再因 `opt` 而拋錯(R-SNAP-01 規則 3;原把 `opt` 本身交給 getProc 重複檢查,兩次讀取之值不同者會於建立 ORM 之後拋錯).
  4. procOrm 開放給前端時,授權由開放處負責.本套件文件只寫「由開放處負責」,不寫死他套件之選項名(w-serv-webdata、w-serv-hapi 與本套件互不依賴).
- 依據:
  - useCheckUser 只查使用者存在且啟用,是認證不是授權,曾被 w-web-api 之 ADR-022 當成 ORM 層授權.
  - useExcludeWhenNotAdmin 依賴只有 useCheckUser 才產生之 isAdmin,關閉 useCheckUser 時會把所有人當非管理者過濾.
  - procOrm 同時被使用端之伺服端程式與資料通道以相同參數呼叫,在 procOrm 分不出來源.
  - 業主 2026-10-12 決定授權放在資料通道.
- 盤點指令: Grep `src/`、`test/` 搜 `useCheckUser|getUserById|useExcludeWhenNotAdmin|isAdmin`;命中只應為 `src/checkOptRemoved.mjs`、WServOrm 之 JSDoc,以及專測已移除設定之 `test/unit-WServOrm.test.mjs` I03、I04、I08、I12、I13,`test/unit-options.test.mjs` OP17,`test/unit-publicmods.test.mjs` 之 REMOVED_KEYS、O3、O4(7 行).其餘測試照文件用法不傳 opt.
- 測試: `test/unit-WServOrm.test.mjs` I03、I04、I08、I12、I13;`test/unit-options.test.mjs` OP17;`test/unit-publicmods.test.mjs` O1-O5;`test/unit-snapshot.test.mjs` SN12、SN13.
- 變更紀錄:
  - 2026-12-28 so1727(晚於 1.1.97): 規則 2 改為只看一般物件之自有屬性(原以 lodash `get` 讀取,連繼承與函數上之屬性亦拋錯);規則 3 之 getProc 改收快照(README〈Breaking changes〉).
  - 1.1.9(2026-10-13).原預設 useCheckUser 為 true,未給 getUserById 時 procOrm 一律 reject;現未給 opt 即正常執行.
  - 1.1.9 之後(2026-10-13): 檢查抽為 `src/checkOptRemoved.mjs`,getProc 亦呼叫.1.1.9 之 getProc 只收 mapOrm,直接呼叫而傳入已移除設定者(w-web-sso 之 `spec/evidence/2026-10-12-usecheckuser-write-paths.mjs:35` 傳 `useCheckUser:true`)被靜默忽略.本套件測試原有 38 處仍傳 `useCheckUser:false` 等(`test/unit-WServOrm.test.mjs` 35 處、`test/unit-mapOrm.test.mjs` 2 處、`test/api-procOrm.test.mjs` 1 處),改為不傳.

## R-INST-01 同一行程內之多個實例互不干擾

- 狀態: 已套(1.1.8).
- 單一擁有者: `src/getMapOrm.mjs` getMapOrm、`src/getProc.mjs` getProc.
- 規則:
  1. 不得有可變之模組層狀態.
  2. getMapOrm 每次回傳綁定 ds 與 woItems 之新函數,參數形狀維持 `(userId, woName, mode, input)`.
  3. getProc 每次建立實例狀態 st.
  4. 回傳之函數不依賴 this,可解構後當裸函數傳遞.
- 盤點指令: Grep `src/` 搜 `^let |^var |^const `.
- 站點全集與判準(2026-12-25 重跑盤點指令,39 個,皆於模組載入後不變):
  - 常數(固定訊息、上限、鍵名單、內建函數之別名),非狀態: `src/getMapOrm.mjs` MODES_PROC、MSGS_BAD_KEY、MAX_DEPTH_FIND、MAX_CHAIN、MAX_NODES_FIND、MAX_CHARS_CLONE、SNAP_MAX_NODES、SNAP_MAX_DEPTH、SNAP_MAX_ITEMS、SNAP_MAX_STR、weakRefDeref、frUnregister、probeToken、OPT_KEYS_PROC、EXIST_CHUNK;`src/getDiagBrief.mjs` CODES、NESTED、N_SHOW、N_SCAN、N_LEN、N_LEN_RAW、gd、UNSAFE;`src/baseline.mjs` BASELINE_VERSION、BASELINE_REJECT、DIGEST_HEX_LEN、MAX_DEPTH、MAX_NODES、CONTRACT_KEYS;`src/WServOrm.mjs` KEYS_GUARD;`src/getProc.mjs` GUARD_MSGS;`src/getSettings.mjs` KEYS_KNOWN;`src/safeKeys.mjs` SAFE_KEYS;`src/getDbBackupAndRecover.mjs` HEAD_INSERT、HEAD_STORAGE.
  - `src/getSettings.mjs`、`src/getDb.mjs` 之 `fdSrv`(模組載入時之 cwd): 刻意.
  - `src/getDb.mjs` 之 getDb、`src/getDbBackupAndRecover.mjs` 之 getDbBackupAndRecover(匯出物件): 非狀態.
- 測試: `test/unit-WServOrm.test.mjs` I01、I02、I05-I07、I09-I11.
- 變更紀錄: 1.1.8(原 getMapOrm 為模組單例,後建之實例會覆寫先建者).

## R-DB-01 備份與還原: 失敗必 reject,還原前先驗內容

- 狀態: 已套(1.1.8).
- 單一擁有者: `src/getDb.mjs` backup、recover;`src/getDbBackupAndRecover.mjs` backup、recover(還原中途失敗之訊息為 getMsgRecover、getErrRecover、getMsgFail).
- 規則:
  1. 失敗時輸出診斷後 reject,不吞錯;未 await 之頂層腳本亦以非零離開碼結束.`WServOrm` 實例之 backup、recover 每次失敗恰輸出一則(2026-12-29 so1838): 低階函數已以專屬標籤輸出者(無效參數、`<表>.insert fail`)不另輸出,其餘由實例之 runLog 輸出 `backup catch`、`recover catch`;何者已輸出由每次呼叫自帶之集合記錄(低階函數之選用末參數 `logged`,markLogged),不用模組層狀態(R-INST-01 規則 1).不在低階函數內輸出,否則 `getDb` 自身之 catch 會再輸出一則.所 reject 者為原錯誤(經 `diag.err`),還原中途 ORM 之失敗除外(規則 3: 所拋為列出表名之 Error,原錯誤在 `cause`).
  2. backup:
     - woItems 須為非空物件.
     - 各表之 `select` 須 resolve 陣列,否則 reject `invalid rows of backup, select of table[<表名>] needs to resolve an array`,不寫檔(原把 `undefined` 等當成該表無資料而寫檔並回報成功).
     - o2j 無法序列化(回空字串)即 reject,不寫出空檔.
     - 輸出至模組載入時之 cwd 下 `backup-<17 位時間>-<8 字元亂碼>.json`(wsemi `nowms2strp`、`genID`;到秒之檔名會使同一秒之兩次備份互相覆寫).
     - 以 wsemi `fsWriteTextAtomic` 寫入;失敗者為固定文字 `failed to write backup file` 並帶系統錯誤碼 `code`(`chkFsResult`),不含路徑.
  3. recover:
     - 檔案須存在,woItems 須為非空物件.以 wsemi `fsReadJson` 讀檔(移除檔首 BOM);讀檔失敗為 `failed to read backup file` 並帶 `code`,解析失敗與內容不合者同一訊息.
     - 內容須為非空陣列,各筆 name 為字串且為 woItems 之**自有屬性**(Object.prototype.hasOwnProperty;原以 wsemi haskey 即 `in`,`constructor`、`toString` 等原型鏈名稱通過驗證,前面之表寫入後才以 TypeError 失敗而部分還原,外審 opus 二輪 F9,2026-10-17 修);於任何寫入之前驗證.
     - 各筆 `data` 須為陣列(空陣列為空表),同於任何寫入之前驗證,否則 reject `invalid backup data, rs[<k>].data is not an array`.
     - `getDb.recover` 之 `opt` 給了(不是 `undefined`、`null`)而不是一般物件(類別實例、繼承之選項、陣列、原始值、函數、無法判讀之 Proxy)者,於讀檔與寫入之前 reject `invalid opt: must be a plain object`: 它決定是否建表與模型之寫入位置,視為未給會改變寫入之範圍而沒有提示.以 wsemi `getOptReader(…).opt` 判定.`opt.bRela` 同理: 給了而不是布林(含讀取即拋錯)者,於讀檔與寫入之前 reject `invalid opt.bRela: must be a boolean`(`rd.strict`),`undefined`、`null` 為未給(`false`).低階 recover(即實例之 `recover`)之參數同理: `needCreateStorage` 給了而不是布林者 reject `invalid needCreateStorage: must be a boolean`,`genModels` 給了而不是函數者 reject `invalid genModels: must be a function`,皆於檢查檔案之前,各一則只列型別之診斷;`undefined`、`null` 為未給.`backup` 與 WServOrm 之 `opt` 不是一般物件者維持視為未給.
     - 模型產生器(`genModels`、`opt.genModelsByTabs`)可為非同步,**等其完成才建表與寫入**;拋錯或 reject 者不寫入任何一表並 reject 該值(經 `diag.err`).`opt.fdModels` 為寫入目標,給了而無效(含空字串與純空白)者於讀檔之前 reject(`strictPath` 加 `nonBlank: true`,與 w-data-collector 之同名參數同;純空白原當成有效路徑而以空白為資料夾名輸出).模型產生器所收之 `tabs` 以 defineProperty 逐表寫入,使任何表名皆為自有屬性(同 getWoItems).
     - 以 insert 還原(主鍵已存在即略過),故資料表須先清空.
     - **insert 沒有明確回報成功不得當成功**(2026-10-23 orm-run04,主控裁示原則 1、4;2026-12-24 so1533 改為只認 `ok === 1`): 各表 insert 之回傳以 `src/isOrmFail.mjs`(R-ORM-RESULT-01 規則 1)判讀,失敗即於該表停止並 `throw new Error(...)`(R-ERR-01 規則 2: recover 由本套件產生之錯誤為 Error),之後之表不寫入.訊息 `failed to recover data into table[<表名>]: <ORM 回傳原文,逐筆陣列則為失敗筆 [{k,id,err}] 至多前 10 筆,超過附 ", ... (N in total)">`,另接 `; tables already written: <先前已完成 insert 之表,以 ", " 串接>`(無則省略;空表只建表而未呼叫 insert,不列入).ORM 回傳原文無法序列化(BigInt、循環、`toJSON` 拋錯)者為只含型別之固定字樣 `<cannot be serialized: <型別>>`(`getShowRaw`,與 genTestData 共用),仍列表名與已寫入之表.伺服器端工具,訊息含 ORM 原文(同 genTestData 之 `failed to write test data into table[k]`);主鍵與原文**逐值遮罩後才組成文字**(R-DIAG-01 規則 5),應有之各筆於呼叫 insert 之前取得(`getRowsExpect`: ORM 可能取空傳入之陣列).
     - **開始寫入之後,任何失敗一律列出失敗之表與已寫入之表**(2026-12-25): ORM 之 `insert`、`createStorage` 自身 reject 或同步拋錯者,所拋為相同格式之 Error,以起首之固定詞彙分辨步驟——寫入為 `failed to recover data into table[<表名>]: <原錯誤之訊息>`,建表為 `failed to create storage for table[<表名>]: <原錯誤之訊息>`,皆接同一已寫入清單(無則省略).原錯誤之訊息先經 `diag.err` 遮罩(取得文字後再遮一次)才截短至 1,000 字元,沒有訊息之物件為其 JSON 文字,仍無文字者依序改取其 `original`、`parent` 之訊息(讀不到內容者略過),皆無者為 `<no message: <型別>>`,自身、`original`、`parent` 有字串 `code` 者附第一個(`<no message: <型別>, code: <代碼>>`;連線失敗之錯誤可能訊息為空而原因只在 `errors` 或 `code`,`errors` 有訊息者列其各項)(`getShowErr`,與 genTestData 共用;取值之規則見 R-DIAG-01).原錯誤(遮罩後;無須遮罩者為同一物件)置於 `cause`,其 `code` 等由 `cause` 取得.判讀 insert 之回傳而拋錯者(元素之 `ok`、`err` 為拋錯之存取器)同此格式.模型產生器失敗時尚未寫入任何表,原樣轉出(見上).
     - 取捨(寫入報告): 維持「逐表寫入,中途失敗則先前之表已寫入」語意,不改為整體回復(recover 前提為資料庫先清空,無從安全回復;`delAll` 回復有誤刪風險)亦不改為「失敗後繼續寫其餘表再統一報告」(會擴大不一致);改善僅在**明確回報**(列出失敗表與先前已寫入之表),營運者據以清空已寫入之表後重跑.該失敗表已被 ORM 寫入之筆(陣列形之其餘筆)亦無從回復.
  4. getDb.recover 之 bRela 須提供 opt.ds 與 opt.genModelsByTabs.
  5. 低階 recover 之參數為 `(fp, woItems, genModels, needCreateStorage)`,getDb.recover 為 `(woItems, fp, opt)`,順序不同(既有,不改).
- 已知限制(原列「同一秒內兩次 backup 檔名相同而覆寫」與「2026-10-17 觀察: 格式外之物件型 `data` 靜默略過,不修」兩點,2026-12-24 so1533 分別由規則 2 之檔名與規則 3 之 `data` 檢查改變而刪除):
  - 輸出目錄固定為 cwd.
  - 各表依序讀取,不是同一時點之快照.
  - 逐表寫入中途失敗時(`insert` 或 `createStorage` reject 或拋錯,或 insert 沒有明確回報成功),先前之表已寫入,之後之表不建表也不寫入;失敗訊息一律列出失敗之表與先前已寫入之表(規則 3).
- 測試: `test/unit-getDb.test.mjs` B01-B12、B04b(備份之 name 為原型鏈名稱即於寫入前 reject)、B05b-B05f(orm-run04: insert 回報失敗之聚合形、陣列形、首表失敗與 10 筆上限、各形狀之判定、低階 recover);`test/unit-bkrecover.test.mjs` BR01-BR04、BR20(備份)、BR11-BR19、BR19b、BR19c(還原;BR19 為 `opt` 不是一般物件,BR19b 為 `bRela` 不是布林,BR19c 為實例之 `genModels`、`needCreateStorage` 型別不對)、BR41-BR49(還原中途失敗: 三張表 × insert 與 createStorage 之 reject 與同步拋錯、`cause`、遮罩、空表、無法序列化之回傳、診斷、空訊息之連線錯誤、包裝後之連線錯誤、不是 Error 之原錯誤、依實例之連線網址遮罩)、BR50-BR52(實例之 backup、recover 每次失敗恰一則診斷);`test/unit-diaglog-tools.test.mjs` T17、T18;`test/unit-diaglog-wire.test.mjs` B05、B06;`test/unit-isOrmFail.test.mjs` V01-V03.
- 變更紀錄: 1.1.8(原 getDb 吞錯、bRela 必失敗、壞檔或空陣列假成功);2026-12-24 so1533(晚於 1.1.94): 規則 2、3 之 select 與 `data` 須為陣列、檔名、原子寫入、等候模型產生器、`fdModels` 無效即 reject(README〈Breaking changes〉);2026-12-25(晚於 1.1.94): 還原中途 ORM reject 或拋錯者改為列出表名與已寫入之表之 Error(原原樣轉出),無法序列化之回傳仍列表名,`getDb.recover` 之 `opt` 不是一般物件、`opt.bRela` 不是布林,實例之 `recover` 之 `genModels` 不是函數、`needCreateStorage` 不是布林即 reject(README〈Breaking changes〉);2026-12-28 so1727(晚於 1.1.97): `fdModels` 純空白即 reject(`unit-bkrecover` BR38)、`tabs` 以 defineProperty 寫入(`unit-getDb` B13).實例之 `closeAll` 見 R-CLOSE-01.

## R-CLOSE-01 各資料表 ORM 之關閉: 逐一嘗試全部、失敗不靜默;建構中途失敗者關閉先前已建立者

- 狀態: 已套(2026-12-24;晚於 1.1.94).
- 單一擁有者: `src/getWoItems.mjs` closeWoItems.呼叫處兩個: 同檔 getWoItems 建構迴圈之 catch、`src/WServOrm.mjs` closeAll;`src/` 內不得另寫 `wo.close()` 之迴圈.
- 規則:
  1. 依 woItems 之鍵序逐一關閉,前一張落定才關下一張;沒有 `close` 函數者(如 w-orm-lowdb)略過.
  2. 單一表關閉失敗(同步拋錯或 reject)不中止其餘,每個失敗各輸出一則診斷 `<表>.close catch`(safe 為 `diag.brief(err)`,細節為原值).
  3. closeWoItems 不 reject,回傳各失敗之原值;closeAll 於全部嘗試後 reject 第一個(經 `diag.err`).
  4. **建構中途失敗**: 任一表之 `new WOrm` 拋錯時,先前已建立者以同一函數於背景關閉,不等候;所拋仍為原建構錯誤(經 `diag.err`),時機仍為同步.關閉之失敗只有診斷,不取代原錯誤,也不成為未處理之拒絕.
- 依據: 呼叫端於建構失敗時拿不到實例而無從 closeAll;獨占檔案或目錄之後端之鎖會留存(實測 w-orm-level: 同一行程內無法再開啟).建構維持同步: 改為非同步會改變全部使用端之呼叫方式.
- 盤點指令: Grep `src/` 搜 `\.close\(|closeWoItems\(`;非註解之命中應為 `wo.close()` 1 處、closeWoItems 之定義 1 處與呼叫 2 處(`unit-ormsites` O01 另鎖定 `.close(` 之檔與次數).
- 站點全集與判準: 上列兩個呼叫處皆已套.已移除設定之拒收(R-AUTH-01 規則 3)與參數檢查皆先於建立第一張表,無須關閉.
- 已知限制:
  - 沒有關閉完成之通知: 失敗後立即以同一儲存位置重新建構者,前次之關閉可能尚未完成.
  - 某張表之 `close` 永不落定時,其後各表不關閉(closeAll 同);關閉不設時限.
  - 建構失敗之該表沒有實例可關閉,其已取得之資源由該 ORM 自行釋放.
- 測試: `test/unit-bkrecover.test.mjs` BR21-BR22(closeAll)、BR31-BR37(建構中途失敗);`test/unit-diaglog-wire.test.mjs` B03、B04(兩處之對外錯誤值遮罩);`test/unit-ormsites.test.mjs` O01.
- 變更紀錄: 2026-12-24: closeAll 改為逐表收集(原首個失敗即停止,其餘連線未關閉);建構中途失敗改為關閉先前已建立者(原不關閉).以 w-orm-level 實測三張表而第三張失敗: 改前前兩張之目錄於同一行程內無法再開啟,改後可再開啟並寫入.

## R-COMPAT-01 已發布之 src 路徑視為公開介面;使用端皆為自有套件,不留相容檔

- 狀態: 已套.
- 規則:
  1. 使用端以深層路徑引用 `w-serv-orm/src/*`.刪除、改名或改變匯出、參數、錯誤型別前,須盤點使用端之全部深層引用,含根目錄之 g_ 腳本、測試(含 `test/tools/`)與 spec 之取證腳本.
  2. 使用端皆為自有套件,不保留轉出之相容檔,也不為相容而靜默接受已移除之參數(業主 2026-10-13 指示: 一律改到好,避免殘留).做法: 本套件直接改;使用端仍引用者,寫 `./建議<套件>調整.md` 交業主轉主責 agent.
  3. 移除之介面若仍被傳入(如已移除之設定),拋 Error 指出替代作法,不靜默忽略.
- 盤點指令: 對四個使用端之 repo 根目錄各跑一次 Grep,glob `!**/{node_modules,dist,docs}/**`,搜 `w-serv-orm/src/`.是否另有使用端,讀自有套件庫各套件之 `package.json` 之依賴確認(2026-10-13 只有這四個);在套件庫之根目錄直接 Grep 會逾時.
- 站點全集(2026-10-13):
  - `src/WServOrm.mjs`: 四者之 `server/WWeb<名稱>.mjs`(sso `:25`、perm `:28`、api `:27`、task `:24`)與 g_mOrm(sso、perm、api 之 `g_mOrm.mjs:2`,task 之 `g.mOrm.mjs:2`).
  - `src/getMapOrm.mjs`: sso `test/unit-optWServOrm.test.mjs:9`、`test/tools/unitProc.mjs:6`、`spec/evidence/2026-10-12-usecheckuser-write-paths.mjs:7`、`spec/evidence/2026-10-12-tokens-insert-owner-overwrite.mjs:7`;perm `test/unit-procCore-updateTabItems.test.mjs:15`.
  - `src/getProc.mjs`: sso `test/unit-optWServOrm.test.mjs:10`(`:70` 傳 opt)、`test/tools/unitProc.mjs:7`(`:238` 傳 opt)、`spec/evidence/2026-10-12-usecheckuser-write-paths.mjs:8`(`:35` 傳 `useCheckUser:true`,1.1.9 之後拋錯).
  - `src/getDb.mjs`: sso、perm、api 之 `g_backupDb.mjs:2`.
  - `src/genTestData.mjs`: sso、perm、api 之 `g_initialTestData.mjs:3`.
  - `src/getItemsFail.mjs`: 已刪除(1.1.9 之後);引用 0 處,sso 之 `server/ormWrite.mjs:6` 已改引 w-data-collector.
  - `src/checkOptRemoved.mjs`(1.1.9 之後新增): 引用 0 處.2026-10-13 之建議檔建議 api、perm、task 於包裝層呼叫,以免移除讀取三鍵後部署設定被靜默忽略;採用後列入本清單.
- 測試: `test/unit-WServOrm.test.mjs` I07(直接呼叫 getMapOrm)、I12(直接呼叫 getProc)、I13(單獨呼叫 checkOptRemoved).
- 變更紀錄:
  - 1.1.8 開發時曾刪除 `src/getItemsFail.mjs`,經複審發現 w-web-sso 以深層路徑引用而改為轉出之相容檔.
  - 1.1.9 之後(2026-10-13): 刪除該相容檔與其測試 K08;規則 2、3 依業主指示訂定.原盤點指令之 glob(`**/w-web-*/{server,src,test}/*.mjs`)漏掉 g_ 腳本、`test/tools/` 與 `spec/evidence/`,已改.

## R-SNAP-01 檢查之值即使用之值: 呼叫端之物件於等候之前取快照,各值只讀一次

- 狀態: 已套(2026-12-28 so1727;晚於 1.1.97;2026-12-29 so1838 補刪除之列與契約,晚於 1.1.98;2026-12-31 fg1950 補標籤存取器與讀取拋錯之選項,晚於 1.1.100).
- 單一擁有者: `src/WServOrm.mjs` getOrmOpt、snapArr、snapBaseline、readContract(其判定為 isContractObj)、getTabsLock 與建構時之 optProc;`src/getMapOrm.mjs` snapRowsDel(刪除之列;其判定為 isObjRow)與 adjustData(寫入之列,深複製);`src/getProc.mjs` procOrm 之 optOrm、inputOut;`src/checkOptRemoved.mjs` checkOptRemoved.
- 規則:
  1. 檢查呼叫端之物件之後,若須等候(`await`)才使用,使用者一律為等候之前所取之快照;其後呼叫端改動所傳之物件,不影響該次之檢查、寫入與刪除.
  2. 檢查與使用之間沒有等候者,同一個值只讀取一次(存取器與 Proxy 每次讀取可回不同值),不得先讀來檢查、再讀來使用.
  3. 選項(`opt`)之各鍵於建構時由 wsemi `getOptReader` 各讀一次(跨套件規格〈輸入參數之檢測機制〉V11).WServOrm 交 getProc 者為讀取器之快照組成之新物件,不含已移除之三鍵: 建立資料表 ORM 之後不再讀取 `opt`,不因其值改變而於建構中途拋錯(拋錯時已開啟之 ORM 沒有實例可關閉).讀取拋錯之鍵以「讀取即拋錯之屬性」交出,使 getProc 取預設,且 `opt.debug` 之提示原因為 `unreadable`;不得以 `NaN` 等值代替,否則原因成為 `invalid`(2026-12-31).
  4. 快照不改變 ORM 之處置: 刪除之列為一般物件(`isObjRow`: 標籤為 `[object Object]`,見下)者,沿用原型、以描述子複製自有屬性(含 Symbol 鍵與不可列舉者),不執行存取器;**其他物件(`Date`、`Error`、Map、陣列等)而讀得到主鍵(`getRowId`,與檢查同一判準)者只取主鍵**(2026-12-29 so1838),因其內部資料無從以屬性複製(以原型加描述子複製者,後端深複製時拋錯),陣列仍為陣列,因後端對其處置與一般物件不同;讀不到主鍵者、函數、原始值原樣交後端逐筆處置.
  4 續. **不執行使用端之標籤存取器**(2026-12-31): 列之標籤(`Symbol.toStringTag`)取自原型鏈上第一個有該屬性者,先以描述子找出;為存取器者不讀,視為不是一般物件(只取主鍵),為資料屬性或沒有者才以 `isobj` 判定(此時讀取標籤不執行使用端程式).castIdRows 用同一判定,故未帶 `mustExist` 之 `del` 於交 ORM 之前亦不執行.原型鏈上之 Proxy 逾 `MAX_CHAIN` 個者視為不是一般物件(其陷阱可無止盡給出新的原型).
  4 再續. **先 `snapRowsDel` 後 `castIdRows`**(2026-12-31): 帶 `mustExist` 之 `del` 與 `mix` 之 `del` 同序,使不是一般物件之列(`Date` 等)之有限數字主鍵同樣轉為字串(R-ID-02),兩個入口送出者相同.
  4b. **`contract` 先取快照再檢查**(2026-12-29 so1838): 檢查與比對用同一份,各鍵只讀一次;無效者於取鎖之前以 `checkContract` 之原訊息 reject.快照沿用原型並保留不可列舉與 Symbol 鍵,使「不是一般物件」「未知鍵」之判定與直接檢查原物件相同;不是一般物件者(`isContractObj`)快照為 `null`.**判定不執行標籤之存取器**(2026-12-31): 以原型與描述子判定——原型鏈逾一層者、原型之標籤為存取器者不是一般物件;自有之標籤為存取器者以未知鍵拒收(快照中該鍵只留鍵名而不給值,因 `checkContract` 先讀標籤才列鍵名);標籤為資料屬性或沒有者,仍以標籤分辨 `Date`、陣列、`arguments` 等,收拒同 `checkContract` 直接判定.`src/baseline.mjs` 之 `isPlainObj` 為 h1 凍結之收拒(R-BASELINE-01,V00～V08),不改.各鍵於 `checkContract` 取用時才讀取並記下(2026-12-29):不是一般物件或有未知鍵者拒收時不執行其存取器,不得改為建立快照時即讀取全部鍵.原先檢查再取快照,以存取器提供之欄位可能以未檢查之值比對.
  5. 快照不得使不合格之大輸入變貴: 陣列遇空洞即止並留一個 `undefined`(其後必被拒收),不逐格走訪稀疏巨陣列.
- 依據: 兩件外審(so1727);跨套件規格〈輸入參數之檢測機制〉V11、〈多人同時編輯之寫入契約〉(比對所用之基準須為客戶端送出者).
- 盤點指令: Grep `src/` 搜 `snapArr\(|snapBaseline\(|readContract\(|snapRowsDel\(|optOrm|inputOut`(快照站);另搜 `\bawait\b`(等候點),逐一看其後是否仍讀取呼叫端傳入之物件.
- 盤點: 讀取型別標籤之處(2026-12-31;Grep `src/` 搜 `isobj\(|isarr\(|Object\.prototype\.toString`):
  - `getMapOrm.mjs` 之 isPlainObj、getKindFind、getItemsNotObj 與 execMapOrm 之 `mix` 輸入: 皆先以 `isCleanChain`(或 isIrregularRow)排除有標籤者,不執行存取器: 符合.
  - `getMapOrm.mjs` 之 isObjRow(刪除之列)、`WServOrm.mjs` 之 isContractObj(契約): 先以描述子排除標籤為存取器者: 符合.
  - `getMapOrm.mjs` 之 getReasonBadKey 於寫入列(非 strict): 列內巢狀值之標籤於檢查當下讀取一次: 刻意不改(維持寫入列之原判準,屬檢查期間之讀取;列本身有標籤者已先拒收).
  - 單獨之 `del` 未帶 `mustExist` 而給單一列(不在陣列內)者: 刪除之後以 w-data-collector 之 getItemsFail 核對,其以 `iseobj`、`isarr` 判定原物件有無數據,標籤之存取器執行 1 至 2 次: 刻意不改(已在刪除之後,存取器拋錯者亦不影響刪除與回傳;帶 `mustExist` 者為複本,陣列者不判定各列,皆為 0 次).
  - `baseline.mjs` 之 tagOf: 刻意不改(零依賴同構、h1 凍結;使用端直接呼叫純函數時標籤 getter 之拋錯原樣拋出,V06).
- 站點全集與判準(2026-12-28;凡等候之前檢查、等候之後使用者):

  | 站點 | 等候 | 處置 |
  |---|---|---|
  | procOrm 之 `opt` | 檢查函數、前處理 | 已套(optOrm) |
  | procOrm 前處理回傳物件之 `input` | 無(同一值讀兩次) | 已套(inputOut) |
  | procOrm 之擴充函數清單 | 檢查函數、前處理、ORM | 已套(funs,於呼叫開始時一次取;R-HOOK-01 規則 3) |
  | WServOrm 之 `opt.ormOpt` | 無(各表各展開一次) | 已套(getOrmOpt;R-ORMOPT-01) |
  | execMapOrm 之 mix `del` | 新增步驟 | 已套(snapRowsDel,於各項列檢查之後、任何 ORM 呼叫之前) |
  | execMapOrm 之 `del` 加 `mustExist` | 存在檢查 | 已套(snapRowsDel) |
  | execMapOrm 之 insert、save、mix 之 `add` | 存在檢查 | 原即符合: adjustData 於任何 ORM 呼叫之前深複製 |
  | execMapOrm 之 mix `diff` | 新增、刪除步驟 | 已套: 列由 adjustData 於任何 ORM 呼叫之前深複製;是否執行寫入步驟亦以該複本(diffAdj)為準,原以呼叫端陣列之長度判斷,於等候期間被清空者漏寫而回報成功(主控驗收時以隨機改動測出,SN16) |
  | withTabLocks 之 `tableNames` | 取鎖 | 已套(getTabsLock 每索引讀一次,回傳新陣列) |
  | guardWrite 之 `tables`、`baseline`、`contract` | 取鎖、`read` | 已套;五鍵本身由 getInputGuard 以描述子各取一次 |
  | WServOrm、getProc、getDb、genTestData、getSettings 之 `opt` | 建構中建立 ORM | 已套(getOptReader;checkOptRemoved 每鍵一次) |
  | procOrm 之 `input` 於檢查函數執行期間 | 檢查函數 | 刻意不套: 檢查函數所收之 `input` 即呼叫端之物件(R-HOOK-01 規則 4),列之檢查與快照皆於其後進行,故寫入者仍為檢查過之內容 |
  | execMapOrm 之 select、delAll、單獨之 `del`(未帶 `mustExist`) | 無 | 不適用: 檢查後立即交 ORM |
  | getDb、getDbBackupAndRecover、genTestData 之 `woItems`、`ds` | 逐表寫入 | 刻意不套: 部署者之程式設定,非每次呼叫之輸入;備份內容由檔案讀得,為本套件自有 |

- 測試: `test/unit-snapshot.test.mjs` SN01-SN25(SN17、SN18、SN22～SN24 為不是一般物件或帶標籤之刪除列,SN19～SN21、SN25 為 `contract`;SN19 只驗有效契約之讀取次數,拒收者不執行存取器由 SN20、SN25 驗;不起子行程,使變異檢查可用單一行程模式);`test/unit-options.test.mjs` OP19、OP20(讀取拋錯與值無效之選項之提示與原因,子行程);`test/unit-objcopy.test.mjs` S01(mix 之 `del` 交 ORM 者為內容相同之快照).
- 已知限制: 刪除之列讀不到主鍵者(主鍵為繼承、不可列舉或存取器)與函數不取快照,其主鍵由後端自行判讀;帶 `mustExist` 者此等列視為不存在而整批拒絕,`mix` 之此等列於列檢查已拒絕(函數除外).檢查函數執行期間呼叫端改動 `input` 者,寫入者為改動後而通過列檢查之內容;檢查函數以 `input` 之內容判斷放行者,呼叫端須自行保持 `input` 不變,或於檢查函數、前處理內另行確認.

## R-ORMOPT-01 後端之其他選項經 `opt.ormOpt` 轉傳: 只檢查容器,`url`、`db`、`cl` 不得被覆寫

- 狀態: 已套(2026-12-29 so1838;晚於 1.1.98;主控第 1698 項之本套件部分).
- 單一擁有者: `src/WServOrm.mjs` getOrmOpt(讀取與檢查)、`src/getWoItems.mjs` getWoItems(展開).
- 規則:
  1. `opt.ormOpt` 為一般物件,預設 `{}`.給了(不是 `undefined`、`null`)而不是一般物件,或讀取 `ormOpt` 或其內之鍵即拋錯者,於建立任何 ORM 之前同步拋 `Error` `invalid opt.ormOpt: must be a plain object`,不取預設: 使用端會以為逾時等設定已生效.`opt` 本身不是一般物件者同其他選項視為未給(R-DIAG-01 之選項讀取),不拋錯.
  2. 只取一次淺層快照(R-SNAP-01 規則 3);各資料表各收一個新物件 `{ ...ormOpt, url, db, cl }`,一張表之 ORM 改動所收之選項不影響其他表.`url`、`db`、`cl` 置於其後,不被覆寫.
  3. 各鍵之名稱與值不檢查: 由後端於建構時檢查,拋錯者依 R-CLOSE-01 規則 4 處置.本套件不列後端之選項名單,以免後端增減選項時須同步改版.
  4. 建立 ORM 之入口只有 `WServOrm`(經 getWoItems);`getDb`、`genTestData` 收已建立之 `woItems`,不另收 `ormOpt`.
- 盤點指令: Grep `src/` 搜 `new WOrm\(`(應只有 getWoItems 1 處,`unit-ormsites` O01 鎖定)與 `ormOpt`.
- 測試: `test/unit-ormopt.test.mjs` OO01-OO08.
- 已知限制: 其值為物件者(如後端之 TLS 設定)為同一參考;寫於 `ormOpt` 之憑證不登錄為須遮罩之秘密(只有 `url` 登錄),連線帳密須寫於 `url`.
