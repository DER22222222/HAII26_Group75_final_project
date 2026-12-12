import { useState } from "react";
import { addManualEvidence, isHttpUrl } from "../../features/evidence-review/review";
import type { Project } from "../../types/decision";
import type { EvidenceType } from "../../types/research";
import { EVIDENCE_TYPE_LABEL } from "./labels";

interface Props {
  project: Project;
  alternativeId: string;
  update: (fn: (p: Project) => Project) => void;
}

/** FR-24: the user can always add evidence by hand, with or without AI. */
export function ManualEvidenceForm({ project, alternativeId, update }: Props) {
  const [open, setOpen] = useState(false);
  const [criterionId, setCriterionId] = useState(project.criteria[0]?.id ?? "");
  const [claim, setClaim] = useState("");
  const [type, setType] = useState<EvidenceType>("FACT");
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const urlInvalid = url.trim() !== "" && !isHttpUrl(url);

  if (!open) {
    return (
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        ＋ 手動新增證據
      </button>
    );
  }

  const submit = () => {
    update((p) =>
      addManualEvidence(p, {
        alternative_id: alternativeId,
        criterion_id: criterionId || null,
        claim_text: claim,
        evidence_type: type,
        url: url.trim() || undefined,
        source_title: title,
        note,
      }),
    );
    setClaim("");
    setUrl("");
    setTitle("");
    setNote("");
    setOpen(false);
  };

  return (
    <form
      className="space-y-2 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (claim.trim() && !urlInvalid) submit();
      }}
    >
      <p className="font-semibold">手動新增證據</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-xs">
          準則
          <select className="input mt-1" value={criterionId} onChange={(e) => setCriterionId(e.target.value)}>
            {project.criteria.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value="">（一般資訊，不屬於特定準則）</option>
          </select>
        </label>
        <label className="text-xs">
          類型
          <select className="input mt-1" value={type} onChange={(e) => setType(e.target.value as EvidenceType)}>
            {Object.entries(EVIDENCE_TYPE_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="block text-xs">
        內容（必填）
        <textarea className="input mt-1 min-h-16" required maxLength={1000} value={claim} onChange={(e) => setClaim(e.target.value)} placeholder="例如：系網公告每學期宿舍費 12,000 元" />
      </label>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-xs">
          來源網址（選填，http/https）
          <input type="url" className={`input mt-1 ${urlInvalid ? "border-red-400" : ""}`} maxLength={500} value={url} onChange={(e) => setUrl(e.target.value)} aria-invalid={urlInvalid} />
          {urlInvalid && <span className="text-red-700">只接受 http 或 https 網址</span>}
        </label>
        <label className="text-xs">
          來源標題（選填）
          <input className="input mt-1" maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
      </div>
      <label className="block text-xs">
        備註（選填）
        <input className="input mt-1" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="flex gap-2">
        <button type="submit" className="btn-primary" disabled={!claim.trim() || urlInvalid}>
          新增
        </button>
        <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>
          取消
        </button>
      </div>
    </form>
  );
}
