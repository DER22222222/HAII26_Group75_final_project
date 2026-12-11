# 免費部署指南（預算 NT$0）

目標：前端在 GitHub Pages、後端在 Hugging Face Spaces、LLM 用 Google Gemini 免費層。三者都不需要信用卡。

> 步驟 1 可以跳過：沒有 LLM 金鑰時，後端會用離線規則式助理，整個系統仍可展示。

## 1. 取得 Gemini API 金鑰（免費）

1. 到 Google AI Studio 建立 API key：<https://aistudio.google.com/apikey>
2. 金鑰**只**放在後端（Space Secrets 或本機 `.env`），絕對不要放進 `VITE_` 變數或 commit 進 repo。
3. 免費層有每分鐘與每日請求上限；後端已內建每個 IP 每分鐘 20 次的限流，超過額度時會自動改用規則式備援內容。
4. 若預設模型 `gemini-2.5-flash` 已下架，在 Space 變數設定 `LLM_MODEL` 為目前可用的免費模型。

備案：Groq 免費層 → `LLM_PROVIDER=openai_compat`、`LLM_BASE_URL=https://api.groq.com/openai/v1`、`LLM_MODEL=llama-3.3-70b-versatile`。

## 2. 建立 Hugging Face Space（免費後端）

1. 登入 <https://huggingface.co> → **New Space**
   - Space name：`decisio-api`
   - SDK：**Docker**（Blank）
   - Hardware：**CPU basic (free)**
   - Visibility：Public
2. Space → **Settings → Variables and secrets**：
   - Secret `LLM_API_KEY` = 步驟 1 的金鑰
   - Variable `LLM_PROVIDER` = `gemini`
   - Variable `CORS_ORIGINS` = `https://der22222222.github.io`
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

- `Deploy backend to Hugging Face Spaces`：跑測試，再把 `backend/` 推到 Space，Space 會自動建置 Docker。
- `Deploy frontend to GitHub Pages`：跑測試，以 `VITE_API_BASE_URL` 建置並發布到
  `https://der22222222.github.io/HAII26_Group75_final_project/`
- `CI`：前後端測試、型別檢查、金鑰外洩掃描。
- `Build and publish backend image`：映像檔推到 GHCR（第一次發布後，到 GitHub Packages 將套件設為 Public）。

也可以在 Actions 頁面手動執行（workflow_dispatch）。

## 5. 驗證

```powershell
curl.exe https://<你的 HF 帳號>-decisio-api.hf.space/health
curl.exe https://<你的 HF 帳號>-decisio-api.hf.space/api/v1/ai/status
```

`/ai/status` 回傳 `"configured": true` 表示 LLM 已啟用；`"provider": "offline"` 表示未讀到金鑰。

前端右上角的徽章會顯示 AI 狀態。若顯示「AI 暫時無法連線」，通常是 Space 正在喚醒，等 30–60 秒後重新整理。

## 6. 展示前檢查清單

- [ ] 展示前 5 分鐘先開一次前端，讓 Space 喚醒
- [ ] `/ai/status` 為 `configured: true`
- [ ] 載入示範專案，拖動「研究契合度」超過 45.8%，確認第一名改變
- [ ] AI 解讀、對話建議都能產生（若額度用完會顯示「備援模式」，流程仍可展示）
- [ ] repo 與前端 bundle 中沒有金鑰（CI `secrets-check` 通過）
