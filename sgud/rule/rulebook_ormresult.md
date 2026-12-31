# 規則帳本:ORM 回傳之判讀與逐筆失敗

本檔由 `rulebook_error-input.md` 於 2026-12-30 續拆(只搬移,標題與內容不變),索引見 `rulebook.md`.內文之「本檔」「上節」「下表」等為拆分前之說法.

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
