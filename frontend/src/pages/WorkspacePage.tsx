import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { AssistantPanel } from "../components/AssistantPanel";
import { ComparisonMatrix } from "../components/ComparisonMatrix";
import { CriteriaSuggestions } from "../components/CriteriaSuggestions";
import { ExplanationPanel } from "../components/ExplanationPanel";
import { RankingPanel } from "../components/RankingPanel";
import { ResearchCenter } from "../components/research/ResearchCenter";
import { ServerStorage } from "../components/ServerStorage";
import { SensitivityPanel } from "../components/SensitivityPanel";
import { WeightPanel } from "../components/WeightPanel";
import { sensitivity, tryCalculate } from "../features/decision/engine";
import { resetToBaseline } from "../features/decision/mutations";
import { exportProject, updateProject, useProject } from "../features/decision/store";
import { pendingReviewCount } from "../features/evidence-review/review";
import type { Project } from "../types/decision";

/** Full export: decision data plus sources, evidence, drafts and review history (SSD 12.7). */
function download(project: Project) {
  const blob = new Blob([exportProject(project)], { type: "application/json" });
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
  const [tab, setTab] = useState<"decide" | "research">("decide");
  const [focus, setFocus] = useState<{ alt: string; crit: string } | null>(null);
  const mode = project?.calculation_mode ?? "CONFIRMED_ONLY";

  useEffect(() => {
    if (!focus) window.scrollTo({ top: 0 });
  }, [tab, focus]);

  // Deterministic, in-browser recalculation on every change: no AI call needed (FR-07, NFR-01).
  const { result, error } = useMemo(() => (project ? tryCalculate(project, mode) : { result: null, error: null }), [project, mode]);
  const baseline = useMemo(() => (project ? tryCalculate(resetToBaseline(project), mode).result : null), [project, mode]);
  const sens = useMemo(() => {
    if (!project || !result) return null;
    try {
      return sensitivity(project, 100, 40, mode);
    } catch {
      return null;
    }
  }, [project, result, mode]);
  const pending = project ? pendingReviewCount(project) : 0;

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
        <div className="flex flex-wrap gap-2">
          <ServerStorage project={project} update={update} />
          <button type="button" className="btn-ghost" onClick={() => download(project)} title="包含來源、證據與審核紀錄">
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
      <div role="tablist" aria-label="工作區分頁" className="flex gap-1 border-b border-slate-200">
        {(
          [
            ["decide", "決策工作區"],
            ["research", "研究中心"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`-mb-px rounded-t-md border-b-2 px-4 py-2 text-sm font-semibold ${tab === key ? "border-indigo-700 text-indigo-800" : "border-transparent text-slate-600 hover:text-slate-900"}`}
            onClick={() => setTab(key)}
          >
            {label}
            {key === "research" && pending > 0 && (
              <span className="ml-2 rounded-full bg-violet-600 px-2 py-0.5 text-xs text-white" aria-label={`${pending} 項待審核`}>
                {pending}
              </span>
            )}
          </button>
        ))}
      </div>

      {tab === "research" && <ResearchCenter project={project} update={update} focus={focus} />}

      {tab === "decide" && result && result.warnings.length > 0 && (
        <ul className="space-y-1 rounded-lg bg-amber-50 p-2 text-sm text-amber-900 ring-1 ring-amber-200" role="status">
          {result.warnings.map((w) => (
            <li key={w}>⚠ {w}</li>
          ))}
        </ul>
      )}

      {/* Desktop: assistant | matrix | weights + ranking (SSD 6.2). Stacks on smaller screens. */}
      <div hidden={tab !== "decide"} className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-[320px_minmax(0,1fr)_340px] lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="order-3 lg:col-span-2 xl:order-1 xl:col-span-1">
          <AssistantPanel project={project} update={update} />
        </div>
        <div className="order-1 min-w-0 space-y-4 xl:order-2">
          <ComparisonMatrix
            project={project}
            update={update}
            onOpenResearch={(alt, crit) => {
              setFocus({ alt, crit });
              setTab("research");
            }}
          />
          <CriteriaSuggestions project={project} update={update} />
        </div>
        <div className="order-2 space-y-4 xl:order-3">
          <WeightPanel project={project} result={result} update={update} />
          <RankingPanel
            result={result}
            baseline={baseline}
            errorMessage={error?.message ?? null}
            mode={mode}
            onModeChange={(m) => update((p) => ({ ...p, calculation_mode: m }))}
            pendingScoreDrafts={project.score_drafts.filter((d) => d.review_status === "PENDING" || d.review_status === "NEEDS_CLARIFICATION").length}
          />
        </div>
      </div>

      <ExplanationPanel project={project} canCalculate={!!result} update={update} />
      <SensitivityPanel project={project} sensitivity={sens} />
      </div>
    </div>
  );
}
