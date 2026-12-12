import { useState } from "react";
import type { CalculationMode, CalculationResult } from "../types/decision";

interface Props {
  result: CalculationResult | null;
  baseline: CalculationResult | null;
  errorMessage: string | null;
  mode: CalculationMode;
  onModeChange: (mode: CalculationMode) => void;
  pendingScoreDrafts?: number; // research drafts awaiting review (never part of the calculation)
}

const ORIGIN_LABEL = { HUMAN: "你", AI: "AI·已確認", HUMAN_EDITED_AI: "AI·你修改" } as const;

const fmt = (x: number | null) => (x === null ? "—" : x.toFixed(2));

function Movement({ id, rank, baseline }: { id: string; rank: number | null; baseline: CalculationResult | null }) {
  const before = baseline?.ranking.find((r) => r.alternative_id === id)?.rank;
  if (rank === null || before == null || before === rank) return null;
  const up = rank < before;
  return (
    <span className={`text-xs font-semibold ${up ? "text-emerald-700" : "text-rose-700"}`} title={`基準權重下為第 ${before} 名`}>
      {up ? "▲" : "▼"} {Math.abs(before - rank)}
      <span className="sr-only">{up ? "名次上升" : "名次下降"}（基準為第 {before} 名）</span>
    </span>
  );
}

export function RankingPanel({ result, baseline, errorMessage, mode, onModeChange, pendingScoreDrafts = 0 }: Props) {
  const pendingTotal = (result?.pending_drafts_excluded ?? 0) + pendingScoreDrafts;
  const [open, setOpen] = useState<string | null>(null);

  return (
    <section className="card space-y-3" aria-labelledby="ranking-title" aria-live="polite">
      <div className="flex items-center justify-between">
        <h2 id="ranking-title" className="section-title">
          目前排名
        </h2>
        {result?.status === "PROVISIONAL" && <span className="badge bg-amber-100 text-amber-900">⚠ 暫定</span>}
        {result?.status === "INCOMPLETE" && <span className="badge bg-amber-100 text-amber-900">部分方案未排名</span>}
        {result?.status === "COMPLETE" && <span className="badge bg-emerald-50 text-emerald-800">已確認資料</span>}
      </div>
      <fieldset className="flex rounded-lg bg-slate-100 p-1 text-xs" aria-label="計算模式">
        {(
          [
            ["CONFIRMED_ONLY", "只用已確認評分", "評分不完整的方案不排名"],
            ["PROVISIONAL", "暫定計算", "缺漏不計入，以其餘權重重新正規化"],
          ] as const
        ).map(([value, label, hint]) => (
          <label key={value} className={`flex-1 cursor-pointer rounded-md px-2 py-1 text-center ${mode === value ? "bg-white font-semibold shadow-sm" : "text-slate-600"}`} title={hint}>
            <input type="radio" name="calc-mode" className="sr-only" checked={mode === value} onChange={() => onModeChange(value)} />
            {label}
          </label>
        ))}
      </fieldset>
      {pendingTotal > 0 && <p className="text-xs text-violet-800">有 {pendingTotal} 個 AI 評分草稿待審核，未計入排名。</p>}
      {errorMessage && (
        <p className="rounded-md bg-red-50 p-2 text-sm text-red-800" role="alert">
          {errorMessage}
        </p>
      )}
      {result && (
        <ol className="space-y-2">
          {result.ranking.map((r) => (
            <li key={r.alternative_id} className="rounded-lg border border-slate-200 p-2">
              <div className="flex items-center gap-2">
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${r.rank === 1 ? "bg-indigo-700 text-white" : "bg-slate-100 text-slate-700"}`}
                  aria-label={r.rank ? `第 ${r.rank} 名` : "未排名"}
                >
                  {r.rank ?? "–"}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-semibold" title={r.name}>
                      {r.name}
                    </p>
                    <Movement id={r.alternative_id} rank={r.rank} baseline={baseline} />
                  </div>
                  <div className="mt-1 h-2 rounded bg-slate-100" aria-hidden="true">
                    <div className="h-2 rounded bg-indigo-600" style={{ width: `${((r.score ?? 0) / 10) * 100}%` }} />
                  </div>
                </div>
                <span className="w-14 text-right text-sm font-semibold tabular-nums">{fmt(r.score)}</span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 pl-10 text-xs text-slate-600">
                {!r.is_complete && <span className="badge bg-amber-50 text-amber-900">評分完整度 {(r.coverage * 100).toFixed(0)}%</span>}
                {r.rank === null && <span className="badge bg-slate-100 text-slate-700">未排名</span>}
                {r.uses_ai_scores && <span className="badge bg-violet-50 text-violet-800">含已確認的 AI 評分</span>}
                <button
                  type="button"
                  className="text-indigo-700 underline-offset-2 hover:underline"
                  aria-expanded={open === r.alternative_id}
                  onClick={() => setOpen(open === r.alternative_id ? null : r.alternative_id)}
                >
                  {open === r.alternative_id ? "收起計算" : "為什麼是這個分數？"}
                </button>
              </div>
              {open === r.alternative_id && (
                <table className="mt-2 w-full text-xs">
                  <caption className="sr-only">{r.name} 的分數組成</caption>
                  <thead className="text-slate-500">
                    <tr>
                      <th className="text-left font-medium">準則</th>
                      <th className="text-right font-medium">權重</th>
                      <th className="text-right font-medium">評分</th>
                      <th className="text-right font-medium">來源</th>
                      <th className="text-right font-medium">貢獻</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.breakdown.map((b) => (
                      <tr key={b.criterion_id} className="border-t border-slate-100">
                        <td>{b.criterion_name}</td>
                        <td className="text-right tabular-nums">{(b.weight_normalized * 100).toFixed(1)}%</td>
                        <td className="text-right tabular-nums">{b.score ?? "缺"}</td>
                        <td className="text-right text-slate-500">{b.score_origin ? ORIGIN_LABEL[b.score_origin] : "—"}</td>
                        <td className="text-right tabular-nums">{b.contribution === null ? "不計入" : b.contribution.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-slate-300 font-semibold">
                      <td colSpan={4}>總分{!r.is_complete && "（÷ 已評分權重 " + (r.coverage * 100).toFixed(0) + "%）"}</td>
                      <td className="text-right tabular-nums">{fmt(r.score)}</td>
                    </tr>
                  </tfoot>
                </table>
              )}
            </li>
          ))}
        </ol>
      )}
      <details className="text-xs text-slate-600">
        <summary className="cursor-pointer text-indigo-700">計算方式</summary>
        <p className="mt-1">
          加權總和模型（WSM）：分數 = Σ（計算權重 × 評分）。評分為 0–10，越高越符合偏好；成本型準則請填「可接受程度」。
          只有你確認過的評分會計入；待審核的 AI 草稿、拒絕或標為未知的值都不計入。缺漏不會被當成 0：「只用已確認評分」模式下不完整的方案不排名；
          「暫定計算」模式則以已評分的權重重新正規化，並標示為暫定。同分時依名稱排序。
        </p>
      </details>
    </section>
  );
}
