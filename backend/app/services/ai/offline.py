"""Rule-based offline assistant.

Used when no LLM key is configured, and as a fallback when the LLM times out,
hits a free-tier quota or returns malformed output (NFR-02, SSD 14). It only
restates deterministic engine output; it never invents data.
"""

from __future__ import annotations

import re

from app.schemas.ai import (
    ChatMessage,
    ChatResult,
    DraftCriterion,
    ExplainResult,
    ParseResult,
    SuggestCriteriaResult,
    WeightSuggestion,
)
from app.schemas.decision import CalculationResult, DecisionInput, SensitivityResult
from app.services.decision import compare_top_two

C = DraftCriterion

TEMPLATES: list[tuple[re.Pattern, str, list[DraftCriterion]]] = [
    (
        re.compile(r"研究所|碩士|博士|學程|選校|graduate|master|phd|program|university", re.I),
        "研究所選校",
        [
            C(name="研究契合度", description="研究方向與自己興趣的契合程度", suggested_weight=30),
            C(name="指導風格", description="指導教授的指導方式與實驗室文化", suggested_weight=25),
            C(name="職涯發展", description="畢業後就業或升學的機會", suggested_weight=25),
            C(name="生活成本", description="學費與生活開銷（請以 0–10 的可負擔程度評分）", type="DESIRABILITY", score_direction_note="10 = 負擔最低／最理想；0 = 負擔最高", suggested_weight=20),
        ],
    ),
    (
        re.compile(r"工作|職缺|offer|公司|求職|job|career", re.I),
        "工作機會選擇",
        [
            C(name="薪資福利", description="薪資、獎金與福利", suggested_weight=30),
            C(name="成長空間", description="學習機會與升遷路徑", suggested_weight=25),
            C(name="工作生活平衡", description="工時、彈性與壓力", suggested_weight=25),
            C(name="通勤距離", description="通勤時間與成本（請以 0–10 的可接受程度評分）", type="DESIRABILITY", score_direction_note="10 = 負擔最低／最理想；0 = 負擔最高", suggested_weight=20),
        ],
    ),
    (
        re.compile(r"租屋|房子|公寓|宿舍|apartment|rent|housing", re.I),
        "租屋選擇",
        [
            C(name="租金", description="每月租金與押金（請以 0–10 的可負擔程度評分）", type="DESIRABILITY", score_direction_note="10 = 負擔最低／最理想；0 = 負擔最高", suggested_weight=30),
            C(name="交通便利", description="到學校或公司的距離與交通", suggested_weight=25),
            C(name="居住品質", description="空間、採光、隔音與設備", suggested_weight=25),
            C(name="生活機能", description="周邊餐飲、超市與安全", suggested_weight=20),
        ],
    ),
]

DEFAULT_CRITERIA = [
    C(name="品質", description="效果、品質或滿意度", suggested_weight=30),
    C(name="成本", description="金錢或時間成本（請以 0–10 的可負擔程度評分）", type="DESIRABILITY", score_direction_note="10 = 負擔最低／最理想；0 = 負擔最高", suggested_weight=30),
    C(name="便利性", description="取得與使用的方便程度", suggested_weight=20),
    C(name="風險", description="不確定性或可能的負面後果", type="DESIRABILITY", score_direction_note="10 = 風險最低；0 = 風險最高", suggested_weight=20),
]

EXTRA_CRITERIA = [
    C(name="長期影響", description="五年後回頭看，這個選擇的影響", suggested_weight=15),
    C(name="個人價值觀", description="與自己重視的價值是否一致", suggested_weight=15),
    C(name="身邊支持系統", description="家人、朋友或社群的支持", suggested_weight=10),
    C(name="可逆性", description="之後若後悔，改變決定的難易度", suggested_weight=10),
]


def _alternatives_from_text(text: str) -> list[str]:
    """Pick up options the user explicitly listed, e.g. 'A、B 和 C' or 'A vs B'."""
    match = re.search(r"[:：]\s*([^。\n]+)", text)
    segment = match.group(1) if match else ""
    parts = re.split(r"、|,|，|/| vs\.? | or |或|和|跟|與", segment)
    names = [p.strip(" 。.!?！？") for p in parts]
    names = [n for n in names if 1 <= len(n) <= 40]
    return names[:8] if len(names) >= 2 else []


def parse(description: str) -> ParseResult:
    title, criteria = "我的決策", DEFAULT_CRITERIA
    for pattern, t, crits in TEMPLATES:
        if pattern.search(description):
            title, criteria = t, crits
            break
    alternatives = [{"name": n, "description": ""} for n in _alternatives_from_text(description)]
    questions = ["這些準則中，哪一項對你來說是絕對不能妥協的？"]
    if not alternatives:
        questions.insert(0, "你目前正在考慮哪些選項？請列出名稱。")
    return ParseResult(
        title=title,
        problem_statement=description.strip()[:300],
        criteria=[c.model_copy() for c in criteria],
        alternatives=alternatives,
        clarifying_questions=questions,
    )


def suggest_criteria(project: DecisionInput) -> SuggestCriteriaResult:
    existing = {c.name for c in project.criteria}
    return SuggestCriteriaResult(criteria=[c for c in EXTRA_CRITERIA if c.name not in existing][:3])


def _f(x: float | None) -> str:
    return "—" if x is None else f"{x:.2f}"


def explain(project: DecisionInput, calc: CalculationResult | None, sens: SensitivityResult | None) -> ExplainResult:
    if calc is None or not calc.ranking or calc.ranking[0].score is None:
        return ExplainResult(
            summary="目前還無法產生確認排名：請確認至少有一個正權重的準則，且方案的評分都已確認（或改用暫定計算）。",
            uncertainty_notes=["尚未有足夠資料。"],
        )
    alt_names = {a.id: a.name for a in project.alternatives}
    first = calc.ranking[0]
    scored = [r for r in calc.ranking if r.score is not None]
    rows = compare_top_two(calc)
    summary = f"在目前的權重下，「{first.name}」暫列第一（{_f(first.score)} 分）。"
    if len(scored) > 1:
        second = scored[1]
        summary += f"第二名「{second.name}」為 {_f(second.score)} 分，差距 {first.score - second.score:.2f} 分。"
    summary += "這個結果取決於你設定的權重與評分，最終決定仍由你做出。"

    reasons = [
        f"「{r['criterion_name']}」（權重 {r['weight_normalized'] * 100:.1f}%）：{r['leader_score']:g} 對 {r['runner_up_score']:g}，"
        f"加權後領先 {r['weighted_difference']:.2f} 分。"
        for r in rows
        if r["weighted_difference"] > 0
    ][:3]
    trade_offs = [
        f"「{r['criterion_name']}」：第一名得 {r['leader_score']:g}，低於第二名的 {r['runner_up_score']:g}。"
        for r in reversed(rows)
        if r["weighted_difference"] < 0
    ][:3]
    uncertainty = list(calc.warnings)
    reversal_notes = []
    if sens is not None:
        reversals = [c.nearest_reversal for c in sens.criteria if c.nearest_reversal is not None]
        reversals.sort(key=lambda r: abs(r.threshold_weight - r.current_weight))  # closest first
        for rev in reversals:
            verb = "提高" if rev.direction == "increase" else "降低"
            new = alt_names.get(rev.new_leader_id or "", "並列")
            reversal_notes.append(
                f"若「{rev.criterion_name}」權重從 {rev.current_weight * 100:.1f}% {verb}到約 {rev.threshold_weight * 100:.1f}%，第一名會變成「{new}」。"
            )
        if not reversal_notes:
            reversal_notes.append("單獨調整任一準則的權重，第一名都不會改變，目前結果相對穩定。")
    return ExplainResult(
        summary=summary,
        leader_reasons=reasons,
        trade_offs=trade_offs,
        uncertainty_notes=uncertainty,
        reversal_notes=reversal_notes[:5],
        reflection_questions=["如果只能保留一個準則，你會選哪一個？目前的權重是否反映這件事？"],
    )


MORE = re.compile(r"更重要|最重要|很重要|重視|在意|優先|more important|matters? more|care (a lot )?about", re.I)
LESS = re.compile(r"不重要|沒那麼重要|不在意|less important|doesn'?t matter|don'?t care", re.I)


def chat(project: DecisionInput, calc: CalculationResult | None, messages: list[ChatMessage]) -> ChatResult:
    last = next((m.content for m in reversed(messages) if m.role == "user"), "")
    total = sum(c.weight for c in project.criteria if c.is_active) or 1
    suggestions: list[WeightSuggestion] = []
    for c in project.criteria:
        if not c.is_active or c.name not in last:
            continue
        current = c.weight / total * 100
        if LESS.search(last):
            suggestions.append(WeightSuggestion(criterion_id=c.id, suggested_weight=round(current * 0.5), reason=f"你提到「{c.name}」沒那麼重要。"))
        elif MORE.search(last):
            suggestions.append(
                WeightSuggestion(criterion_id=c.id, suggested_weight=min(100, round(current * 1.5)), reason=f"你提到重視「{c.name}」。")
            )
    if suggestions:
        reply = "我根據你的描述提出權重調整建議，你可以選擇套用或忽略；套用後排名會立即重新計算。"
    elif calc is not None and calc.ranking and calc.ranking[0].score is not None:
        reply = f"目前「{calc.ranking[0].name}」暫列第一。你可以告訴我哪個準則對你更重要或較不重要，我會提出權重調整建議。"
    else:
        reply = "請先補上方案、權重與評分，我才能協助你比較。"
    return ChatResult(
        reply=reply + "（目前為離線規則式助理）",
        clarifying_questions=["有沒有哪個準則是你一定不能妥協的？"],
        weight_suggestions=suggestions,
    )
