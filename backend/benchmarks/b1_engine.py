"""B1 — Decision engine correctness and front/back-end parity.

Question: are the numbers people base their decision on exactly right?

1. Scoring: 300 seeded random decisions (2-8 criteria, 2-6 alternatives,
   zero weights, missing / pending / rejected scores, duplicate names and
   exact ties), both calculation modes. The engine is compared with an
   independent reference written with exact rational arithmetic (Fraction).
2. Reversal thresholds: with one criterion's weight w and the others scaled
   proportionally, a complete alternative's score is a straight line in w.
   The exact leader changes are therefore line intersections. The engine's
   reported nearest reversal (grid + bisection) is compared with them.
3. Parity: the cases and the Python results are written to
   shared/benchmarks/engine_cases.json; frontend
   src/features/decision/parity.benchmark.test.ts checks the TS engine.
"""

from __future__ import annotations

import json
import random
import statistics
import time
from fractions import Fraction

from app.schemas.decision import DecisionInput
from app.services.decision.engine import calculate, sensitivity
from benchmarks.common import REPO_DIR, BenchResult, rate

SEED = 20261212
N_CASES = 300
N_PARITY = 80
NAMES = ["甲校", "乙校", "丙校", "丁校", "Alpha", "Beta"]  # small pool: name collisions exercise the id tie-break


def make_case(rng: random.Random, i: int) -> dict:
    n_crit, n_alt = rng.randint(2, 8), rng.randint(2, 6)
    criteria = []
    for c in range(n_crit):
        w = 0 if rng.random() < 0.12 else rng.randint(1, 100)
        criteria.append(
            {"id": f"c{c}", "name": f"準則{c}", "description": "", "criterion_type": "BENEFIT",
             "score_direction_note": "", "weight": w, "is_active": rng.random() > 0.08}
        )
    if not any(c["is_active"] and c["weight"] > 0 for c in criteria):
        criteria[0].update(is_active=True, weight=rng.randint(1, 100))
    alternatives = [{"id": f"a{a}", "name": rng.choice(NAMES), "description": "", "official_url": None} for a in range(n_alt)]
    rows: dict[str, list[float | None]] = {}
    for a in alternatives:
        if rows and rng.random() < 0.15:  # exact duplicate of another row -> exact tie
            rows[a["id"]] = list(rng.choice(list(rows.values())))
        else:
            rows[a["id"]] = [rng.randint(0, 20) / 2 for _ in criteria]
    evaluations = []
    for a in alternatives:
        for c, score in zip(criteria, rows[a["id"]]):
            r = rng.random()
            if r < 0.06:
                continue  # missing
            status, origin = "CONFIRMED", "HUMAN"
            if r < 0.10:
                status, origin = "PENDING", "AI"
            elif r < 0.12:
                status, origin = "REJECTED", "AI"
            elif r < 0.14:
                status, origin, score = "UNKNOWN", "HUMAN", None
            elif r < 0.20:
                origin = "AI"
            evaluations.append(
                {"alternative_id": a["id"], "criterion_id": c["id"], "score": score, "rationale": "", "source_url": None,
                 "evidence_ids": [], "score_origin": origin, "review_status": status, "confidence_note": None}
            )
    return {"title": f"case {i}", "problem_statement": "", "criteria": criteria, "alternatives": alternatives, "evaluations": evaluations}


# ---------- exact reference ----------


def ref_calculate(case: dict, mode: str, weights: dict[str, Fraction] | None = None) -> dict:
    active = [c for c in case["criteria"] if c["is_active"]]
    raw = weights or {c["id"]: Fraction(c["weight"]) for c in active}
    total = sum(raw.values())
    norm = {cid: w / total for cid, w in raw.items()}
    usable = {
        (e["alternative_id"], e["criterion_id"]): Fraction(e["score"]).limit_denominator(1000)
        for e in case["evaluations"]
        if e["review_status"] == "CONFIRMED" and e["score"] is not None
    }
    rows = []
    for a in case["alternatives"]:
        have = [(norm[c], usable[(a["id"], c)]) for c in norm if (a["id"], c) in usable]
        covered = sum(w for w, _ in have)
        complete = len(have) == len(norm)
        score = None
        if covered > 0 and (complete or mode == "PROVISIONAL"):
            score = sum(w * s for w, s in have) / covered
        rows.append({"id": a["id"], "name": a["name"], "score": score, "complete": complete})
    ranked = sorted([r for r in rows if r["score"] is not None], key=lambda r: (-r["score"], r["name"], r["id"]))
    ranks: dict[str, int] = {}
    for i, r in enumerate(ranked):
        ranks[r["id"]] = ranks[ranked[i - 1]["id"]] if i and r["score"] == ranked[i - 1]["score"] else i + 1
    order = [r["id"] for r in ranked] + [r["id"] for r in rows if r["score"] is None]
    status = "COMPLETE" if all(r["complete"] for r in rows) else ("INCOMPLETE" if mode == "CONFIRMED_ONLY" else "PROVISIONAL")
    return {"scores": {r["id"]: r["score"] for r in rows}, "ranks": ranks, "order": order, "status": status, "norm": norm}


def exact_reversals(case: dict, cid: str) -> tuple[Fraction, list[tuple[Fraction, str | None, str | None]]]:
    """Exact leader changes for criterion cid in CONFIRMED_ONLY mode.

    Returns (current normalized weight, [(threshold, leader_before, leader_after)])."""
    base = ref_calculate(case, "CONFIRMED_ONLY")
    norm = base["norm"]
    others = {k: v for k, v in norm.items() if k != cid}
    rest = sum(others.values())
    usable = {
        (e["alternative_id"], e["criterion_id"]): Fraction(e["score"]).limit_denominator(1000)
        for e in case["evaluations"] if e["review_status"] == "CONFIRMED" and e["score"] is not None
    }
    lines = {}  # alt -> (intercept, slope): score(w) = s_c * w + S_other * (1 - w)
    for a in case["alternatives"]:
        if not all((a["id"], k) in usable for k in norm):
            continue  # unranked in CONFIRMED_ONLY
        if rest > 0:
            s_other = sum(v * usable[(a["id"], k)] for k, v in others.items()) / rest
        else:
            s_other = sum(usable[(a["id"], k)] for k in others) / len(others)
        s_c = usable[(a["id"], cid)]
        lines[a["id"]] = (s_other, s_c - s_other)
    names = {a["id"]: a["name"] for a in case["alternatives"]}

    def leader(w: Fraction) -> str | None:
        if not lines:
            return None
        vals = sorted(((b + m * w, aid) for aid, (b, m) in lines.items()), reverse=True)
        if len(vals) > 1 and vals[0][0] == vals[1][0]:
            return None
        return vals[0][1]

    cuts = {Fraction(0), Fraction(1)}
    items = list(lines.values())
    for i in range(len(items)):
        for j in range(i + 1, len(items)):
            (b1, m1), (b2, m2) = items[i], items[j]
            if m1 != m2:
                x = (b2 - b1) / (m1 - m2)
                if 0 < x < 1:
                    cuts.add(x)
    cuts = sorted(cuts)
    segments = [(lo, hi, leader((lo + hi) / 2)) for lo, hi in zip(cuts, cuts[1:])]
    changes = []
    for (lo, hi, l1), (_, _, l2) in zip(segments, segments[1:]):
        if l1 != l2:
            changes.append((hi, l1, l2))
    del names
    return norm[cid], changes


def run() -> BenchResult:
    rng = random.Random(SEED)
    cases = [make_case(rng, i) for i in range(N_CASES)]
    score_checks = score_errors = rank_errors = status_errors = 0
    max_abs_err = 0.0
    calc_ms: list[float] = []
    sens_ms: list[float] = []
    rev = {"criteria_checked": 0, "exact_has_reversal": 0, "correct": 0, "missed": 0, "spurious": 0, "wrong_threshold": 0, "wrong_leaders": 0}
    max_threshold_err = 0.0
    details = []
    parity = []

    for i, case in enumerate(cases):
        data = DecisionInput.model_validate(case)
        for mode in ("CONFIRMED_ONLY", "PROVISIONAL"):
            t0 = time.perf_counter()
            res = calculate(data, mode=mode)
            calc_ms.append((time.perf_counter() - t0) * 1000)
            ref = ref_calculate(case, mode)
            got = {r.alternative_id: r for r in res.ranking}
            for aid, exp in ref["scores"].items():
                score_checks += 1
                g = got[aid].score
                if (exp is None) != (g is None):
                    score_errors += 1
                    details.append({"case": i, "mode": mode, "alt": aid, "issue": "score presence"})
                elif exp is not None:
                    err = abs(float(exp) - g)
                    max_abs_err = max(max_abs_err, err)
                    if err > 1e-9:
                        score_errors += 1
                if ref["ranks"].get(aid) != got[aid].rank:
                    rank_errors += 1
                    details.append({"case": i, "mode": mode, "alt": aid, "issue": "rank", "expected": ref["ranks"].get(aid), "got": got[aid].rank})
            if [r.alternative_id for r in res.ranking] != ref["order"]:
                rank_errors += 1
                details.append({"case": i, "mode": mode, "issue": "order"})
            if res.status != ref["status"]:
                status_errors += 1

        t0 = time.perf_counter()
        sens = sensitivity(data, mode="CONFIRMED_ONLY")
        sens_ms.append((time.perf_counter() - t0) * 1000)
        by_cid = {c.criterion_id: c for c in sens.criteria}
        for cid in ref_calculate(case, "CONFIRMED_ONLY")["norm"]:
            if len(by_cid) < 2 or cid not in by_cid:
                continue
            rev["criteria_checked"] += 1
            current, changes = exact_reversals(case, cid)
            reported = by_cid[cid].nearest_reversal
            if changes:
                rev["exact_has_reversal"] += 1
                nearest = min(changes, key=lambda ch: (abs(ch[0] - current), ch[0]))
                if reported is None:
                    rev["missed"] += 1
                    details.append({"case": i, "criterion": cid, "issue": "missed reversal", "exact": float(nearest[0]),
                                    "current": float(current), "all_exact": [float(c[0]) for c in changes]})
                    continue
                err = abs(reported.threshold_weight - float(nearest[0]))
                if err > 1e-6:
                    rev["wrong_threshold"] += 1
                    details.append({"case": i, "criterion": cid, "issue": "threshold", "exact": float(nearest[0]),
                                    "got": reported.threshold_weight, "current": float(current)})
                    continue
                max_threshold_err = max(max_threshold_err, err)
                before, after = (nearest[1], nearest[2]) if nearest[0] > current else (nearest[2], nearest[1])
                if (reported.previous_leader_id, reported.new_leader_id) != (before, after):
                    rev["wrong_leaders"] += 1
                    details.append({"case": i, "criterion": cid, "issue": "leaders", "expected": [before, after],
                                    "got": [reported.previous_leader_id, reported.new_leader_id]})
                else:
                    rev["correct"] += 1
            elif reported is not None:
                rev["spurious"] += 1
                details.append({"case": i, "criterion": cid, "issue": "spurious reversal", "got": reported.threshold_weight})

        if i < N_PARITY:
            parity.append(
                {
                    "case": case,
                    "expected": {
                        mode: {
                            "ranking": [{"id": r.alternative_id, "score": r.score, "rank": r.rank} for r in calculate(data, mode=mode).ranking],
                            "status": calculate(data, mode=mode).status,
                        }
                        for mode in ("CONFIRMED_ONLY", "PROVISIONAL")
                    }
                    | {
                        "reversals": {
                            c.criterion_id: (c.nearest_reversal.threshold_weight if c.nearest_reversal else None) for c in sens.criteria
                        }
                    },
                }
            )

    out = REPO_DIR / "shared" / "benchmarks" / "engine_cases.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"seed": SEED, "cases": parity}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    with_rev = rev["exact_has_reversal"]
    metrics = {
        "cases": N_CASES,
        "score_checks": score_checks,
        "score_mismatches": score_errors,
        "max_abs_score_error": float(f"{max_abs_err:.3e}"),
        "rank_or_order_mismatches": rank_errors,
        "status_mismatches": status_errors,
        "criteria_checked_for_reversal": rev["criteria_checked"],
        "criteria_with_exact_reversal": with_rev,
        "reversal_exact_match_rate": rate(rev["correct"], with_rev),
        "reversals_missed": rev["missed"],
        "reversals_wrong_threshold": rev["wrong_threshold"],
        "reversals_wrong_leaders": rev["wrong_leaders"],
        "reversals_spurious": rev["spurious"],
        "max_threshold_error": float(f"{max_threshold_err:.3e}"),
        "calculate_ms_median": round(statistics.median(calc_ms), 3),
        "sensitivity_ms_p95": round(sorted(sens_ms)[int(len(sens_ms) * 0.95)], 1),
        "parity_cases_exported": len(parity),
    }
    thresholds = {
        "score_mismatches": "= 0",
        "rank_or_order_mismatches": "= 0",
        "status_mismatches": "= 0",
        "reversals_spurious": "= 0",
        "reversals_wrong_leaders": "= 0",
        "reversal_exact_match_rate": ">= 0.97",
    }
    passed = (
        score_errors == rank_errors == status_errors == 0
        and rev["spurious"] == 0
        and rev["wrong_leaders"] == 0
        and (rate(rev["correct"], with_rev) or 1) >= 0.97
    )
    notes = [
        "Reference: exact Fraction arithmetic; reversal reference: exact intersections of per-alternative score lines.",
        "Timings are reported, not gated: they depend on the machine (interactive target: sensitivity < 200 ms).",
        "A missed reversal means two leader changes fell inside one 1% grid cell, so the 101-point grid never saw a different leader.",
    ]
    return BenchResult("B1", "決策引擎正確性與前後端一致性", passed, metrics, thresholds, notes, details[:40])


if __name__ == "__main__":
    r = run()
    r.save()
    print(r.summary())
    raise SystemExit(0 if r.passed else 1)
