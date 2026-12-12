---
title: Decisio API
emoji: ⚖️
colorFrom: indigo
colorTo: blue
sdk: docker
app_port: 8000
pinned: false
short_description: Stateless decision engine and AI assistant for Decisio
---

# Decisio API

Backend for [Decisio](https://github.com/DER22222222/HAII26_Group75_final_project), an AI-assisted, human-led decision support system.

- Health check: `/health`
- OpenAPI docs: `/docs`

This Space is deployed automatically from the GitHub repository. Configure these in **Settings → Variables and secrets**:

| Name | Type | Example |
|---|---|---|
| `GEMINI_API_KEY` | Secret | Google AI Studio key (also enables research) |
| `AI_PROVIDER` | Variable | `gemini` |
| `TAVILY_API_KEY` | Secret | Tavily key: web search for research |
| `CORS_ORIGINS` | Variable | `https://der22222222.github.io` |
| `RESEARCH_MAX_REQUESTS_PER_HOUR` | Variable (optional) | `10` |
| `ENABLE_SCORE_DRAFTS` | Variable (optional) | `true` |

Without `GEMINI_API_KEY` the API runs its offline rule-based assistant and research is disabled. Do not set `DATABASE_URL` here: the Space disk is ephemeral.
