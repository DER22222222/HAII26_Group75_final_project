import { useState } from "react";
import { deleteEvidence, isHttpUrl, reviewEvidence } from "../../features/evidence-review/review";
import type { Project } from "../../types/decision";
import type { EvidenceItem } from "../../types/research";
import { EVIDENCE_TYPE_LABEL, fmtDate, LEVEL_LABEL, REVIEW_LABEL, SOURCE_TYPE_LABEL, STATUS_LABEL } from "./labels";

interface Props {
  item: EvidenceItem;
  project: Project;
  update: (fn: (p: Project) => Project) => void;
}

export function EvidenceCard({ item, project, update }: Props) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(item.claim_text);
  const sources = item.source_ids.map((id) => project.sources.find((s) => s.id === id)).filter((s) => !!s);
  const review = REVIEW_LABEL[item.review_status];
  const isUser = item.extracted_by === "user";

  return (
    <article
      className={`space-y-2 rounded-lg border p-3 text-sm ${item.review_status === "REJECTED" ? "border-dashed border-slate-300 opacity-60" : "border-slate-200"}`}
      aria-label="證據"
    >
      <div className="flex flex-wrap items-center gap-1">
        <span className={`badge ${review.cls}`}>{review.text}</span>
        <span className="badge bg-slate-100 text-slate-700">{EVIDENCE_TYPE_LABEL[item.evidence_type]}</span>
        {item.status === "CONFLICT" && <span className={`badge ${STATUS_LABEL.CONFLICT.cls}`}>與其他來源衝突</span>}
        {isUser ? (
          <span className="badge bg-sky-50 text-sky-800">你新增的</span>
        ) : (
          <span className="badge bg-violet-50 text-violet-800">AI 擷取</span>
        )}
      </div>

      {editing ? (
        <div className="space-y-2">
          <label className="block text-xs">
            修改陳述（原始擷取內容會保留）
            <textarea className="input mt-1 min-h-16" maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn-primary"
              disabled={!text.trim()}
              onClick={() => {
                update((p) => reviewEvidence(p, item.id, "EDIT", { claimText: text }));
                setEditing(false);
              }}
            >
              儲存並確認
            </button>
            <button type="button" className="btn-ghost" onClick={() => setEditing(false)}>
              取消
            </button>
          </div>
        </div>
      ) : (
        <p className="text-slate-900">{item.claim_text}</p>
      )}
      {item.original_claim_text && item.original_claim_text !== item.claim_text && (
        <p className="text-xs text-slate-500">原始擷取：{item.original_claim_text}</p>
      )}
      {item.confidence_note && <p className="text-xs text-slate-600">備註：{item.confidence_note}</p>}

      {!isUser && (
        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
          <div>
            <dt className="inline">與準則的相關性（AI 判斷）：</dt>
            <dd className="inline font-medium">{item.relevance ? LEVEL_LABEL[item.relevance] : "未提供"}</dd>
          </div>
          <div>
            <dt className="inline">來源品質（依來源類型）：</dt>
            <dd className="inline font-medium">{item.source_quality ? LEVEL_LABEL[item.source_quality] : "未提供"}</dd>
          </div>
        </dl>
      )}

      <ul className="space-y-1">
        {sources.length === 0 && <li className="text-xs text-slate-500">沒有附上來源網址。</li>}
        {sources.map((s) => (
          <li key={s.id} className="rounded-md bg-slate-50 p-2 text-xs">
            <p className="font-medium text-slate-800">
              {isHttpUrl(s.url) ? (
                <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="text-indigo-700 underline">
                  {s.title || s.domain || s.url} ↗
                </a>
              ) : (
                s.title || s.domain
              )}
            </p>
            <p className="text-slate-600">
              {s.domain ?? "網域不明"} · {SOURCE_TYPE_LABEL[s.source_type]} · 取得時間 {fmtDate(s.retrieved_at)} · 發布日期 {s.published_at ? fmtDate(s.published_at) : "未提供"}
            </p>
            {s.content_summary && <p className="mt-1 line-clamp-3 text-slate-500">「{s.content_summary}」</p>}
          </li>
        ))}
      </ul>

      {!editing && (
        <div className="flex flex-wrap gap-2 pt-1">
          {item.review_status !== "CONFIRMED" && (
            <button type="button" className="btn-secondary" onClick={() => update((p) => reviewEvidence(p, item.id, "ACCEPT"))}>
              接受
            </button>
          )}
          <button type="button" className="btn-ghost" onClick={() => setEditing(true)}>
            編輯
          </button>
          {item.review_status !== "REJECTED" && (
            <button type="button" className="btn-ghost text-red-700" onClick={() => update((p) => reviewEvidence(p, item.id, "REJECT"))}>
              拒絕
            </button>
          )}
          {item.review_status === "PENDING" && (
            <button type="button" className="btn-ghost" onClick={() => update((p) => reviewEvidence(p, item.id, "NEEDS_CLARIFICATION"))}>
              需要釐清
            </button>
          )}
          {isUser && (
            <button type="button" className="btn-ghost text-red-700" onClick={() => confirm("刪除這筆證據？") && update((p) => deleteEvidence(p, item.id))}>
              刪除
            </button>
          )}
        </div>
      )}
    </article>
  );
}
