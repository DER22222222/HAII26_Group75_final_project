# 免費部署指南（預算 NT$0）

目標：前端在 GitHub Pages、後端在 Hugging Face Spaces、LLM 與搜尋用 Google Gemini 免費層。

> 步驟 1 可以跳過：沒有金鑰時，後端會用離線規則式助理，研究中心改為只能手動新增證據，其餘流程仍可展示。

> 額度與條款會變動。本指南依 2026-12-12 的假設撰寫；部署前請重新確認 Gemini 的模型清單、Google Search grounding 的免費額度與計費、資料使用條款，以及 Hugging Face Spaces 的免費方案規則（SSD §15）。

## 1. 取得 Gemini API 金鑰（免費）

1. 到 Google AI Studio 建立 API key：<https://aistudio.google.com/apikey>
2. 金鑰**只**放在後端（Space Secrets 或本機 `.env`），絕對不要放進 `VITE_` 變數或 commit 進 repo。
3. 免費層有每分鐘與每日請求上限。後端內建限流：`/ai/*` 每個 IP 每分鐘 20 次、`/research` 每小時 10 次；相同研究 24 小時內重用快取。助理超過額度時改用規則式備援；研究則回報「達到使用上限」並提供退避重試。
4. 研究需要支援 Google Search 工具的模型。若預設模型 `gemini-3.5-flash-lite` 已下架（`gemini-2.5-flash` 已不提供給新帳號），在 Space 變數設定 `GEMINI_MODEL`。

備案：Groq → `AI_PROVIDER=openai_compat`、`LLM_BASE_URL=https://api.groq.com/openai/v1`、`GEMINI_MODEL` 改填 `llama-3.3-70b-versatile`（變數名稱 `LLM_MODEL` 亦可）。此時研究功能停用。

### 1.1 研究用的搜尋：Tavily（建議）

Gemini 內建的 Google 搜尋在免費方案下可能沒有額度（2026-12-12 實測：一般呼叫成功，開啟搜尋即回 429）。因此研究改用 Tavily 搜尋、Gemini 整理證據：

1. 到 <https://app.tavily.com> 申請金鑰（`tvly-` 開頭），只放在後端。
2. 設定 `TAVILY_API_KEY`。`SEARCH_PROVIDER=auto`（預設）時，有 Tavily 金鑰就用 Tavily，否則才用 Gemini 搜尋。
3. 每次研究會對每個準則各搜一次（basic 搜尋，每次 1 credit），相同請求 24 小時內重用快取。免費額度請以 Tavily 當時的方案為準。
4. 送給 Tavily 的只有「方案名稱＋準則名稱」組成的搜尋字詞與官方網址的網域；研究興趣等個人背景只送給 Gemini。

## 2. 建立 Hugging Face Space（免費後端）

1. 登入 <https://huggingface.co> → **New Space**
   - Space name：`decisio-api`
   - SDK：**Gradio**（Blank）。不需要 Docker；部署時會用 repo 的 `deploy/huggingface/README.md` 設定覆蓋 Space 設定（Gradio 6.33.0、Python 3.12、入口 `space_app.py`）。
   - Hardware：**CPU basic (free)**。若免費帳號只能選 **ZeroGPU**（也是 Free），直接用它：後端只用 CPU，`space_app.py` 已處理 ZeroGPU 的啟動需求，不會用到 GPU 額度。不要訂閱 PRO。
   - Visibility：Public
2. Space → **Settings → Variables and secrets**：
   - Secret `GEMINI_API_KEY` = 步驟 1 的金鑰（舊名稱 `LLM_API_KEY` 仍可用）
   - Secret `TAVILY_API_KEY` = Tavily 金鑰（研究的網路搜尋，見下方 1.1）
   - Variable `AI_PROVIDER` = `gemini`
   - Variable `CORS_ORIGINS` = `https://der22222222.github.io`
   - 選填：`RESEARCH_MAX_REQUESTS_PER_HOUR`（預設 10）、`RESEARCH_CACHE_TTL_HOURS`（24）、`ENABLE_SCORE_DRAFTS`（true）
   - **不要**設定 `DATABASE_URL`：免費 Space 的磁碟是暫時的，專案存在使用者瀏覽器。
3. 建立 Hugging Face **Access Token**（Settings → Access Tokens → 權限選 Write，或 fine-grained 只授權這個 Space）。

## 3. 設定 GitHub repo

在 GitHub repo → **Settings**：

| 位置 | 名稱 | 值 |
|---|---|---|
| Secrets and variables → Actions → **Secrets** | `HF_TOKEN` | 步驟 2.3 的 token |
| Secrets and variables → Actions → **Variables** | `HF_SPACE` | `<你的 HF 帳號>/decisio-api` |
| Secrets and variables → Actions → **Variables** | `VITE_API_BASE_URL` | `https://<你的 HF 帳號>-decisio-api.hf.space` |
| **Pages** → Build and deployment → Source | GitHub Actions | |

## 4. 部署

推送到 `main` 後：

- `Deploy backend to Hugging Face Spaces`：跑測試、試啟動 `space_app.py`，再把 `backend/app`、`requirements.txt`、`space_app.py` 推到 Space。Space 會安裝套件並啟動：根網址是簡單的 Gradio 狀態頁，API 在 `/api/v1/...`、文件在 `/docs`。
- `Deploy frontend to GitHub Pages`：跑測試，以 `VITE_API_BASE_URL` 建置並發布到
  `https://der22222222.github.io/HAII26_Group75_final_project/`
- `Tests`：前後端測試、型別檢查、金鑰外洩掃描。
- `Build and publish backend image`：映像檔推到 GHCR（第一次發布後，到 GitHub Packages 將套件設為 Public）。

也可以在 Actions 頁面手動執行（workflow_dispatch）。

## 5. 驗證

```powershell
curl.exe https://<你的 HF 帳號>-decisio-api.hf.space/health
curl.exe https://<你的 HF 帳號>-decisio-api.hf.space/api/v1/ai/status
curl.exe https://<你的 HF 帳號>-decisio-api.hf.space/api/v1/research/status
```

`/ai/status` 回傳 `"configured": true` 表示 LLM 已啟用；`"provider": "offline"` 表示未讀到金鑰。`/research/status` 的 `"enabled": true` 表示研究可用。

前端右上角的徽章會顯示 AI 狀態。若顯示「AI 暫時無法連線」，通常是 Space 正在喚醒，等 30–60 秒後重新整理。

## 6. 展示前檢查清單

- [ ] 展示前 5 分鐘先開一次前端，讓 Space 喚醒
- [ ] `/ai/status` 為 `configured: true`
- [ ] 載入示範專案，拖動「研究契合度」超過 45.8%，確認第一名改變
- [ ] AI 解讀、對話建議都能產生（若額度用完會顯示「備援模式」，流程仍可展示）
- [ ] 研究中心：對一個方案做一次研究，確認證據卡有來源連結、評分草稿為「待審核」且排名不變；接受後排名才更新
- [ ] `/research/status` 的 `provider` 為 `tavily-search`
- [ ] 研究額度不足時的備案：示範「手動新增證據」與「標為未知」
- [ ] repo 與前端 bundle 中沒有金鑰（CI `secrets-check` 通過）

## 7. Docker 本機模式（含 SQLite，選用）

只有想在本機跑完整環境時才需要；上線部署不需要 Docker。Docker Desktop 的授權條件請自行確認。

```powershell
Copy-Item .env.example .env   # 填入 GEMINI_API_KEY（選填）
docker compose up --build
```

- 前端 <http://localhost:8080>、API <http://localhost:8000/docs>
- `compose.yaml` 設定 `DATABASE_URL=sqlite:////data/decisio.db` 並掛載 `decisio_data` volume；專案頁會出現「存到本機伺服器」，首頁會列出伺服器上的專案。
- 重新啟動容器資料仍在；`docker compose down -v` 會刪除 volume。
