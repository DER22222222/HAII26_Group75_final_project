import { useState } from "react";
import {
  addAlternative,
  addCriterion,
  getEvaluation,
  removeAlternative,
  removeCriterion,
  setScore,
  updateAlternative,
  updateCriterion,
  upsertEvaluation,
} from "../features/decision/mutations";
import type { CriterionType, Project } from "../types/decision";

interface Props {
  project: Project;
  update: (fn: (p: Project) => Project) => void;
}

function parseScore(raw: string): number | null {
  if (raw.trim() === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(10, n));
}

export function ComparisonMatrix({ project, update }: Props) {
  const [noteFor, setNoteFor] = useState<{ alt: string; crit: string } | null>(null);
  const [editCriteria, setEditCriteria] = useState(false);
  const criteria = project.criteria;
  const missingCount = project.alternatives.length * criteria.filter((c) => c.is_active).length -
    project.evaluations.filter((e) => e.score !== null && criteria.some((c) => c.id === e.criterion_id && c.is_active)).length;

  const note = noteFor ? getEvaluation(project, noteFor.alt, noteFor.crit) : undefined;
  const noteAlt = project.alternatives.find((a) => a.id === noteFor?.alt);
  const noteCrit = criteria.find((c) => c.id === noteFor?.crit);

  return (
    <section className="card space-y-3" aria-labelledby="matrix-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="matrix-title" className="section-title">
          比較矩陣 <span className="text-sm font-normal text-slate-500">評分 0–10，越高越好</span>
        </h2>
        <div className="flex gap-2">
          <button type="button" className="btn-ghost" aria-expanded={editCriteria} onClick={() => setEditCriteria(!editCriteria)}>
            {editCriteria ? "完成編輯準則" : "編輯準則"}
          </button>
          <button type="button" className="btn-secondary" onClick={() => update((p) => addAlternative(p, `新方案 ${p.alternatives.length + 1}`))}>
            ＋ 方案
          </button>
        </div>
      </div>

      {missingCount > 0 && (
        <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-900" role="status">
          ⚠ 還有 {missingCount} 格未評分（標示為「缺」）。缺漏不會被當作 0 分，但排名會是暫定結果。
        </p>
      )}

      {editCriteria && (
        <div className="space-y-2 rounded-lg bg-slate-50 p-3">
          {criteria.map((c) => (
            <div key={c.id} className="grid gap-2 sm:grid-cols-[1fr_2fr_auto_auto_auto] sm:items-center">
              <input aria-label="準則名稱" className="input" value={c.name} maxLength={80} onChange={(e) => update((p) => updateCriterion(p, c.id, { name: e.target.value }))} />
              <input aria-label="準則說明" className="input" value={c.description} maxLength={500} placeholder="說明" onChange={(e) => update((p) => updateCriterion(p, c.id, { description: e.target.value }))} />
              <select aria-label="準則類型" className="input w-auto" value={c.criterion_type} onChange={(e) => update((p) => updateCriterion(p, c.id, { criterion_type: e.target.value as CriterionType }))}>
                <option value="benefit">效益型</option>
                <option value="cost">成本型</option>
              </select>
              <label className="flex items-center gap-1 text-xs">
                <input type="checkbox" checked={c.is_active} onChange={(e) => update((p) => updateCriterion(p, c.id, { is_active: e.target.checked }))} />
                啟用
              </label>
              <button type="button" className="btn-ghost text-red-700" onClick={() => confirm(`刪除準則「${c.name}」及其所有評分？`) && update((p) => removeCriterion(p, c.id))}>
                刪除
              </button>
            </div>
          ))}
          <button
            type="button"
            className="btn-ghost"
            onClick={() => update((p) => addCriterion(p, { name: `新準則 ${p.criteria.length + 1}`, description: "", type: "benefit", suggested_weight: 10 }))}
          >
            ＋ 新增準則
          </button>
          <p className="text-xs text-slate-500">成本型準則（價格、距離、風險）請填「可接受程度」：10 = 最理想。系統不會偷偷反轉分數。</p>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] border-separate border-spacing-0 text-sm">
          <caption className="sr-only">各方案在各準則的評分</caption>
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 bg-white p-2 text-left font-medium text-slate-500">
                方案
              </th>
              {criteria.map((c) => (
                <th key={c.id} scope="col" className={`p-2 text-left align-bottom font-semibold ${c.is_active ? "" : "text-slate-400 line-through"}`} title={c.description}>
                  {c.name}
                  <span className="block text-xs font-normal text-slate-500">
                    {c.criterion_type === "cost" ? "成本型（可接受度）" : "效益型"}
                    {c.origin === "ai" && " · AI 建議"}
                    {!c.is_active && "（停用）"}
                  </span>
                </th>
              ))}
              <th className="p-2" aria-label="操作" />
            </tr>
          </thead>
          <tbody>
            {project.alternatives.map((a) => (
              <tr key={a.id}>
                <th scope="row" className="sticky left-0 border-t border-slate-100 bg-white p-2 text-left font-normal">
                  <input aria-label="方案名稱" className="input min-w-36 font-medium" value={a.name} maxLength={80} onChange={(e) => update((p) => updateAlternative(p, a.id, { name: e.target.value }))} />
                </th>
                {criteria.map((c) => {
                  const ev = getEvaluation(project, a.id, c.id);
                  const missing = ev?.score == null;
                  const hasNote = !!(ev?.rationale || ev?.source_url);
                  return (
                    <td key={c.id} className={`border-t border-slate-100 p-2 ${missing && c.is_active ? "bg-[repeating-linear-gradient(45deg,#fffbeb,#fffbeb_6px,#fef3c7_6px,#fef3c7_12px)]" : ""}`}>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          max={10}
                          step={0.5}
                          inputMode="decimal"
                          aria-label={`${a.name} 在 ${c.name} 的評分`}
                          className="input w-16 tabular-nums"
                          placeholder="缺"
                          value={ev?.score ?? ""}
                          onChange={(e) => update((p) => setScore(p, a.id, c.id, parseScore(e.target.value)))}
                        />
                        <button
                          type="button"
                          className={`rounded px-1 text-xs ${hasNote ? "text-indigo-700" : "text-slate-400"} hover:bg-slate-100`}
                          aria-label={`${a.name} / ${c.name} 的理由與來源`}
                          title={ev?.rationale || "新增理由或來源"}
                          onClick={() => setNoteFor({ alt: a.id, crit: c.id })}
                        >
                          {hasNote ? "📝" : "＋註"}
                        </button>
                      </div>
                      {ev?.is_ai_estimate && (
                        <button type="button" className="mt-1 badge bg-violet-50 text-violet-800" onClick={() => update((p) => upsertEvaluation(p, a.id, c.id, { is_ai_estimate: false }))}>
                          AI 估計 · 點此確認
                        </button>
                      )}
                    </td>
                  );
                })}
                <td className="border-t border-slate-100 p-2 text-right">
                  <button type="button" className="btn-ghost text-red-700" aria-label={`刪除 ${a.name}`} onClick={() => confirm(`刪除方案「${a.name}」？`) && update((p) => removeAlternative(p, a.id))}>
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {noteFor && noteAlt && noteCrit && (
        <div className="space-y-2 rounded-lg border border-indigo-200 bg-indigo-50 p-3" role="group" aria-label="評分理由與來源">
          <p className="text-sm font-semibold">
            {noteAlt.name} · {noteCrit.name}
          </p>
          <label className="block text-xs">
            理由／筆記（你的看法或查到的資訊）
            <textarea className="input mt-1 min-h-14" maxLength={1000} value={note?.rationale ?? ""} onChange={(e) => update((p) => upsertEvaluation(p, noteFor.alt, noteFor.crit, { rationale: e.target.value }))} />
          </label>
          <label className="block text-xs">
            來源網址（選填，可查證的事實請附來源）
            <input
              type="url"
              className="input mt-1"
              maxLength={500}
              value={note?.source_url ?? ""}
              onChange={(e) => update((p) => upsertEvaluation(p, noteFor.alt, noteFor.crit, { source_url: e.target.value || null }))}
            />
          </label>
          <button type="button" className="btn-secondary" onClick={() => setNoteFor(null)}>
            完成
          </button>
        </div>
      )}
    </section>
  );
}
