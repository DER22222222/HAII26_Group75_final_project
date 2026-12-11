import { useCallback, useMemo } from "react";
import { Link, useParams } from "react-router-dom";
import { AssistantPanel } from "../components/AssistantPanel";
import { ComparisonMatrix } from "../components/ComparisonMatrix";
import { CriteriaSuggestions } from "../components/CriteriaSuggestions";
import { ExplanationPanel } from "../components/ExplanationPanel";
import { RankingPanel } from "../components/RankingPanel";
import { SensitivityPanel } from "../components/SensitivityPanel";
import { WeightPanel } from "../components/WeightPanel";
import { sensitivity, tryCalculate } from "../features/decision/engine";
import { resetToBaseline, toDecisionInput } from "../features/decision/mutations";
import { updateProject, useProject } from "../features/decision/store";
import type { Project } from "../types/decision";

function download(project: Project) {
  const blob = new Blob([JSON.stringify(toDecisionInput(project), null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${project.title || "decision"}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function WorkspacePage() {
  const { id } = useParams();
  const project = useProject(id);
  const update = useCallback((fn: (p: Project) => Project) => id && updateProject(id, fn), [id]);

  // Deterministic, in-browser recalculation on every change: no AI call needed (FR-07, NFR-01).
  const { result, error } = useMemo(() => (project ? tryCalculate(project) : { result: null, error: null }), [project]);
  const baseline = useMemo(() => (project ? tryCalculate(resetToBaseline(project)).result : null), [project]);
  const sens = useMemo(() => {
    if (!project || !result) return null;
    try {
      return sensitivity(project);
    } catch {
      return null;
    }
  }, [project, result]);

  if (!project) {
    return (
      <p className="card">
        找不到這個專案（專案只存在建立它的瀏覽器中）。<Link to="/" className="text-indigo-700 underline">回首頁</Link>
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <label htmlFor="title" className="sr-only">
            決策標題
          </label>
          <input
            id="title"
            className="w-full rounded-md border border-transparent bg-transparent px-1 text-2xl font-bold hover:border-slate-300 focus:border-indigo-600"
            value={project.title}
            maxLength={120}
            onChange={(e) => update((p) => ({ ...p, title: e.target.value }))}
          />
          <label htmlFor="problem" className="sr-only">
            問題描述
          </label>
          <textarea
            id="problem"
            rows={1}
            className="w-full resize-y rounded-md border border-transparent bg-transparent px-1 text-sm text-slate-600 hover:border-slate-300 focus:border-indigo-600"
            value={project.problem_statement}
            maxLength={2000}
            placeholder="描述這個決策…"
            onChange={(e) => update((p) => ({ ...p, problem_statement: e.target.value }))}
          />
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn-ghost" onClick={() => download(project)}>
            匯出 JSON
          </button>
          <Link to="/" className="btn-secondary">
            所有專案
          </Link>
        </div>
      </div>

      {project.is_demo && (
        <p className="rounded-lg bg-sky-50 p-2 text-sm text-sky-900 ring-1 ring-sky-200">
          ℹ 這是示範專案：學校名稱與分數皆為<strong>虛構資料</strong>，僅用於展示互動流程。
        </p>
      )}
      {result && result.warnings.length > 0 && (
        <ul className="space-y-1 rounded-lg bg-amber-50 p-2 text-sm text-amber-900 ring-1 ring-amber-200" role="status">
          {result.warnings.map((w) => (
            <li key={w}>⚠ {w}</li>
          ))}
        </ul>
      )}

      {/* Desktop: assistant | matrix | weights + ranking (SSD 6.2). Stacks on smaller screens. */}
      <div className="grid gap-4 xl:grid-cols-[320px_minmax(0,1fr)_340px] lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="order-3 lg:col-span-2 xl:order-1 xl:col-span-1">
          <AssistantPanel project={project} update={update} />
        </div>
        <div className="order-1 min-w-0 space-y-4 xl:order-2">
          <ComparisonMatrix project={project} update={update} />
          <CriteriaSuggestions project={project} update={update} />
        </div>
        <div className="order-2 space-y-4 xl:order-3">
          <WeightPanel project={project} result={result} update={update} />
          <RankingPanel result={result} baseline={baseline} errorMessage={error?.message ?? null} />
        </div>
      </div>

      <ExplanationPanel project={project} canCalculate={!!result} update={update} />
      <SensitivityPanel project={project} sensitivity={sens} />
    </div>
  );
}
