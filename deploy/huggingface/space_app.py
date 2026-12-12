"""Hugging Face Space entry point (Gradio SDK, free CPU Basic hardware).

The Space runs the normal Decisio FastAPI app. Gradio only adds a small
status page at /status; every API route (/, /health, /docs, /api/v1/...)
is served by FastAPI exactly as in local development and Docker.

The deploy workflow copies this file to the Space root next to the backend
`app/` package (it is not called app.py so `import app` stays unambiguous). Keys come from the Space's secrets and are never shown here.
"""

from __future__ import annotations

import os

import gradio as gr
import uvicorn

from app.core.config import load_settings
from app.main import app as api
from app.services.research.providers import build_search_provider


def status_markdown() -> str:
    s = load_settings()
    search = build_search_provider(s)
    ai = f"已連線（{s.llm_provider} · {s.llm_model}）" if s.ai_configured else "未設定金鑰：使用離線規則式助理"
    research = f"已啟用（{search.name}）" if search is not None and s.ai_configured else "未啟用"
    return f"""# Decisio API

這是 [Decisio](https://github.com/DER22222222/HAII26_Group75_final_project) 的後端服務。網頁介面在 GitHub Pages 上，這裡只提供 API。

| 項目 | 狀態 |
|---|---|
| AI 助理 | {ai} |
| 公開資訊研究 | {research} |

- 健康檢查：[`/health`](/health)
- API 文件：[`/docs`](/docs)

服務不保存任何決策專案；專案只存在使用者自己的瀏覽器。"""


try:  # ZeroGPU hardware (the only free option for new Spaces) preinstalls `spaces`.
    import spaces

    @spaces.GPU
    def _zero_gpu_marker() -> None:
        """Never called. ZeroGPU expects at least one @spaces.GPU function at
        startup; Decisio itself only needs CPU (scoring + calls to Gemini/Tavily)."""

except ImportError:  # CPU hardware, local runs and CI
    pass


with gr.Blocks(title="Decisio API") as status_page:
    gr.Markdown(status_markdown())

# ssr_mode=False: Spaces turn Gradio's server-side rendering on by default,
# which starts a Node server on GRADIO_SERVER_PORT (7860) and takes the port
# away from uvicorn ("address already in use"). The status page needs no SSR.
app = gr.mount_gradio_app(api, status_page, path="/status", ssr_mode=False)

if __name__ == "__main__":
    uvicorn.run(
        app,
        host="0.0.0.0",
        port=int(os.environ.get("PORT", "7860")),
        proxy_headers=True,
        forwarded_allow_ips="*",
    )
