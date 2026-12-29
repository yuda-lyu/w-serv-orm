# 規則帳本(錯誤、訊息與輸入形狀)

本檔為 `rulebook.md` 之分檔(2026-10-22 依全域 §14 整理: 各節原文逐字搬移,節號與標題不變,未刪改)。索引與共通事項(系列規格、測試與 lint 指令、站點之寫法)見 `rulebook.md`。

## R-ERR-01 錯誤型別依層: procOrm 回字串,工具函數拋 Error

- 狀態: 已套(1.1.8).
- 單一擁有者:
  - 請求路徑: `src/getProc.mjs` procOrm、`src/getMapOrm.mjs` mapOrm(邊界保證)、execMapOrm.
  - 工具路徑: 建構(`src/checkOptRemoved.mjs` checkOptRemoved、`src/getWoItems.mjs` getWoItems、`src/getSettings.mjs` getSettings、`src/getProc.mjs` getProc)、擴充函數註冊(`src/getProc.mjs` addFun)、`src/getDb.mjs`、`src/getDbBackupAndRecover.mjs`、`src/genTestData.mjs`.
- 規則:
  1. procOrm、mapOrm 由本套件產生之 reject 一律為字串.ORM 之錯誤原文只以 console.log 輸出,由 mapOrm 各 catch 轉為固定訊息.
  2. 建構(含直接呼叫 getProc)、擴充函數註冊、backup、recover、getDb、genTestData 由本套件產生之錯誤一律為 Error;ORM 之錯誤原樣轉出(經 `diag.err`),還原中途與 genTestData 之 `save` 除外: 包成列出失敗之表(還原另列已寫入之表)之 Error,原錯誤置於 `cause`(R-DB-01 規則 3、R-ORM-RESULT-01 規則 3).
  3. 擴充函數自身之 reject 或拋錯原樣轉出,型別由呼叫端決定.
  4. addFunCheck 註冊非函數時,註冊當下拋 Error,另推入以字串 reject 之守門函數(`src/getProc.mjs` addFun),令該實例之 procOrm 維持 fail-closed.
  5. **邊界保證**(2026-10-17 run02 外審後新增): mapOrm 以單一 try/catch 包住本套件之檢查、轉型與 ORM 呼叫階段(execMapOrm),非字串之例外(RangeError、使用端物件之 Proxy 陷阱/`util.inspect.custom`/`toString` 拋錯、已撤銷之 Proxy、woItems 之非 ORM 值、循環或共用子結構使遞迴爆堆疊等)一律 `console.log` 原文後以固定字串 `failed to process input` reject,不轉出例外物件與其拋出之值;字串(本套件各處之固定訊息)原樣轉出.理由: 逐站確保會漏(外審 opus 二輪以 Proxy 列、`mode` 為物件、`console.log(input)` 觸發 inspect、循環與鏈狀共用子結構逐一找出漏網);擴充函數(getProc)與 ORM 之錯誤不在此列(規則 3、規則 1 之 ORM 部分).對照: 由 getErrFind、getReasonBadKey 等已轉為特定固定訊息者(`unreadable value` 等)優先於此兜底;`mode` 為物件、Symbol 者自 2026-12-24 so1533 起由 `invalid mode: …` 之固定訊息拒收(R-MSG-01 規則 2),不再走此兜底;`mix` 各步驟之 ORM 函數同步拋錯或回傳不是 Promise 者,自 2026-12-25 起由 callOrm 轉為 rejection 而走該步驟之失敗路徑(R-PERITEM-01 規則 3),亦不走此兜底(其他 mode 之同步拋錯仍走此兜底).(2026-10-20 第 82 項: find 之循環與共用子結構改由 R-OBJ-01 規則 5 續之 `measureFind` 先以 `too deep`/`too large` 拒收,此處僅為兜底; 寫入列頂層與批次容器為 Proxy 者改由 R-OBJ-01 規則 7 以 `irregular` 拒收,不再走此兜底,測試 C02、C04 之預期隨之更新.)
  6. **固定詞彙之拒收鍵**(供前端對應語系鍵,2026-12-24 so1533 增後二者): procOrm 之 `rowNotFound`、`permission denied`(擴充檢查未放行或逾時,R-HOOK-01 規則 3)為字串;guardWrite、withTabLocks 之 `baselineMismatch`、`rowNotFound`、`baselineFormat`、`lockWaitTimeout`(R-LOCK-01 規則 5)為 Error 之 `message` 與 `key`.
- 依據: 使用端以字串處理 procOrm 之拒絕(各前端只接受字串語系鍵);Error 經 JSON 序列化為 `{}`.
- 盤點指令: Grep `src/` 搜 `reject\(|throw `.
- 站點全集與判準(2026-12-25 重跑盤點指令;括號內為該函數內之站數,註解除外):
  - 請求路徑之字串 reject: `src/getProc.mjs` addFun(1,守門函數)、runCheck(1,`permission denied`)、procOrm(2,第 5 參數不合、前處理之回傳無效);`src/getMapOrm.mjs` mapOrm(2,邊界保證: 字串原樣轉出、其餘為固定字串 `failed to process input`,規則 5)、execMapOrm 各分支之前(3: `invalid woItems`、woName 檢查〔R-INPUT-01 規則 5〕、第 5 參數不合)、insert 與 save 共用段(9)、insert(1)、save(3)、select(2)、del(4)、delAll(1,find 檢查)、mix(13,其中 12 個為寫入前之檢查與 adjustData 失敗,1 個為全部步驟完成後之逐筆失敗)與其 rejectStep(1,步驟整批失敗,呼叫處 6)、各分支之後(1,catch 內設定之字串與 `mode` 無效).其中之 err 皆為 catch 內設定之字串或 getMsgFail、getMsgIdXSS、getErrFind、getErrBatch、getMsgsBadKey、getOptProc 之回傳: 已套.
  - 請求路徑之轉出: `src/getProc.mjs` runCheck(1)、procOrm(2)之 `throw extErr(…)`,擴充函數自身之錯誤(規則 3).
  - `src/getMapOrm.mjs` adjustData(拋 Error `invalid ds`): 刻意,由 execMapOrm 之 catch 轉為 `failed to adjust data`;callOrm(拋 Error `invalid result of ORM function, need a Promise`): 刻意,由 mix 各步驟之 catch 轉為該步驟之固定訊息,原文只進診斷細節.
  - 規則 1 之兩項既有例外(2026-10-17 審計與外審發現,同日 run02 修為已套): (a) woName 為 `__proto__`、`constructor`、`toString` 或含 `.` 之路徑(如 `tests.select`)時,原 `get(woItems, woName, null)` 取到非 ORM 之值,`wo.select is not a function` 以 TypeError 物件 reject → 現由 R-INPUT-01 規則 5 以固定字串 reject;(b) 字串型主鍵表之 select、delAll 收到深層巢狀之 `{"$and":[…]}` 時,castIdFind 與 castIdCond 之遞迴爆呼叫堆疊,以 RangeError 物件 reject(HEAD `c57402e` 即如此;實測閾值見 R-OBJ-01 規則 5) → 現由 R-OBJ-01 規則 5 之深度上限以固定字串 reject.R-OBJ-01 之檢查(getReasonBadKey)以堆疊迭代,不受影響,且其內部拋錯皆轉為固定字串.
  - 工具路徑之 Error: `src/checkOptRemoved.mjs` checkOptRemoved(1)、`src/getProc.mjs` addFun(1,註冊)、getProc(1,mapOrm 無效)、`src/getWoItems.mjs` getWoItems(5,其中 1 個轉出 ORM 建構之錯誤)、`src/getSettings.mjs` getSettings(2: 讀檔與解析失敗、欄位無效)、`src/getDb.mjs` backup(2)、recover(4;兩函數 catch 內共 3 個為原樣轉出)、`src/getDbBackupAndRecover.mjs` backup(3,其中 1 個轉出 ORM 之錯誤)、recover(10: 寫入前之檢查 6、轉出模型產生器之錯誤 1、寫入中途之失敗 3)、`src/WServOrm.mjs` getOrmOpt(1)、runLog(1,轉出)、`src/genTestData.mjs` genTestData(3: 轉出使用端函數之錯誤 1、寫入失敗 1、輸出診斷後轉拋 1): 已套.
  - 帶 `key` 之 Error 與共用核心之 Error: `src/WServOrm.mjs` getTabsLock(3)、getInputGuard(4)、closeAll(1,轉出)、withTabLocks(2)、guardWrite(5);`src/baseline.mjs` chkNames(3)、checkContract(9)、canon(7)、digestOf(1)、buildBaseline(4)、compareBaseline(2)、pickWriteRow(1): 已套(規則 6,R-LOCK-01、R-GUARD-01、R-BASELINE-01).
- 測試: `test/unit-WServOrm.test.mjs` I03、I12、K06、K07;`test/unit-getDb.test.mjs` B01-B12;`test/unit-mapOrm.test.mjs` U06、U11、U16-U18;`test/unit-objcopy.test.mjs` W01、W02、W03(woName 與建表)、T01、T02(find 深度與寫入列深度)、C01-C05(邊界保證: `mode` 為物件、Proxy 列、inspect.custom、循環與鏈狀共用子結構、woItems 之非 ORM 值).
- 變更紀錄:
  - 1.1.11 之後(2026-10-17, run02): 規則 1 之兩項既有例外修為已套(woName 見 R-INPUT-01 規則 5;find 深度見 R-OBJ-01 規則 5).
  - 1.1.8(2026-10-12)守門由 Error 改為字串;低階 backup 補 woItems 檢查(原由 pmSeries 以字串 reject,且 `[]`、`{}` 會產出 recover 拒收之空備份).
  - 1.1.9 之後(2026-10-13): getProc 收到非函數之 mapOrm 由回字串之 rejected Promise 改為拋 Error.原判「WServOrm 恆傳函數而不可達」不成立: 使用端有直接呼叫 getProc 者(見 R-COMPAT-01).原 procOrm 內之同一檢查(st 由 getProc 建立且不外露,不可達)一併移除.

## R-MSG-01 訊息一律英文,依固定句型

- 狀態: 已套(1.1.8).
- 單一擁有者: 逐筆失敗訊息為 `src/getMapOrm.mjs` getMsgFail;主鍵含 HTML 標記者為 getMsgIdXSS;還原中途失敗為 `src/getDbBackupAndRecover.mjs` getMsgRecover.
- 規則:
  1. 程式碼送出之訊息(reject、throw、console.log 之訊息句)一律英文、小寫開頭.註解與 JSDoc 用中文;schema 之欄位顯示名稱(`name`)屬資料,不在此限.
  2. 句型:
     - 驗證失敗: `invalid X`.
     - 查無: `can not find X`,如 `can not find table in ORM`.
     - **不回顯呼叫端輸入之值**(2026-12-24 so1533): 表名與 mode 無效者為固定文字 `can not find table in ORM`、`invalid mode: must be select, insert, save, del, delAll or mix`,診斷 `procOrm invalid table`、`procOrm invalid mode` 之摘要只列型別.工具路徑之訊息可列本套件或部署者宣告之識別字(表名).
     - 操作失敗: `failed to X`,如 `failed to select data`、`failed to insert data`、`failed to save data`、`failed to delete data`、`failed to update data`(mix 之 diff)、`failed to adjust data`.
     - 已移除之設定: `opt.X has been removed, …`.
  3. 逐筆失敗之格式為 `${msg}: ${list}`:
     - 一律列位置 `data[k]`,k 自 0 起;**不列主鍵**(2026-12-24 so1533;主鍵可能是 email 等使用者識別,訊息會隨 reject 回到前端或落入他處之 log).主鍵與錯誤原文只在診斷輸出之細節.原列 `id[...]`(超過 100 字元截斷).
     - 呼叫端指定之位置標籤(getMsgFail 之 `ref`,如 mix 同鍵之 `add[0]`、`del[1]`)原樣列出.
     - 超過 10 筆只列前 10 筆,並接 `, ... (N in total)`.
     - mix 各步驟之訊息以 `; ` 串接,次序同步驟;某步驟整批失敗而立即 reject 者,先前步驟已累積之逐筆失敗一併列出(R-PERITEM-01 規則 3).錯誤原文只進診斷輸出之細節.
     - 寫入前之整批拒絕沿用同一格式,於 msg 後接原因: `, id contains HTML markup`(R-XSS-01)、`, invalid id`(R-ID-01 規則 5,2026-11-20 第 568 項: 主鍵給了而無效,只列位置不回顯值)、`, not an object`(R-INPUT-01)、mix 同鍵為 `invalid input of mix, same id in add and del`(R-MIX-01).
  4. 主鍵含 HTML 標記之拒絕只列位置,不回顯主鍵: `${msg}, id contains HTML markup: data[k]`.
  5. genTestData 兩種模式之逐筆失敗訊息相同,皆為 `failed to write test data into table[k]: <JSON>`.funTestAndSave 之訊息由 w-data-collector 產生,1.0.46 起同格式.
- 盤點指令: Grep `src/`、`schema/`、`g-mOrm.mjs` 搜 `^[^/]*['"\`][^'"\`\n]*\p{Han}`(含中文之字串);命中只應為 JSDoc 與 schema 之欄位顯示名稱.
- 站點全集與判準(2026-12-25 重跑盤點指令): `src/` 之命中皆為 JSDoc 或行尾註解——JSDoc: `src/WServOrm.mjs` WServOrm、`src/baseline.mjs` digestRow、buildBaseline、isBaselineValid、compareBaseline、getRejectKey、`src/checkOptRemoved.mjs` checkOptRemoved、`src/genTestData.mjs` genTestData、`src/getDb.mjs` backup、recover、`src/isOrmFail.mjs` isOrmFail;行尾註解: `src/getDb.mjs` genModels、backup、`src/getMapOrm.mjs` getReasonBadKey、getErrFind、getErrBatch、getMsgsBadKey、execMapOrm;`schema/tables/tests.mjs` 為 4 個欄位之顯示名稱(`name`): 刻意不套;程式碼送出之訊息 0 筆.
- 使用端影響: 四個使用端之前端皆把拒絕值當語系鍵翻譯,查無鍵者顯示通用訊息,procOrm 原文不顯示於畫面;w-web-api、w-web-task 之 spec 曾引用 `找不到使用者資訊`(2026-10-12 已交建議檔).
- 測試: `test/unit-mapOrm.test.mjs` U03-U18、U21-U23、X02-X04;`test/api-procOrm.test.mjs` A02、A03、A07;`test/unit-WServOrm.test.mjs` K04、L01、L02、T01、P06.
- 變更紀錄: 2026-12-24 so1533(晚於 1.1.94): 規則 2、3 不回顯表名、mode、主鍵(README〈Breaking changes〉;`test/unit-ormresult.test.mjs`);1.1.8 由中文改英文,位置由 `第N筆`(自 1 起)改 `data[k]`(自 0 起);同版把 schema 範例之 log 改英文,並補上漏掉之 `$`(原印出字面之 `{keyTable}`).

## R-PERITEM-01 save、del、mix 之逐筆失敗即 reject

- 狀態: 已套(1.1.7).
- 單一擁有者: `src/getMapOrm.mjs` execMapOrm;逐筆判讀用 w-data-collector 之 `src/getItemsFail.mjs`(本套件不另設同名檔,見 R-COMPAT-01).
- 規則:
  1. save、del 之 ORM 回傳為逐筆陣列(規格 T2);任一筆不是 `ok === 1`(ok 為 0、缺 ok、非物件、少一筆)即 reject,並列出該筆之位置(格式見 R-MSG-01 規則 3).應有之各筆於呼叫 ORM 之前取得(`src/isOrmFail.mjs` getRowsExpect).查無(ok:1、n:0)不是失敗.
  2. 單筆失敗不中斷整批,reject 時其餘筆已寫入.
  3. mix 依 add、del、diff 之序執行.逐筆失敗不中斷後續步驟,全部完成後一併 reject;整批性錯誤(ORM reject、同步拋錯、回傳不是 Promise,或 R-ORM-RESULT-01 規則 4 所列之回傳)立即 reject,後續步驟不執行;同步拋錯與回傳不是 Promise 者由 callOrm 轉為 rejection,與 reject 走同一條路徑(同一診斷、同一固定訊息).**立即 reject 之訊息併入先前步驟已累積之逐筆失敗**(rejectStep;次序同步驟之次序,以 `; ` 相接),如 `failed to delete data: data[1]; failed to update data`: 只報該步驟會使呼叫端以為先前之步驟皆已完成.
  4. insert 回聚合物件,其錯誤皆整批 reject,不做逐筆列舉.沒有明確回報成功即固定字串 reject `failed to insert data`(原文只進診斷細節).判準為單一謂詞 `src/isOrmFail.mjs`(R-ORM-RESULT-01 規則 1).save、del 回傳不是陣列者無從逐筆確認,固定字串 reject(2026-12-24 so1533;原「非陣列不檢查」).兩形狀處置相同(固定字串,不列失敗筆;失敗筆只進 log).mix 之 add 步取 `wo.insert(add)` 之回傳同判,視為整批性錯誤而立即 reject,del、diff 步驟不執行(陣列形亦然,取捨: insert 之失敗不論形狀皆視為 insert 失敗,不併入待全部步驟完成才 reject 之逐筆失敗).已寫入之筆無從回復.契約內之 ORM 行為零改變.備份還原 recover 同判準,見 R-DB-01 規則 3.
  5. 失敗訊息只列位置,與呼叫端送出之列同序,故不分原輸入或複本.本套件補出之主鍵只寫於複本,reject 時呼叫端未曾取得.
  6. 逐筆失敗而 reject 時不執行後處理.
  7. mix 之 del 之各筆不檢查是否為物件(後端之逐筆失敗),**呼叫 ORM 之後讀取各筆之主鍵不得拋錯**(2026-12-29 so1838): 含 `null`、`undefined` 者原於組回傳值時拋 TypeError,成為 `failed to process input`,逐筆失敗之訊息遺失且 diff 不執行.
- 已知限制: `mix` 之步驟回傳之元素其 `ok` 為拋錯之存取器者,以 `failed to process input` reject,先前步驟之逐筆失敗不列(只有自製之 ORM 造得出此回傳).
- 盤點指令: Grep `src/` 搜 `getItemsFail\(|isOrmFail\(`.
- 站點全集與判準(2026-12-25 重跑盤點指令):
  - `getItemsFail` 6 處: `src/getMapOrm.mjs` execMapOrm 之 save、del、mix 之 del、mix 之 diff,`src/genTestData.mjs` genTestData(funTest 之寫入),`src/getDbBackupAndRecover.mjs` getMsgFail(還原失敗訊息之逐筆明細): 已套.
  - `isOrmFail` 4 處(不含 `src/isOrmFail.mjs` 之定義): execMapOrm 之 insert、delAll、mix 之 add(不做逐筆列舉,規則 4),`src/getDbBackupAndRecover.mjs` recover 之 `woItems[v.name].insert(v.data)`(不經 procOrm,同判準,R-DB-01 規則 3): 已套.
  - rejectStep(規則 3)之呼叫 6 處: mix 之 add、del、diff 各 2(ORM reject 或拋錯、回傳判為整批失敗): 已套.逐筆失敗只由 del 與 diff 累積,故實際會併入者為 diff 之 2 處;add 與 del 之 4 處此時必無可併入者,輸出與直接 reject 相同,一律經 rejectStep 以免日後調整步驟時漏改.
  - callOrm(規則 3)之呼叫 3 處: mix 之 add、del、diff 各 1: 已套.單獨之 insert、save、del、select、delAll 不經 callOrm: 沒有先前步驟可併入,同步拋錯者由邊界保證拒絕(R-ERR-01 規則 5),刻意不套.
- 測試: `test/unit-mapOrm.test.mjs` U01-U22(含 orm-run03 新增 U17b、U17c、U19b、U19c、U19d,run04 新增 U17d、U19e,並將 U17c、U19c 的「陣列含 ok 為 0 仍 resolve」改為「陣列逐筆皆無 ok 為 0」);`test/api-procOrm.test.mjs` A01-A04、F01-F05(真 w-orm-lowdb 包一層注入 insert ok:0,F04、F05 為陣列形);`test/unit-isOrmFail.test.mjs` V01-V03(判準真值表);規則 7 為 `test/unit-mapOrm.test.mjs` U25、`test/api-emptyrow.test.mjs` EL03;`test/unit-ormresult.test.mjs` OR24(整批失敗併入先前之逐筆失敗;同一行為另見 `unit-mapOrm` U14c、U18)、OR25(三步驟 × 同步拋錯、拋字串、回傳不是 Promise)、OR26(類別撰寫之 ORM 回傳他 realm 之 Promise: 以有無 `catch` 判定,且以實例之方法呼叫);`test/unit-WServOrm.test.mjs` H01、P06.
- 變更紀錄: 2026-12-25(晚於 1.1.94): 規則 3 之立即 reject 併入先前之逐筆失敗(原只報該步驟),同步拋錯者同(原為 `failed to process input`,先前之逐筆失敗遺失;README〈Breaking changes〉);1.1.7(2026-10-11)由靜默 resolve 改為 reject;1.1.8 改用 w-data-collector 之 getItemsFail;1.1.17 之後(2026-10-23 orm-run03,未發布): insert 與 mix 之 add 增判聚合結果 ok 為 0(來源: w-web-api 主責 agent 之建議書 R18,實測屬實);同日 orm-run04(未發布): 判準抽為共用謂詞,擴及逐筆陣列形,並供備份還原 recover 使用(主控裁示原則 1、4,皆修);同日 orm-run05: 謂詞更名 `isOrmFail`(檔 `src/isOrmFail.mjs`、測試 `test/unit-isOrmFail.test.mjs`),擴及 save、del、delAll 與 mix 之 del、diff、genTestData,見 R-ORM-RESULT-01.

## R-ORM-RESULT-01 ORM 寫入類函數之回傳只認明確回報之成功(`ok === 1`),其餘一律 reject 或拋錯,不得當成功

- 狀態: 已套(2026-10-23 orm-run05;主控裁示:原則 1 預設拒絕、原則 4 所有入口一致,一次盤點全部站點;2026-12-24 so1533 判準由「`ok` 為 0 才算失敗」改為「`ok` 為 1 才算成功」,晚於 1.1.94).
- 單一擁有者: 整批函數(`insert`、`delAll`)為 `src/isOrmFail.mjs`;逐筆函數(`save`、`del`)為 w-data-collector 之 `getItemsFail`(同判準,依應有筆數逐筆);診斷摘要 `getBriefResult`(`src/getDiagBrief.mjs`)之判準須與之一致.各站點之處置見下表.
- 契約依據: `w-orm系列套件統一規格.md`(T2 回傳型別、T4 `ok` 與錯誤處置、各函數規格)與 `w-orm-mdb`、`w-orm-reladb` 之 `createStorage` JSDoc、`w-orm-lmdb`、`w-orm-level` 之 `close`:
  - `select(find)` → 數據列陣列(列內欄位可能名為 `ok`),失敗一律 reject.
  - `insert(data)` → 聚合 `{ n, nInserted, ok }`,`ok` 恆為 1,錯誤皆整批 reject(`option.returnList` 開啟時為逐筆陣列,本套件不使用).
  - `save`、`del` → 與輸入等長之逐筆陣列,單筆失敗該筆 `ok:0` 並附 `err`,整批仍 resolve;整批性錯誤 reject.
  - `delAll(find)` → 聚合 `{ n, nDeleted, ok }`,`ok` 恆為 1,錯誤皆整批 reject.
  - `createStorage()` → 狀態字串(mdb: `'existed'`/`'created'`;reladb: `'created'`),失敗 reject(reladb 以 `si.err` reject).
  - `close()` → resolve `undefined`(level)或內部 `client.close()` 之結果(lmdb),失敗 reject.
- 規則:
  1. **成功之定義**: `insert`、`delAll` 為聚合物件且 `ok === 1`,或(他種後端)非空陣列而每一筆皆 `ok === 1`;`save`、`del` 為陣列,且輸入之每一筆在同位置皆有 `ok === 1` 之物件(`save`、`del` 回聚合物件者,即使 `ok` 為 1 亦無從逐筆確認,視為失敗).不符者 reject(procOrm)或拋 Error(工具路徑).`{ ok: true }`、`{ ok: '1' }` 不是成功.
  2. `undefined`、`null`、原始值、無 `ok` 鍵之物件、空陣列(`insert`、`delAll`)、缺 `ok` 或少一筆之陣列**皆為失敗**,因無法確認已寫入(2026-12-24 so1533;原「維持不檢查」).`ok:1` 而 `n:0`(略過、未命中)為正常.輸入為 0 筆之 `save`、`del` 回 `[]` 為成功.`save` 之 `[{}]` 為一列資料(R-ID-01 規則 3 ②),ORM 不寫入並回 `[]` 者少 1 筆,故為失敗.
  3. 訊息: 契約形狀之逐筆失敗列位置 `data[k]`(R-PERITEM-01、R-MSG-01);不是陣列之 save、del 與任何形狀之 insert、delAll 無從逐筆列出,固定字串 `failed to insert data`、`failed to save data`、`failed to delete data`、`failed to update data`(mix 之 diff),ORM 回傳原文預設不輸出,只在診斷輸出之細節(`opt.logDetail`、`opt.funLog`,R-DIAG-01;2026-10-28 orm-run01 由「只進 console.log」改).工具路徑(recover、genTestData)為 Error,訊息含表名與 ORM 回傳原文,原文無法序列化者(BigInt、循環、`toJSON` 拋錯)為固定字樣 `<cannot be serialized: <型別>>`(`getShowRaw`);ORM 函數自身 reject 或拋錯,或判讀其回傳而拋錯(元素之 `ok`、`err` 為拋錯之存取器)者,同一起首接原錯誤之訊息(`getShowErr`),原錯誤(已遮罩)在 `cause`(R-DB-01 規則 3;Error 訊息為回傳契約,不受 R-DIAG-01 影響).
  4. **mix**: ORM 函數 reject、同步拋錯或回傳不是 Promise,add 沒有明確回報成功,del 與 diff 之回傳不是陣列,皆視為整批性錯誤,立即 reject 並併入先前步驟之逐筆失敗,後續步驟不執行(R-PERITEM-01 規則 3);契約形狀之逐筆失敗仍待全部步驟完成後一併 reject.
  5. **讀取類不檢查**: `select` 之回傳為數據列,列內欄位可能名為 `ok`,以 `isOrmFail` 判讀會把正常數據誤判為失敗;失敗只以 reject 表達.`createStorage`、`close` 之回傳為狀態值,失敗以 reject 表達,無 `ok` 可檢.
  6. **新增 ORM 呼叫站點須先歸類**: `test/unit-ormsites.test.mjs`(O01)逐行去除註解後盤點 `src/*.mjs` 內 `.方法(` 之呼叫次數,與下表一致;不一致即失敗,須回本表判定「已檢查」或「不適用」後再更新測試之預期表.不得以括號記法或動態方法名呼叫 ORM(O02),ORM 建構僅 `getWoItems` 一處(O03).
- 已知限制: `genTestData` 之 `funTest` 回傳之陣列以拋錯之存取器為元素者,該錯誤原樣拋出,不列表名、不經遮罩,`save` 不被呼叫(使用端自己之函數所產生之資料).
- 盤點指令(可重跑): Grep 工具搜 `\.(select|selectByPk|selectAll|insert|insertBulk|save|del|delAll|selectGfs|selectByPkGfs|insertGfs|delGfs|delAllGfs|createStorage|close|backup|recover|funTest|funTestAndSave)\(|new WOrm\(`,路徑 `src/`、glob `*.mjs`,逐行排除註解(以 `//` 或 `*` 起首);另搜括號記法 `\[['"\`](同上方法名)['"\`]\]` 應為 0 筆.2026-12-25 結果: **19 站**(`src/` 內,不含註解行),即下表 #1～#19,**未歸類 0**;#20 為實例上之包裝,不被樣式命中而另列;另有外部站點 2(w-data-collector,見表末).
- 站點全集與判準(以「檔名＋函數名」書寫,計次以 O01 為準;2026-12-24 so1533 重跑盤點指令: 站點與計次不變,表內「已檢查」「本輪補」之判準一律改為規則 1、2,save、del 之站點〔#4、#5、#8、#9、#15〕為先判是否陣列、再以 `getItemsFail` 逐筆,不再呼叫 `isOrmFail`;#17 之 `br.backup`、#18 之 `br.recover` 不變):

| # | 檔與函數 | 呼叫 | 契約回傳 | 現行是否檢查失敗 | 處置 |
|---|---|---|---|---|---|
| 1 | `getMapOrm.mjs` hasMissingRow | `wo.select`(mustExist 之存在檢查) | 數據列陣列 | 非陣列視為空(判不存在,fail-closed);失敗 reject 由呼叫端 catch 轉固定字串 | 不適用(讀取類,規則 5) |
| 2 | `getMapOrm.mjs` execMapOrm | `wo.select`(select 模式) | 數據列陣列 | 失敗 reject → `failed to select data` | 不適用(讀取類,規則 5) |
| 3 | `getMapOrm.mjs` execMapOrm | `wo.insert`(insert 模式) | 聚合 ok:1 | 已檢查(`isOrmFail`,run03/04) | 已套: `failed to insert data` |
| 4 | `getMapOrm.mjs` execMapOrm | `wo.save`(save 模式,含 mustExist 之 `autoInsert:false` 呼叫形式) | 逐筆陣列 | 逐筆已檢查(1.1.7 起);聚合形違約原未檢查 | **本輪補**: `failed to save data`;mustExist 下優先於 `rowNotFound` |
| 5 | `getMapOrm.mjs` execMapOrm | `wo.del`(del 模式) | 逐筆陣列 | 逐筆已檢查;聚合形違約原未檢查 | **本輪補**: `failed to delete data` |
| 6 | `getMapOrm.mjs` execMapOrm | `wo.delAll`(delAll 模式) | 聚合 ok:1 | **原完全未檢查**(只有 catch) | **本輪補**: `failed to delete data` |
| 7 | `getMapOrm.mjs` execMapOrm | `wo.insert`(mix 之 add) | 聚合 ok:1 | 已檢查(run03/04) | 已套: 立即 reject |
| 8 | `getMapOrm.mjs` execMapOrm | `wo.del`(mix 之 del) | 逐筆陣列 | 逐筆已檢查;聚合形違約原未檢查 | **本輪補**: `failed to delete data`,立即 reject |
| 9 | `getMapOrm.mjs` execMapOrm | `wo.save`(mix 之 diff) | 逐筆陣列 | 逐筆已檢查;聚合形違約原未檢查 | **本輪補**: `failed to update data`,立即 reject |
| 10 | `getDbBackupAndRecover.mjs` backup | `v.select()` | 數據列陣列 | 失敗 reject 原樣轉出(經 `diag.err`);不是陣列者拋錯(R-DB-01 規則 2) | 不適用(讀取類,規則 5) |
| 11 | `getDbBackupAndRecover.mjs` recover | `createStorage()`(needCreateStorage) | 狀態字串,失敗 reject | reject 或拋錯者包成列出該表與已寫入之表之 Error,原錯誤在 `cause`(R-DB-01 規則 3) | 回傳值不適用(規則 5;run04 觀察「未檢查」經查契約不成立) |
| 12 | `getDbBackupAndRecover.mjs` recover | `insert(v.data)` | 聚合 ok:1 | 已檢查(run04);reject 或拋錯者同 #11 | 已套: Error,於該表停止 |
| 13 | `genTestData.mjs` genTestData | `v.funTestAndSave(woItems)` | 資料列(w-data-collector 之 build 產生;其內部 ORM 呼叫見外部站點) | — | 不適用(回傳非 ORM 結果) |
| 14 | `genTestData.mjs` genTestData | `v.funTest(woItems)` | 資料列(純資料產生,不呼叫 ORM) | — | 不適用(無 ORM 呼叫) |
| 15 | `genTestData.mjs` genTestData | `woItems[k].save(rs)`(funTest 模式) | 逐筆陣列 | 逐筆已檢查;聚合形違約原未檢查;reject、拋錯與判讀回傳而拋錯者包成列出該表之 Error,原錯誤在 `cause`(規則 3) | **本輪補**: Error,內文列 ORM 回傳原文 |
| 16 | `getWoItems.mjs` closeWoItems | `wo.close()`(closeAll 與建構中途失敗共用,R-CLOSE-01) | resolve 空值,失敗 reject | 失敗皆輸出診斷;closeAll 於全部嘗試後 reject 第一個,建構中途失敗者不轉出 | 不適用(規則 5) |
| 17 | `getDb.mjs` backup | `br.backup(woItems)` | 本套件內函數(委派) | — | 不適用(無 ORM 回傳;其 ORM 站點為 #10) |
| 18 | `getDb.mjs` recover | `br.recover(...)`(委派) | 本套件內函數(委派) | — | 不適用(無 ORM 回傳;其 ORM 站點為 #11、#12) |
| 19 | `getWoItems.mjs` getWoItems | `new WOrm(useOpt)`(建構) | 實例;失敗以拋錯表達 | 拋錯經 `diag.err` 轉出,先前已建立者於背景關閉(R-CLOSE-01) | 不適用(建構無回傳可檢查,O03) |
| 20 | `WServOrm.mjs` recover | `brRecover(...)`(低階 recover 之別名;實例上 recover 之包裝,帶入診斷設定,orm-run01) | 本套件內函數(委派) | — | 不適用(無 ORM 回傳;其 ORM 站點為 #11、#12;不含 `.recover(` 字樣,故不計入 `unit-ormsites` O01) |
| E1 | `node_modules/w-data-collector/src/build.mjs` funTestAndSave(外部,不屬本套件) | `wo[keyTable].createStorage()`(funTestAndSave) | 狀態字串 | — | 不適用(規則 5) |
| E2 | 同上 | `wo[keyTable].save(rs)`(funTestAndSave) | 逐筆陣列 | 已檢查(新版 `getItemsFail`,只認 `ok === 1`;不是陣列者拋錯) | **已結案**(2026-12-24 so1533: w-data-collector 新版已補,本套件隨依賴升級取得) |

- 統計: 20 站(orm-run01 增 #20) = 已檢查 9(#3、#4、#5、#6、#7、#8、#9、#12、#15;其中 orm-run05 補強 #4、#5、#6、#8、#9、#15 共 6 站)+ 不適用 11(#1、#2、#10、#11、#13、#14、#16、#17、#18、#19、#20);未歸類 0.
- 測試: `test/unit-mapOrm.test.mjs` U03b/c、U10c、U12b、U14b/c/d、U21b/c、U24/b/c/d;`test/api-procOrm.test.mjs` F06-F09(真 w-orm-lowdb 包一層注入);`test/unit-isOrmFail.test.mjs` V01-V03;`test/unit-ormsites.test.mjs` O01-O03;`test/unit-getDb.test.mjs` B05b-B05f(recover);`test/unit-ormresult.test.mjs` OR 組(各站點 × 各種未明確回報之形狀、摘要與判準一致、genTestData;OR44 為 hookFunTestData 增列而回傳少一筆,OR45 為無法序列化之回傳,OR46、OR47 為 genTestData 判讀回傳而拋錯與 `save` 自身 reject 或拋錯,OR48 為 `save` 之包裝後連線錯誤,OR49 為 `save` 所 reject 者不是 Error).
- 變更紀錄: 2026-12-25(晚於 1.1.94): genTestData 之 `save` 自身 reject 或拋錯、判讀其回傳而拋錯者,改為列出失敗之表之 Error,原錯誤在 `cause`(原原樣轉出且沒有表名;README〈Breaking changes〉).2026-12-24 so1533(晚於 1.1.94): 判準反轉為只認成功(不相容,README〈Breaking changes〉);實測原行為: ORM 回 `undefined`、`{}`、`[]`、少一筆、`{ ok: false }` 時五種寫入皆回成功,`mix` 之新增未寫入而舊列已刪仍回成功.2026-10-23 orm-run05 新增(主控裁示:run04 觀察 delAll、createStorage 未檢查,一次盤點全部站點).

## R-INPUT-01 寫入、select 與 delAll 之輸入形狀

- 狀態: 已套(1.1.10 之後,2026-10-14;裁示 D4、D5、D6).select 之 find 檢查於 1.1.11 之後(2026-10-17)補上(使用者 2026-10-16 裁示,dspec 一之一;主控派工裁示 D3).
- 單一擁有者: `src/getMapOrm.mjs` getOwnItem(woName 之查表,規則 5;含 isIdCast 內之 ds 查表)、getItemsNotObj(元素檢查)、getErrFind(select 與 delAll 之 find 檢查,同時負責 R-OBJ-01 規則 3、5 之 `__proto__`、存取器與深度檢查)、mapOrm(mix 各段之檢查)、adjustData(空物件列之補值,見 R-ID-01 規則 3).
- 規則:
  1. insert、save: 輸入為物件或陣列,各筆須為一般物件(wsemi isobj,`[object Object]`);單一非物件輸入視為第 0 筆.否則於任何寫入之前整批 reject: `failed to insert data, not an object: data[0]`、`failed to save data, not an object: data[0]`.空陣列照舊交 ORM.**批次容器**(2026-10-20 第 82 項,R-OBJ-01 規則 7 ③): 輸入若為 `Array.isArray` 之陣列,須為乾淨之真密陣列,Proxy 或原型鏈有標籤 → `failed to insert data, unsupported irregular object or array`,有空洞 → `failed to insert data, unsupported sparse array: data[k]`、索引為存取器 → `…, unsupported accessor property: data[k]`(save、del〔`failed to delete data, …`〕同),已撤銷之 Proxy → 容器層 `…, unsupported irregular object or array`(無位置),於讀任何元素之前檢查(以描述子逐索引,不執行 getter).原空洞容器於 insert、save 為 `not an object: data[k…]`(並為每個空洞配置一個物件,稀疏巨陣列 OOM),於 del 原樣交後端.偽造 `Symbol.toStringTag` 為 `Array` 之類陣列物件不再被當陣列(原 `isarr` 為真而繞過規則 3),視為單一列,由 R-OBJ-01 規則 7 ② 以 `irregular` 拒收.
  2. mix: input 須為非空物件(既有);add、del、diff 若給予(非 undefined)須為陣列,否則 reject 既有之 `invalid input of mix, need the result object of ltdtDiffByKey`;add、diff 之各筆須為一般物件,否則整批 reject `failed to insert data, not an object: data[k]`、`failed to update data, not an object: data[k]`(兩段皆有者以 `; ` 串接).del 之各筆不檢查(同 del 模式,交後端逐筆處置),**但 add、del、diff 三段各為批次容器,須為乾淨之真密陣列**(`failed to insert data|delete data|update data, unsupported irregular object or array|unsupported sparse array: data[k]`,多段以 `; ` 串接,於各段形狀檢查之後、任何元素讀取之前); 偽造標籤之類陣列(`isarr` 為真而 `Array.isArray` 為假)視為「非陣列」,回既有之 `need the result object of ltdtDiffByKey`.另 **mix.del 列之 id 須為自有資料屬性**,見 R-MIX-01 規則 6.
  3. select、delAll: find 若給予(非 undefined)須為**純物件**(isPlainObj: 原型鏈乾淨(isCleanChain: 無 Proxy、無任何自有 `Symbol.toStringTag`,不執行使用端程式)、wsemi isobj 為真,且原型為 null、本 realm 之 `Object.prototype`,或某 realm 之 `Object.prototype`(isRealmObjectProto,2026-10-19 規則 6 起: 原型為 null、自有鍵名集合同本 realm 之 `Object.prototype`、`constructor` 為資料屬性之函數且其 `Function.prototype.toString` 與 `Object` 相同、且其 `prototype` 指回該原型;只有 `constructor` 一鍵、鍵名多或少、`constructor` 為 getter 或指向他處之偽原型皆不通過),故 `Object.create(null)` 與跨 realm(vm)之物件通過,`Object.create(Object.create(null))`(原型為 null 原型之一般物件,條件繼承自原型而自有鍵為空)不通過),否則 reject `invalid find of select, need an object`、`invalid find of delAll, need an object`.undefined 與空物件 `{}` 為無條件(select 回全部、delAll 刪除全部;規格與 dspec 一之一).`null`、陣列、字串、數字、布林、函數、Date、RegExp、Map、Set、包裝物件(`new String`、`Object(1)`)、`arguments`、類別實例、`Object.create(proto)`、偽造 `Symbol.toStringTag` 之 Map 皆 reject.
     - 純物件而非 isobj 之理由: isobj 以 `Object.prototype.toString` 判定,類別實例與偽造 `Symbol.toStringTag` 者通過,而其自有可列舉鍵可能為空,在字串型主鍵表被 mapOwn 複製成 `{}`,令條件消失(select 回全表、delAll 刪全表),違反 dspec 一之 2②③(外審 opus #4、sol F2 實測).dspec 一之一第 2 點之清單亦含類別實例.寫入列(規則 1、2)仍用 isobj,複製只取自有鍵,無條件消失之問題.
  4. 檢查之順序: woName 檢查(規則 5)最先,其後批次容器檢查(R-OBJ-01 規則 7 ③,寫入與 del)、形狀檢查、R-OBJ-01 之 `__proto__`、存取器與深度檢查、R-ID-01 規則 5 之無效主鍵檢查(2026-11-20 第 568 項,僅 insert、save、mix 之 add 與 diff,且只於主鍵欄為字串型或未知型之表)、R-ID-02 轉型、R-XSS-01 預檢、R-MIX-01 同鍵檢查,皆於任何寫入(或查詢)之前.
  5. woName(資料表名)須為 woItems 之**自有字串屬性**(getOwnItem: `typeof` 為 string 且 `Object.prototype.hasOwnProperty.call`),否則(含非字串者)於任何 ORM 呼叫之前 reject `can not find table in ORM`(不回顯 woName,R-MSG-01 規則 2).原以 lodash `get(woItems, woName, null)`: 取到原型鏈上之值(`__proto__`、`constructor`、`toString`、`hasOwnProperty` 等)並解析路徑(`tests.select` 取到 ORM 之函數),`wo.select is not a function` 以 TypeError 物件 reject(違反 R-ERR-01 規則 1).ds 之鍵含 `.` 之資料表為自有屬性,照常.isIdCast 之 `get(ds, woName, null)` 同改為 getOwnItem.getWoItems 以 wsemi `setOwnKey` 建立 woItems 之各表(2026-12-29 so1838 由 `Object.defineProperty` 改用,`getDb.mjs` genModels 之 `tabs` 同;其餘 defineProperty 站點為刻意不換: `baseline.mjs` 零相依,`getMapOrm.mjs` 之寫入列原型上可能有 setter 與複製描述子,`WServOrm.mjs` readContract 沿用原型,由 `unit-ormsites` O04 鎖定;ds 之鍵 `__proto__` 為自有屬性而非改設 woItems 之原型,與 R-OBJ-01 規則 2 同理;原 `woItems[v] = wo` 令該表不可用且不被 closeAll 關閉,外審 opus 二輪 F10).
- 依據: adjustData 之 clearXSS 以 lodash each 遍歷各元素,字串、陣列元素被展開成 `{0:…,1:…}` 寫入、數字等變成 `{}`,resolve 而寫入垃圾紀錄,並繞過 w-orm-lmdb 1.0.39 之「元素須為物件」檢查(審計 run01 全盤 M6);mix 各段為物件時回報為每欄一個 `{id: undefined}`(M7);後端對非物件之 find 一律刪除全表(M10,lmdb、lowdb、reladb 實測);select 之非物件 find 於多數後端視為無條件而回全表,傳了值卻不是條件物件通常是呼叫端之錯誤(如變數意外為 null),默默回全表比報錯危險(dspec 一之一,使用者 2026-10-16 裁示).
- 已知限制:
  - 規則 3 之純物件判準比主控派工裁示 D3 字面之「一般物件(與 delAll 同式)」更嚴(delAll 原用 isobj,現與 select 共用 getErrFind,一併收緊): 為外審 opus #4、sol F2 實測之靜默全表操作而收緊,與 dspec 一之一第 2 點之清單一致;影響僅及傳類別實例、`Object.create(proto)` 等之行程內呼叫端(庫內盤點 0 處).主控 2026-10-17 複審裁示採用(T2).
  - 經 JSON 傳輸(如 w-serv-webdata 資料通道)時,陣列內之 `undefined` 成為 `null`(JSON 語意,以 `JSON.stringify([undefined])` 為 `[null]` 推論,w-conver-hapi 之序列化未另實測),故前端明示傳 `select(undefined)` 者到達本套件為 `null` 而被 reject;不帶參數或僅帶回調函數之 `select()`(w-serv-webdata 客戶端 `args=[...arguments]`,回調函數被剔除)到達者為 `undefined`,照常.
- 盤點指令: Grep `src/getMapOrm.mjs` 搜 `getItemsNotObj\(|getErrFind\(|getMsgsBadKey\(|getOwnItem\(|need the result object`;並搜 `get\(woItems|get\(ds, woName|woItems\[|ds\[woName\]` 確認 woName 之每個查表處皆經 getOwnItem 或已由其保證(`ds[woName]` 於 `wo` 為自有屬性之後).
- 站點全集與判準(2026-12-25 重跑盤點指令,未註檔名者為 `src/getMapOrm.mjs`):
  - getErrFind(以 isPlainObj 判定)之呼叫 2 處: execMapOrm 之 select(早於 castIdFind 與 `wo.select`)、delAll(早於 castIdFind 與 `wo.delAll`): 已套(select 為 2026-10-17 新增).
  - woName 檢查(規則 5): getOwnItem 之呼叫 2 處,execMapOrm 之查表與 reject(早於 isIdCast 與一切 ORM 呼叫)、isIdCast 之 ds 查表;`src/getWoItems.mjs` getWoItems 之建表(setOwnKey): 已套(2026-10-17 run02).`ds[woName]` 之直接取用(adjustData 取 keys 與判主鍵型別,共 2 處)發生於 `wo` 已確認為 woItems 自有屬性之後(ds 與 woItems 不一致者另拋 Error 由 adjustData 之 catch 轉為字串): 刻意.
  - 元素檢查(getItemsNotObj)2 處: execMapOrm 之 insert 與 save 共用段、mix 之 add 與 diff;mix 另依序有 input 檢查、add、del、diff 為存取器之檢查與快照、各段陣列檢查、批次容器檢查(getErrBatch): 已套.
  - 行程內工具路徑之 `woItems[…]`(`src/genTestData.mjs` genTestData、`src/getDbBackupAndRecover.mjs` recover): 不收請求輸入之表名,鍵為 ds 之鍵或已於寫入前驗證為自有屬性者(R-DB-01 規則 3): 不適用.
  - del 之各筆: 刻意不套(交後端;del 之無效列為後端之逐筆失敗,R-PERITEM-01).
- 測試: `test/unit-pkcast.test.mjs` E01-E04;`test/unit-objcopy.test.mjs` D01-D04(D01 非純物件之語料 × 四種資料表型態 × select/delAll、D02 未給/undefined/`{}`/一般條件、D04 null 原型與跨 realm 之純物件照常、D03 字串且不回顯)、W01-W03(woName: 原型鏈名稱、路徑字串、非字串一律固定字串 reject 且 ORM 未被呼叫;ds 之鍵含 `.`、為 `constructor` 或 `__proto__` 者照常);`test/api-objcopy.test.mjs` A17、A18.

## R-MIX-01 mix 之跨段同鍵整批拒絕

- 狀態: 已套(1.1.10 之後,2026-10-14;裁示 D1,與 R-ID-02 同版).
- 單一擁有者: `src/getMapOrm.mjs` getMsgsMixSameId(比對與訊息)、getMixIdKey(比對用之鍵).
- 規則:
  1. mix 依 add、del、diff 之序執行.於任何步驟之前(R-INPUT-01 之形狀檢查、R-ID-02 之轉型、R-XSS-01 之主鍵預檢之後),比對 add 與 del、del 與 diff 之主鍵: 任一組含同一主鍵者整批 reject,不寫入任何一筆.
  2. 比對用之鍵: 非空字串取其值;有限數字取 `String(v)`(故整數主鍵欄之 5 與 `'5'` 亦視為同鍵);其餘(未提供)不參與比對.比對以 R-ID-02 轉型後之值為準.
  3. add 與 diff 同鍵者(insert 略過、save 更新)不遺失資料,不攔.
  4. 訊息只列位置、不回顯主鍵(del 之主鍵不經 XSS 檢查): `invalid input of mix, same id in add and del: add[0], del[1]`;兩組皆有者以 `; ` 串接;截斷與 10 筆上限同 R-MSG-01 規則 3.
  5. 同鍵之判斷只及於本套件正規化後之值;後端之寬鬆比對(Jet 不分大小寫等)本套件無從得知,不在此列(已知限制).
  6. **比對所見之主鍵即實際寫入或刪除所用之主鍵**(2026-10-20 第 82 項,B-02 ④ 與 F6,主控裁示 Q2(a)): ①比對鍵一律經 `getRowId`(R-OBJ-01 規則 7 ①)——只認自有可列舉之資料屬性; add、diff 列因此不再讀到不可列舉/繼承之 id(原誤拒為 `same id`,與 adjustData 之 `mapOwn` 實際寫入者不同); ②**mix.del 列**之 id 因交後端的是原物件(後端讀 id 之方式不一: w-orm-lowdb 的 cloneDeep 保留原型並執行 getter),本層無法保證與後端所讀一致,故 mix.del 列須滿足: 非 Proxy、原型鏈無標籤(`isCleanChain`)、沿原型鏈以描述子找 `id` 時,找到者須為**自有、可列舉**之資料屬性(不是繼承、不是存取器、不是不可列舉; 不存在可).**更正**(minimax F5): 首版允許不可列舉之自有 id(w-orm-lowdb 之 cloneDeep 不複製而視為無 id),但其餘後端之讀法未實測,改為 fail-closed; 列為函數(含 callable Proxy、宣稱標籤者)亦 reject(sol F02).不合者整批 reject `failed to delete data, unsupported irregular object or array: data[k]`,於任何步驟寫入之前(`getItemsIrregularId`).實測(修前,字串型表): add `[{id:'a7'}]` 加 del 列 `id` 為 getter(比對時回 `x`、其後回 `a7`)→ add 之 `a7` 隨即被後端刪除而 resolve(正是本規則欲防之資料遺失).一般 `del` 模式不受此檢查(R-INPUT-01 規則 2: 各筆交後端),僅 `getRowId` 與批次容器檢查生效.
  7. **del 於列檢查之後、同鍵比對之前取快照**(2026-12-28 so1727,晚於 1.1.97;R-SNAP-01;`unit-snapshot` SN03、SN04、SN06): 刪除於新增之後執行,其間呼叫端於 del 陣列加入一筆或改動某列之主鍵者,原會刪除未經同鍵比對之列(含剛新增者).不是一般物件而帶主鍵之列亦取快照(2026-12-29 so1838;R-SNAP-01 規則 4).
  8. **比對之處理量與列數成正比**(2026-12-29 so1838,晚於 1.1.98): 各段之位置就地累加,前段之位置以命中之主鍵(Set)收集後展開一次並排序;主鍵大量重複時原以展開複製陣列而成平方成長.訊息之位置、順序、上限不變.
- 依據: add 與 del 同鍵時 insert 因已存在而略過、del 隨即刪除,resolve 而資料遺失(審計 run01 全盤 M9: 呼叫端直接給同鍵者於 lmdb、lowdb、reladb 現況即遺失;R-ID-02 之轉型使 `ltdtDiffByKey` 以嚴格比對產生之 add 123、del '123' 成為同鍵,lmdb、reladb、mdb 皆遺失).del 與 diff 同鍵時 del 後由 save 以 diff 之部份欄位重新插入,其餘欄位遺失.ltdtDiffByKey 以嚴格比對產生之輸入本不會跨段同鍵,同鍵即表示輸入與後端之鍵語義不一致.
- 盤點指令: Grep `src/getMapOrm.mjs` 搜 `getMsgsMixSameId|getMixIdKey|mode === 'mix'`.
- 站點全集與判準(2026-12-25 重跑盤點指令,`src/getMapOrm.mjs`): getMixIdKey(呼叫 2 處,皆於 getMsgsMixSameId)、getMsgsMixSameId(呼叫 1 處,execMapOrm 之 mix: 於形狀檢查、R-OBJ-01 之鍵檢查、mix.del 列之主鍵檢查、R-ID-01 規則 5 之無效主鍵檢查、R-ID-02 之轉型、R-XSS-01 之主鍵預檢之後,第一個寫入之前): 已套.del、insert、save 模式無跨段,不適用.
- 實測(2026-10-14,`tmp/run02/review/out/rv-{lmdb,reladb,mdb}-fix.txt` A 段): 表內 `'123'`、mix 輸入為 `ltdtDiffByKey` 產生之 add `[123]`、del `['123']` → 三後端皆 reject `invalid input of mix, same id in add and del: add[0], del[0]`,表內不變(HEAD: lmdb 主鍵換新、reladb 表內清空、mdb reject `failed to insert data`).
- 測試: `test/unit-pkcast.test.mjs` M01、M02(各段內重複主鍵之訊息)、M03(處理量);`test/api-pkcast.test.mjs` A10.
