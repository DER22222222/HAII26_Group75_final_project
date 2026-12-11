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
| `LLM_API_KEY` | Secret | Google AI Studio key |
| `LLM_PROVIDER` | Variable | `gemini` |
| `CORS_ORIGINS` | Variable | `https://der22222222.github.io` |

Without `LLM_API_KEY` the API runs its offline rule-based assistant.
