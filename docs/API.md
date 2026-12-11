# Decisio API

Base path: `/api/v1`。啟動後可在 `/docs` 看到互動式 OpenAPI 文件。後端為無狀態，請求本文需帶入專案資料（`DecisionInput`）。

## DecisionInput

```json
{
  "title": "研究所選校",
  "problem_statement": "比較三個研究所",
  "criteria": [
    { "id": "research_fit", "name": "研究契合度", "description": "", "criterion_type": "benefit", "weight": 35, "is_active": true }
  ],
  "alternatives": [{ "id": "program-a", "name": "北辰大學（虛構）", "description": "" }],
  "evaluations": [
    { "alternative_id": "program-a", "criterion_id": "research_fit", "score": 9, "rationale": "", "source_url": null, "is_ai_estimate": false }
  ]
}
```

限制：最多 20 個準則、20 個方案；`score` 為 0–10 或 `null`（缺漏）；`weight` 非負。

## 端點

| Method | Endpoint | 說明 |
|---|---|---|
| GET | `/health`（亦可用根路徑 `/health`） | 健康檢查 |
| GET | `/ai/status` | 目前使用的 AI provider（`offline` 表示未設定金鑰） |
| POST | `/calculate` | `DecisionInput` + 選填 `weights`（原始權重覆寫）→ 排名 |
| POST | `/sensitivity` | `DecisionInput` → 各準則的翻轉門檻與曲線資料 |
| POST | `/ai/parse` | `{ "description": "...", "language": "zh-TW" }` → 決策草稿 |
| POST | `/ai/suggest-criteria` | `{ "project": DecisionInput }` → 可能被遺漏的準則 |
| POST | `/ai/explain` | `{ "project": DecisionInput }` → AI 說明 + 引擎計算結果 |
| POST | `/ai/chat` | `{ "project": DecisionInput, "messages": [{ "role": "user", "content": "..." }] }` → 回覆與權重建議 |

所有 AI 回應都包含 `meta`：

```json
{ "provider": "gemini", "model": "gemini-2.5-flash", "is_fallback": false, "notice": null }
```

`is_fallback: true` 表示 LLM 失敗（逾時、額度、格式錯誤），內容來自規則式備援。

## 計算回應範例（示範資料）

```json
{
  "ranking": [
    { "alternative_id": "program-b", "score": 7.65, "rank": 1, "coverage": 1.0, "is_complete": true, "breakdown": ["..."] },
    { "alternative_id": "program-c", "score": 7.45, "rank": 2 },
    { "alternative_id": "program-a", "score": 7.10, "rank": 3 }
  ],
  "weights_normalized": { "research_fit": 0.35, "advising_style": 0.30, "career_development": 0.20, "living_cost": 0.15 },
  "has_missing_data": false,
  "is_provisional": false,
  "warnings": []
}
```

## 錯誤

| 狀態碼 | 情況 |
|---|---|
| 422 `{ "code": "ZERO_TOTAL_WEIGHT", "message": "..." }` | 模型無法計算（全部權重為 0、沒有啟用準則、沒有方案） |
| 422（FastAPI 格式） | 請求驗證失敗（分數超出範圍、引用不存在的 id 等） |
| 429 `{ "code": "RATE_LIMITED" }` | AI 端點請求過於頻繁 |
