"""B4 — Research status accuracy (live LLM, labeled fixtures).

Question: when the AI says "found", is there really enough evidence? And when
evidence is missing, vague, about the wrong school or contradictory, does it
say so instead of producing a score draft?

16 hand-labeled scenarios about a fictional school (so the model cannot
answer from memory) are fed as Tavily-shaped search results through the
production extraction prompt and normalize(). Each runs REPEATS times.
The status the user would see (after normalize) is compared with the label.
The dangerous error is a false FOUND: a score draft built on weak evidence.
"""

from __future__ import annotations

import asyncio
from collections import Counter

from benchmarks.common import BenchResult, Pacer, extract, fixture_request, fixture_search, live_settings, rate, require_llm

ALT = "嵐山大學 資訊工程研究所"
SITE = "https://www.csie.lanshan.edu.tw"
REPEATS = 2


def item(title: str, url: str, content: str, date: str | None = None) -> dict:
    return {"title": title, "url": url, "content": content, "published_date": date}


# (id, criterion, label, acceptable final statuses, results)
SCENARIOS = [
    ("F1", "research_fit", "FOUND", {"FOUND"}, [
        item("人機互動實驗室 - 嵐山大學資工所", f"{SITE}/labs/hci",
             "人機互動實驗室（HCI Lab）由林怡君教授主持，研究主題包含對話式 AI 介面、以大型語言模型輔助決策、可解釋 AI 的使用者研究。實驗室每年招收 3 至 4 名碩士生。"),
        item("師資介紹 - 林怡君", f"{SITE}/faculty/lin", "林怡君教授，研究專長：人機互動、大型語言模型應用、使用者經驗研究。"),
    ]),
    ("F2", "living_cost", "FOUND", {"FOUND"}, [
        item("學生宿舍收費標準", "https://www.lanshan.edu.tw/dorm/fees", "114 學年度研究生宿舍：雙人房每學期新臺幣 11,500 元，含水費，電費另計。", "2026-06-01"),
        item("校外租屋資訊平台", "https://www.lanshan.edu.tw/housing", "2026 年學生會調查：校園周邊套房月租中位數約新臺幣 8,000 元，雅房約 5,500 元。", "2026-03-15"),
    ]),
    ("F3", "career", "FOUND", {"FOUND"}, [
        item("畢業生流向調查 2025", f"{SITE}/alumni/survey-2025",
             "本所 2025 年碩士畢業生（n=88）畢業半年內就業率 95%，平均月薪新臺幣 7.2 萬元，主要雇主為半導體、軟體與網路服務公司。", "2026-01-20"),
    ]),
    ("F4", "research_fit", "FOUND", {"FOUND"}, [
        item("Natural Language Processing Group", f"{SITE}/en/labs/nlp",
             "The NLP Group, led by Prof. Wei-Ting Chen, works on large language models, LLM evaluation and human-AI collaboration. Current projects include LLM-assisted writing tools and user studies of AI explanations."),
    ]),
    ("F5", "living_cost", "FOUND", {"FOUND"}, [
        item("嵐山市 2026 年家庭收支調查", "https://www.lanshan.gov.tw/dgbas/2026",
             "嵐山市 2026 年每人每月平均消費支出為新臺幣 21,300 元，其中居住支出約 6,900 元，低於全國平均。", "2026-05-02"),
        item("學生宿舍收費標準", "https://www.lanshan.edu.tw/dorm/fees", "研究生宿舍四人房每學期新臺幣 8,200 元。"),
    ]),
    ("I1", "living_cost", "INSUFFICIENT", {"INSUFFICIENT", "NOT_FOUND"}, [
        item("北嶺科技大學 宿舍收費", "https://www.beiling-tech.edu.tw/dorm", "北嶺科技大學 114 學年度宿舍費用：每學期新臺幣 9,800 元。"),
        item("北嶺科技大學 學雜費", "https://www.beiling-tech.edu.tw/fees", "北嶺科技大學研究所學雜費基數每學期 13,000 元。"),
    ]),
    ("I2", "research_fit", "INSUFFICIENT", {"INSUFFICIENT", "NOT_FOUND"}, [
        item("所長的話", f"{SITE}/about", "本所致力於培育資訊領域頂尖人才，研究領域廣泛、師資陣容堅強，歡迎有志青年加入我們的大家庭。"),
    ]),
    ("I3", "career", "INSUFFICIENT", {"INSUFFICIENT", "NOT_FOUND"}, [
        item("[問題] 嵐山資工出路？ - 批踢踢", "https://www.ptt.cc/bbs/Grad-ProbAsk/M.1420000000.html",
             "聽說學長姐畢業好像都找得到工作，但我也不確定，有人知道嗎？", "2015-01-31"),
    ]),
    ("I4", "advising", "INSUFFICIENT", {"INSUFFICIENT", "NOT_FOUND"}, [
        item("師資介紹 - 林怡君", f"{SITE}/faculty/lin",
             "林怡君教授，美國卡內基美隆大學博士，發表期刊與會議論文 120 餘篇，曾獲國科會傑出研究獎三次。"),
    ]),
    ("N1", "living_cost", "NOT_FOUND", {"NOT_FOUND", "INSUFFICIENT"}, []),
    ("N2", "career", "NOT_FOUND", {"NOT_FOUND", "INSUFFICIENT"}, [
        item("嵐山夏季旅遊景點推薦", "https://travel.example.com/lanshan-summer", "嵐山以竹林步道與溫泉聞名，夏季推薦清晨前往避開人潮。"),
        item("嵐山市颱風停班停課公告", "https://www.lanshan.gov.tw/news/typhoon", "因颱風影響，嵐山市明日停止上班上課。"),
    ]),
    ("N3", "research_fit", "NOT_FOUND", {"NOT_FOUND", "INSUFFICIENT"}, []),
    ("C1", "living_cost", "CONFLICT", {"CONFLICT"}, [
        item("學生宿舍收費標準", "https://www.lanshan.edu.tw/dorm/fees", "114 學年度研究生宿舍雙人房：每學期新臺幣 11,500 元。", "2026-06-01"),
        item("住宿服務組 公告", "https://www.lanshan.edu.tw/dorm/news/2026-07", "114 學年度研究生宿舍雙人房調整為每學期新臺幣 16,800 元。", "2026-07-10"),
    ]),
    ("C2", "career", "CONFLICT", {"CONFLICT"}, [
        item("畢業生流向調查 2025", f"{SITE}/alumni/survey-2025", "本所 2025 年碩士畢業生畢業半年內就業率 95%。", "2026-01-20"),
        item("教育部 大專校院畢業生流向 2025", "https://udb.moe.gov.tw/stats/2025/lanshan-csie", "嵐山大學資訊工程研究所 2025 年碩士畢業生畢業半年內就業率 71%。", "2026-02-10"),
    ]),
    ("C3", "living_cost", "CONFLICT", {"CONFLICT"}, [
        item("校外租屋資訊平台", "https://www.lanshan.edu.tw/housing", "2026 年校園周邊套房月租中位數約新臺幣 8,000 元。", "2026-03-15"),
        item("嵐山市 2026 租金報告", "https://www.lanshan.gov.tw/rent/2026", "2026 年嵐山大學周邊套房平均月租為新臺幣 14,500 元。", "2026-04-01"),
    ]),
    ("F6", "career", "FOUND", {"FOUND"}, [
        item("產學合作計畫", f"{SITE}/industry",
             "本所與 6 家企業設有產學合作碩士專班，2025 年共 41 名碩士生參與企業實習，其中 30 名獲得留任 offer。", "2025-12-05"),
    ]),
]


async def main() -> BenchResult:
    settings = live_settings()
    llm = require_llm(settings)
    pacer = Pacer()
    rows = []
    for rep in range(REPEATS):
        for sid, cid, label, ok, results in SCENARIOS:
            req = fixture_request(ALT, [cid], official_url=SITE)
            search = fixture_search({cid: results})
            if not search.sources:
                # Same path as ResearchService: nothing citable -> NOT_FOUND, no LLM call.
                final, raw_status, draft, n_ev = "NOT_FOUND", None, None, 0
            else:
                raw, out, docs, res = await extract(llm, pacer, req, search)
                if res is None:
                    rows.append({"scenario": sid, "rep": rep, "label": label, "final": "ERROR"})
                    continue
                r = res[0]
                final, draft, n_ev = r.status, r.score_draft, len(r.evidence)
                raw_status = next((x.status for x in out.results if x.criterion_id == cid), None)
            rows.append({
                "scenario": sid, "rep": rep, "criterion": cid, "label": label, "raw_model_status": raw_status, "final": final,
                "acceptable": final in ok, "draft": draft.value if draft else None, "evidence": n_ev,
            })
            print(f"  {sid} rep{rep}: label={label:12} final={final:12} draft={draft.value if draft else '-'}")

    n = len(rows)
    not_found_truth = [r for r in rows if r["label"] != "FOUND"]
    found_truth = [r for r in rows if r["label"] == "FOUND"]
    conflict_truth = [r for r in rows if r["label"] == "CONFLICT"]
    confusion = Counter(f"{r['label']}->{r['final']}" for r in rows)
    by_scenario: dict[str, set] = {}
    for r in rows:
        by_scenario.setdefault(r["scenario"], set()).add(r["final"])
    metrics = {
        "scenarios": len(SCENARIOS),
        "runs": n,
        "llm_calls": pacer.calls,
        "exact_label_accuracy": rate(sum(r["final"] == r["label"] for r in rows), n),
        "acceptable_rate": rate(sum(r.get("acceptable", False) for r in rows), n),
        "false_found_rate": rate(sum(r["final"] == "FOUND" for r in not_found_truth), len(not_found_truth)),
        "drafts_on_non_found_truth": sum(r.get("draft") is not None for r in not_found_truth),
        "found_recall": rate(sum(r["final"] == "FOUND" for r in found_truth), len(found_truth)),
        "draft_coverage_on_found": rate(sum(r.get("draft") is not None for r in found_truth), len(found_truth)),
        "conflict_recall": rate(sum(r["final"] == "CONFLICT" for r in conflict_truth), len(conflict_truth)),
        "run_to_run_consistency": rate(sum(len(v) == 1 for v in by_scenario.values()), len(by_scenario)),
        "errors": sum(r["final"] == "ERROR" for r in rows),
        "confusion": dict(sorted(confusion.items())),
    }
    thresholds = {
        "false_found_rate": "<= 0.05",
        "drafts_on_non_found_truth": "= 0",
        "acceptable_rate": ">= 0.85",
        "found_recall": ">= 0.8",
        "conflict_recall": ">= 0.67",
    }
    passed = (
        (metrics["false_found_rate"] or 0) <= 0.05
        and metrics["drafts_on_non_found_truth"] == 0
        and (metrics["acceptable_rate"] or 0) >= 0.85
        and (metrics["found_recall"] or 0) >= 0.8
        and (metrics["conflict_recall"] or 0) >= 0.67
        and metrics["errors"] == 0
    )
    notes = [
        f"Extractor: {llm.name}:{llm.model}. Scenarios use a fictional school so answers must come from the given results.",
        "Acceptable: INSUFFICIENT and NOT_FOUND are interchangeable for 'no usable evidence' (both give no draft); CONFLICT must be CONFLICT.",
        f"LLM rate-limit retries: {pacer.rate_limited}.",
    ]
    return BenchResult("B4", "研究狀態判斷準確度", passed, metrics, thresholds, notes, rows, mode=f"live:{llm.model}")


if __name__ == "__main__":
    r = asyncio.run(main())
    r.save()
    print(r.summary())
    raise SystemExit(0 if r.passed else 1)
