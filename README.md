# 音樂盒工坊 · Capsule Music Workshop
在桌面瀏覽器探索音樂盒傳動、旋轉爆炸圖和剖面，或把自己的音檔轉為音樂盒旋律與滾筒針位。音訊選段、分離、辨音及匯出在瀏覽器執行；不把匯入的歌上傳到網站。人聲分離模型首次使用會額外下載。轉錄為自動估算，曲目、唱法、混音與 18 齒限制都會影響結果。

## 本機啟動
```sh
npm ci
npm run dev
```

## 發布到 GitHub Pages
`docs/` 已含可部署的網頁。儲存庫的 Settings → Pages 設為 Deploy from a branch，再選 `main` 與 `/docs`。
修改原始碼後執行 `npm run build`，以新的 `dist/` 內容覆蓋 `docs/`，並保留 `docs/.nojekyll`。

專案中的示範音樂是合成範例；不包含私人上傳音檔或試聽檔。網站是數位模擬，不代表實體機構已完成生產驗證。第三方授權見公用模型隨附的 LICENSE 和各依賴套件授權。
