import { useState } from "react";
import { addCriterion, toDecisionInput } from "../features/decision/mutations";
import { api, ApiError } from "../services/api";
import type { AIMeta, Project } from "../types/decision";
import { AINotice } from "./AINotice";

interface Props {
  project: Project;
  update: (fn: (p: Project) => Project) => void;
}

/** AI-proposed criteria wait here until the user adopts or rejects each one (US-02). */
export function CriteriaSuggestions({ project, update }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [meta, setMeta] = useState<AIMeta | null>(null);

  const ask = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.suggestCriteria(toDecisionInput(project));
      setMeta(res.meta);
      update((p) => ({ ...p, pending_criteria: res.suggestions.criteria }));
      if (res.suggestions.criteria.length === 0) setError("AI 沒有找到明顯被遺漏的準則。");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "取得建議失敗");
    } finally {
      setLoading(false);
    }
  };

  const remove = (i: number) => (p: Project) => ({ ...p, pending_criteria: p.pending_criteria.filter((_, j) => j !== i) });

  return (
    <section className="card space-y-2" aria-labelledby="suggest-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="suggest-title" className="section-title">
          我是否漏掉了什麼？
        </h2>
        <button type="button" className="btn-secondary" disabled={loading} onClick={ask}>
          {loading ? "思考中…" : "請 AI 建議其他準則"}
        </button>
      </div>
      {error && <p className="text-sm text-slate-600">{error}</p>}
      {meta && project.pending_criteria.length > 0 && <AINotice meta={meta} />}
      <ul className="space-y-2">
        {project.pending_criteria.map((c, i) => (
          <li key={`${c.name}-${i}`} className="flex flex-wrap items-center gap-2 rounded-lg border border-violet-200 bg-violet-50 p-2 text-sm">
            <span className="badge bg-white text-violet-800 ring-1 ring-violet-200">AI 建議</span>
            <span className="font-semibold">{c.name}</span>
            <span className="flex-1 text-xs text-slate-700">{c.description}</span>
            <button type="button" className="btn-primary py-1 text-xs" onClick={() => update((p) => remove(i)(addCriterion(p, c, "ai")))}>
              採用
            </button>
            <button type="button" className="btn-ghost py-1 text-xs" onClick={() => update(remove(i))}>
              不需要
            </button>
          </li>
        ))}
      </ul>
      {project.pending_criteria.length > 0 && <p className="text-xs text-slate-500">採用後該準則會加入矩陣，各方案的評分預設為「缺」，需要你自行填寫。</p>}
    </section>
  );
}
