import { useState } from "react";
import { modelKey, toDecisionInput } from "../features/decision/mutations";
import { now } from "../features/decision/store";
import { confirmedEvidenceRefs } from "../features/evidence-review/review";
import { api, ApiError } from "../services/api";
import type { Project } from "../types/decision";
import { AINotice } from "./AINotice";

interface Props {
  project: Project;
  canCalculate: boolean;
  update: (fn: (p: Project) => Project) => void;
}

function List({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <h3 className="text-sm font-semibold text-slate-800">{title}</h3>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">
        {items.map((t, i) => (
          <li key={i}>{t}</li>
        ))}
      </ul>
    </div>
  );
}

export function ExplanationPanel({ project, canCalculate, update }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stored = project.explanation;
  const stale = stored && stored.weights_key !== modelKey(project);

  const run = async () => {
    setLoading(true);
    setError(null);
    const key = modelKey(project);
    try {
      const res = await api.explain(toDecisionInput(project), project.calculation_mode, confirmedEvidenceRefs(project));
      update((p) => ({ ...p, explanation: { result: res.explanation, meta: res.meta, weights_key: key, created_at: now() } }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "產生說明失敗");
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="card space-y-3" aria-labelledby="explain-title" aria-busy={loading}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="explain-title" className="section-title">
          AI 解讀
        </h2>
        <button type="button" className="btn-primary" disabled={loading || !canCalculate} onClick={run}>
          {loading ? "AI 解讀中…" : stored ? "依目前設定重新解讀" : "請 AI 解讀目前結果"}
        </button>
      </div>
      {error && (
        <p className="rounded-md bg-red-50 p-2 text-sm text-red-800" role="alert">
          {error}
        </p>
      )}
      {!stored && !error && (
        <p className="text-sm text-slate-600">AI 會根據目前的權重、評分與決策引擎算出的結果，說明第一名的理由、取捨與可能讓排名翻轉的條件。</p>
      )}
      {stored && (
        <div className={`space-y-3 ${stale ? "opacity-70" : ""}`}>
          {stale && (
            <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-900" role="status">
              ⚠ 你在這份說明產生後調整過權重或評分，說明可能已過時。
            </p>
          )}
          <AINotice meta={stored.meta} />
          <p className="text-sm leading-relaxed">{stored.result.summary}</p>
          <div className="grid gap-3 md:grid-cols-2">
            <List title="領先的理由" items={stored.result.leader_reasons} />
            <List title="取捨與弱點" items={stored.result.trade_offs} />
            <List title="什麼情況下排名會改變" items={stored.result.reversal_notes} />
            <List title="不確定性與缺漏" items={stored.result.uncertainty_notes} />
          </div>
          <List title="給你的反思問題" items={stored.result.reflection_questions} />
          <p className="text-xs text-slate-500">
            所有分數與門檻值由決策引擎計算，AI 只負責用文字說明。最終決定由你做出。產生時間：
            {new Date(stored.created_at).toLocaleString("zh-TW")}
          </p>
        </div>
      )}
    </section>
  );
}
