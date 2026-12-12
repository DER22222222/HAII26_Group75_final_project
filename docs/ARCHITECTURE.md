# Decisio 架構說明（SSD v1.1）

本文件說明實作如何對應 [SSD v1.1](SSD.md)，以及為了「預算 NT$0、雲端 LLM API、GitHub Pages + 免費後端」所做的取捨。資料與證據規則見 [DATA_AND_EVIDENCE_POLICY.md](DATA_AND_EVIDENCE_POLICY.md)。

## 1. 部署拓樸

```text
 使用者瀏覽器 ───────────────────────────────────────────────────┐
 │ GitHub Pages（靜態前端，React + Vite）                           │
 │  ├─ 決策引擎 TS 版：只用已確認評分，權重一變就在本機重算         │
 │  ├─ 研究中心：證據卡、AI 評分草稿、人工審核、手動證據            │
 │  └─ 專案資料（含來源、證據、審核紀錄）：localStorage + JSON 匯出 │
 └───────────────┬────────────────────────────────────────────────┘
                 │ HTTPS（只有 AI 與研究需要）
                 ▼
 Hugging Face Spaces（免費 Gradio Space）— FastAPI，無狀態
  ├─ 決策引擎 Python 版（權威計算、AI 解釋的數據來源）
  ├─ ResearchService：搜尋（Tavily 或 Gemini 內建搜尋）→ 來源驗證 → Gemini 擷取證據 → 正規化 → 快取
  ├─ AIService：提示詞 → Provider → Pydantic 驗證 → 失敗時規則式備援
  └─ 限流：/ai/* 每分鐘、/research 每小時
                 │ API 金鑰只存在 Space Secrets
                 ▼
          Tavily Search API（搜尋）＋ Google Gemini API（擷取、解讀、助理）

 Docker 本機模式：同一個 API + SQLite（named volume decisio_data）
```

| 元件 | 服務 | 費用 |
|---|---|---|
| 前端 | GitHub Pages | 免費（公開 repo） |
| 後端 | Hugging Face Spaces（CPU Basic, Gradio SDK 掛載 FastAPI，不需 Docker） | 免費，閒置後休眠，首次喚醒約 30–60 秒 |
| LLM | Google Gemini API（預設 `gemini-3.5-flash-lite`） | 免費層有每分鐘／每日上限；`gemini-2.5-flash` 已不提供給新帳號 |
| 網路搜尋 | Tavily Search API | 有每月免費 credits，每個準則一次 basic 搜尋 = 1 credit；Gemini 內建搜尋在免費方案下可能沒有額度 |
| 映像檔 | GHCR | 公開套件免費 |
| CI/CD | GitHub Actions | 公開 repo 免費 |

> 額度與條款：2026-12-12 實作時依 SSD §15 的假設撰寫，**部署前請重新確認** Gemini 的模型清單、Search grounding 額度、計費與資料使用條款，以及 Hugging Face Spaces 的免費方案規則。介面中不宣稱供應商不保留資料。

備案：後端可改用 Render 免費 Web Service（同一個 Dockerfile）；聊天助理可改用 Groq（`AI_PROVIDER=openai_compat`），但此時研究功能停用（Groq 沒有搜尋 grounding）。

## 2. 與 SSD 的對應與取捨

| SSD | 實作 | 理由 |
|---|---|---|
| 公開示範版可使用瀏覽器儲存（§12.2） | 後端無狀態；專案、來源、證據、審核紀錄存在 localStorage，完整匯出／匯入 JSON | 免費主機磁碟是暫時的、會休眠 |
| Docker 本機模式使用 SQLite volume（§12.5） | `DATABASE_URL=sqlite:////data/decisio.db`、`/projects` CRUD、前端「存到本機伺服器」 | 標準函式庫 sqlite3，以整份 JSON 文件儲存，與匯出格式相同 |
| 研究工作狀態（§4.6） | `/research` 同步執行並回傳完成的 job；前端記錄 RUNNING / COMPLETED / FAILED / RATE_LIMITED 與重試 | 免費主機沒有背景工作佇列；單次研究約 30–90 秒 |
| 研究快取（§6.5） | 伺服器記憶體快取，key = 方案、準則、選項、模型、提示詞版本的 SHA-256 | 重啟即清除，不需資料庫 |
| 排名由 `/calculate` 計算 | 前端 TS 引擎即時計算；後端引擎相同並作為 AI 解釋依據 | 拖動滑桿不需等待網路（NFR-01/02） |

兩個引擎都以 `shared/fixtures/demo_project.json` 測試，確保結果一致。

## 3. 決策模型規則（SSD §4、§5.4）

- **WSM**：`Score(i) = Σ NormalizedWeight(j) × Rating(i,j)`，評分 0–10、越高越符合偏好。
- **只計入已確認評分**：`review_status == CONFIRMED` 且分數不為 `null`。待審核的 AI 草稿、拒絕、標為未知的值都不計入。
- **計算模式**：`CONFIRMED_ONLY`（預設）時，不完整的方案不排名；`PROVISIONAL` 時以已評分的權重重新正規化，並標示「暫定」。
- **準則類型**：`BENEFIT`、`COST`、`DESIRABILITY`。成本型由使用者直接填可接受程度，不做隱藏反轉；每個準則有 `score_direction_note` 說明 10 與 0 的意思。
- **評分來源**：`HUMAN`、`AI`（接受草稿）、`HUMAN_EDITED_AI`（修改草稿）。矩陣與分數組成表都會標示。
- **權重、同分、敏感度**：與 v1.0 相同（正規化、全 0 拒絕、名稱排序、101 格點 + 二分法）。

## 4. AI 與研究的互動設計（SSD §5、§6）

| 原則 | 實作 |
|---|---|
| AI 不計算排名 | 所有數字由引擎算好，以 `CALCULATED_RESULT` 區塊交給 LLM |
| 人工審核關卡 | 證據與評分草稿一律 `PENDING`；只有使用者按「接受／修改」才會寫入評分。新的研究結果不會改動已確認的分數 |
| 來源可追溯 | 每筆 AI 證據都必須引用本次搜尋回傳的來源；沒有有效來源的陳述會被丟棄。URL 只接受 http(s) |
| 不捏造 | `published_at` 只在供應商提供時填入（Gemini grounding 不提供，所以顯示「未提供」）；提示詞禁止編造來源、網址、日期 |
| 狀態分明 | `NOT_FOUND`（搜尋成功但沒資料）與 `ERROR`（服務失敗）分開；`CONFLICT` 需要至少兩筆有來源的矛盾陳述；證據不足時不產生評分草稿 |
| 提示詞注入 | 搜尋結果包在 `<retrieved_content>` 內，系統提示要求視為不可信資料；模型只能引用 S1…Sn，注入的引用會被驗證丟棄 |
| 相關性 vs 來源品質 | 相關性是 AI 判斷；來源品質依來源類型（官方、政府、學術、新聞、其他）規則計算，兩者分開顯示 |
| 隱私 | 研究只送方案名稱／說明／官方網址與所選準則；決策描述與研究興趣需使用者勾選才送出 |
| 保護額度 | `/ai/*` 每分鐘 20 次、`/research` 每小時 10 次（可設定）；失敗時退避重試，不會無限重試 |
| 可觀測性 | 只記錄錯誤類型與延遲，不記錄提示詞、使用者內容、搜尋內容或金鑰 |

## 5. 程式碼結構

```text
backend/app/
  main.py                      FastAPI app、CORS、限流、錯誤處理
  api/routes.py                計算與 AI 端點
  api/research_routes.py       /research、/storage/status、/projects
  core/config.py               環境變數（GEMINI_*、RESEARCH_*、DATABASE_URL…）
  core/rate_limit.py           每分鐘／每小時滑動視窗限流
  repositories/projects.py     SQLite 專案儲存（僅 Docker 本機模式）
  schemas/decision.py          決策資料（來源、審核狀態、計算模式）
  schemas/research.py          研究請求、來源、證據、草稿、job
  services/decision/           決定性引擎
  services/research/           搜尋 provider（Tavily、Gemini）、提示詞、快取、研究流程
  services/evidence/           來源分類與品質、證據正規化與驗證
  services/ai/                 助理 provider、提示詞、備援
frontend/src/
  features/decision/           engine.ts、store.ts（v2 + 遷移）、mutations.ts、demo.ts
  features/evidence-review/    review.ts：審核動作、研究結果合併、手動證據
  storage/migrate.ts           v1 → v2 專案遷移
  components/research/         ResearchCenter、EvidenceCard、ScoreDraftCard、ManualEvidenceForm
  components/                  矩陣、權重、排名（模式切換）、助理、解讀、敏感度、ServerStorage
  pages/                       LandingPage、SetupPage、WorkspacePage（決策／研究分頁）
shared/fixtures/               前後端共用的測試資料
```
