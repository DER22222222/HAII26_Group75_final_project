import { useState } from "react";
import { getEvaluation } from "../../features/decision/mutations";
import { reviewScoreDraft } from "../../features/evidence-review/review";
import type { Project } from "../../types/decision";
import type { ScoreDraft } from "../../types/research";
import { REVIEW_LABEL } from "./labels";

interface Props {
  draft: ScoreDraft;
  project: Project;
  update: (fn: (p: Project) => Project) => void;
}

export function ScoreDraftCard({ draft, project, update }: Props) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(draft.value));
  const criterion = project.criteria.find((c) => c.id === draft.criterion_id);
  const current = getEvaluation(project, draft.alternative_id, draft.criterion_id);
  const linked = draft.evidence_ids.map((id) => project.evidence.find((e) => e.id === id)).filter((e) => !!e);
  const review = REVIEW_LABEL[draft.review_status];
  const pending = draft.review_status === "PENDING" || draft.review_status === "NEEDS_CLARIFICATION";
  const parsed = Number(value);
  const valid = value.trim() !== "" && Number.isFinite(parsed) && parsed >= 0 && parsed <= 10;

  return (
    <article className="space-y-2 rounded-lg border-2 border-dashed border-violet-300 bg-violet-50/40 p-3 text-sm" aria-label="AI 評分草稿">
      <div className="flex flex-wrap items-center gap-2">
        <span className="badge bg-violet-100 text-violet-900">AI 評分草稿</span>
        <span className={`badge ${review.cls}`}>{review.text}</span>
        {pending && <span className="text-xs text-violet-800">未審核前不會進入排名</span>}
      </div>
      <p className="flex items-baseline gap-2">
        <span className="text-3xl font-bold tabular-nums text-violet-900">{draft.value}</span>
        <span className="text-slate-500">/ 10</span>
        {draft.edited_value != null && <span className="text-sm text-slate-700">→ 你改為 {draft.edited_value}</span>}
      </p>
      <p className="text-xs text-slate-600">分數方向：{criterion?.score_direction_note || "10 = 最符合偏好；0 = 最不符合"}</p>
      <p>
        <span className="font-semibold">理由：</span>
        {draft.rationale}
      </p>
      {linked.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-slate-700">依據的證據</p>
          <ul className="list-disc pl-5 text-xs text-slate-700">
            {linked.map((e) => (
              <li key={e.id}>
                {e.claim_text}
                <span className="ml-1 text-slate-500">（{REVIEW_LABEL[e.review_status].text}）</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {draft.limitations.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-slate-700">限制</p>
          <ul className="list-disc pl-5 text-xs text-slate-700">
            {draft.limitations.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        </div>
      )}
      {current?.review_status === "CONFIRMED" && current.score !== null && pending && (
        <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-900">
          你目前已確認的分數是 {current.score}。AI 不會自動改動它；只有你按「接受」或「修改分數」才會取代。
        </p>
      )}

      {pending && !editing && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" onClick={() => update((p) => reviewScoreDraft(p, draft.id, "ACCEPT"))}>
            接受 {draft.value} 分
          </button>
          <button type="button" className="btn-secondary" onClick={() => setEditing(true)}>
            修改分數
          </button>
          <button type="button" className="btn-ghost text-red-700" onClick={() => update((p) => reviewScoreDraft(p, draft.id, "REJECT"))}>
            拒絕
          </button>
          {draft.review_status === "PENDING" && (
            <button type="button" className="btn-ghost" onClick={() => update((p) => reviewScoreDraft(p, draft.id, "NEEDS_CLARIFICATION"))}>
              需要釐清
            </button>
          )}
          <button type="button" className="btn-ghost" onClick={() => update((p) => reviewScoreDraft(p, draft.id, "MARK_UNKNOWN"))}>
            標為未知
          </button>
        </div>
      )}
      {editing && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs">
            你的分數（0–10）
            <input type="number" min={0} max={10} step={0.5} className="input mt-1 w-24" value={value} onChange={(e) => setValue(e.target.value)} />
          </label>
          <button
            type="button"
            className="btn-primary"
            disabled={!valid}
            onClick={() => {
              update((p) => reviewScoreDraft(p, draft.id, "EDIT", { value: parsed }));
              setEditing(false);
            }}
          >
            確認修改
          </button>
          <button type="button" className="btn-ghost" onClick={() => setEditing(false)}>
            取消
          </button>
        </div>
      )}
    </article>
  );
}
