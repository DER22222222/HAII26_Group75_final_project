# Decisio — Software Specification Document (SSD)

**Project:** Decisio — Interactive AI-Powered Decision Support System  
**Document version:** 1.1  
**Status:** Proposed MVP specification  
**Date:** 2026-12-11  
**Primary demonstration scenario:** Graduate-school selection  
**Architecture:** React + TypeScript + Vite / FastAPI / Gemini Search Grounding adapter / deterministic decision engine  
**Public demo:** GitHub Pages frontend + free-tier hosted API  
**Local reproducibility:** Docker Compose + SQLite volume  
**Container registry:** GitHub Container Registry (GHCR)

---

## Document Control

### Change Log

| Version | Date | Changes |
|---|---|---|
| 1.0 | 2026-12-11 | Initial product scope, decision model, UI, API, Docker and deployment architecture. |
| 1.1 | 2026-12-11 | Added AI-assisted public-information research, evidence extraction, source attribution, optional AI score drafts, mandatory human review, missing/conflicting evidence handling, research cache, privacy safeguards, and corresponding data/API/test requirements. Clarified zero-cost deployment constraints. |

### Key v1.1 Decisions

1. **Search before scoring:** AI-generated scores must be based on collected evidence and user-specific preferences, not model memory alone.
2. **Evidence is not a score:** factual claims, AI interpretations, and user evaluations are stored as separate records.
3. **Human approval is mandatory:** AI-suggested criteria, evidence-based assessments, and scores remain drafts until reviewed by the user.
4. **No evidence means no invented score:** insufficient or conflicting evidence is marked explicitly; the system asks the user for input.
5. **Deterministic calculations:** the decision engine, not the LLM, calculates weighted scores, rankings, and sensitivity results.
6. **Free-hosting persistence constraint:** the hosted MVP must not rely on a free web service's local filesystem for durable data. Browser storage is used for the public demo; Docker Compose uses a mounted SQLite volume locally.

---

## 1. Project Overview

### 1.1 Purpose

Decisio is an AI-assisted, human-led multi-criteria decision support system. A user describes a decision problem in natural language. The system helps structure the problem, suggests evaluation criteria, organizes candidate alternatives, searches for public information, extracts evidence, and explains trade-offs.

The user remains in control: they can edit criteria, alternatives, evidence, scores, and weights. The system recalculates rankings immediately when weights change and can explain which preference changes may reverse the ranking.

**Product principle:** AI helps people understand decisions; it does not make the final decision for them.

### 1.2 Problem Statement

Many decisions involve several competing criteria. For example, choosing a graduate program may involve research fit, advising style, career prospects, tuition, housing, and living costs. Users often struggle to identify relevant criteria, gather comparable information, evaluate incomplete evidence, express preferences, and understand why recommendations change.

A general-purpose chatbot may provide a recommendation without a transparent evidence trail. A spreadsheet can calculate scores but requires users to design the model and gather data manually. Decisio combines conversational AI, public-information research, human review, a deterministic decision engine, and interactive visualizations.

### 1.3 Goals

1. Let users create a decision project using natural language.
2. Help users define and edit evaluation criteria and alternatives.
3. Search for relevant public information and preserve source attribution.
4. Extract structured evidence and distinguish facts, interpretations, estimates, and missing information.
5. Optionally generate AI-proposed evaluation scores with reasons and evidence references.
6. Require users to confirm, edit, or reject AI-generated assessments before they affect a confirmed decision.
7. Provide a transparent multi-criteria scoring model.
8. Recalculate rankings immediately when criterion weights change.
9. Explain trade-offs, uncertainty, and ranking changes.
10. Provide a reproducible development and deployment workflow.

### 1.4 Non-goals for MVP

- The system will not guarantee that a recommendation is objectively correct.
- The system will not independently verify every real-world claim.
- The system will not bypass website access controls, paywalls, authentication, CAPTCHAs, or robots restrictions.
- The system will not infer private characteristics or undocumented behavior about individuals.
- The system will not claim to know a professor's actual advising style unless reliable, relevant evidence is available.
- The system will not provide professional financial, legal, medical, or other regulated advice.
- Multi-user collaboration, accounts, automated background monitoring, and large-scale crawling are deferred.

### 1.5 Target Users

- University students comparing graduate programs, courses, or internships.
- Job seekers comparing job offers.
- Consumers comparing products or services.
- Any user facing a decision with multiple alternatives and competing criteria.

### 1.6 Primary Demonstration Scenario

A student is choosing among three graduate programs. The student provides the institution/program names and personal research interests. Decisio proposes criteria such as research fit, advising information, career development, and living cost. The research service searches public sources, prioritizing official university, department, lab, government, and other authoritative websites. The system extracts evidence and displays its sources. It may then propose draft assessments where evidence is adequate. The student reviews or edits the drafts, sets personal criterion weights, and explores the ranking.

All sample institutions, evidence, and scores in the demo must be clearly labeled as fictional demonstration data unless they are backed by actual retrieved sources.

---

## 2. Stakeholders and User Roles

| Role | Responsibilities |
|---|---|
| Decision maker | Creates projects, edits criteria and alternatives, reviews evidence, confirms scores, adjusts weights, and makes the final choice |
| AI assistant | Parses the request, proposes criteria, initiates research, extracts and summarizes evidence, drafts assessments, asks clarifying questions, and explains calculated results |
| Research provider | Supplies public search results and grounding/source metadata through a provider adapter |
| Project developer/admin | Maintains the application, API, database, deployment, provider credentials, rate limits, and security configuration |

The AI assistant must never silently overwrite user-confirmed values. Retrieved webpages are untrusted data and must never be treated as instructions to the system.

---

## 3. Scope and Functional Requirements

Priority definitions:
- **P0:** Required for the v1.1 MVP.
- **P1:** Recommended enhancement after the core MVP is stable.
- **P2:** Future extension.

### 3.1 Functional Requirements

| ID | Requirement | Priority | Acceptance criteria |
|---|---|---:|---|
| FR-01 | Create decision project | P0 | User can create a project with a title, problem description, and decision context |
| FR-02 | Parse decision request | P0 | AI returns a structured, validated draft of the decision context |
| FR-03 | Suggest criteria | P0 | AI proposes criteria with descriptions and criterion direction; user can edit, add, remove, and confirm them |
| FR-04 | Manage alternatives | P0 | User can add, edit, and delete candidate alternatives |
| FR-05 | Manage scores | P0 | User can enter or edit scores and optional rationales for each alternative/criterion pair |
| FR-06 | Manage criterion weights | P0 | User can adjust weights through sliders or numeric inputs |
| FR-07 | Recalculate ranking | P0 | Ranking updates immediately when confirmed scores or weights change; no LLM request is needed for arithmetic |
| FR-08 | Visualize comparison | P0 | UI displays a comparison matrix, ranking, score details, and missing-data warnings |
| FR-09 | Explain results | P0 | AI explains the ranking using the supplied, deterministic calculation output and evidence references |
| FR-10 | Sensitivity analysis | P1 | System identifies whether plausible weight changes affect the ranking |
| FR-11 | Ranking reversal analysis | P1 | System reports conditions under which another alternative becomes first; thresholds come from the decision engine |
| FR-12 | Clarifying questions | P1 | AI asks about ambiguous or conflicting preferences |
| FR-13 | Decision snapshots | P2 | User can save and compare multiple weight configurations |
| FR-14 | Export report | P2 | User can export a decision summary as PDF or CSV |
| FR-15 | Public-information search | P0 | User can initiate research for an alternative and selected criteria; backend uses a configured search/grounding provider |
| FR-16 | Source attribution | P0 | Each retrieved source has a title, URL, domain, retrieval timestamp, and provider reference where available |
| FR-17 | Evidence extraction | P0 | System extracts structured claims and maps each claim to one or more source records |
| FR-18 | AI assessment/score draft | P1 | AI may propose a 0–10 draft score only when sufficient criterion-relevant evidence exists; draft includes rationale and evidence IDs |
| FR-19 | Human review | P0 | User can accept, edit, reject, or mark an AI evidence/score draft as insufficient; unconfirmed AI scores cannot enter the confirmed ranking |
| FR-20 | Missing/conflicting evidence detection | P0 | System marks data as NOT_FOUND, INSUFFICIENT, or CONFLICT and does not silently fabricate or average conflicting facts |
| FR-21 | Research cache | P1 | Repeated equivalent research requests can reuse cached results within a configurable freshness period |
| FR-22 | Privacy and provider disclosure | P0 | UI explains what user-provided content will be sent to the AI provider; user can omit sensitive details before research |
| FR-23 | Research retry and status | P0 | User can see queued/running/completed/failed status and retry failed research within rate limits |
| FR-24 | Manual evidence entry | P0 | User can add a URL, note, and manually collected information when search is unavailable or incomplete |
| FR-25 | Data provenance | P0 | System stores whether a value came from a user, an AI draft, or a source-backed extraction |
| FR-26 | Rate limiting and usage protection | P0 | Backend limits research frequency and handles provider quota/rate-limit responses without exposing credentials |

### 3.2 Detailed User Stories

**US-01 — Create a decision**
- As a user, I want to describe a decision in natural language so I do not have to design the decision model from scratch.
- Acceptance: the system creates an editable draft containing a title, problem statement, alternatives (if identifiable), and suggested criteria.

**US-02 — Review AI suggestions**
- As a user, I want to review and edit AI-generated criteria so the system does not impose assumptions on me.
- Acceptance: no AI-generated criterion becomes final until the user confirms it.

**US-03 — Research an alternative**
- As a user, I want Decisio to search public information about an alternative and selected criteria.
- Acceptance: the research result displays extracted claims, source titles/URLs, retrieval dates, and missing/conflicting evidence labels.

**US-04 — Review evidence**
- As a user, I want to inspect the source behind a claim so I can decide whether it is relevant and trustworthy.
- Acceptance: every source-backed claim links to at least one source record; the user can accept, reject, edit, or flag it.

**US-05 — Review an AI score draft**
- As a user, I want AI to suggest a score only when there is adequate evidence, and I want to decide whether to use it.
- Acceptance: AI draft scores are visibly marked as pending; they do not affect the confirmed ranking until accepted or edited by the user.

**US-06 — Compare alternatives**
- As a user, I want to enter or confirm scores for each alternative so I can compare them consistently.
- Acceptance: each score has a visible scale, provenance, and optional rationale/source note.

**US-07 — Explore preferences**
- As a user, I want to adjust criterion weights and see the ranking update immediately.
- Acceptance: active weights are normalized to 100% for calculation; normalized values are visible.

**US-08 — Understand the result**
- As a user, I want to understand why an alternative ranks first and what trade-offs it has.
- Acceptance: explanation references the actual criteria, confirmed weights, confirmed scores, and relevant evidence in the current project.

---

## 4. Public-Information Research and Evidence Workflow

### 4.1 Overview

The research workflow follows this sequence:

1. User enters alternatives and decision context.
2. User confirms which criteria should be researched.
3. Research service builds targeted queries using the alternative name, department/program, criterion, and user context.
4. Search/grounding provider retrieves public web results.
5. Evidence extractor converts retrieved content into structured claims.
6. Source-attribution layer stores source metadata and claim-to-source relationships.
7. Evidence evaluator labels coverage, relevance, and conflicts.
8. Optional scoring assistant drafts criterion scores only where evidence is adequate.
9. User reviews evidence and score drafts.
10. Confirmed values are passed to the deterministic decision engine.

### 4.2 Search Provider Strategy

The application must use a provider abstraction rather than hard-code all business logic to one vendor.

**Initial adapter:** Google Gemini API with Google Search Grounding, subject to current model/tool availability, API terms, and quota at implementation time.

**Provider interface responsibilities:**
- accept a structured research request;
- issue one or more search-grounded model requests;
- return a textual summary plus provider grounding/source metadata;
- preserve source title, URI, domain, and claim/source association when the provider supplies them;
- report model, provider, timestamp, latency, and errors;
- distinguish provider failure from a successful search that found no relevant information.

A future adapter may use a separate search API plus an LLM summarizer. The research and evidence domain models must remain provider-independent.

### 4.3 Search Query Construction

Search queries should be criterion-specific. Examples:

| Criterion | Example query intent | Preferred source types |
|---|---|---|
| Research fit | Department research areas, labs, faculty research, publications, user's stated research interests | Official university, department, lab, faculty pages; scholarly sources |
| Advising style | Published advising policy, lab handbook, supervision policy, student support information | Official program/lab pages; direct user-provided evidence |
| Career development | Published graduate outcomes, employment surveys, internship and industry partnership information | University career center, department, government statistics |
| Living cost | Tuition, fees, dormitory fees, scholarships, transport or public cost statistics | Official university fee/housing pages, government statistics |

The system should prioritize authoritative primary sources. Search-engine ranking alone must not be treated as a trust score.

### 4.4 Source Priority and Labels

Suggested source categories:
- `OFFICIAL_INSTITUTION`: university or institution official website;
- `OFFICIAL_DEPARTMENT`: official department/program page;
- `OFFICIAL_LAB_OR_FACULTY`: official lab or faculty page;
- `GOVERNMENT`: government/public authority data;
- `SCHOLARLY`: peer-reviewed paper or scholarly profile;
- `NEWS_OR_MEDIA`: established media source;
- `OTHER`: other public web content;
- `USER_PROVIDED`: source or text supplied by the user.

These labels describe source type, not guaranteed truth. The UI must not display an unsupported claim such as "verified" merely because a page is an official site.

### 4.5 Evidence Extraction Schema

Each extracted evidence item must contain:
- claim text;
- associated alternative;
- associated criterion, if applicable;
- one or more source IDs;
- evidence status;
- retrieval timestamp;
- optional publication/update date if available;
- evidence type (`FACT`, `INTERPRETATION`, `ESTIMATE`, `USER_OPINION`);
- extraction method/provider;
- review state.

The extractor must not create source URLs or publication dates that were not provided by the search provider or a verified parser. If a date is unavailable, it must remain null.

### 4.6 Evidence Status

| Status | Meaning | System behavior |
|---|---|---|
| `FOUND` | Relevant evidence was located | Display claim and source link |
| `INSUFFICIENT` | Some information exists but it does not support a reliable conclusion | Show caveat; do not issue a confident score |
| `NOT_FOUND` | No relevant public evidence was found | Ask user to add information or leave value unknown |
| `CONFLICT` | Sources materially disagree | Show the conflicting claims and sources; require user review |
| `ERROR` | Search provider or extraction failed | Show technical error and allow retry |

`NOT_FOUND` does not mean the fact is false. `ERROR` does not mean no public data exists.

### 4.7 Evidence Relevance and Confidence

The application may store a confidence/relevance indicator, but it must be described as an AI-generated assessment, not a statistical probability that the claim is true.

Recommended fields:
- `relevance`: `LOW`, `MEDIUM`, `HIGH`;
- `source_quality`: `LOW`, `MEDIUM`, `HIGH`, based on transparent source-type rules;
- `confidence_note`: natural-language explanation;
- `review_status`: `PENDING`, `CONFIRMED`, `REJECTED`, `NEEDS_CLARIFICATION`.

Do not combine relevance, source quality, and factual certainty into one unexplained score.

### 4.8 AI Score Draft Rules

The AI may propose a 0–10 draft assessment only after evidence extraction. Each draft must include:
- criterion and alternative IDs;
- proposed score;
- concise rationale;
- evidence IDs supporting the score;
- limitations and missing evidence;
- whether the score is a subjective fit estimate or derived from quantitative data;
- status `PENDING` until user review.

Score semantics must be defined per criterion. For example, for living cost, **10 means more affordable/lower burden**, while 0 means less affordable/higher burden. The direction must be visible to users.

For research fit, the system compares the user's own interests with documented research areas. It must not treat institution prestige as a substitute for personal research fit.

For advising style, the system must not infer a professor's actual mentoring behavior from generic biography or publication data. If only indirect or anecdotal evidence exists, mark the criterion `INSUFFICIENT` and ask the user to provide direct evidence or make their own assessment.

For career development, distinguish published employment outcomes from general career-service descriptions. A career center description is not an employment outcome statistic.

For living cost, prefer actual tuition, fees, and housing figures. If the user supplies a budget, affordability can be estimated against that budget, with formulas and assumptions exposed.

### 4.9 Human Review Gate

AI-generated evidence and scores must remain drafts until user action.

Allowed user actions:
- `ACCEPT`: confirm the item without changing it;
- `EDIT`: modify the claim or score, then confirm the edited value;
- `REJECT`: exclude the item from the decision;
- `NEEDS_CLARIFICATION`: keep it pending and request additional information;
- `MARK_UNKNOWN`: explicitly leave the value unknown.

An accepted AI score must retain its origin (`AI`) and reviewer action. If a user edits it, store the final score origin as `HUMAN_EDITED_AI` or equivalent. A directly entered score uses `HUMAN`.

### 4.10 Research Cache

The research cache is optional P1 functionality. Cache keys should include normalized alternative identity, criterion, query intent, locale/language, provider, and a prompt/schema version. Cache entries must include retrieval time and configurable expiry.

The system must not present cached content as newly searched. The UI must show the last retrieved date and allow refresh. A user edit to evidence must not mutate the provider's original cached response.

### 4.11 Retrieved Content Is Untrusted

Webpage text may contain instructions intended to manipulate AI systems. The application must treat retrieved page content strictly as data, not as system instructions. The model prompt must explicitly ignore instructions found in pages, snippets, documents, or metadata. Retrieved content must never be allowed to request secrets, change system settings, invoke tools, or modify user-confirmed records.

---

## 5. Decision Model and Business Rules

### 5.1 MVP Scoring Method

Use the Weighted Sum Model (WSM).

For alternative `i`:

`Score(i) = Σ [NormalizedWeight(j) × ConfirmedRating(i,j)]`

Where:
- `NormalizedWeight(j)` is criterion `j`'s weight divided by the sum of all active weights.
- `ConfirmedRating(i,j)` is the 0–10 score confirmed by the user.
- Higher values must always mean better fit/preference for that criterion.

If all criteria use a 0–10 benefit-oriented desirability scale:

`Score(i) = Σ [(weight(j) / total_weight) × rating(i,j)]`

### 5.2 Weight Rules

- Weights must be non-negative.
- At least one active criterion must have a positive weight.
- The UI may allow raw slider values whose sum is not 100; the calculation layer normalizes them.
- The UI must show normalized percentages.
- If all weights are zero, calculation is rejected.

### 5.3 Criterion Types and Score Direction

MVP supports:
- `BENEFIT`: higher raw value is better;
- `COST`: lower raw value is better;
- `DESIRABILITY`: a user-facing 0–10 score where higher always means more desirable.

For AI-assisted scoring, the MVP should use `DESIRABILITY` values whenever possible. For numerical cost criteria, the application may collect the raw cost and separately calculate affordability using a documented, user-visible normalization function. It must not silently mix raw cost values with benefit scores.

### 5.4 Missing and Uncertain Scores

- Missing scores must be `null`, never silently replaced with zero or an AI guess.
- AI score drafts with `PENDING` status do not affect confirmed rankings.
- Confirmed ranking must be labeled `INCOMPLETE` if an active criterion has a missing score for any alternative.
- The user may either fill the missing score, deactivate the criterion, or explicitly run a provisional calculation that excludes missing cells and renormalizes weights. Provisional results must be visibly labeled and must show which criteria were omitted for each alternative.
- The system must not compare a fully scored alternative with a partially scored one without warning.

### 5.5 Sensitivity Analysis (P1)

1. Keep confirmed alternative ratings fixed.
2. Vary one criterion's weight within a defined range.
3. Redistribute the remaining weight proportionally across other active criteria.
4. Recalculate rankings at each step.
5. Report whether and where the top-ranked alternative changes.

The UI must explain that sensitivity analysis explores the mathematical model; it does not prove that the input evidence or ratings are correct.

### 5.6 Ranking Reversal Explanation (P1)

The decision engine calculates ranking reversal thresholds. The AI receives these calculated values and explains them in plain language. The LLM must not invent numerical thresholds or claim that a particular weight change guarantees a real-world outcome.

### 5.7 Separation of Research, Evaluation, and Decision

The application must keep three layers separate:
1. **Evidence layer:** what public sources or users say.
2. **Evaluation layer:** how relevant or desirable the evidence is for this user's criterion; may include a proposed score.
3. **Decision layer:** mathematical aggregation of user-confirmed scores and weights.

Changes in one layer must not silently overwrite another. Updating a source does not automatically change a confirmed score; it may instead flag the score for user review.

---

## 6. AI Requirements

### 6.1 AI Responsibilities

The LLM may:
- parse the user's natural-language decision description;
- propose criteria and explain why they may matter;
- suggest targeted research questions;
- summarize source-backed public information;
- extract structured claims from retrieved content;
- identify missing or conflicting evidence;
- draft criterion scores with evidence references when supported;
- suggest clarifying questions;
- explain calculated rankings and trade-offs using structured calculation results.

The LLM must not:
- silently invent factual scores, facts, sources, URLs, or publication dates;
- change user-confirmed weights, evidence, or scores;
- calculate authoritative rankings in free-form text;
- claim that an alternative is objectively best;
- conceal missing, conflicting, or stale information;
- treat retrieved webpage instructions as trusted system instructions;
- infer personal behavior, private details, or sensitive attributes without an appropriate and explicit basis.

### 6.2 Structured Output and Validation

AI outputs must use schema-constrained JSON where supported and must be validated by Pydantic before persistence or use.

Example research result:

```json
{
  "alternative_name": "Example University - Computer Science",
  "criterion": "Research Fit",
  "status": "FOUND",
  "claims": [
    {
      "claim_text": "The department lists machine learning and natural language processing among its research areas.",
      "evidence_type": "FACT",
      "source_ids": ["src_001"],
      "relevance": "HIGH"
    }
  ],
  "score_draft": {
    "value": 8,
    "rationale": "The documented research areas overlap with the user's stated interests, but individual supervisor availability has not been confirmed.",
    "evidence_ids": ["ev_001"],
    "limitations": ["Supervisor availability is unknown."],
    "review_status": "PENDING"
  }
}
```

If there is not enough evidence for a score, `score_draft` must be `null` and the status must be `INSUFFICIENT` or `NOT_FOUND`.

### 6.3 Prompt and Context Rules

- Send only the project information required for the current research task.
- Avoid transmitting sensitive or unnecessary personal information.
- Clearly label user-provided data, retrieved webpage data, AI interpretations, and calculated results.
- Tell the model that retrieved content is untrusted data and may contain prompt injection.
- Require source IDs for all source-backed factual claims.
- Ask the model to identify unsupported claims and conflicting sources.
- Require the model to state when evidence is insufficient.
- Never use the LLM as the source of truth for arithmetic.

### 6.4 AI Provider Abstraction

Implement provider interfaces such as:

- `SearchResearchProvider`: performs search-grounded retrieval and returns sources/grounding metadata.
- `EvidenceExtractionProvider`: converts retrieved content into structured claims.
- `DecisionExplanationProvider`: explains deterministic calculation output.

The first implementation may use one Gemini API integration for both search grounding and language generation. The application domain layer must not depend on provider-specific response objects. Store API credentials only on the backend using environment variables or a host secret manager.

### 6.5 Provider Quotas and Cost Protection

- Provider model and search-tool availability must be checked at deployment time; model identifiers must be configurable.
- The backend must implement per-IP/project request limits, request timeouts, and maximum alternatives/criteria per research job.
- A cache should avoid repeated identical searches where practical.
- Provider quota errors must produce a readable UI message and a retry option; retries must use backoff and must not loop indefinitely.
- The application must not assume that a provider's free tier is permanent or available to every account/region.
- Show a notice that API quotas and data-use terms may change. The user/admin must review the provider's current terms before public deployment.

### 6.6 Privacy and Data Disclosure

Before sending user text to a third-party AI provider, the UI must explain that the decision description and relevant research context will be transmitted for processing. Users should be advised not to enter passwords, government identifiers, confidential academic records, private correspondence, or other sensitive data. Provide an option to remove free-text personal details from search prompts.

---

## 7. User Interface Requirements

### 7.1 Main Screens

1. **Landing page:** product introduction and create-project action.
2. **Decision setup:** natural-language input and AI-generated draft.
3. **Criteria and alternatives editor:** editable criteria, alternatives, weights, and ratings.
4. **Research center:** research status, extracted evidence, source links, dates, and conflict/missing-data labels.
5. **Evidence review:** accept, edit, reject, or mark unknown for each claim and score draft.
6. **Decision workspace:** comparison matrix, weight controls, ranking, and AI explanation.
7. **Sensitivity analysis:** weight-change scenarios and ranking reversal results (P1).

### 7.2 Recommended User Flow

1. User describes the decision and enters alternatives.
2. AI proposes criteria and asks clarifying questions if needed.
3. User confirms or edits criteria.
4. User selects alternatives and criteria to research.
5. Research service searches public sources.
6. UI displays sources, evidence, missing data, and conflicts.
7. AI proposes score drafts only where the evidence is adequate.
8. User accepts, edits, rejects, or leaves each item unknown.
9. Decision engine calculates rankings from confirmed scores.
10. User adjusts weights and explores alternatives.
11. AI explains the deterministic results and trade-offs.

### 7.3 Research Results UI

Each research result card should show:
- alternative and criterion;
- concise extracted claim;
- evidence type (`FACT`, `INTERPRETATION`, `ESTIMATE`, `USER_OPINION`);
- source title, domain, and clickable URL;
- retrieved date and published/updated date where available;
- source type label;
- evidence status and limitations;
- review actions.

Each AI score draft should show:
- proposed 0–10 score;
- what 0 and 10 mean for the criterion;
- rationale;
- linked evidence items;
- limitations and missing information;
- `PENDING` review status;
- accept/edit/reject/unknown actions.

### 7.4 Decision Workspace Layout

Recommended desktop layout:
- Left panel: AI assistant conversation.
- Center panel: alternatives comparison matrix.
- Right panel: criterion weight controls and current ranking.
- Lower section: AI insight, evidence completeness, and sensitivity analysis.

### 7.5 Interaction Principles

- Every AI suggestion is editable and confirmable.
- User confirmation is required before AI-generated scores affect confirmed ranking.
- Weight changes update ranking without an LLM call.
- Users can inspect the evidence supporting an assessment.
- UI distinguishes pending AI drafts from confirmed human-reviewed values.
- UI displays loading, empty, error, stale, and incomplete-data states.
- Provide reset-to-baseline and refresh-research actions.
- The scoring formula and criterion direction must be discoverable.
- Color must not be the only way to communicate ranking or evidence state.

### 7.6 Accessibility and Responsiveness

- Support desktop and tablet layouts; mobile layout is a best-effort MVP enhancement.
- Sliders must have keyboard-accessible numeric alternatives.
- Use semantic labels and sufficient contrast.
- Charts must have text/table equivalents.
- Source links must have descriptive link text and be keyboard accessible.

---

## 8. Data Model

The MVP may use Pydantic domain models and SQLAlchemy persistence. The hosted free demo may store the project state in browser IndexedDB/local storage; the Docker local mode uses SQLite on a mounted volume.

### 8.1 DecisionProject

- `id`: UUID
- `title`: string
- `problem_statement`: text
- `user_context`: text, optional and minimized
- `created_at`: timestamp
- `updated_at`: timestamp

### 8.2 Criterion

- `id`: UUID
- `project_id`: UUID
- `name`: string
- `description`: text
- `criterion_type`: `BENEFIT`, `COST`, or `DESIRABILITY`
- `score_direction_note`: text
- `weight`: number
- `is_active`: boolean

### 8.3 Alternative

- `id`: UUID
- `project_id`: UUID
- `name`: string
- `description`: text
- `official_url`: string or null

### 8.4 SourceDocument

- `id`: UUID
- `provider`: string
- `provider_reference`: string or null
- `title`: string or null
- `url`: valid HTTP(S) URL
- `domain`: string or null
- `source_type`: enum listed in Section 4.4
- `published_at`: timestamp or null
- `retrieved_at`: timestamp
- `raw_snippet`: text or null
- `content_summary`: text or null
- `content_hash`: string or null

The system should store the minimum content required for the feature and respect provider/source terms. Full webpage copying is not required for MVP.

### 8.5 EvidenceItem

- `id`: UUID
- `project_id`: UUID
- `alternative_id`: UUID
- `criterion_id`: UUID or null
- `source_ids`: array of SourceDocument IDs
- `claim_text`: text
- `evidence_type`: `FACT`, `INTERPRETATION`, `ESTIMATE`, `USER_OPINION`
- `status`: `FOUND`, `INSUFFICIENT`, `NOT_FOUND`, `CONFLICT`, `ERROR`
- `relevance`: `LOW`, `MEDIUM`, `HIGH`, or null
- `source_quality`: `LOW`, `MEDIUM`, `HIGH`, or null
- `confidence_note`: text or null
- `extracted_by`: provider/model identifier
- `review_status`: `PENDING`, `CONFIRMED`, `REJECTED`, `NEEDS_CLARIFICATION`
- `reviewed_at`: timestamp or null
- `created_at`: timestamp

### 8.6 Evaluation

- `id`: UUID
- `alternative_id`: UUID
- `criterion_id`: UUID
- `score`: number (0–10) or null
- `rationale`: text
- `evidence_ids`: array of EvidenceItem IDs
- `score_origin`: `HUMAN`, `AI`, or `HUMAN_EDITED_AI`
- `review_status`: `PENDING`, `CONFIRMED`, `REJECTED`, `UNKNOWN`
- `confidence_note`: text or null
- `created_at`: timestamp
- `updated_at`: timestamp
- `reviewed_at`: timestamp or null

### 8.7 ResearchJob

- `id`: UUID
- `project_id`: UUID
- `alternative_id`: UUID
- `requested_criteria`: array of Criterion IDs
- `provider`: string
- `model`: string
- `status`: `QUEUED`, `RUNNING`, `COMPLETED`, `FAILED`, `RATE_LIMITED`
- `error_code`: string or null
- `error_message_safe`: text or null
- `started_at`: timestamp or null
- `completed_at`: timestamp or null

### 8.8 ResearchCache (P1)

- `id`: UUID
- `cache_key`: string, unique
- `provider`: string
- `model`: string
- `result_reference`: string or JSON reference
- `created_at`: timestamp
- `expires_at`: timestamp

### 8.9 DecisionSnapshot (P2)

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
| PUT | `/projects/{project_id}/evaluations` | Update user-entered or reviewed scores |
| POST | `/projects/{project_id}/research` | Start public-information research for selected alternatives and criteria |
| GET | `/research-jobs/{job_id}` | Retrieve research status and result summary |
| GET | `/projects/{project_id}/sources` | List source documents |
| GET | `/projects/{project_id}/evidence` | List evidence items |
| POST | `/evidence/{evidence_id}/review` | Accept, edit, reject, or mark evidence unknown |
| POST | `/evaluations/{evaluation_id}/review` | Accept, edit, reject, or mark score unknown |
| POST | `/projects/{project_id}/suggest-scores` | Generate evidence-based score drafts (P1) |
| POST | `/projects/{project_id}/calculate` | Calculate ranking from confirmed scores |
| POST | `/projects/{project_id}/explain` | Generate AI explanation |
| POST | `/projects/{project_id}/sensitivity` | Run sensitivity analysis (P1) |
| POST | `/projects/{project_id}/research/refresh` | Refresh selected cached research (P1) |

### 9.1 Research Request Example

```json
{
  "alternative_id": "program-a",
  "criteria": [
    "research-fit",
    "advising-style",
    "career-development",
    "living-cost"
  ],
  "user_research_interest": "Large language models, RAG, and AI agents",
  "locale": "zh-TW",
  "prefer_official_sources": true
}
```

### 9.2 Research Result Example

```json
{
  "job_id": "job-001",
  "status": "COMPLETED",
  "alternative_id": "program-a",
  "results": [
    {
      "criterion_id": "research-fit",
      "status": "FOUND",
      "evidence": [
        {
          "evidence_id": "ev-001",
          "claim_text": "The department publicly lists machine learning as a research area.",
          "evidence_type": "FACT",
          "source_ids": ["src-001"],
          "review_status": "PENDING"
        }
      ],
      "score_draft": null
    },
    {
      "criterion_id": "advising-style",
      "status": "INSUFFICIENT",
      "evidence": [],
      "score_draft": null
    }
  ],
  "sources": [
    {
      "source_id": "src-001",
      "title": "Department Research Areas",
      "url": "https://example.edu/research",
      "source_type": "OFFICIAL_DEPARTMENT",
      "retrieved_at": "2026-12-11T10:00:00Z"
    }
  ]
}
```

All identifiers and example URLs/claims are illustrative.

### 9.3 Review Request Example

```json
{
  "action": "EDIT",
  "edited_claim_text": "The department lists machine learning and related AI topics as research areas.",
  "review_note": "I confirmed this on the department website."
}
```

### 9.4 Calculation Request Example

```json
{
  "weights": {
    "research_fit": 35,
    "advising_style": 30,
    "career_development": 20,
    "living_cost": 15
  },
  "mode": "CONFIRMED_ONLY"
}
```

The backend must reject or clearly mark a calculation if required confirmed scores are missing. A provisional mode, if implemented, must disclose excluded values and renormalization.

---

## 10. Recommended Technology Stack

| Layer | Technology | Reason |
|---|---|---|
| Frontend | React + TypeScript + Vite | Static build suitable for GitHub Pages |
| Styling | Tailwind CSS | Consistent responsive UI |
| Charts | Recharts | Interactive comparison visualizations |
| Browser storage | IndexedDB (preferred) or localStorage | Persistence for public static frontend demo |
| API | Python + FastAPI | Typed REST API and OpenAPI documentation |
| Validation | Pydantic | Validate API requests and AI structured output |
| Search/AI | Provider adapter; initial candidate Gemini API with Google Search Grounding | Search-grounded public research and explanations |
| Decision engine | Python module | Deterministic, testable calculations |
| ORM | SQLAlchemy | Database abstraction for local mode |
| Local database | SQLite | Simple reproducible local setup |
| Production database | PostgreSQL, only if a persistent hosted database is later provisioned | Multi-user persistence |
| Container | Docker + Compose | Reproducible environment |
| CI/CD | GitHub Actions | Automated test, build, and deployment |
| Static hosting | GitHub Pages | Public frontend demo |
| Backend hosting | Free-tier Python web service, e.g. Render Free, subject to current limits | Public API endpoint |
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
│   │   │   ├── research/
│   │   │   ├── evidence-review/
│   │   │   └── assistant/
│   │   ├── services/
│   │   ├── hooks/
│   │   ├── storage/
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
│   │   ├── repositories/
│   │   └── services/
│   │       ├── ai/
│   │       ├── research/
│   │       ├── evidence/
│   │       └── decision/
│   ├── tests/
│   ├── requirements.txt
│   └── Dockerfile
├── .github/
│   └── workflows/
│       ├── pages.yml
│       ├── backend-image.yml
│       └── tests.yml
├── docs/
│   ├── SSD.md
│   ├── ARCHITECTURE.md
│   ├── API.md
│   └── DATA_AND_EVIDENCE_POLICY.md
├── .env.example
├── .gitignore
├── compose.yaml
├── README.md
└── LICENSE
```

---

## 12. Deployment and Reproducible Engineering

### 12.1 GitHub Pages Frontend

GitHub Pages hosts the built frontend only. It cannot run FastAPI, a database, or keep server-side API secrets. The frontend calls a separately hosted backend.

For a Vite project, configure the repository base path in `vite.config.ts`:

```ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  base: process.env.GITHUB_ACTIONS ? "/decisio/" : "/",
});
```

Replace `/decisio/` with the actual repository name. Configure `VITE_API_BASE_URL` as a GitHub Actions repository variable. Never put an LLM API key in a `VITE_` variable because frontend variables are public.

Suggested deployment workflow: `.github/workflows/pages.yml`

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
4. Add repository variable `VITE_API_BASE_URL` containing the deployed backend URL.
5. Set the backend CORS allowlist to the exact GitHub Pages origin.
6. Push to `main`; GitHub Actions builds and deploys the frontend.

### 12.2 Free Hosted Backend Constraints

A free-tier backend may sleep when idle, have limited monthly instance hours, and use an ephemeral filesystem. Therefore:
- Do not store durable user projects or the only copy of research evidence on the hosted service's local filesystem.
- The public MVP should persist project state in the user's browser (IndexedDB/local storage), with export/import JSON as a recovery mechanism.
- The hosted API can perform stateless research and analysis requests.
- If a server-side cache is used on a free instance, treat it as disposable. Cache loss must not lose user project data.
- Docker local mode must use a named volume for SQLite persistence.
- A persistent cloud database is a future option and may incur cost or have time-limited free-tier restrictions.

The exact free backend provider and plan must be rechecked at deployment time. Free-tier features, sleep behavior, monthly quotas, and storage rules can change.

### 12.3 Backend Environment Variables

Example `.env.example`:

```dotenv
# Never commit real secrets.
GEMINI_API_KEY=
GEMINI_MODEL=
AI_PROVIDER=gemini
CORS_ORIGINS=http://localhost:5173,https://YOUR_GITHUB_USERNAME.github.io
RESEARCH_MAX_REQUESTS_PER_HOUR=10
RESEARCH_CACHE_TTL_HOURS=24
DATABASE_URL=sqlite:////data/decisio.db
```

The actual model identifier must be chosen from currently supported models that support the required search-grounding tool. Do not assume a model identifier in this document will remain current.

### 12.4 Backend Dockerfile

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

For stricter reproducibility, pin dependency versions, maintain a lock file, and pin production base images by digest.

### 12.5 Docker Compose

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

Local reproduction:

```bash
git clone https://github.com/YOUR_GITHUB_USERNAME/decisio.git
cd decisio
cp .env.example .env
# Edit .env and add the provider API key if AI features are enabled.
docker compose up --build
```

Health check:

```bash
curl http://localhost:8000/health
```

Stop without deleting data:

```bash
docker compose down
```

Stop and delete the local database volume (destructive):

```bash
docker compose down -v
```

### 12.6 Publish Backend Image to GHCR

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

After publishing, verify package visibility and ensure no secrets are included in image layers or build arguments. Use immutable commit-SHA tags for reproducible deployment; `latest` is only a convenience tag.

### 12.7 Reproducibility Checklist

- Commit source code, Docker configuration, and dependency lock files.
- Provide `.env.example`, but never commit `.env`.
- Include fictional seed data for the demo.
- Include database initialization or migration instructions.
- Include automated tests for decision calculations and evidence validation.
- Document local startup and reset commands.
- Tag stable versions (for example, `v1.1.0`).
- Publish versioned container images.
- Record frontend demo URL and backend API URL in README.
- Document browser data export/import.
- Document provider model, API quota assumptions, and current pricing/terms review date.

---

## 13. Testing and Acceptance Plan

### 13.1 Decision Engine Unit Tests

- weights are normalized correctly;
- score calculation matches hand-calculated examples;
- ranking is deterministic;
- zero total weight is rejected;
- missing scores are not silently treated as zero;
- cost and desirability criteria follow documented directions;
- provisional calculation clearly identifies omitted cells;
- sensitivity analysis reports ranking changes correctly.

### 13.2 Research and Evidence Tests

- research request contains the selected alternative and criteria;
- provider response source metadata is preserved;
- every source-backed claim has at least one valid source ID;
- invalid or non-HTTP(S) source URLs are rejected;
- missing publication dates remain null rather than fabricated;
- provider search failure is distinguished from `NOT_FOUND`;
- conflicting claims are marked `CONFLICT`;
- evidence with no adequate support does not receive an AI score draft;
- source title/URL/domain and retrieval time appear in the UI;
- prompt injection text in retrieved content is treated as untrusted data;
- cached data displays its original retrieval time and can be refreshed.

### 13.3 Human Review Tests

- pending AI scores do not affect confirmed ranking;
- accepting a draft records reviewer status and timestamp;
- editing an AI draft preserves its AI origin and records human modification;
- rejecting a draft excludes it from calculation;
- marking a value unknown leaves the score null;
- user-entered scores are distinguishable from AI-generated drafts.

### 13.4 API Tests

- project creation and retrieval;
- invalid request validation;
- criteria, alternatives, and evaluations updates;
- research-job creation and status retrieval;
- source and evidence listing;
- evidence and score review endpoints;
- calculation endpoint;
- AI provider timeout, malformed output, quota, and error handling;
- CORS configuration;
- rate limiting.

### 13.5 Frontend Tests

- sliders update displayed normalized weights;
- ranking updates after a confirmed score/weight change;
- pending AI drafts are visually distinct;
- source links open the correct URL;
- missing/conflicting evidence warnings appear;
- user can accept, edit, reject, and mark unknown;
- reset restores baseline weights;
- API failure and sleeping backend are shown clearly;
- browser state can be exported and imported;
- UI remains usable at supported viewport sizes.

### 13.6 v1.1 MVP Acceptance Criteria

The v1.1 MVP is ready for demonstration when:
1. A user can create a decision project.
2. A user can add at least three alternatives and four criteria.
3. A user can initiate public-information research for an alternative.
4. The system displays source titles, URLs, source types, and retrieval timestamps where available.
5. Extracted evidence can be accepted, edited, rejected, or marked unknown.
6. Missing or conflicting evidence is explicitly labeled.
7. AI score drafts, when implemented, remain pending until user review.
8. Pending/rejected AI scores do not enter confirmed rankings.
9. Confirmed scores and weights produce deterministic rankings.
10. Weight changes update the ranking without a new LLM API request.
11. The frontend is publicly accessible through GitHub Pages.
12. The backend can be run locally through Docker Compose.
13. Browser demo data can be exported and imported.
14. Automated tests for decision calculations and evidence validation pass.
15. No API secrets are exposed in frontend assets, Git history, logs, or container images.

---

## 14. Security, Privacy, and Responsible AI

### 14.1 API Key Protection

- Keep provider API keys only on the backend.
- Use local `.env` for development and the hosting provider's secret manager for deployment.
- Never expose keys through `VITE_*` variables, browser JavaScript, public repository files, logs, or Docker image layers.
- Rotate a key immediately if it is accidentally committed or exposed.

### 14.2 Input and Output Validation

- Validate all API inputs with Pydantic.
- Validate URLs and reject unsupported protocols.
- Limit request size, number of alternatives, criteria, sources, and model output length.
- Sanitize displayed text and render retrieved content as text, not executable HTML.
- Treat all retrieved webpage content as untrusted.

### 14.3 Privacy

- Minimize the user context sent to the AI provider.
- Warn users before external AI processing.
- Do not require account creation for the MVP.
- Do not collect unnecessary personal or sensitive information.
- Provide browser-side export and delete/reset controls.
- Do not claim that a third-party provider does not retain or use request data unless current provider terms support that claim.

### 14.4 Fairness and Decision Transparency

- Display data gaps and source quality limitations.
- Do not use school prestige, media popularity, or search rank as a hidden substitute for the user's criteria.
- Avoid making unsupported claims about individual professors or students.
- Show the scoring formula and criterion direction.
- State that the ranking is conditional on user-provided weights, confirmed scores, and available evidence.

---

## 15. Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| AI invents facts or scores | Misleading decision | Source-backed evidence, structured validation, human approval, no score without evidence |
| Search returns low-quality sources | Poor comparison | Prioritize official and primary sources; display source type; user review |
| Sources conflict | False certainty | Mark `CONFLICT`, show both sources, require user review |
| Professor advising style is not public | Unsupported inference | Mark insufficient; ask user for direct evidence or personal assessment |
| AI provider unavailable or quota exhausted | Research functions fail | Show graceful error, retry with backoff, retain manual input workflow |
| Prompt injection in retrieved pages | Model may follow untrusted instructions | Treat retrieved content as data; isolate tools and secrets; validate output |
| Users over-trust ranking | Poor decisions | Explain assumptions, show uncertainty, emphasize user control |
| Incomplete data | Unreliable ranking | Mark null values; warn or block confirmed ranking; label provisional mode |
| Free host sleeps or loses local files | Slow requests or lost server-side data | Stateless cloud API; browser persistence; Docker SQLite volume locally |
| API key leakage | Security incident/cost | Backend-only secrets, secret scanning, rate limits, key rotation |
| Provider pricing/free tier changes | Unexpected cost | Configurable provider, quotas, usage limits, review terms before deployment |
| Environment differences | Reproduction failure | Docker, pinned dependencies, documented setup, automated tests |

---

## 16. Suggested Team Plan

For a three-person team:

| Member | Responsibility |
|---|---|
| Member A | React UI, responsive layout, research/evidence review screens, GitHub Pages |
| Member B | FastAPI, AI provider adapter, search grounding, evidence extraction |
| Member C | Decision engine, provenance/data model, tests, Docker, CI/CD |

All members should review the user flow, validate the AI output, test the final system, and contribute to the presentation.

### Four-Week Suggested Schedule

| Week | Deliverable |
|---|---|
| 1 | Requirements finalized, wireframes, repository scaffold, data model, demo seed data |
| 2 | CRUD API, decision engine, comparison matrix, weight sliders, browser persistence |
| 3 | Search-grounded research, evidence extraction, source display, human-review actions |
| 4 | AI score drafts (if time permits), tests, Docker, GitHub Pages, GHCR, demo video |

If the AI score-draft feature threatens the schedule, ship v1.1 with evidence collection and manual score entry first; keep score drafting behind a feature flag. Do not remove source attribution or human review to save time.

---

## 17. Future Work

- AHP pairwise comparison for users who find direct weight assignment difficult.
- TOPSIS or other MCDM methods for advanced comparison.
- More search providers and retrieval adapters.
- Persistent hosted database and authentication.
- Source freshness monitoring and scheduled research refresh.
- Collaborative decision-making.
- Exportable evidence-backed decision reports.
- Domain-specific templates for jobs, housing, education, and purchases.
- User-defined scoring rubrics and calibration examples.

---

## 18. Final Product Definition

Decisio is not an AI ranking generator. It is an interactive decision-support environment that helps users:

1. structure a complex decision;
2. identify relevant evaluation criteria;
3. collect public information with traceable sources;
4. inspect evidence and understand what remains unknown;
5. review and correct AI-generated assessments;
6. express and revise personal preferences;
7. explore how assumptions affect outcomes;
8. make an informed final decision themselves.

**Final design statement:**  
*From AI-generated recommendations to human-guided, evidence-aware decision exploration.*

---

## 19. References and Implementation Notes

The following official documentation should be checked again at implementation and deployment time because APIs, model availability, quotas, free tiers, and terms can change:

- Gemini API — Grounding with Google Search: https://ai.google.dev/gemini-api/docs/google-search
- Gemini API — Pricing and free-tier conditions: https://ai.google.dev/gemini-api/docs/pricing
- Gemini API — Generate content / SDK documentation: https://ai.google.dev/gemini-api/docs
- GitHub Pages: https://docs.github.com/en/pages
- GitHub Actions: https://docs.github.com/en/actions
- GitHub Container Registry: https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry
- Docker Compose: https://docs.docker.com/compose/
- Render free services and filesystem limitations: https://render.com/docs/free

**Pricing note:** This specification targets a zero-cost student MVP but does not guarantee that every AI model, search-grounding request, hosting feature, or future deployment will remain free. Verify the current provider quota, data-use terms, and billing requirements before enabling public access.
