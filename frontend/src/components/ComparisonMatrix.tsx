import { useState } from "react";
import {
  addAlternative,
  addCriterion,
  getEvaluation,
  markUnknown,
  removeAlternative,
  removeCriterion,
  setScore,
  updateAlternative,
  updateCriterion,
  upsertEvaluation,
} from "../features/decision/mutations";
import { isHttpUrl } from "../features/evidence-review/review";
import type { CriterionType, Evaluation, Project } from "../types/decision";

interface Props {
  project: Project;
  update: (fn: (p: Project) => Project) => void;
  onOpenResearch?: (altId: string, critId: string) => void;
}

export const TYPE_LABEL: Record<CriterionType, string> = {
  BENEFIT: "效益型",
  COST: "成本型（可接受度）",
  DESIRABILITY: "可接受度型",
};

/** Provenance badge for a matrix cell (SSD v1.1 FR-23). */
function OriginBadge({ ev }: { ev: Evaluation | undefined }) {
  if (!ev) return null;
  if (ev.review_status === "UNKNOWN") return <span className="badge bg-slate-100 text-slate-700">未知</span>;
  if (ev.review_status === "PENDING" && ev.score !== null) return <span className="badge bg-violet-50 text-violet-800">AI 草稿 · 未計入</span>;
  if (ev.review_status !== "CONFIRMED" || ev.score === null) return null;
  if (ev.score_origin === "AI") return <span className="badge bg-violet-50 text-violet-800" title="AI 草稿，已由你確認">AI · 已確認</span>;
  if (ev.score_origin === "HUMAN_EDITED_AI") return <span className="badge bg-violet-50 text-violet-800" title="由 AI 草稿修改後確認">AI · 你已修改</span>;
  return null;
}

function parseScore(raw: string): number | null {
  if (raw.trim() === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(10, n));
}

export function ComparisonMatrix({ project, update, onOpenResearch }: Props) {
  const [noteFor, setNoteFor] = useState<{ alt: string; crit: string } | null>(null);
  const [editCriteria, setEditCriteria] = useState(false);
  const criteria = project.criteria;
  const missingCount =
    project.alternatives.length * criteria.filter((c) => c.is_active).length -
    project.evaluations.filter(
      (e) => e.score !== null && e.review_status === "CONFIRMED" && criteria.some((c) => c.id === e.criterion_id && c.is_active),
    ).length;
  const counts = (altId: string, critId: string) => ({
    evidence: project.evidence.filter((e) => e.alternative_id === altId && e.criterion_id === critId && e.review_status !== "REJECTED").length,
    drafts: project.score_drafts.filter((d) => d.alternative_id === altId && d.criterion_id === critId && d.review_status === "PENDING").length,
  });

  const note = noteFor ? getEvaluation(project, noteFor.alt, noteFor.crit) : undefined;
  const noteAlt = project.alternatives.find((a) => a.id === noteFor?.alt);
  const noteCrit = criteria.find((c) => c.id === noteFor?.crit);

  return (
    <section className="card space-y-3" aria-labelledby="matrix-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="matrix-title" className="section-title">
          比較矩陣 <span className="text-sm font-normal text-slate-500">評分 0–10，越高越符合你的偏好</span>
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
          ⚠ 還有 {missingCount} 格沒有已確認的評分（標示為「缺」）。缺漏不會被當作 0 分；在「只用已確認」模式下，這些方案不會進入排名。
        </p>
      )}

      {editCriteria && (
        <div className="space-y-2 rounded-lg bg-slate-50 p-3">
          {criteria.map((c) => (
            <div key={c.id} className="grid gap-2 sm:grid-cols-[1fr_2fr_2fr_auto_auto_auto] sm:items-center">
              <input aria-label="準則名稱" className="input" value={c.name} maxLength={80} onChange={(e) => update((p) => updateCriterion(p, c.id, { name: e.target.value }))} />
              <input aria-label="準則說明" className="input" value={c.description} maxLength={500} placeholder="說明" onChange={(e) => update((p) => updateCriterion(p, c.id, { description: e.target.value }))} />
              <input
                aria-label="分數方向（10 與 0 代表什麼）"
                className="input"
                value={c.score_direction_note}
                maxLength={300}
                placeholder="10 = …；0 = …"
                onChange={(e) => update((p) => updateCriterion(p, c.id, { score_direction_note: e.target.value }))}
              />
              <select aria-label="準則類型" className="input w-auto" value={c.criterion_type} onChange={(e) => update((p) => updateCriterion(p, c.id, { criterion_type: e.target.value as CriterionType }))}>
                <option value="BENEFIT">效益型</option>
                <option value="COST">成本型</option>
                <option value="DESIRABILITY">可接受度型</option>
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
            onClick={() => update((p) => addCriterion(p, { name: `新準則 ${p.criteria.length + 1}`, description: "", type: "BENEFIT", score_direction_note: "", suggested_weight: 10 }))}
          >
            ＋ 新增準則
          </button>
          <p className="text-xs text-slate-500">
            所有分數都是「越高越符合偏好」。成本型準則（學費、距離、風險）請填可接受程度：10 = 負擔最低。系統不會偷偷反轉分數；請在「分數方向」寫下 10 與 0 的意思。
          </p>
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
                <th
                  key={c.id}
                  scope="col"
                  className={`p-2 text-left align-bottom font-semibold ${c.is_active ? "" : "text-slate-400 line-through"}`}
                  title={[c.description, c.score_direction_note].filter(Boolean).join("\n")}
                >
                  {c.name}
                  {c.score_direction_note && <span className="block text-[11px] font-normal text-slate-500">{c.score_direction_note}</span>}
                  <span className="block text-xs font-normal text-slate-500">
                    {TYPE_LABEL[c.criterion_type]}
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
                  <input
                    aria-label={`${a.name} 官方網址`}
                    type="url"
                    className={`input mt-1 min-w-36 text-xs ${a.official_url && !isHttpUrl(a.official_url) ? "border-red-400" : ""}`}
                    placeholder="官方網址（選填）"
                    maxLength={500}
                    value={a.official_url ?? ""}
                    onChange={(e) => update((p) => updateAlternative(p, a.id, { official_url: e.target.value || null }))}
                  />
                </th>
                {criteria.map((c) => {
                  const ev = getEvaluation(project, a.id, c.id);
                  const confirmed = ev?.review_status === "CONFIRMED" && ev.score !== null;
                  const missing = !confirmed;
                  const { evidence, drafts } = counts(a.id, c.id);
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
                          placeholder={ev?.review_status === "UNKNOWN" ? "未知" : "缺"}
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
                      <div className="mt-1 flex flex-wrap gap-1">
                        <OriginBadge ev={ev} />
                        {ev?.review_status === "PENDING" && ev.score !== null && (
                          <button
                            type="button"
                            className="badge bg-white text-violet-800 ring-1 ring-violet-200"
                            onClick={() => update((p) => upsertEvaluation(p, a.id, c.id, { review_status: "CONFIRMED", review_action: "ACCEPT", reviewed_at: new Date().toISOString() }))}
                          >
                            確認此分數
                          </button>
                        )}
                        {(evidence > 0 || drafts > 0) && onOpenResearch && (
                          <button
                            type="button"
                            className="badge bg-sky-50 text-sky-800"
                            onClick={() => onOpenResearch(a.id, c.id)}
                            aria-label={`在研究中心查看 ${a.name} / ${c.name}：${evidence} 筆證據，${drafts} 個草稿待審`}
                          >
                            {evidence > 0 && `證據 ${evidence}`}
                            {evidence > 0 && drafts > 0 && " · "}
                            {drafts > 0 && `草稿 ${drafts} 待審`}
                          </button>
                        )}
                        {missing && c.is_active && ev?.review_status !== "UNKNOWN" && (
                          <button type="button" className="text-[11px] text-slate-500 underline" onClick={() => update((p) => markUnknown(p, a.id, c.id))}>
                            標為未知
                          </button>
                        )}
                      </div>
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
            來源網址（選填，僅接受 http/https；也可到研究中心「手動新增證據」）
            <input
              type="url"
              className={`input mt-1 ${note?.source_url && !isHttpUrl(note.source_url) ? "border-red-400" : ""}`}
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
