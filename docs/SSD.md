# Decisio — Software Specification Document (SSD)

**Project:** Decisio — Interactive AI-Powered Decision Support System  
**Document version:** 1.0  
**Status:** Proposed MVP specification  
**Primary demo scenario:** Graduate-school selection  
**Architecture:** React + TypeScript + Vite / FastAPI / SQLite or PostgreSQL / Docker Compose  
**Public demo:** GitHub Pages (frontend) + hosted API (backend)  
**Container registry:** GitHub Container Registry (GHCR)

---

## 1. Project Overview

### 1.1 Purpose

Decisio is an AI-assisted, human-led multi-criteria decision support system. A user describes a decision problem in natural language. The system helps structure the problem, suggests evaluation criteria, organizes candidate alternatives, and explains trade-offs.

The user remains in control: they can edit criteria, alternatives, scores, and weights. The system recalculates rankings immediately when weights change and can explain which preference changes may reverse the ranking.

**Product principle:** AI helps people understand decisions; it does not make the final decision for them.

### 1.2 Problem Statement

Many everyday decisions involve several competing criteria. For example, choosing a graduate program may involve research fit, advising style, career prospects, location, and cost. Users often struggle to:
- identify all relevant criteria;
- compare alternatives consistently;
- express the relative importance of each criterion;
- understand why a recommendation changes when preferences change;
- distinguish verified facts from estimates or missing information.

A general-purpose chatbot may provide a recommendation, but the user may not see a transparent, reproducible calculation behind it. A spreadsheet can calculate scores, but users must build the model themselves.

Decisio combines conversational AI with a transparent decision engine and interactive visualizations.

### 1.3 Goals

1. Let users create a decision project using natural language.
2. Help users define and edit evaluation criteria and alternatives.
3. Provide a transparent multi-criteria scoring model.
4. Recalculate rankings immediately when criterion weights change.
5. Explain trade-offs, uncertainty, and ranking changes.
6. Preserve user control and make all AI-generated suggestions editable.
7. Provide a reproducible development and deployment workflow.

### 1.4 Non-goals for MVP

- The system will not guarantee that a recommendation is objectively correct.
- The system will not independently verify every real-world claim.
- The system will not scrape university, employer, or product websites automatically.
- The system will not provide professional financial, legal, medical, or other regulated advice.
- Multi-user collaboration, authentication, and advanced integrations are deferred.

### 1.5 Target Users

- University students comparing graduate programs, courses, or internships.
- Job seekers comparing job offers.
- Consumers comparing products or services.
- Any user facing a decision with multiple alternatives and competing criteria.

### 1.6 Primary Demonstration Scenario

A student is choosing among three fictional graduate programs. The student compares:
- research fit;
- advising style;
- career development;
- living cost.

The student adjusts the importance of each criterion. Decisio updates the scores and ranking, then explains what changed and why.

All sample institutions and scores in the demo must be clearly labeled as fictional demonstration data.

---

## 2. Stakeholders and User Roles

| Role | Responsibilities |
|---|---|
| Decision maker | Creates projects, edits criteria and alternatives, reviews evidence, adjusts weights, makes final choice |
| AI assistant | Parses the request, proposes criteria, summarizes trade-offs, asks clarifying questions, explains results |
| Project developer/admin | Maintains the application, API, database, deployment, and security configuration |

The AI assistant must never silently overwrite user-confirmed values.

---

## 3. Functional Requirements

Priority definitions:
- **P0:** Required for the MVP.
- **P1:** Recommended enhancement after the MVP is stable.
- **P2:** Future extension.

| ID | Requirement | Priority | Acceptance criteria |
|---|---|---:|---|
| FR-01 | Create decision project | P0 | User can create a project with a title and problem description |
| FR-02 | Parse decision request | P0 | AI returns a structured draft of the decision context |
| FR-03 | Suggest criteria | P0 | AI proposes criteria with descriptions; user can edit, add, or remove them |
| FR-04 | Manage alternatives | P0 | User can add, edit, and delete candidate alternatives |
| FR-05 | Manage criterion scores | P0 | User can enter or edit each alternative's score for each criterion |
| FR-06 | Manage criterion weights | P0 | User can adjust weights through sliders or numeric inputs |
| FR-07 | Recalculate ranking | P0 | Ranking updates immediately when weights or scores change |
| FR-08 | Visualize comparison | P0 | UI displays a comparison matrix and ranked alternatives |
| FR-09 | Explain results | P0 | AI explains the leading alternative and relevant trade-offs using supplied data |
| FR-10 | Sensitivity analysis | P1 | System identifies whether plausible weight changes affect the ranking |
| FR-11 | Ranking reversal analysis | P1 | System reports conditions under which another alternative becomes first |
| FR-12 | Clarifying questions | P1 | AI asks about ambiguous or conflicting preferences |
| FR-13 | Decision snapshots | P2 | User can save and compare multiple weight configurations |
| FR-14 | Export report | P2 | User can export a decision summary as PDF or CSV |
| FR-15 | Multi-user collaboration | P2 | Multiple users can review one decision project |

### 3.1 Detailed MVP User Stories

**US-01 — Create a decision**
- As a user, I want to describe a decision in natural language so I do not have to design the decision model from scratch.
- Acceptance: the system creates an editable draft containing a title, problem statement, and suggested criteria.

**US-02 — Review AI suggestions**
- As a user, I want to review and edit AI-generated criteria so the system does not impose assumptions on me.
- Acceptance: no AI-generated criterion becomes final until the user confirms it.

**US-03 — Compare alternatives**
- As a user, I want to enter scores and notes for each alternative so I can compare them consistently.
- Acceptance: each score has a visible scale and optional explanation/source note.

**US-04 — Explore preferences**
- As a user, I want to adjust criterion weights and see the ranking update immediately.
- Acceptance: all active weights are normalized to 100% for calculation; displayed values are clearly labeled.

**US-05 — Understand the result**
- As a user, I want to understand why an alternative ranks first and what trade-offs it has.
- Acceptance: explanation references actual criteria, weights, and scores in the current project.

---

## 4. Decision Model and Business Rules

### 4.1 MVP Scoring Method

Use the Weighted Sum Model (WSM).

For alternative `i`:

`Score(i) = Σ [NormalizedWeight(j) × NormalizedRating(i,j)]`

Where:
- `NormalizedWeight(j)` is criterion `j`'s weight divided by the sum of all active weights.
- `NormalizedRating(i,j)` is the alternative's normalized score for criterion `j`.
- For the MVP, ratings use a 0–10 scale and higher values always mean better.

If all criteria are benefit criteria, the score is:

`Score(i) = Σ [(weight(j) / total_weight) × rating(i,j)]`

### 4.2 Weight Rules

- Weights must be non-negative.
- At least one active criterion must have a positive weight.
- The UI may allow raw slider values whose sum is not 100; the calculation layer normalizes them.
- The UI must show normalized percentages to avoid confusing raw slider values with calculation weights.
- If all weights are zero, the system must reject the calculation and ask the user to assign at least one positive weight.

### 4.3 Criterion Types

MVP supports:
- **Benefit criterion:** higher is better (e.g. research fit).
- **Cost criterion:** lower is better (e.g. tuition or living cost).

For cost criteria, either convert input into a normalized benefit score using a clearly disclosed method, or require the user to enter a 0–10 desirability score. The MVP should prefer the latter to avoid hidden normalization assumptions.

### 4.4 Missing and Uncertain Data

- Missing scores must be represented as `null`, not silently replaced with zero or an AI guess.
- The system should flag incomplete alternatives and explain that rankings may be provisional.
- AI-generated estimates must be labeled as estimates and require user confirmation.
- Each factual value may include a source URL, source description, date checked, and confidence label.
- The system must distinguish user-provided opinions from externally verifiable facts.

### 4.5 Sensitivity Analysis (P1)

For the MVP enhancement:
1. Keep alternative ratings fixed.
2. Vary one criterion's weight within a defined range.
3. Redistribute the remaining weight proportionally across other active criteria.
4. Recalculate rankings at each step.
5. Report whether and where the top-ranked alternative changes.

The UI must explain that sensitivity analysis explores the mathematical model; it does not prove that the input ratings are correct.

### 4.6 Ranking Reversal Explanation (P1)

The decision engine calculates the conditions that change the leading alternative. The AI receives the calculated result and explains it in plain language.

The LLM must not invent reversal thresholds. All numerical thresholds must come from the deterministic decision engine.

---

## 5. AI Requirements

### 5.1 AI Responsibilities

The LLM may:
- parse the user's natural-language decision description;
- propose criteria and explain why they may matter;
- suggest follow-up questions when information is ambiguous;
- summarize user-provided alternative information;
- explain calculated rankings and trade-offs;
- produce a concise decision reflection.

The LLM must not:
- silently invent factual scores;
- change user-confirmed weights or scores;
- calculate authoritative rankings in free-form text;
- claim that an alternative is objectively best;
- conceal missing or uncertain information.

### 5.2 Structured Output

AI parsing should return validated JSON, for example:

```json
{
  "title": "Graduate Program Selection",
  "problem_statement": "Compare three graduate programs.",
  "criteria": [
    {
      "name": "Research Fit",
      "description": "How closely the program matches the user's interests",
      "type": "benefit",
      "suggested_weight": 30
    }
  ],
  "clarifying_questions": [
    "Is research fit more important than location?"
  ]
}
```

The backend must validate AI output with Pydantic before using it.

### 5.3 Prompt and Context Rules

- Send only the current project data needed for the requested operation.
- Clearly label user-provided data, AI suggestions, and calculated results.
- Ask the LLM to cite criterion names and values from the supplied decision result.
- Do not rely on the LLM as the source of truth for arithmetic.
- Handle model timeout, malformed output, rate limits, and provider errors gracefully.

### 5.4 AI Provider Abstraction

Implement an `AIProvider` interface so the provider can be changed without rewriting the decision engine. Store API credentials only on the backend, using environment variables or a secrets manager.

---

## 6. User Interface Requirements

### 6.1 Main Screens

1. **Landing page:** product introduction and create-project action.
2. **Decision setup:** natural-language input and AI-generated draft.
3. **Criteria and alternatives editor:** editable criteria, weights, alternatives, scores, and notes.
4. **Decision workspace:** comparison matrix, weight controls, ranking, and AI explanation.
5. **Sensitivity analysis:** weight-change scenarios and ranking reversal results (P1).

### 6.2 Decision Workspace Layout

Recommended desktop layout:
- Left panel: AI assistant conversation.
- Center panel: alternatives comparison matrix.
- Right panel: criterion weight controls and current ranking.
- Lower section: AI insight, missing-data warnings, and sensitivity analysis.

### 6.3 Interaction Principles

- Every AI suggestion is editable and confirmable.
- Weight changes update the ranking without requiring an LLM call.
- The interface displays loading, empty, error, and incomplete-data states.
- The system provides a reset-to-baseline action.
- The system makes the scoring formula discoverable.
- Color must not be the only way to communicate ranking or risk.
- The user can inspect why each alternative received its score.

### 6.4 Accessibility and Responsiveness

- Support desktop and tablet layouts; mobile layout is a best-effort MVP enhancement.
- Sliders must have keyboard-accessible alternatives such as numeric inputs.
- Use semantic labels and sufficient contrast.
- Charts must have text/table equivalents.

---

## 7. Non-Functional Requirements

| ID | Category | Requirement |
|---|---|---|
| NFR-01 | Performance | Local weight recalculation should complete within 100 ms for ordinary demo-sized projects |
| NFR-02 | Availability | Frontend should remain usable for local demo even if AI service is unavailable, where possible |
| NFR-03 | Security | No LLM API key may be embedded in frontend assets |
| NFR-04 | Privacy | Do not collect personal data unnecessary for the decision task |
| NFR-05 | Reliability | AI failure must not corrupt user-entered project data |
| NFR-06 | Reproducibility | A developer can start the full local stack using documented Docker Compose commands |
| NFR-07 | Maintainability | Frontend, API, AI service, and decision engine are separated into modules |
| NFR-08 | Portability | Configuration is provided through environment variables |
| NFR-09 | Observability | Backend logs errors without logging secrets or unnecessary personal content |
| NFR-10 | Testability | Decision calculations and API validation have automated tests |

---

## 8. Data Model

Suggested MVP entities:

### DecisionProject
- `id`: UUID
- `title`: string
- `problem_statement`: text
- `created_at`: timestamp
- `updated_at`: timestamp

### Criterion
- `id`: UUID
- `project_id`: UUID
- `name`: string
- `description`: text
- `criterion_type`: `benefit` or `cost`
- `weight`: number
- `is_active`: boolean

### Alternative
- `id`: UUID
- `project_id`: UUID
- `name`: string
- `description`: text

### Evaluation
- `id`: UUID
- `alternative_id`: UUID
- `criterion_id`: UUID
- `score`: number or null
- `rationale`: text
- `source_url`: string or null
- `is_ai_estimate`: boolean

### DecisionSnapshot (P2)
- `id`: UUID
- `project_id`: UUID
- `weights_json`: JSON
- `ranking_json`: JSON
- `created_at`: timestamp

---

## 9. API Specification

Base path: `/api/v1`

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/health` | Health check |
| POST | `/projects` | Create project |
| GET | `/projects/{project_id}` | Retrieve project |
| PUT | `/projects/{project_id}` | Update project |
| POST | `/projects/{project_id}/parse` | Parse a natural-language decision request |
| POST | `/projects/{project_id}/suggest-criteria` | Ask AI to suggest criteria |
| POST | `/projects/{project_id}/alternatives` | Add an alternative |
| PUT | `/projects/{project_id}/criteria` | Update criteria and weights |
| PUT | `/projects/{project_id}/evaluations` | Update scores |
| POST | `/projects/{project_id}/calculate` | Calculate ranking |
| POST | `/projects/{project_id}/explain` | Generate AI explanation |
| POST | `/projects/{project_id}/sensitivity` | Run sensitivity analysis (P1) |

Example calculation request:

```json
{
  "weights": {
    "research_fit": 35,
    "advising_style": 30,
    "career_development": 20,
    "living_cost": 15
  }
}
```

Example response:

```json
{
  "ranking": [
    {"alternative_id": "program-b", "score": 7.75, "rank": 1},
    {"alternative_id": "program-c", "score": 7.60, "rank": 2},
    {"alternative_id": "program-a", "score": 7.30, "rank": 3}
  ],
  "weights_normalized": {
    "research_fit": 0.35,
    "advising_style": 0.30,
    "career_development": 0.20,
    "living_cost": 0.15
  },
  "has_missing_data": false
}
```

IDs and example values are illustrative.

---

## 10. Recommended Technology Stack

| Layer | Technology | Reason |
|---|---|---|
| Frontend | React + TypeScript + Vite | Fast development and static build suitable for GitHub Pages |
| Styling | Tailwind CSS | Consistent responsive UI |
| Charts | Recharts | Interactive comparison visualizations |
| API | Python + FastAPI | Typed REST API and OpenAPI documentation |
| Validation | Pydantic | Validate request and AI structured output |
| AI | LLM API behind backend adapter | Natural-language parsing and explanations |
| Decision engine | Python module | Deterministic, testable calculations |
| ORM | SQLAlchemy | Database abstraction |
| MVP database | SQLite | Simple local setup |
| Production database | PostgreSQL | Better hosted multi-user persistence |
| Container | Docker + Compose | Reproducible environment |
| CI/CD | GitHub Actions | Automated test, build, and deployment |
| Static hosting | GitHub Pages | Public frontend demo |
| Image registry | GHCR | Store versioned backend container images |

---

## 11. Repository Structure

Recommended repository name: `decisio`

```text
decisio/
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── components/
│   │   ├── pages/
│   │   ├── features/
│   │   │   ├── decision/
│   │   │   ├── criteria/
│   │   │   ├── alternatives/
│   │   │   └── assistant/
│   │   ├── services/
│   │   ├── hooks/
│   │   ├── types/
│   │   └── main.tsx
│   ├── package.json
│   └── vite.config.ts
├── backend/
│   ├── app/
│   │   ├── api/
│   │   ├── core/
│   │   ├── models/
│   │   ├── schemas/
│   │   ├── services/
│   │   │   ├── ai/
│   │   │   └── decision/
│   │   └── main.py
│   ├── tests/
│   ├── requirements.txt
│   └── Dockerfile
├── .github/
│   └── workflows/
│       ├── pages.yml
│       └── backend-image.yml
├── docs/
│   ├── SSD.md
│   ├── ARCHITECTURE.md
│   └── API.md
├── .env.example
├── .gitignore
├── compose.yaml
├── README.md
└── LICENSE
```

---

## 12. Deployment and Reproducible Engineering

### 12.1 GitHub Pages

GitHub Pages hosts the built frontend only. The frontend calls a separately hosted FastAPI backend.

For a Vite project, configure the repository base path in `vite.config.ts`:

```ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  base: process.env.GITHUB_ACTIONS ? "/decisio/" : "/",
});
```

Replace `/decisio/` with the actual repository name. If deploying to a custom domain or user site repository, adjust the base path accordingly.

Set the frontend API URL as a build-time environment variable, for example `VITE_API_BASE_URL`. Never put an LLM API key in a `VITE_` variable because frontend variables are public.

Suggested GitHub Pages workflow: `.github/workflows/pages.yml`

```yaml
name: Deploy frontend to GitHub Pages

on:
  push:
    branches: [main]
    paths:
      - "frontend/**"
      - ".github/workflows/pages.yml"
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: github-pages
  cancel-in-progress: true

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
          cache-dependency-path: frontend/package-lock.json
      - name: Install dependencies
        working-directory: frontend
        run: npm ci
      - name: Build
        working-directory: frontend
        env:
          VITE_API_BASE_URL: ${{ vars.VITE_API_BASE_URL }}
        run: npm run build
      - uses: actions/upload-pages-artifact@v3
        with:
          path: frontend/dist

  deploy:
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    runs-on: ubuntu-latest
    needs: build
    steps:
      - id: deployment
        uses: actions/deploy-pages@v4
```

Repository setup:
1. Push the project to GitHub.
2. Open **Settings → Pages**.
3. Set the source to **GitHub Actions**.
4. Add the repository variable `VITE_API_BASE_URL` containing the deployed backend URL.
5. Push to `main`; the workflow builds and deploys the frontend.

### 12.2 Dockerfile

Suggested `backend/Dockerfile`:

```dockerfile
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
```

For stricter reproducibility, pin dependency versions in `requirements.txt`, use a lock file where appropriate, and pin production base images by digest.

### 12.3 Docker Compose

Suggested root `compose.yaml`:

```yaml
services:
  api:
    build:
      context: ./backend
    container_name: decisio-api
    ports:
      - "8000:8000"
    env_file:
      - .env
    environment:
      DATABASE_URL: sqlite:////data/decisio.db
    volumes:
      - decisio_data:/data
    restart: unless-stopped

volumes:
  decisio_data:
```

Suggested `.env.example`:

```dotenv
# Set a real provider key locally. Never commit the real .env file.
LLM_API_KEY=
LLM_MODEL=
CORS_ORIGINS=http://localhost:5173,https://YOUR_GITHUB_USERNAME.github.io
```

Local reproduction:

```bash
git clone https://github.com/YOUR_GITHUB_USERNAME/decisio.git
cd decisio
cp .env.example .env
# Edit .env and add the LLM API key if AI features are enabled.

docker compose up --build
```

API health check:

```bash
curl http://localhost:8000/health
```

Stop:

```bash
docker compose down
```

Stop and remove local database volume (destructive):

```bash
docker compose down -v
```

### 12.4 Publish Backend Image to GHCR

Suggested `.github/workflows/backend-image.yml`:

```yaml
name: Build and publish backend image

on:
  push:
    branches: [main]
    paths:
      - "backend/**"
      - "compose.yaml"
      - ".github/workflows/backend-image.yml"
  workflow_dispatch:

permissions:
  contents: read
  packages: write

jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Set lowercase image name
        run: echo "IMAGE_NAME=ghcr.io/${GITHUB_REPOSITORY,,}-api" >> "$GITHUB_ENV"

      - name: Log in to GHCR
        uses: docker/login-action@v3
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}

      - name: Build and push
        uses: docker/build-push-action@v6
        with:
          context: ./backend
          push: true
          tags: |
            ${{ env.IMAGE_NAME }}:latest
            ${{ env.IMAGE_NAME }}:${{ github.sha }}
```

The repository owner must ensure package visibility and permissions are configured appropriately. For a public reproducible demo, make the GHCR package public after checking that the image contains no secrets.

### 12.5 Reproducibility Checklist

- Commit source code and Docker configuration.
- Commit dependency lock files.
- Provide `.env.example`, but never commit `.env`.
- Provide fictional seed data for the demo.
- Include database initialization or migration instructions.
- Include automated tests for the decision engine.
- Document exact local startup commands.
- Tag stable versions (for example, `v1.0.0`).
- Publish versioned container images.
- Record the frontend demo URL and backend API URL in README.
- Document how to reset the demo database.

---

## 13. Testing and Acceptance Plan

### 13.1 Unit Tests

Decision engine tests should cover:
- weights are normalized correctly;
- score calculation matches hand-calculated examples;
- ranking is deterministic;
- zero total weight is rejected;
- missing scores are not silently treated as zero;
- cost and benefit criteria are handled according to documented rules;
- sensitivity analysis reports ranking changes correctly.

### 13.2 API Tests

- project creation and retrieval;
- invalid request validation;
- criteria and alternatives updates;
- calculation endpoint;
- AI provider timeout and error handling;
- CORS configuration.

### 13.3 Frontend Tests

- sliders update the displayed weights;
- ranking updates after a weight change;
- reset restores baseline weights;
- missing-data warnings appear;
- API failure is shown clearly;
- UI remains usable at supported viewport sizes.

### 13.4 MVP Acceptance Criteria

The MVP is considered ready for demonstration when:
1. A user can create a decision project.
2. A user can edit at least four criteria and three alternatives.
3. The user can change weights.
4. The ranking updates without an AI API request.
5. The system shows a comparison matrix and explanation.
6. AI-generated suggestions can be edited or rejected.
7. The frontend is publicly accessible through GitHub Pages.
8. The backend can be started locally through Docker Compose.
9. Automated tests for the decision engine pass.
10. No API secrets are exposed in the frontend or repository.

---

## 14. Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| AI invents facts or scores | Misleading decision | Require user confirmation; label estimates; show sources |
| LLM service unavailable | AI functions fail | Keep deterministic decision functions available; show graceful errors |
| Users over-trust ranking | Poor decisions | Explain assumptions and trade-offs; emphasize user control |
| Incomplete data | Unreliable ranking | Mark missing values; warn that ranking is provisional |
| GitHub Pages cannot run API | Public demo partially fails | Host backend separately; configure API URL |
| API key leakage | Security incident | Keep secrets backend-only; use GitHub Secrets or host secret manager |
| Environment differences | Reproduction failure | Docker, pinned dependencies, documented setup and tests |

---

## 15. Suggested Team Plan

For a three-person team:

| Member | Responsibility |
|---|---|
| Member A | React UI, responsive layout, charts, GitHub Pages |
| Member B | FastAPI, database, AI provider integration |
| Member C | Decision engine, tests, Docker, CI/CD, integration support |

All members should review the user flow, test the final system, and contribute to the presentation.

### Four-Week Suggested Schedule

| Week | Deliverable |
|---|---|
| 1 | Requirements finalized, wireframes, repository scaffold, data model |
| 2 | CRUD API, decision engine, comparison matrix, weight sliders |
| 3 | AI parsing and explanation, error handling, integration |
| 4 | Sensitivity analysis, Docker, GitHub Pages, GHCR, tests, demo video |

---

## 16. Future Work

- AHP pairwise comparison for users who find direct weight assignment difficult.
- TOPSIS or other MCDM methods for advanced comparison.
- Evidence retrieval with source attribution.
- Multiple decision profiles and saved scenarios.
- Collaborative decision-making.
- Exportable decision reports.
- Domain-specific templates for jobs, housing, education, and purchases.

---

## 17. Final Product Definition

Decisio is not an AI ranking generator. It is an interactive decision-support environment that helps users:
1. structure a complex decision;
2. understand and compare alternatives;
3. express and revise personal preferences;
4. explore how assumptions affect outcomes;
5. make an informed final decision themselves.

**Final design statement:**  
*From AI-generated recommendations to human-guided decision exploration.*
