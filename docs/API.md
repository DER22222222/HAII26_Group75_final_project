# Decisio API（SSD v1.1）

Base path: `/api/v1`。啟動後可在 `/docs` 看到互動式 OpenAPI 文件。公開示範版後端為無狀態：請求本文帶入專案資料（`DecisionInput`），專案、證據與審核紀錄存在瀏覽器。

## DecisionInput

```json
{
  "title": "研究所選校",
  "problem_statement": "比較三個研究所",
  "criteria": [
    {
      "id": "living_cost", "name": "生活成本", "description": "",
      "criterion_type": "DESIRABILITY",
      "score_direction_note": "10 = 最可負擔；0 = 負擔最高",
      "weight": 15, "is_active": true
    }
  ],
  "alternatives": [{ "id": "program-a", "name": "北辰大學（虛構）", "description": "", "official_url": null }],
  "evaluations": [
    {
      "alternative_id": "program-a", "criterion_id": "living_cost", "score": 5,
      "rationale": "", "source_url": null, "evidence_ids": [],
      "score_origin": "HUMAN", "review_status": "CONFIRMED", "confidence_note": null
    }
  ]
}
```

- `criterion_type`：`BENEFIT` / `COST` / `DESIRABILITY`。所有分數都是 0–10、**越高越符合偏好**；成本型請填可接受程度，系統不會自動反轉。
- `score_origin`：`HUMAN` / `AI` / `HUMAN_EDITED_AI`；`review_status`：`PENDING` / `CONFIRMED` / `REJECTED` / `UNKNOWN`。
- **只有 `CONFIRMED` 且 `score` 不為 `null` 的評分會進入計算。**
- v1.0 欄位仍可讀取：小寫類型會轉成大寫；`is_ai_estimate: true` 會轉成 `AI` + `PENDING`。
- 限制：最多 20 個準則、20 個方案；`weight` 非負。

## 計算模式

`/calculate` 與 `/sensitivity` 接受 `mode`：

| mode | 不完整的方案 | `status` |
|---|---|---|
| `CONFIRMED_ONLY`（預設） | 不排名（`score: null`） | `COMPLETE` 或 `INCOMPLETE` |
| `PROVISIONAL` | 以已評分的權重重新正規化後排名 | `COMPLETE` 或 `PROVISIONAL` |

回應另含 `pending_drafts_excluded`（未計入的待審核 AI 草稿數）與每個方案的 `uses_ai_scores`。

## 端點

| Method | Endpoint | 說明 |
|---|---|---|
| GET | `/health`（亦可用根路徑 `/health`） | 健康檢查 |
| GET | `/ai/status` | 目前使用的 AI provider（`offline` 表示未設定金鑰） |
| POST | `/calculate` | `DecisionInput` + `mode` + 選填 `weights` → 排名 |
| POST | `/sensitivity` | `DecisionInput` + `mode` → 各準則的翻轉門檻與曲線資料 |
| POST | `/ai/parse` | `{ "description": "...", "language": "zh-TW" }` → 決策草稿 |
| POST | `/ai/suggest-criteria` | `{ "project": DecisionInput }` → 可能被遺漏的準則 |
| POST | `/ai/explain` | `{ "project", "mode", "evidence": [已確認證據] }` → AI 說明 + 引擎計算結果 |
| POST | `/ai/chat` | `{ "project", "mode", "messages": [...] }` → 回覆與權重建議 |
| GET | `/research/status` | 研究服務是否啟用、模型、每小時上限、快取時間 |
| POST | `/research` | 一個方案 × 最多 6 個準則 → 來源、證據、評分草稿（見下） |
| GET | `/storage/status` | `{ "server_storage": bool }`：是否有 SQLite（僅 Docker 本機模式） |
| GET/POST | `/projects` | 列出／建立伺服器專案（未設定 `DATABASE_URL` 時回 503） |
| GET/PUT/DELETE | `/projects/{id}` | 讀取／更新／刪除伺服器專案 |

## POST /research

```json
{
  "alternative": { "id": "program-a", "name": "Example University CS", "description": "", "official_url": "https://cs.example.edu/" },
  "criteria": [{ "id": "research_fit", "name": "研究契合度", "description": "", "criterion_type": "BENEFIT", "score_direction_note": "" }],
  "decision_context": null,
  "user_research_interest": null,
  "locale": "zh-TW",
  "prefer_official_sources": true,
  "include_score_drafts": true,
  "force_refresh": false
}
```

回應（節錄）：

```json
{
  "job": { "id": "job_…", "status": "COMPLETED", "cached": false, "retrieved_at": "…", "error_code": null, "retry_after_seconds": null },
  "alternative_id": "program-a",
  "results": [
    {
      "criterion_id": "research_fit",
      "status": "FOUND",
      "summary": "…",
      "limitations": [],
      "evidence": [{ "id": "ev_…", "claim_text": "…", "source_ids": ["src_…"], "relevance": "HIGH", "source_quality": "HIGH", "review_status": "PENDING" }],
      "score_draft": { "id": "draft_…", "value": 8, "rationale": "…", "evidence_ids": ["ev_…"], "limitations": ["…"], "review_status": "PENDING" }
    }
  ],
  "sources": [{ "id": "src_…", "title": "…", "url": "https://…", "domain": "cs.example.edu", "source_type": "OFFICIAL_INSTITUTION", "published_at": null, "retrieved_at": "…" }],
  "search_queries": ["…"]
}
```

- 結果狀態：`FOUND`、`INSUFFICIENT`、`NOT_FOUND`（搜尋成功但沒資料）、`CONFLICT`（來源互相矛盾）、`ERROR`（服務失敗，**不等於**查無資料）。
- 服務失敗時 HTTP 仍為 200，`job.status` 為 `FAILED` 或 `RATE_LIMITED`（附 `retry_after_seconds`），所有結果為 `ERROR`。
- 沒有有效來源的陳述會被移除；`published_at` 只有在供應商提供時才有值，否則為 `null`（絕不推測）。
- 評分草稿只會在 `FOUND` 且引用有效證據時出現，並且一律是 `PENDING`。
- 相同請求在 `RESEARCH_CACHE_TTL_HOURS` 內重用結果（`job.cached: true`，保留原始 `retrieved_at`）；`force_refresh: true` 略過快取。

所有 AI 回應（`/ai/*`）都包含 `meta`：`{ "provider", "model", "is_fallback", "notice" }`。`is_fallback: true` 表示 LLM 失敗，內容來自規則式備援。

## 錯誤

| 狀態碼 | 情況 |
|---|---|
| 422 `{ "code": "ZERO_TOTAL_WEIGHT", "message": "..." }` | 模型無法計算（全部權重為 0、沒有啟用準則、沒有方案） |
| 422（FastAPI 格式） | 請求驗證失敗（分數超出範圍、引用不存在的 id、超過 6 個研究準則、非 http(s) 網址等） |
| 429 `{ "code": "RATE_LIMITED", "retry_after_seconds": n }` + `Retry-After` | `/ai/*` 每分鐘或 `/research` 每小時的次數上限 |
| 503 `{ "detail": { "code": "PERSISTENCE_DISABLED" } }` | 未設定 `DATABASE_URL` 時呼叫 `/projects` |
