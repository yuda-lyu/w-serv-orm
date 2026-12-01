# 累積經驗

本檔為執行工作時特有之累積經驗,留給後續之嘗試、執行與判斷,由agent自行編列、擴充與維護.

> **2026-10-22 整理**:2026-10-11～17 之經驗(16 節,20 節中標題日期在 2026-10-17 以前者)已抽出至 `experience_20261022.md`,原文逐字搬移、節號與標題不變;需要久遠經驗時再調閱。本檔留 2026-10-19 起之經驗。

> **2026-10-29 整理**:2026-10-19～23 之經驗(9 節:第 33 項批 3 至 orm-run05)已抽出至 `experience_20261029.md`,原文逐字搬移、節號與標題不變。本檔留 2026-10-28 起之經驗。

## orm-run01(2026-10-28 派工,新 session): 診斷輸出不得含資料值(R-DIAG-01)

規則見 `rulebook_diag.md` R-DIAG-01(含 72 站全集).以下只記往後會再用到的經驗.

- **「console 診斷」要整個 `src/` 盤,不只建議書列的行**: 建議書只列 `getMapOrm.mjs` 之 8 站,實盤 72 站,其中 `getSettings.mjs` 傾印整份設定(含 `dbPassword`)、`genTestData` 預設印整批資料列、`getDb` 之 `console.log(err)` 印含 ORM 回傳原文之 Error,皆同型.盤法: 逐行去註解後依檔計次(`unit-diaglog` S01),新增站點即失敗而被迫歸類;計次比行號穩.
- **單一出口 `diag(label, safe, getDetail)`**: 每個站點同時給「安全摘要」與「完整細節(thunk)」,預設輸出摘要、`logDetail` 輸出細節、`funLog` 收三者.細節用 thunk 是因為快照(`snapSafe`)與 `e.toString()` 只有在有消費者時才該計算.摘要與細節在站點旁成對寫,審查時一眼可核對「預設不含 id」.
- **摘要的錯誤類別用白名單樣式,不信任 `name`/`code` 的內容**: `err.name` 是使用端可改的字串,`code` 可能夾帶主鍵;類別名稱 `^[A-Za-z][A-Za-z0-9_]{0,39}$`、代碼 `^[A-Z0-9_]{1,40}$`、數字限有限數.驅動程式錯誤常以原型上的存取器宣告 `name`(MongoServerError),只讀資料屬性會讀不到,故先取建構子名稱再取 `name`.全程用 `util.types` 與屬性描述子,Proxy 與 getter 不執行(O07).
- **斷言失敗時的格式化也要小心**: 變異 M02 令摘要誤含原錯誤物件(含 Proxy),`assert.deepStrictEqual` 失敗時格式化差異會觸發 Proxy 陷阱,mocha 行程以離開碼 0 靜默結束,變異腳本讀不到「N failing」而誤判存活.測試對「可能含不可信物件」的實得值,先轉為純資料(`JSON.parse(JSON.stringify())` 包 try)再比對;變異腳本對讀不到統計者要印尾端輸出,不要預設 0 紅.`spawnSync` 要加大 `maxBuffer`.
- **舊測試把「原文進 log」當預設**: U19d、U22、N11、T01、P06、D07b 等 7 案隨預設改變而紅,不是放寬而是規格改變: 改以 `logDetail: true` 取得舊輸出並保留「reject 不含原文」之斷言,另以新測試鎖預設.`unit-objcopy` 以 `getKinds()` 單點改為 `logDetail: true`,因其 D07/D07b/C03/S14 驗證的正是「快照輸出不執行使用端程式」,預設不輸出快照時這些案會空轉通過.
- **修前紅用 HEAD 副本跑最終測試**: `git archive HEAD src schema package.json` 與 `test/tools` 解到 `tmp/orm-run01/head/`,把最終的新測試檔複製進去,以 `node <repo>/node_modules/mocha/bin/mocha.js` 在該夾跑(不要 `npx`,該夾有 package.json 會嘗試另裝);比「先寫測試再跑舊碼」可靠,因為測試後來又改過(如 P24 的 `<b>` 實際不會被 clearXSS 改寫,首次紅是錯的原因).
- **真實 stdout 要用子行程驗**: 單元測試以替換 `console.log` 擷取,驗不到「行程標準輸出」;`api-diaglog` 以子行程實跑真 w-orm-lowdb(外包一層只讓特定 id 失敗),父行程檢查子行程之 stdout/stderr 位元組,並以 `logDetail` 為正對照.
- **工具路徑的選項型別慣例與建構路徑不同**: `getDb`、`genTestData`、`getSettings` 之 `bLog` 型別錯誤是忽略並用預設,故 `logDetail`/`funLog` 在這些處同樣忽略(`getOptLogLoose`);`WServOrm` 建構是拋 `Error`(`getOptLog`).兩者預設值皆為安全輸出,忽略不致洩漏.
- **外審 terra 第一輪找出 18 項,核實後修了 15 項**(報告留在任務資料夾 `agent-out/orm-run01-evidence/04-review-terra-round1.md`): 我自審時判「不需改」的 18 站(無效參數值、表名、路徑、固定 Error)被指出 `funLog` 給定時仍有直接 console 且傳入值可含帳密,最後改為 72 站全數經 diag,不變式簡化為「除 diag 本體外 `src/` 無 console」,比「逐站分類」好守.教訓: 「這個輸出只是設定值/路徑/固定句,不含資料」的判斷最容易漏,因為值是呼叫端給的.派外審時提示詞要寫明驗收條件與讀檔法、副本內字樣中性化(「注入」「繞過」等改寫),terra max 約 8 分鐘讀完整個套件.
- **診斷輸出的五個「不得影響結果」陷阱**(皆由外審發現,各有測試): (1) 交給 logger 的物件若與組 reject 訊息共用,原地遮罩會改變 reject → 交拷貝、先組訊息再輸出; (2) `e.toString()` 由立即求值改延後求值,會讓拋出 null 之類的邊界從 `failed to process input` 變成 `failed to adjust data` → 維持立即求值; (3) 摘要再讀一次 `ok`、`length` 等屬性,getter 可前後不同或拋錯 → 摘要不重讀、只用描述子與固定常數; (4) 原生 promise 的 `then` 屬性可被覆寫成拋錯的 getter → 用 `Promise.prototype.then.call`; (5) 建構選項讀兩次,getter 可前後不同 → 讀一次、傳固定快照.
- **斷言失敗時格式化實得值也可能拋錯而讓測試行程靜默結束(離開碼 0)**: 實得值含 Proxy 或帶 throwing getter 的物件時(變異使摘要誤含原物件),`assert.deepStrictEqual` 的差異格式化會觸發陷阱.凡實得值可能含不可信物件,先 `JSON.parse(JSON.stringify())` 轉純資料再比對;變異腳本對讀不到統計者標「未判定」不得當作存活或殺死.
- **以 HEAD 實跑確認路徑表的預期值是舊版行為**: 把最終測試複製進 `tmp/orm-run01/head/test/`,補一份 `getDiag.mjs` 讓 import 通過,只跑契約類案(`--grep "C01|C02|O11"`)在 HEAD 全綠,即證明「reject 預期值=舊版行為」,這是契約不變的獨立預言機(C01 本身只比新版各選項,不夠).
- **「拷貝細節」越做越深是陷阱,改成「只用內建操作 + 標記」才收斂**: 外審第二至四輪對 `cpDetail` 逐輪找出 Date 實例方法、`stack` 存取器、Buffer 共用/型別轉換、`structuredClone` 對 SharedArrayBuffer 視圖與小視圖大緩衝區、RegExp 自有 getter、寬/稀疏陣列、非索引鍵等邊界.根因是我試圖「複製所有東西並保真」.最後的政策: 只複製純物件/類別實例/陣列/Error/Date/Map/Set(全用內建方法),其餘(函數、Proxy、RegExp、二進位、Promise…)一律標記字串,存取器以 `[Getter/Setter]` 保留鍵,預算同時計節點與鍵.logDetail 因而對這些值輸出標記而非原值——這是明示的取捨,比保真但有洞好.往後遇到「要把使用端物件交給外部函式又不能被改動」,先決定哪些型別值得保真,其餘標記.
- **外審不會自己收斂**: 四輪各 18/15/7/6 項,後兩輪幾乎都是對「前一輪新寫的防護」的邊界.收斂靠主責決策(縮小範圍、寫入已知限制、說明哪些修正未再送審),不是靠等審查者說通過.每輪回覆前先分類: 屬實且影響預設行為/契約(修)、屬實但病態構造(修或列限制)、與驗收條件衝突(不採納並寫理由).
- **同系列只讀調查的結論(未改檔)**: 7 個 `w-orm-*` 與 `w-serv-webdata` 之 `src/` 無 A 類(資料列、主鍵)站點;各 ORM 的 `emitChange`/`emitError` catch 內 `console.log(例外)` 印使用端訂閱函數拋出的例外,屬弱 B 類;`w-orm-reladb` `WOrmReladb.mjs:558` 重複輸出 `importModels` 失敗結果.`w-serv-webdata` 把 procOrm 的 reject 值原樣回給前端(文件載明之設計),故 procOrm 的 reject 訊息(逐筆失敗列主鍵,R-MSG-01)仍會到前端——本輪不動(契約).

## tm-servorm(2026-10-29 派工,新 session): 計時器測試改以事件同步(R-TRACE-01)

規則與處理清單見 `rulebook_timer.md`;規格 主控 dspec `計時器相關函數之觀察回調與測試.md`.以下只記往後會再用到的經驗.

- **盤點表只是起點,要以「站點全集」重盤**: timer-inv01 明細表列本套件 C 類 13 案、(d) 5 案;讀碼後以 `addFun*` 為軸(Grep 全部 37 處註冊)得 C 類 20 案(多出 I06、I09、K06、K07、L05、D03、N09,同為註冊後固定 `wait`),(d) 6 案(多出 S04:時間量測包在輔助函式 `elapsed`,`Date.now() - t` 的 Grep 看不到).盤法: 先找「被測物的計時器」(`src/` 內唯一一處 `setTimeout`),再反查所有等它的測試站點,不從測試端的等待字串往回找.
- **基準 0 失敗是預期,不是白改**: 本套件 C 類案等的是 1ms 生效計時器,而測試用 `wait(5)`/`wait(20)`;Node 於同一輪事件迴圈建立之計時器依到期時間排序,5ms 者必在 1ms 者之後,故 8 壓力行程、事件迴圈阻塞 400:1000、重度阻塞 1500:3000 下改造前皆 0 失敗(25 次 x 339 案).改造的價值是去掉對「計時器排序實作細節與延遲長短」的依賴: 變異 P01(生效延遲 1ms 改 40ms,非缺陷)舊測試 16 案轉紅、新測試 0;案耗時縮短(例 I09 47→15ms).往後遇到「等自有短計時器」類,先預期基準不會紅,改善證據走「變異 + 耗時 + 設計去除假設」(規格 P7 已載)。
- **註冊失敗之否定觀察用屏障,不用等待**: 要證明「註冊非函數不留下任何排程」,在其後註冊一個無作用 check 並等其 `active` 事件(`test/tools/hookKit.mjs` `settle`);同為 1ms 計時器依註冊先後觸發,屏障到時先前排定者必已生效或確定不會生效.屏障的前提是計時器同時長依序觸發,若日後生效延遲改為不等長須重審.
- **「呼叫進行中」步間改等被測函數自身進入**: I09、K05 原以 `wait(5)` 等呼叫進入 check/後處理,改為擴充函數內 `enter()` 解開 Promise(因果同步),比等時間強.
- **效能時限類改 CPU 時間斷言,但要知道其限制**: `process.cpuUsage` 於 Windows 粒度約 15.6ms(小值呈 0 或 16)、含 GC 等所有執行緒故可大於牆鐘(S13 實測 CPU 376 / 牆鐘 303);量測區間只能含微任務,若跨過會跑他人回呼之巨任務(如負載試驗的事件迴圈阻塞回呼)則同行程他人的 CPU 亦計入.偵測力以變異驗證: 燒 CPU 之變異新舊測試皆紅,`Atomics.wait` 阻塞(不耗 CPU,模擬被擱置)只有舊的牆鐘測試紅.裕度 S13 20 萬層僅 2.7 倍(建鏈本身耗 CPU),其餘 16~62 倍.
- **整批變異的 `--grep` 要先驗證選到了新案**: 原 grep 寫 `(…|HT0|HT1)[ b]`,但案號 `HT01 ` 在 `HT0` 之後接的是 `1` 而非空白,新增的 HT 案全沒被選入(對照組只有 30 案而非 41);改 `HT[0-9][0-9]` 補跑.對照組案數與預期不符時先查選取式.
- **鎖排隊是本輪最大成本**: 他套件的負載試驗以獨佔鎖串成 40~60 分鐘的長鏈,`--lock-exclusive` 搶鎖是競爭而非先進先出,有獨佔者排隊時一般 `--lock` 不取新槽(含自己的獨佔請求在排隊時).對策: (1) 開工第一件事就把改造前基準丟進佇列,排隊期間只寫碼、不跑測試;(2) 之後把「改動測試 -> eslint -> 全套 -> 改造前測試對新 src -> 變異 -> 負載試驗」合併為**單一**獨佔鎖內的腳本(`tmp/tm-servorm/session.mjs`),第一步失敗即停以釋放鎖;(3) 獨佔鎖內**不可**再呼叫 `quiet-run --lock-exclusive`(巢狀會與自己死結),直接呼叫 `loadTrial.mjs`;(4) 腳本於取得鎖時才載入,故排隊期間仍可修改其步驟.
- **全域技能於執行中被同步更新**: 開工時 `role-coder-for-test` 尚無 §8 與 `references/timer-tests.md`,第 3 小時才出現;以 dspec 為準開工,收尾前補讀細則核對(五種回調案、變異對照舊測試、負載試驗次數 8~10 次;本輪後測為 6/6/5,因排隊耗時,前測為 10/10/5).

## pubmod-servorm(2026-10-31 派工,新 session): 公開子模組清單(R-PUBMOD-01)

規則、盤點與逐模組判定見 `rulebook_pubmod.md`.以下只記往後會再用到的經驗.

- **盤下游匯入站點要用「真實 import」式樣,並以 count 模式驗站數**: 寬鬆式(`w-serv-orm/src/xxx.mjs` 加 `from` 或 `import(`)改動前得 93 處(本輪於 `src/` 加 JSDoc 範例後為 97),其中含 5 處註解、模板字串(w-web-api 以探針改寫被測原文,模板內有 `import … from 'w-serv-orm/src/WServOrm.mjs'`)、斷言字串(w-web-perm 之 `code.includes(\`from '…'\`)`)、JSDoc 範例,誤把 `api-ormDiagSafeKeys.test.mjs` 算成有 import;嚴格式(行首 `import … from` 或 `} from`,另加 `= await import(`)得 88 站/66 檔,與逐檔加總相符.往後盤「誰 import 我」:先寬後嚴,兩式之差逐筆看是註解還是字串,最後以 `output_mode: count` 之總數核對自己的加總.
- **「單一來源」要有一個會判紅的比對者,且比對者自己也要被變異**: 清單放 README 表(人讀得到),解析與檢核寫成純函數(`test/tools/publicMods.mjs`,不讀檔,收文字與檔案清單),測試除比對真實 README 外,把 README 文字變異(缺段、少列、指向不存在之檔、同檔跨兩表、匯入路徑錯、匯出欄空、欄數錯、內部檔無理由、重複列)餵給同一函數驗證它會報(A3);否則「檢核永遠回空陣列」之缺陷看不出來.表格式用「欄內不得含直立線」換取簡單解析.
- **公開表要求匯出欄與實際匯出逐名相等(含 `default`)**: 比只檢「檔存在」強,README 多寫或少寫一個匯出(M11、M20、M21)都紅;零成本取得 `Object.keys(namespace)`.
- **契約案只測 README 承諾之範圍,深度行為留給既有測試**: `checkOptRemoved`、`getDb`、`genTestData` 之行為既有測試已有(`unit-WServOrm` I13、`unit-getDb`、`unit-mapOrm`),新契約案(O、G、T)只驗 README 寫下的句子(接受值、訊息起首、鍵序、落點為模組載入時 cwd、模式、停止條件);因此有一個變異(M09: 拿掉 `genTestData` 之逐筆失敗檢查)對契約層是等價(同一失敗由聚合檢查接手,訊息起首相同,只有本文不同),由既有 `unit-mapOrm` 殺死——變異腳本對這類要寫明「契約層等價 + 何檔殺死」,不要硬加斷言去殺(會把 README 沒承諾之訊息本文變成承諾).
- **「落點為模組載入時之工作目錄」要用子行程驗**: `getDb` 以 `path.resolve()` 於載入時取 cwd;測試在子行程內匯入後才 `process.chdir()` 再備份,檔案仍在原夾而非新 cwd(M07 變異殺死);一般 in-process 測試無從驗此承諾.
- **不升格之判定要附「等價」之實證,不只說「有公開路徑」**: `getMapOrm`/`getProc` 之下游用法有二,各以測試證明公開路徑等價: I1 對同一操作序列(insert、save、select、del、被拒之條件)兩路徑回傳逐項相同且 `memOrm` 末態相同,I2 對 3 鍵 × 9 值 `getProc`、`checkOptRemoved`、`WServOrm` 建構三路徑之拋錯訊息逐值相同.下游遷移時若 oracle 與被測同源(w-web-sso 之 `getIgnoredOrmKeys` 內部即呼叫 `checkOptRemoved`,其 IOK-007 不可再以 `checkOptRemoved` 當 oracle),宜用 `WServOrm` 建構之拋錯當獨立判準.
- **變異腳本在 `./tmp/` 之副本內跑 mocha,不需 junction**: 把 `src`、README、新測試與其工具複製到 `tmp/servorm/mut/<id>/`,副本內依賴由上層 repo 之 `node_modules` 逐層向上解析;倉庫工作樹為 CRLF,複製後先 LF 正規化再套用 LF 撰寫之變異字串;每個變異先檢查 `from` 字串於檔內恰出現一次(否則標 NOT_APPLIED 而非靜默通過);對照組 M00 須 0 失敗;腳本整批由單一 `quiet-run --lock` 包住.副本內若要跑既有測試(如 M09 之 `unit-mapOrm`)須一併複製 `schema/` 與 `test/tools/`,否則 mocha 因載入失敗輸出 0 案而被誤判「存活」——腳本對 0 案要標 ERROR.
- **Edit 工具對 CRLF 檔保留行尾**(README、`src/getDb.mjs` 工作樹為 CRLF,git 索引為 LF,`core.autocrlf=true`): 多行 `new_string` 插入後全檔仍每行皆 `\r`;Write 新建之檔為 LF(與 `unit-diagsafe.test.mjs` 同,git 正規化後無差).
- **eslint `brace-style` 不容許單行 `async () => { a; b }`**: 測試夾具裡之單行箭頭函數區塊(如 `save: async () => { log.push('x') }`)須展開成多行,否則 16 個錯誤;`npx eslint src/*.mjs test/*.mjs test/tools/*.mjs schema/*.mjs` 為本套件之檢查範圍(不含 `g-mOrm.mjs`,該檔不存在).

## mig-servorm(2026-10-29 派工,新 session): 診斷輸出遷移至 wsemi 共用模組(R-DIAG-01)

- **wsemi 之 safe 正規化只收純物件**: 舊站點以字串(`diag('backup...', k)`)或陣列(`[...msgsBadKey]`)當 safe,遷移後整個摘要靜默消失(預設輸出只剩標籤).遷移時先 Grep 全部 `diag(` 之第 2 引數,非物件者改為 `{ table }`、`{ msgs }` 並宣告於 `safeKeys`;S04 之語法白名單同步改,變異 M27 以 T03 之 `{ table }` 斷言殺死.
- **秘密來源之分類決定 reject 清單**: `getDiagSecrets({ urls: [url] })` 把「網址整串」列入 reject 清單(長度 ≥3,不需 `://`),lowdb/lmdb 之 url 是檔案位置,會使對外錯誤值之路徑被遮而違反 Q3;改以 `getUrlSecrets`(含 `://` 或 `@` 者為 urls,其餘為 paths).測試替身之 url `'url'`(3 字元)亦成為 detail 清單之秘密,細節中凡含 `url` 子字串者都被遮——寫細節斷言時避開此字樣,或用語料之 `secrets().url`.
- **整串網址是秘密時,訊息中的網址整段成 `***`**(不是 `scheme://***@host`);只有未登錄之網址才走帳密樣式.斷言以結構(前綴原樣、不含密碼、含 `***`)寫,不要猜遮罩後之逐字結果.
- **「throw 訊息經 diag.mask」要收窄到外來段**: 工具路徑之訊息為「固定前綴＋表名＋ORM 原文」,整句遮罩會在密碼為前綴子字串時挖空固定詞彙(反推密碼).以密碼 `data`(4 字元,入 reject 清單;是 `failed to save data`、`failed to recover data into table` 等的子字串)驗證固定詞彙原樣,變異「整句 diag.mask」(M17)即被殺.同理擴充函數之守門訊息要排除(密碼 `function`).
- **修前紅用 HEAD 副本**: `git archive HEAD src test schema package.json | tar -x -C tmp/<輪>/head`,再把新測試複製進去;副本內 `import 'wsemi/...'` 依 Node 之上溯解析到 repo 之 `node_modules`,不需連結.mocha 以 `node <repo>/node_modules/mocha/bin/mocha.js` 執行(副本有 package.json 而無 node_modules,`npx` 可能去下載),quiet-run 用 `--cwd` 與 `--log`.`--no-parallel` 時任一檔 import 失敗(如新模組在 HEAD 不存在)會使整批不跑,該檔另跑或改為只 import 公開模組.
- **變異在副本上做**: 腳本每個變異重新複製 src 至 `tmp/<輪>/mut` 後套用(字串須恰好命中),跑完刪副本;repo 之 src 全程不動,腳本中途失敗也不會留下變異碼.單一 `--lock` 內跑完全部變異(28 個約 3 分鐘).
- **鎖等待**: 本輪每次 `--lock` 排隊 4～7 分鐘(他套件同時遷移),把「受影響之測試」合併為一次、變異合併為一次、全套一次,其餘時間寫文件.

## a-servorm(2026-10-30 派工,新 session): 只用 wsemi 公開 API、公開 `SAFE_KEYS`(R-DIAG-02)

規則見 `rulebook_diag.md` R-DIAG-02.以下只記往後會再用到的經驗.

- **wsemi 升版後共用語料多出的 wire 案會讓接線測試第一案判紅,這是設計**: 1.9.33 語料新增 A11、C14、U22 三個 wire 案,`unit-diaglog-wire` 的處置表登錄案(「不得有未處置者」)隨即紅;升 wsemi 後第一件事跑該檔,依新案語意逐一登錄處置(本套件三案皆 `own`:改寫成本套件形狀之接線測試),不是放寬計數.
- **「名單 = 實際產出」的測法: 用記錄替身取過濾前的 safe**: 白名單由 `getDiag` 在內部過濾,從 funLog 只看得到過濾後,漏列的鍵看不見.作法: 把 `src/` 複製到 `test/_tmp/<案>/src`,僅把 `getDiagBrief.mjs` 的 `getDiag` 匯入換成 `test/tools/diagSpy.mjs`(轉交真 `getDiag` 前記下 label 與 safe),其餘位元組相同(複製時斷言字串恰好命中一處).再與下游用法(`genDiagFunLog(write, { safeKeys })`)逐站比對.複製的 src 在 repo 之下,模組解析自然向上找到 `node_modules`,不用連接點.
- **比對器自證不要拿被測名單當輸入**: 第一版 B4 以 `SAFE_KEYS` 本身當「實際產出」自證,變異「名單多列一鍵」時 B4 也跟著紅(雜訊);改用合成陣列才與名單內容無關.
- **變異腳本也在 `./tmp` 之下的副本跑**: `tmp/a-servorm/mut/<id>/` 含 `src`、`toolg`、`test/tools`、單一測試檔、`README.md`、`package.json`,以 `spawnSync(node, [mocha.js, ...], { cwd: 副本 })` 執行(測試以 cwd 相對路徑讀 `./src`);修前紅則以 `git ls-tree`＋`git show HEAD:<檔>` 還原 HEAD 的 `src`(Windows 的 `tar -x -C <含磁碟機代號的路徑>` 會把 `C:` 當遠端主機而失敗,`git archive | tar` 不可靠).
- **非字串 url 的舊新差異要先查呼叫路徑再判退化**: `getUrlSecrets(123)` 舊列 reject、`getDiagSecrets({ conns: [123] })` 為儲存路徑;但 `WServOrm` 對非字串 url 只會 `invalid url` 拒收(E01),秘密只用於該拒收的診斷細節,不列為退化,寫入帳本已知限制.
- **鎖等待**: 首次 `--lock` 排隊 5 分 51 秒,其後同一輪連續取鎖多半 0～20 秒;把測試合併後再取鎖.

## osv557(2026-11-20 派工,新 session): 下游配合 w-orm-lowdb 1.0.72(主鍵「給了而非字串」即拒絕)

- **升版後全套只紅 1 案**(`api-objcopy` A27 之繼承數字 id,638 過/1 敗): 本層對寫入列複製時只取自有可列舉鍵,ORM 收到之列不帶繼承之 id,故多數「非字串 id」案不受影響;受影響者只有「以直呼真 ORM 為預言機、且直呼之結果依賴後端對非字串 id 靜默換新主鍵」之格.下次後端契約變動,先以探針對「直呼」與「經 procOrm」各形態(自有不可列舉、繼承、getter、單一物件 × insert、save)逐格列結果與是否相同(兩行腳本即可),再決定哪些格仍可用直呼當預言機,不要只看哪案紅.
- **改預言機格時,新斷言須能被變異擊殺**: 把繼承數字 id 移出直呼迴圈後,新斷言(寫入一筆、補主鍵、非 `'123'`)是否有鑑別力要驗——在副本把 `getRowId` 改為讀原型鏈、`copyRowWithId` 改為恆定義 id,A27 於新斷言處轉紅(實得 `123`).只改 `getRowId` 讀 `row.id` 之變異**不會**重現舊缺陷(複本只取自有可列舉鍵,不會憑空加 id),且會被後面之 getter 斷言先擊殺而遮住新斷言,變異要貼近原缺陷之完整機制(讀值＋複本寫入)才算數.
- **本層補值之語意與後端不同步**: R-ID-01 寫「無效主鍵(布林、物件、陣列、NaN 等)視為未提供而補值,補值器同各 w-orm 後端」,第 557 項後端對「給了而非字串」改拒絕,本層仍補值(實測 procOrm 與直呼各 6 種給了而非字串之形態 × insert/save,另 `null`、`''` 2 種未帶對照,見 state 已知缺口).這是本層自有契約,非 ORM 升版造成之紅燈;是否收嚴屬全族口徑,待主控裁示,不隨升版順手改(會使 R-ID-01 之既有案與下游行為一併改變).
- Grep 之 `glob` 參數寫 `{src/**,test/**}`;寫成 `{src,test}` 只匹配目錄名,會漏掉整個目錄之檔案而回很少之命中.

## osv568(2026-11-20 派工): procOrm 對「主鍵給了而無效」者整批拒絕(承第 557 項待裁示)

- **先實測修前行為表再寫測試**: `tmp/osv568/probe-ids.mjs`(30 種值 × insert/單筆/直呼/save/del/mix.add/mix.diff/mix.del/批次)＋ `fmt-probe.mjs` 壓成一列一型別之簡表.關鍵發現: ①寫入四入口對探針之 21 種無效型別全補新主鍵寫入(含 Proxy、函數、Symbol、Invalid Date);②`new String('a')` 不補主鍵而被**拆成 `'a'` 寫入**(wsemi `clearXSS` 對 String 包裝物件回傳原始字串;`isestr(new String)` 為 false 但複製後已是原始值)——故「包裝物件不拆」之檢查須在 `adjustData` 複製**之前**,放在其後則無效;③`new Number(5)` 不被轉為 `'5'`(castIdRows 只認原始有限數字)而補新主鍵;④del 與 mix.del 對全部 21 種無效型別本就由後端 `ok:0` → 本層 `failed to delete data: data[0]`(`±Infinity` 因 `isnum` 為真而列 `id[Infinity]`),表不變,故刪除通道核實不改.
- **變異之等價者要回頭簡化原碼**: 第一版 `getItemsBadId` 先放行 `''` 再放行任何字串,第二個條件已涵蓋第一個,「把 `''` 視為無效」之變異因而存活(不是測試缺口,是冗餘分支);合併成 `undefined || null || typeof 'string' || 有限數字` 後該變異可被 B02/C04/P02 擊殺.存活變異先問「這個分支可達嗎」.
- **預言機型語料測試(S08)隨規則改時**: 預言機以 `badPos`/`msgBad` 表達新規則,語料與亂數順序不動(固定種子),通過/reject 計數之下限斷言(7000/100)仍成立;不要改語料去迴避.「同一語料於 HEAD 亦全綠」之註解須同步更正,因該句不再對修改前之 src 成立.
- **診斷站點表測試(S03/S04)**: 新增 `diag` 站點須同步 `SITE_COUNTS`、`SAFE_ARGS`(摘要引數形式白名單)與 `PATHS`(每個標籤至少一條路徑案,含預設/logDetail/funLog 三種設定);漏任一處,S03/S04 與 C01/O08 一併轉紅.
- **PATHS 之 detail 斷言**: 無效主鍵之路徑其值為物件/陣列/包裝物件時,以 `SECRET` 放入該值並設 `leak: false`,即同時驗證「診斷與訊息不回顯值」.
- **變異副本之 CRLF**: 工作樹之 `src/*.mjs` 為 CRLF(autocrlf),變異腳本之 `find` 含 `\n` 時須先把副本讀入文字轉 LF 再比對與寫入(只改副本);否則一律「找到 0 處」.
- **子代理盤點下游**: 交 sonnet 子代理對 4 個下游套件唯讀盤點(A: 非字串主鍵呼叫、B: 依賴補新主鍵之期望、C: 比對訊息字面),回報後自行複驗引用最重之 3 處(使用端寫入前置轉型與主鍵檢查之 3 段碼)再採用;子代理回報之行號未逐條重讀,報告註明。

## osv568b(2026-11-20 派工,新 session): 下游配合 w-orm-lowdb 1.0.73(第 569 項: 主鍵只認自有可列舉之資料屬性)

- **osv557 加之「直呼對照塊」如設計般轉紅**: 升至 1.0.73 後全套 671 過/1 敗,敗者即 A27 之對照塊(直呼 insert 對繼承數字 id「預期 reject 但 resolve」)——它本就是「後端契約再變動」之警示,不是缺陷.紅時先以探針逐格比對再決定,不要只改斷言: 探針(12 列形態 × insert、save,加 del 之繼承與自有不可列舉字串 id,共 26 格,直呼 vs procOrm 之表內容以 `<GEN>` 正規化)26 格全同,故「繼承數字 id」「繼承字串 id」放回直呼預言機、移除對照塊.
- **預言機放回時加「與庫內既有列同值」之格**(繼承字串 id = 既有列 a1): 1.0.72 以前此格於直呼 insert 為靜默跳過、save 為覆寫既有列,正是第 569 項要消除之形狀;只用不撞既有列之值(`a9`)測不出跳過/覆寫.同時保留一段「依本層規則獨立斷言」(恰寫入一筆、補主鍵、非 `'123'`、既有列 a1~a5 不變),預言機與規格斷言並存,後端日後再變時不致只剩一邊.
- **A27b 之註解隨後端而過時**: 該案「繼承」格之註解寫「直呼時視為已存在而略過,不以直呼為預言機」,1.0.73 後不成立,但案本身仍綠(只斷言本層規則)——綠燈不代表註解仍真.升版後除看紅案外,Grep 「繼承」「直呼」等描述性字眼逐處核對;本輪改為依序直呼 insert、del 為預言機並加 `same` 斷言.
- **變異(副本 `./tmp/osv568b/mut3/`,`--cwd` 跑)**: M3(`getRowId` 對無自有描述子者讀 `row.id` ＋ `copyRowWithId` 恆定義 `id`)使 A27 於新預言機格「insert 繼承數字id 123: 表內容同直呼」轉紅,A27b 於繼承 a1 之 mix 轉為 `same id in add and del` 誤拒轉紅;副本放在 repo `./tmp/` 下即可由上層 `node_modules` 解析相依,不必連接點.
- **`npm install --save-dev <pkg>@^x` 之順手改動**: ①`package.json` 補結尾換行(原檔無); ②`package-lock.json` 頂層 `version` 兩處同步為 `package.json` 之版本(原落後一版).本輪指示「不改本庫版本」,故以 Edit 還原這三處(非 git 還原類指令),最終 `git diff` 只剩 `w-orm-lowdb` 之 `^1.0.73`、lock 之 1.0.73 與 integrity.升版後務必 `git diff --stat -- package.json package-lock.json` 與逐行看一次.

## so789(2026-12-01 派工,新 session): wsemi 1.9.91 之 `isPlainObj` 換用評估(第 789 項)

- **盤查表之「直接換」要先對照檔案層之約束**: 盤查表把 `src/baseline.mjs` 之 `isPlainObj` 列為「直接換;換前核對是否收 null 原型與他 realm」,兩項確實相同,但該檔為零依賴同構(R-BASELINE-01 規則 1)且 h1 凍結,引用 wsemi 即違規.先讀檔頭註解與所屬規則,再看語意.
- **同名之第二份實作要自己盤**: 盤查表只列 `baseline.mjs:48`,Grep `function isPlainObj` 另得 `src/getMapOrm.mjs:236`(R-OBJ-01 規則 6 ④ 之較嚴判準),同類判定須一併處置並回報盤查表之漏列.
- **「不換」之證據用兩種**: ①探針以原始碼抽出之函數本體(`new Function` 組回,不另抄寫,避免抄本與原檔漂移)對 26 類輸入與 wsemi 版並列;②鏡像(`./tmp/<案>/mirror/` 只放改後之 src 與測試,相依由上層 `node_modules` 解析)照表換用後跑受影響測試,看哪些既有案攔下.本輪 ② 顯示 `unit-baseline` 只有 S01、S03(零依賴守門)攔下,收拒之語意未被行為案釘住,已記於 R-BASELINE-01〈已知限制〉.
- **只在既有註解行尾補理由**: 加新註解行會使 `getMapOrm.mjs` 其後之行號全體位移(帳本多處引用行號);併入既有註解行則行數不變,`git diff --stat` 每檔 1 行.
- **1.9.90 → 1.9.91 之核對以載入圖為準**: 自本套件全部進入點(src、test、toolg、schema)展開相對與自有套件之深層匯入,得 88 個實際載入之 wsemi 檔(含 w-data-collector、w-orm-lowdb、w-package-tools 被載入者),與 `npm pack wsemi@1.9.90` 之 src 逐檔比對,有程式改動者只 `_fsLink.mjs`,再看被載入者用到它哪些匯出(皆未改).README〈Next release〉列之破壞性變更多屬未被載入之 fs 寫入函數.
