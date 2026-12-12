# Decisio — AI 協助、由人主導的決策支援系統

HAII 2026 期末專題 · Group 75

> **從 AI 給答案，到人主導的決策探索。**
> AI 幫你整理問題、搜尋附來源的公開資訊、提出評分草稿並解釋取捨；哪些證據可信、分數、權重與最終決定都由你掌握，所有計算過程都可以檢視。

- 前端示範：`https://der22222222.github.io/HAII26_Group75_final_project/`（部署後生效）
- 後端 API：`https://<hf-username>-decisio-api.hf.space`（見 [部署指南](docs/DEPLOYMENT.md)）
- 規格書：[docs/SSD.md](docs/SSD.md)（v1.1）· 架構：[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · API：[docs/API.md](docs/API.md) · 資料與證據政策：[docs/DATA_AND_EVIDENCE_POLICY.md](docs/DATA_AND_EVIDENCE_POLICY.md)

## 功能

| 需求 | 狀態 | 說明 |
|---|---|---|
| FR-01 建立決策專案 | ✅ | 自然語言描述或手動建立，資料存在瀏覽器 |
| FR-02/03 AI 解析與準則建議 | ✅ | AI 產生可編輯草稿；每個 AI 建議都需使用者確認 |
| FR-04/05 方案與評分 | ✅ | 比較矩陣，0–10 評分，準則有「分數方向」說明，方案可填官方網址 |
| FR-06/07 權重與即時重算 | ✅ | 滑桿＋數字輸入；瀏覽器內即時重算，只用已確認評分 |
| FR-08 視覺化 | ✅ | 排名條、名次變化、逐準則分數拆解（含評分來源）、敏感度折線圖 |
| FR-09 AI 解釋 | ✅ | 依引擎計算結果與已確認證據說明，權重改變後標示「可能已過時」 |
| FR-10/11 敏感度與排名翻轉 | ✅ | 精確計算「哪個準則調到多少 % 時第一名會改變」 |
| FR-12 釐清問題 | ✅ | 草稿與對話中提出問題，可回答後重新產生草稿 |
| FR-15–18 公開資訊研究 | ✅ | Tavily 搜尋＋Gemini 整理（或 Gemini 內建 Google 搜尋）；每筆證據附來源標題、網域、網址、取得時間；發布日期未知時顯示「未提供」 |
| FR-19/20 AI 評分草稿＋人工審核 | ✅ | 接受／修改／拒絕／需要釐清／標為未知；待審核草稿不進入排名 |
| FR-21 查無資料／衝突／錯誤 | ✅ | `NOT_FOUND`、`INSUFFICIENT`、`CONFLICT`、`ERROR` 分開顯示 |
| FR-22 隱私說明 | ✅ | 研究前列出會送出的資料；個人背景需勾選才送出，且不會放進搜尋字詞 |
| FR-23 資料來源標示 | ✅ | 矩陣與分數拆解標示「你／AI·已確認／AI·你修改／未知／AI 草稿」 |
| FR-24 手動證據 | ✅ | 沒有 AI 也能新增證據與來源網址 |
| FR-25 研究工作狀態 | ✅ | 執行中、完成、失敗、達到上限；退避重試 |
| FR-26 限流 | ✅ | `/ai/*` 每分鐘、`/research` 每小時；相同研究 24 小時快取 |
| 計算模式 | ✅ | 「只用已確認評分」（預設）或「暫定計算」 |
| FR-13 快照 / FR-14 匯出 | 🟡 | 完整 JSON 匯出／匯入（含來源、證據、審核紀錄）；PDF/CSV 報告待做 |

## 技術與部署（NT$0）

| 層 | 技術 | 免費服務 |
|---|---|---|
| 前端 | React 19 + TypeScript + Vite + Tailwind CSS + Recharts | GitHub Pages |
| 後端 | Python 3.12 + FastAPI + Pydantic（公開版無狀態） | Hugging Face Spaces（Gradio SDK，免費 CPU Basic，不需 Docker） |
| AI | `AIProvider`：Gemini（預設 `gemini-3.5-flash-lite`）/ OpenAI 相容 / 離線規則式 | Google Gemini API 免費層 |
| 研究搜尋 | `SearchResearchProvider`：Tavily / Gemini 內建 Google 搜尋 | Tavily 免費 credits |
| 本機儲存 | SQLite（Docker named volume，選用） | — |
| CI/CD | GitHub Actions | 測試、Pages、HF 部署、GHCR 映像檔 |

沒有金鑰也能完整展示決策流程：後端改用規則式離線助理，研究中心只提供手動新增證據。免費額度與條款會變動，部署前請重新確認（見部署指南）。

## 本機開發

需要 Python 3.11+ 與 Node.js 22+。

後端：

```powershell
cd backend
py -3.11 -m venv .venv
.venv\Scripts\python -m pip install -r requirements-dev.txt
.venv\Scripts\python -m pytest
.venv\Scripts\python -m uvicorn app.main:app --reload --port 8000
```

前端（另一個終端機）：

```powershell
cd frontend
npm ci
npm test
npm run dev
```

開啟 <http://localhost:5173>，前端在開發模式下會連到 `http://localhost:8000`。

要使用真正的 LLM 與研究功能：複製 `.env.example` 為 `.env`，填入 `GEMINI_API_KEY` 與 `TAVILY_API_KEY`。後端本機啟動時會自動讀取 repo 根目錄的 `.env`（已在 `.gitignore` 中，不會被 commit）。

## Docker Compose（完整本機環境，含 SQLite）

```powershell
Copy-Item .env.example .env   # 選填：填入 GEMINI_API_KEY、TAVILY_API_KEY
docker compose up --build
```

- 前端：<http://localhost:8080>
- API：<http://localhost:8000/health>，文件 <http://localhost:8000/docs>
- 專案可「存到本機伺服器」，資料在 `decisio_data` volume，重啟後仍在；`docker compose down -v` 會刪除。

## 測試

- `backend/tests/test_engine.py`：權重正規化、手算結果、同分、已確認／暫定模式、待審核草稿不計入、v1 欄位遷移、敏感度
- `backend/tests/test_api.py`：端點、驗證、CORS、離線模式、LLM 失敗備援、格式錯誤重試、限流
- `backend/tests/test_research.py`：Gemini 與 Tavily 搜尋解析、來源驗證、無來源陳述移除、CONFLICT、草稿條件、NOT_FOUND 與 ERROR 區分、提示詞注入、快取、研究限流、SQLite CRUD
- `frontend/src/features/decision/engine.test.ts`：TS 引擎與 Python 引擎使用同一份 `shared/fixtures/demo_project.json`
- `frontend/src/features/evidence-review/review.test.ts`：人工審核動作、研究結果合併、手動證據、v1 → v2 遷移

## 評估（5 個 benchmark）

[docs/EVALUATION.md](docs/EVALUATION.md) 說明方法與結果：B1 決策引擎正確性、B2 人工審核關卡、B3 證據可追溯性（真實搜尋）、B4 研究狀態判斷、B5 提示詞注入抵抗力。

```powershell
cd backend
.venv\Scripts\python -m benchmarks.run_all          # B1、B2：離線，不需金鑰
.venv\Scripts\python -m benchmarks.run_all --live   # 加上 B3–B5：需要 .env 中的 Gemini 與 Tavily 金鑰，約 12 個 Tavily credits
```

## 專案結構

```text
backend/       FastAPI、決策引擎、AI 與研究服務、證據驗證、SQLite、測試、Dockerfile
frontend/      React 介面、TS 決策引擎、研究中心與審核流程
shared/        前後端共用測試資料
deploy/        Hugging Face Space 設定
docs/          SSD、架構、API、部署、資料與證據政策
.github/       Tests、Pages、HF Spaces、GHCR workflows
compose.yaml   本機完整環境（含 SQLite volume）
```

示範資料中的學校與分數皆為虛構，僅用於展示互動流程。
