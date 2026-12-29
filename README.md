# english-quiz

英文刷題網站：會考、學測、SAT、多益、雅思。前端是靜態網頁（GitHub Pages），後端是 Google Apps Script 加 Google 試算表。

- `index.html`：學生頁（登入、註冊、考卷、電腦命題、作答紀錄）
- `teacher.html`：老師頁（指派考試、重設密碼、看批改結果、列印）
- `api.js`、`Code.gs`、`grading.js`、`compose.js`：貼到 Apps Script 的後端
- `ui.js`、`ui.css`：深色模式、動畫、提示訊息、列印樣式；顏色變數在 `exam.css` 最上面
- `image-manifest.js`、`images/**/*.webp`：由 `python3 tools/build-images.py` 產生。新增或換掉 PNG 後跑一次；換掉舊圖一定要跑，不然會顯示舊的 WebP（`images.test.js` 會檢查）
- 網址加 `?mock=1` 可用假資料試用；後端網址寫在 index.html 和 teacher.html 的 `DEFAULT_API`，網址加 `?api=` 可暫時改用別的後端

## 句子重組題怎麼寫進試算表

考試分頁多一種 `type`：`order`。

- `stem`：中文句子或題目
- `options`：打散的字塊，JSON 陣列，例如 `["her","The photo","smile.","captured"]`。不要剛好是正確順序
- `answer`：正確順序，填每一塊在 `options` 裡的編號（從 0 開始），例如 `[1,3,0,2]`
- `items` 留空；整句全對才給 `points` 的分數，兩塊一樣的字互換也算對

題目有兩種以上合理排法時，把字塊切大一點，或加上大寫、標點，讓答案只有一種。

測試：`for f in *.test.js; do node "$f" || break; done`

瀏覽器測試（需要 Python Playwright）：`python3 ui_flow_test.py`、`submission_ui_test.py`、`quiz_controls_test.py`
