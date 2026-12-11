# Decisio 架構說明

本文件說明實作如何對應 [SSD](SSD.md)，以及為了「預算 NT$0、雲端 LLM API、GitHub Pages + 免費後端」所做的調整。

## 1. 部署拓樸

```text
 使用者瀏覽器 ───────────────────────────────────────────────┐
 │ GitHub Pages（靜態前端，React + Vite）                       │
 │  ├─ 決策引擎 TS 版：權重一變就在本機重算排名（不呼叫 AI）    │
 │  ├─ 敏感度分析：本機計算翻轉門檻                              │
 │  └─ 專案資料：localStorage（只存在使用者裝置）               │
 └───────────────┬────────────────────────────────────────────┘
                 │ HTTPS（僅 AI 功能需要）
                 ▼
 Hugging Face Spaces（免費 Docker）— FastAPI，無狀態
  ├─ 決策引擎 Python 版（權威計算、AI 解釋的數據來源）
  ├─ AIService：提示詞 → Provider → Pydantic 驗證 → 失敗時規則式備援
  └─ AIProvider：Gemini（免費額度）／OpenAI 相容（Groq 等）／離線
                 │ API 金鑰只存在 Space Secrets
                 ▼
          雲端 LLM API（Google Gemini 免費層）
```

| 元件 | 服務 | 費用 |
|---|---|---|
| 前端 | GitHub Pages | 免費（公開 repo） |
| 後端 | Hugging Face Spaces（CPU Basic, Docker） | 免費，閒置 48 小時後休眠，首次喚醒約 30–60 秒 |
| LLM | Google Gemini API 免費層（Google AI Studio 金鑰） | 免費，有每分鐘/每日請求上限 |
| 映像檔 | GHCR | 公開套件免費 |
| CI/CD | GitHub Actions | 公開 repo 免費 |

備案：後端可改用 Render 免費 Web Service（同一個 Dockerfile，`PORT` 由平台注入）；LLM 可改用 Groq 免費層（`LLM_PROVIDER=openai_compat`）。

## 2. 與 SSD 的差異與理由

| SSD | 實作 | 理由 |
|---|---|---|
| SQLite/PostgreSQL + 專案 CRUD API（§8, §9） | 後端**無狀態**；專案存於瀏覽器 localStorage，可匯出／匯入 JSON | 免費主機磁碟是暫時的、會休眠；PostgreSQL 免費方案有期限。無狀態也符合 NFR-04（不保存個資）與 NFR-05（AI 失敗不會破壞資料） |
| `/projects/{id}/parse` 等以專案為路徑的端點 | `/api/v1/ai/parse`、`/ai/explain` 等，請求本文帶入專案資料 | 同上；且每次只送出該操作需要的資料（SSD 5.3） |
| 排名由 `/calculate` 計算 | 前端 TS 引擎即時計算；後端 Python 引擎提供 `/calculate`、`/sensitivity` 並作為 AI 解釋的依據 | FR-07／NFR-01：拖動滑桿時不需等待網路，也不受後端休眠影響（NFR-02） |
| Docker Compose 掛載資料庫 volume | Compose 啟動 `api` + `web`，不需 volume | 無狀態 |

兩個引擎都以 `shared/fixtures/demo_project.json` 測試，確保結果一致（含翻轉門檻 45.8%）。

## 3. 決策模型規則（SSD §4）

- **WSM**：`Score(i) = Σ NormalizedWeight(j) × Rating(i,j)`，評分 0–10、越高越好。
- **權重**：非負；UI 的滑桿是「原始值」，計算前正規化成總和 100%，介面同時顯示兩者。全部為 0 時拒絕計算（`ZERO_TOTAL_WEIGHT`）。
- **成本型準則**：使用者直接輸入 0–10 的「可接受程度」，引擎不做隱藏的反轉（SSD 4.3 建議做法）。
- **缺漏資料**：以 `null` 表示，不當作 0。缺漏的準則不計入，並以已評分的權重重新正規化；該方案顯示「評分完整度」，整體排名標示「暫定」。
- **同分**：分數相同時依名稱、再依 id 排序（決定性），名次採 1、1、3。
- **敏感度分析**：一次改變一個準則的權重（0%–100%，101 個格點），其他準則依原比例分配剩餘權重；在第一名改變的區間以二分法求出門檻（精度約 1e-12）。

## 4. AI 互動設計（SSD §5）

| 原則 | 實作 |
|---|---|
| AI 不計算排名 | 所有數字由引擎算好，以 `CALCULATED_RESULT` 區塊交給 LLM，提示詞要求逐字引用 |
| AI 不覆寫使用者資料 | AI 建議的準則進入「待確認」清單；權重建議以卡片呈現，需按「套用」才生效；AI 不產生評分 |
| 結構化輸出 | Gemini 以 `responseMimeType: application/json` 回傳，後端用 Pydantic 驗證；格式錯誤重試一次 |
| 失敗處理 | 逾時、429 額度、金鑰錯誤、格式錯誤 → 改用規則式備援內容，並在介面標示「備援模式」 |
| 提示詞注入 | 使用者文字包在 `<user_text>` 內，系統提示要求視為資料 |
| 保護免費額度 | `/api/v1/ai/*` 每個 IP 每分鐘 20 次（可設定）；決策計算不受限 |
| 隱私／可觀測性 | 只記錄錯誤類型，不記錄提示詞、使用者內容或金鑰（NFR-09） |

## 5. 程式碼結構

```text
backend/app/
  main.py                 FastAPI app、CORS、錯誤處理
  api/routes.py           /api/v1 端點
  core/config.py          環境變數設定（NFR-08）
  core/rate_limit.py      AI 端點限流
  schemas/decision.py     決策資料與結果模型
  schemas/ai.py           AI 請求與 LLM 輸出驗證模型
  services/decision/      決定性引擎（WSM、敏感度、前二名比較）
  services/ai/providers.py  AIProvider 介面與 Gemini / OpenAI 相容實作
  services/ai/prompts.py    提示詞（資料分區標示）
  services/ai/offline.py    規則式離線助理／備援
  services/ai/service.py    驗證、重試、備援流程
frontend/src/
  features/decision/      engine.ts、store.ts（localStorage）、mutations.ts、demo.ts
  components/             WeightPanel、RankingPanel、ComparisonMatrix、AssistantPanel、
                          ExplanationPanel、SensitivityPanel、CriteriaSuggestions
  pages/                  LandingPage、SetupPage、WorkspacePage
  services/api.ts         後端呼叫（逾時、錯誤訊息）
shared/fixtures/          前後端共用的測試資料
```
