import { useMemo, useState } from "react";
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Project, Reversal, SensitivityResult } from "../types/decision";

// Okabe-Ito palette: distinguishable with colour-vision deficiencies. Lines also differ by dash pattern.
const COLORS = ["#0072B2", "#D55E00", "#009E73", "#CC79A7", "#E69F00", "#56B4E9", "#000000"];
const DASHES = ["", "6 3", "2 2", "8 3 2 3", "4 4", "1 3", "10 2"];

interface Props {
  project: Project;
  sensitivity: SensitivityResult | null;
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

export function SensitivityPanel({ project, sensitivity }: Props) {
  const altName = useMemo(() => new Map(project.alternatives.map((a) => [a.id, a.name])), [project.alternatives]);
  const name = (id: string | null) => (id ? (altName.get(id) ?? id) : "並列");
  const [selected, setSelected] = useState<string | null>(null);

  if (!sensitivity || sensitivity.criteria.length === 0) {
    return (
      <section className="card" aria-labelledby="sens-title">
        <h2 id="sens-title" className="section-title">
          敏感度分析
        </h2>
        <p className="mt-2 text-sm text-slate-600">{sensitivity?.notes.at(-1) ?? "需要可計算的模型（至少兩個準則、一個方案）。"}</p>
      </section>
    );
  }

  const critId = selected && sensitivity.criteria.some((c) => c.criterion_id === selected)
    ? selected
    : (sensitivity.most_sensitive?.criterion_id ?? sensitivity.criteria[0].criterion_id);
  const crit = sensitivity.criteria.find((c) => c.criterion_id === critId)!;
  const data = crit.series.map((pt) => ({ w: Math.round(pt.weight * 100), ...pt.scores }));

  const sentence = (r: Reversal) =>
    `「${r.criterion_name}」權重從 ${pct(r.current_weight)} ${r.direction === "increase" ? "提高" : "降低"}到 ${pct(r.threshold_weight)} 時，第一名由「${name(r.previous_leader_id)}」變為「${name(r.new_leader_id)}」。`;

  return (
    <section className="card space-y-3" aria-labelledby="sens-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="sens-title" className="section-title">
          敏感度分析：什麼條件會讓第一名改變？
        </h2>
        <label className="flex items-center gap-2 text-sm">
          調整準則
          <select className="input w-auto" value={critId} onChange={(e) => setSelected(e.target.value)}>
            {sensitivity.criteria.map((c) => (
              <option key={c.criterion_id} value={c.criterion_id}>
                {c.criterion_name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {sensitivity.most_sensitive ? (
        <p className="rounded-md bg-indigo-50 p-2 text-sm text-indigo-950">
          <strong>最敏感的條件：</strong>
          {sentence(sensitivity.most_sensitive)}
        </p>
      ) : (
        <p className="rounded-md bg-emerald-50 p-2 text-sm text-emerald-900">單獨調整任一準則的權重，第一名都不會改變，目前結果相對穩健。</p>
      )}

      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <figure>
          <div className="h-64" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data} margin={{ top: 8, right: 16, bottom: 16, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="w" type="number" domain={[0, 100]} unit="%" tick={{ fontSize: 12 }} label={{ value: `${crit.criterion_name} 的計算權重`, position: "insideBottom", offset: -8, fontSize: 12 }} />
                <YAxis domain={[0, 10]} tick={{ fontSize: 12 }} width={32} />
                <Tooltip formatter={(v) => (typeof v === "number" ? v.toFixed(2) : String(v))} labelFormatter={(l) => `權重 ${l}%`} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <ReferenceLine x={Math.round(crit.current_weight * 100)} stroke="#334155" strokeDasharray="4 2" label={{ value: "目前", fontSize: 11, position: "top" }} />
                {crit.nearest_reversal && (
                  <ReferenceLine x={crit.nearest_reversal.threshold_weight * 100} stroke="#b91c1c" label={{ value: "翻轉點", fontSize: 11, position: "insideTopRight", fill: "#b91c1c" }} />
                )}
                {project.alternatives.map((a, i) => (
                  <Line key={a.id} type="linear" dataKey={a.id} name={a.name} stroke={COLORS[i % COLORS.length]} strokeDasharray={DASHES[i % DASHES.length]} dot={false} strokeWidth={2} isAnimationActive={false} connectNulls />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
          <figcaption className="text-xs text-slate-500">
            橫軸是「{crit.criterion_name}」的計算權重，其餘準則依原比例分配剩下的權重；縱軸是各方案總分。
          </figcaption>
        </figure>

        <div className="space-y-2">
          <table className="w-full text-sm">
            <caption className="mb-1 text-left text-xs font-semibold text-slate-700">「{crit.criterion_name}」權重區間與第一名</caption>
            <thead className="text-xs text-slate-500">
              <tr>
                <th className="text-left font-medium">權重區間</th>
                <th className="text-left font-medium">第一名</th>
              </tr>
            </thead>
            <tbody>
              {crit.leader_intervals.map((iv, i) => {
                const current = crit.current_weight >= iv.weight_from && crit.current_weight <= iv.weight_to;
                return (
                  <tr key={i} className={`border-t border-slate-100 ${current ? "font-semibold" : ""}`}>
                    <td className="tabular-nums">
                      {pct(iv.weight_from)}–{pct(iv.weight_to)}
                      {current && " ← 目前"}
                    </td>
                    <td>{name(iv.leader_id)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <ul className="space-y-1 text-xs text-slate-700">
            {sensitivity.criteria.map((c) => (
              <li key={c.criterion_id}>• {c.nearest_reversal ? sentence(c.nearest_reversal) : `「${c.criterion_name}」怎麼調整都不會改變第一名。`}</li>
            ))}
          </ul>
        </div>
      </div>
      <ul className="text-xs text-slate-500">
        {sensitivity.notes.map((n) => (
          <li key={n}>※ {n}</li>
        ))}
      </ul>
    </section>
  );
}
