# True North

個人生活管理與效率系統，整合 **30 分鐘時間軸 Timeboxing**、**Apple 日曆私人 `.ics` 訂閱同步**、**多帳戶記帳與轉帳**、**台股／ETF 交易成本與股利追蹤**，以及 **每日省思復盤**。

## 主要功能

- **時間箱軸（Timeboxing）**：48 個 30 分鐘時段雙軌規劃（計畫 vs 實際紀錄）、待辦任務箱拖放排程，並支援透過專屬私人連結訂閱至 Apple 行事曆。
- **多帳戶記帳**：支援現金、銀行活存、信用卡、投資證券、電子支付帳戶；由 PostgreSQL Trigger 原子維護帳戶餘額，並提供 CSV／Excel（`.xlsx`）對帳單批次匯入精靈。
- **股票紀錄**：移動加權平均成本計算、券商手續費折扣／零股最低手續費、一般股（0.3%）與 ETF（0.1%）證交稅試算、現金股利收益、負庫存防護與資金帳戶連動。
- **每日省思**：月曆檢視、心情與專注評分、每日三件成就與明日最重要任務（MIT）。
- **資料備份與還原**：支援匯出完整 JSON 備份、UTF-8 BOM CSV 試算表，以及 JSON 備份檢視摘要後匯入還原。

---

## 快速開始（本機開發）

1. 安裝相依套件：
   ```bash
   npm install
   ```
2. 啟動開發伺服器（Port 3000）：
   ```bash
   npm run dev
   ```
   未設定 Supabase 環境變數時，系統會以本機 `localStorage` 模式運作，方便單機試用與展示。

---

## Supabase 雲端資料庫與部署設定

### 1. 建立 Supabase 專案
1. 前往 [Supabase](https://supabase.com/) 建立新專案（建議選擇就近的區域，如 `ap-northeast-1` Tokyo 或 `ap-southeast-1` Singapore）。
2. 建立完成後，於專案側欄 **Project Settings → API** 取得：
   - **Project URL**（`https://<project-ref>.supabase.co`）
   - **anon public key**
   - **service_role secret key**（僅供後端 Serverless 使用，切勿暴露於前端或提交至 Git）

### 2. 執行 `supabase/schema.sql`
1. 打開 Supabase Dashboard 左側 **SQL Editor**，點擊 **New query**。
2. 完整複製專案內 `supabase/schema.sql` 的內容並貼上，點擊 **Run** 執行。
3. 此腳本具備冪等性（Idempotent），會建立所有資料表（`accounts`、`transactions`、`schedules`、`inbox_tasks`、`stocks`、`stock_prices`、`reflections`、`calendar_feeds`）、帳戶餘額自動更新 Trigger、以及 Row Level Security（RLS）與權限設定。

### 3. 關閉 Supabase 公開註冊功能（強烈建議）
為避免任何訪客自行註冊帳號並佔用個人資料庫空間，前端已移除註冊頁籤，請同時於 Supabase 後台關閉公開註冊：
1. 進入 Supabase Dashboard → **Authentication** → **Sign In / Providers**（或 **Settings**）。
2. 將 **Allow new users to sign up**（允許新使用者註冊）設為 **關閉（Off）**。
3. 前往 **Authentication → Users**，由管理員點擊 **Add user → Create new user** 手動建立自己的登入帳號（輸入 Email 與密碼，並勾選 Auto Confirm User）。

### 4. 設定本機與 Vercel 環境變數

本機開發可複製 `.env.example` 為 `.env.local`；若部署至 **Vercel**，請至 **Project Settings → Environment Variables** 設定以下四個變數：

| 變數名稱 | 適用範圍 | 說明 |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | 前端（Vite） | Supabase Project URL |
| `VITE_SUPABASE_ANON_KEY` | 前端（Vite） | Supabase `anon` 公開金鑰（受 RLS 保護） |
| `SUPABASE_URL` | 後端（Vercel Function） | 與 `VITE_SUPABASE_URL` 相同，供 `/api/calendar.js` 讀取 |
| `SUPABASE_SERVICE_ROLE_KEY` | 後端（Vercel Function） | Supabase `service_role` 私密金鑰，供 `/api/calendar.ics?token=...` 驗證私人訂閱 token 並讀取該使用者行程（**切勿加上 `VITE_` 前綴**） |

> 專案已內建 `vercel.json` rewrite 規則，會將 `/api/calendar.ics` 導向 `/api/calendar.js`。在 Apple 行事曆新增「加入訂閱行事曆」時，直接使用系統產生的專屬連結（含 `?token=...`）即可，若連結外洩可隨時在畫面中點擊「重新產生連結」使舊連結立即失效。

---

## 常用指令

- `npm run dev`：啟動 Vite 開發伺服器
- `npm run lint`：執行 TypeScript 型別檢查（`tsc --noEmit`）
- `npm run build`：建置生產環境靜態檔案至 `dist/`
