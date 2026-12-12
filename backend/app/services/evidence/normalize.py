"""Turn validated LLM extraction output into trusted evidence records.

Everything the model says is checked against what the search provider
actually returned (SSD v1.1 4.5, 4.6, 4.8, 13.2):

- a claim survives only if it cites at least one real source;
- source URLs must be HTTP(S); publication dates are never invented;
- FOUND/CONFLICT results with no surviving claims are downgraded;
- a score draft survives only for a FOUND result whose cited evidence exists;
- criteria the model skipped are reported as NOT_FOUND, never guessed.
"""

from __future__ import annotations

import secrets

from app.schemas.research import (
    CriterionResearchResult,
    EvidenceItem,
    ExtractionOutput,
    ResearchRequest,
    ScoreDraft,
    SearchResult,
    SourceDocument,
)
from app.services.evidence import sources as src


def new_id(prefix: str) -> str:
    return f"{prefix}_{secrets.token_hex(4)}"


def build_sources(search: SearchResult, request: ResearchRequest, retrieved_at: str) -> tuple[list[SourceDocument], dict[str, str]]:
    """Return source documents and a map from prompt refs (S1, S2, ...) to ids."""
    official = src.domain_of(str(request.alternative.official_url)) if request.alternative.official_url else None
    docs: list[SourceDocument] = []
    ref_map: dict[str, str] = {}
    segments_by_source: dict[int, list[str]] = {}
    for seg in search.segments:
        for i in seg.source_indices:
            segments_by_source.setdefault(i, []).append(seg.text)
    for i, raw in enumerate(search.sources):
        if not src.is_http_url(raw.url):
            continue  # reject non-HTTP(S) URLs
        domain = src.domain_of(raw.url, raw.title)
        doc = SourceDocument(
            id=new_id("src"),
            provider=search.provider,
            provider_reference=raw.provider_reference,
            title=raw.title,
            url=raw.url.strip(),
            domain=domain,
            source_type=src.classify(domain, official),
            published_at=src.parse_published(raw.published_at),
            retrieved_at=retrieved_at,
            raw_snippet=None,
            content_summary=" ".join(segments_by_source.get(i, []))[:500] or None,
        )
        docs.append(doc)
        ref_map[f"S{i + 1}"] = doc.id
    return docs, ref_map


def normalize(
    output: ExtractionOutput,
    request: ResearchRequest,
    docs: list[SourceDocument],
    ref_map: dict[str, str],
    extracted_by: str,
    created_at: str,
) -> list[CriterionResearchResult]:
    quality_by_id = {d.id: src.quality(d.source_type) for d in docs}
    official = src.domain_of(str(request.alternative.official_url)) if request.alternative.official_url else None
    other_school = {d.id for d in docs if src.is_other_institution(d.domain, official)}
    by_criterion = {r.criterion_id: r for r in output.results}
    results: list[CriterionResearchResult] = []

    for criterion in request.criteria:
        raw = by_criterion.get(criterion.id)
        if raw is None:
            results.append(
                CriterionResearchResult(
                    criterion_id=criterion.id,
                    status="NOT_FOUND",
                    summary="搜尋結果中沒有與此準則相關的資訊。",
                    limitations=["「找不到」不代表該事實不存在，請自行補充資料。"],
                    evidence=[],
                    score_draft=None,
                )
            )
            continue

        status = raw.status
        limitations = list(raw.limitations)
        evidence: list[EvidenceItem] = []
        claim_ids: dict[str, str] = {}
        dropped = 0
        other_dropped = 0
        for claim in raw.claims:
            source_ids = list(dict.fromkeys(ref_map[r] for r in claim.source_refs if r in ref_map))
            if not source_ids:
                dropped += 1  # unsupported claim: no real source behind it
                continue
            if all(s in other_school for s in source_ids):
                other_dropped += 1  # only another school's website backs it
                continue
            item = EvidenceItem(
                id=new_id("ev"),
                alternative_id=request.alternative.id,
                criterion_id=criterion.id,
                source_ids=source_ids,
                claim_text=claim.claim_text,
                evidence_type=claim.evidence_type,
                status="CONFLICT" if (claim.conflicts_with or status == "CONFLICT") else "FOUND",
                relevance=claim.relevance,
                source_quality=src.best_quality([quality_by_id.get(s) for s in source_ids]),
                confidence_note=claim.confidence_note,
                extracted_by=extracted_by,
                created_at=created_at,
            )
            evidence.append(item)
            claim_ids[claim.ref] = item.id
        if dropped:
            limitations.append(f"已移除 {dropped} 項無法對應到實際來源的陳述。")
        if other_dropped:
            limitations.append(f"已移除 {other_dropped} 項只引用其他學校網站的陳述，那些資訊可能不適用於此方案。")

        if status in ("FOUND", "CONFLICT") and not evidence:
            status = "INSUFFICIENT"
            limitations.append("模型回報有資料，但沒有任何陳述能對應到搜尋來源。")
        elif status == "CONFLICT" and len(evidence) < 2:
            status = "INSUFFICIENT"
        elif status == "NOT_FOUND" and evidence:
            status = "INSUFFICIENT"  # inconsistent output: keep the claims, stay cautious

        draft = None
        if request.include_score_drafts and status == "FOUND" and raw.score_draft is not None:
            evidence_ids = [claim_ids[r] for r in raw.score_draft.evidence_refs if r in claim_ids]
            if evidence_ids:
                draft = ScoreDraft(
                    id=new_id("draft"),
                    alternative_id=request.alternative.id,
                    criterion_id=criterion.id,
                    value=round(raw.score_draft.value, 1),
                    rationale=raw.score_draft.rationale,
                    evidence_ids=evidence_ids,
                    limitations=list(raw.score_draft.limitations),
                    basis=raw.score_draft.basis,
                    created_at=created_at,
                )

        results.append(
            CriterionResearchResult(
                criterion_id=criterion.id,
                status=status,
                summary=raw.summary,
                limitations=limitations,
                evidence=evidence,
                score_draft=draft,
            )
        )
    return results


def error_results(request: ResearchRequest, message: str) -> list[CriterionResearchResult]:
    """ERROR is distinct from NOT_FOUND: the search failed, nothing was concluded."""
    return [
        CriterionResearchResult(
            criterion_id=c.id, status="ERROR", summary=message, limitations=[], evidence=[], score_draft=None
        )
        for c in request.criteria
    ]
