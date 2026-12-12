import { useEffect, useMemo, useRef, useState } from "react";
import { newId, now } from "../../features/decision/store";
import { isHttpUrl, mergeResearch, upsertJob } from "../../features/evidence-review/review";
import { api, ApiError, apiAvailable, type ResearchRequestPayload } from "../../services/api";
import type { Project } from "../../types/decision";
import type { ResearchJob, ResearchStatus } from "../../types/research";
import { EvidenceCard } from "./EvidenceCard";
import { fmtDate, JOB_LABEL, STATUS_LABEL } from "./labels";
import { ManualEvidenceForm } from "./ManualEvidenceForm";
import { ScoreDraftCard } from "./ScoreDraftCard";

const MAX_CRITERIA = 6;

interface Props {
  project: Project;
  update: (fn: (p: Project) => Project) => void;
  focus: { alt: string; crit: string } | null;
}

interface Options {
  shareContext: boolean;
  preferOfficial: boolean;
  scoreDrafts: boolean;
}

/** Exponential backoff for user-initiated retries, never shorter than the server's Retry-After. */
function backoffSeconds(attempt: number, retryAfter: number | null) {
  return Math.max(retryAfter ?? 0, Math.min(300, 5 * 2 ** Math.max(0, attempt - 1)));
}

function useNow(active: boolean) {
  const [t, setT] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setT(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  // The stored tick can be stale right after a countdown starts; never count from the past.
  return Math.max(t, Date.now());
}

export function ResearchCenter({ project, update, focus }: Props) {
  const [status, setStatus] = useState<ResearchStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [altId, setAltId] = useState(focus?.alt ?? project.alternatives[0]?.id ?? "");
  const active = project.criteria.filter((c) => c.is_active);
  const [selected, setSelected] = useState<string[]>(() => (focus ? [focus.crit] : active.slice(0, MAX_CRITERIA).map((c) => c.id)));
  const [opts, setOpts] = useState<Options>({ shareContext: false, preferOfficial: true, scoreDrafts: true });
  const [running, setRunning] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const focusRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!apiAvailable) {
      setStatusError("尚未設定後端網址，無法進行線上研究；你仍可手動新增證據。");
      return;
    }
    api
      .researchStatus()
      .then(setStatus)
      .catch((e) => setStatusError(e instanceof ApiError ? e.message : "無法取得研究服務狀態。"));
  }, []);

  useEffect(() => {
    if (!focus) return;
    setAltId(focus.alt);
    // Wait for the selected alternative's results to render, then scroll to the cell's section.
    const t = setTimeout(() => {
      const target = document.getElementById(`research-${focus.alt}-${focus.crit}`) ?? focusRef.current;
      target?.scrollIntoView({ block: "start", behavior: "smooth" });
    }, 50);
    return () => clearTimeout(t);
  }, [focus]);

  const alt = project.alternatives.find((a) => a.id === altId);
  const jobs = project.research_jobs.filter((j) => j.alternative_id === altId);
  const waiting = jobs.some((j) => j.next_retry_at && Date.parse(j.next_retry_at) > Date.now());
  const clock = useNow(waiting);
  const enabled = !!status?.enabled;
  const usesTavily = status?.provider?.startsWith("tavily") ?? false;
  const tooMany = selected.length > MAX_CRITERIA;

  const buildPayload = (criteriaIds: string[], forceRefresh: boolean): ResearchRequestPayload | null => {
    if (!alt) return null;
    const criteria = project.criteria.filter((c) => criteriaIds.includes(c.id));
    return {
      alternative: {
        id: alt.id,
        name: alt.name.slice(0, 80),
        description: alt.description.slice(0, 500),
        official_url: alt.official_url && isHttpUrl(alt.official_url) ? alt.official_url.trim() : null,
      },
      criteria: criteria.map((c) => ({
        id: c.id,
        name: c.name.slice(0, 80),
        description: c.description.slice(0, 500),
        criterion_type: c.criterion_type,
        score_direction_note: c.score_direction_note.slice(0, 200),
      })),
      // Personal context is sent only when the user opts in (SSD 8.1).
      decision_context: opts.shareContext ? project.problem_statement.slice(0, 500) || null : null,
      user_research_interest: opts.shareContext ? project.user_context.slice(0, 500) || null : null,
      locale: "zh-TW",
      prefer_official_sources: opts.preferOfficial,
      include_score_drafts: opts.scoreDrafts && !!status?.score_drafts_enabled,
      force_refresh: forceRefresh,
    };
  };

  const run = async (criteriaIds: string[], opts2: { forceRefresh?: boolean; previous?: ResearchJob } = {}) => {
    const payload = buildPayload(criteriaIds, !!opts2.forceRefresh);
    if (!payload || running) return;
    const jobId = opts2.previous?.id ?? `job_${newId()}`;
    const attempt = (opts2.previous?.attempt ?? 0) + 1;
    const placeholder: ResearchJob = {
      id: jobId,
      alternative_id: payload.alternative.id,
      requested_criteria: criteriaIds,
      provider: status?.provider ?? "",
      model: status?.model ?? "",
      status: "RUNNING",
      error_code: null,
      error_message_safe: null,
      retry_after_seconds: null,
      started_at: now(),
      completed_at: null,
      cached: false,
      retrieved_at: null,
      attempt,
      next_retry_at: null,
    };
    setRunning(jobId);
    setMessage(null);
    update((p) => upsertJob(p, placeholder));
    try {
      const res = await api.research(payload);
      const failed = res.job.status !== "COMPLETED";
      const job = {
        ...res.job,
        id: jobId,
        attempt,
        next_retry_at: failed ? new Date(Date.now() + backoffSeconds(attempt, res.job.retry_after_seconds) * 1000).toISOString() : null,
      };
      update((p) => mergeResearch(p, { ...res, job }, jobId));
      if (!failed) {
        const n = res.results.reduce((s, r) => s + r.evidence.length, 0);
        setMessage(res.job.cached ? `使用 ${fmtDate(res.job.retrieved_at)} 的快取結果，共 ${n} 筆證據待審核。` : `完成：${n} 筆證據待審核。`);
      }
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError("研究請求失敗。");
      const limited = err.status === 429;
      update((p) =>
        upsertJob(p, {
          ...placeholder,
          status: limited ? "RATE_LIMITED" : "FAILED",
          error_code: limited ? "RATE_LIMITED" : "NETWORK",
          error_message_safe: err.message,
          retry_after_seconds: err.retryAfterSeconds ?? null,
          completed_at: now(),
          next_retry_at: new Date(Date.now() + backoffSeconds(attempt, err.retryAfterSeconds ?? null) * 1000).toISOString(),
        }),
      );
    } finally {
      setRunning(null);
    }
  };

  const byCriterion = useMemo(
    () =>
      project.criteria.map((c) => ({
        criterion: c,
        result: project.research_results.find((r) => r.alternative_id === altId && r.criterion_id === c.id),
        evidence: project.evidence.filter((e) => e.alternative_id === altId && e.criterion_id === c.id),
        drafts: project.score_drafts.filter((d) => d.alternative_id === altId && d.criterion_id === c.id && d.review_status !== "CONFIRMED"),
      })),
    [project, altId],
  );
  const general = project.evidence.filter((e) => e.alternative_id === altId && e.criterion_id === null);

  if (project.alternatives.length === 0) return <p className="card">請先在決策工作區新增候選方案。</p>;

  return (
    <div className="space-y-4">
      <section className="card space-y-3" aria-labelledby="research-title">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="research-title" className="section-title">
            公開資訊研究
          </h2>
          <span className={`badge ${enabled ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-700"}`}>
            {enabled ? `搜尋服務：${status?.model ?? ""}` : statusError ? "研究服務離線" : status ? "研究服務未啟用" : "檢查中…"}
          </span>
        </div>
        <p className="text-sm text-slate-600">
          AI 會用網路搜尋找出公開資訊並附上來源。所有結果都是<strong>待審核的草稿</strong>：你接受之前，不會改動任何評分或排名。
          搜尋結果可能過時或不完整，請點開來源自行查證。
        </p>
        {(statusError || (status && !status.enabled)) && (
          <p className="rounded-md bg-slate-50 p-2 text-sm text-slate-700" role="status">
            {statusError ?? "這個伺服器沒有設定搜尋服務（需要 GEMINI_API_KEY）。"}你仍可在下方手動新增證據。
          </p>
        )}

        <details className="rounded-lg bg-sky-50 p-3 text-sm text-sky-950 ring-1 ring-sky-200" open>
          <summary className="cursor-pointer font-semibold">隱私說明：研究時會送出哪些資料？</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {usesTavily ? (
              <>
                <li>搜尋服務 Tavily 只會收到搜尋字詞：所選方案的名稱＋準則名稱（例如「某大學 研究契合度 研究領域」），以及官方網址的網域。</li>
                <li>搜尋結果與所選方案的名稱、說明、官方網址、準則名稱與說明，會送到 Google Gemini 整理成證據。</li>
              </>
            ) : (
              <li>會送到本專案後端與 Google Gemini（含 Google 搜尋）：所選方案的名稱、說明、官方網址，以及所選準則的名稱與說明。</li>
            )}
            <li>不會送出：你的評分、權重、聊天記錄或其他專案。</li>
            <li>
              只有勾選下方選項時，才會附上你的決策描述與研究興趣{usesTavily && "（只送給 Gemini 判斷契合度，不會放進搜尋字詞）"}。請不要填入身分證號、聯絡方式、健康或財務等敏感資訊。
            </li>
            <li>後端不保存你的專案，也不記錄提示內容；為了節省額度，相同的研究請求會在伺服器記憶體中快取最多 {status?.cache_ttl_hours ?? 24} 小時。</li>
            <li>{usesTavily ? "Tavily 與 Google" : "Google"} 如何處理請求資料，依其當時的 API 條款而定。</li>
            <li>使用上限：每小時 {status?.max_requests_per_hour ?? 10} 次研究。</li>
          </ul>
        </details>

        <div className="grid gap-3 md:grid-cols-2">
          <label className="text-sm">
            要研究的方案
            <select className="input mt-1" value={altId} onChange={(e) => setAltId(e.target.value)}>
              {project.alternatives.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            {alt && !alt.official_url && <span className="text-xs text-slate-500">可在比較矩陣填入官方網址，幫助搜尋優先使用官方來源。</span>}
            {alt?.official_url && !isHttpUrl(alt.official_url) && <span className="text-xs text-red-700">官方網址格式不正確，將不會送出。</span>}
          </label>
          <fieldset className="text-sm">
            <legend>要研究的準則（最多 {MAX_CRITERIA} 個）</legend>
            <div className="mt-1 flex flex-wrap gap-2">
              {active.map((c) => (
                <label key={c.id} className="flex items-center gap-1 rounded-md bg-slate-50 px-2 py-1 text-xs">
                  <input
                    type="checkbox"
                    checked={selected.includes(c.id)}
                    onChange={(e) => setSelected((s) => (e.target.checked ? [...s, c.id] : s.filter((x) => x !== c.id)))}
                  />
                  {c.name}
                </label>
              ))}
            </div>
            {tooMany && <span className="text-xs text-red-700">一次最多研究 {MAX_CRITERIA} 個準則。</span>}
          </fieldset>
        </div>

        <div className="space-y-2 text-sm">
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-1" checked={opts.shareContext} onChange={(e) => setOpts({ ...opts, shareContext: e.target.checked })} />
            <span>附上我的決策描述與研究興趣（選填，可讓「研究契合度」等準則的搜尋更精準）</span>
          </label>
          {opts.shareContext && (
            <label className="block text-xs">
              我的研究興趣（只寫研究主題即可）
              <input
                className="input mt-1"
                maxLength={500}
                value={project.user_context}
                placeholder="例如：LLM agents、人機互動"
                onChange={(e) => update((p) => ({ ...p, user_context: e.target.value }))}
              />
            </label>
          )}
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={opts.preferOfficial} onChange={(e) => setOpts({ ...opts, preferOfficial: e.target.checked })} />
            優先使用官方來源
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={opts.scoreDrafts && !!status?.score_drafts_enabled}
              disabled={!status?.score_drafts_enabled}
              onChange={(e) => setOpts({ ...opts, scoreDrafts: e.target.checked })}
            />
            證據充足時，也請 AI 提供評分草稿（需經你審核）
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" disabled={!enabled || !!running || selected.length === 0 || tooMany} onClick={() => run(selected)}>
            {running ? "研究中，可能需要 30–90 秒…" : `研究「${alt?.name ?? ""}」`}
          </button>
          <button
            type="button"
            className="btn-ghost"
            disabled={!enabled || !!running || selected.length === 0 || tooMany}
            title="忽略快取，重新搜尋（會使用額度）"
            onClick={() => run(selected, { forceRefresh: true })}
          >
            重新搜尋（略過快取）
          </button>
        </div>
        {message && (
          <p className="text-sm text-emerald-800" role="status">
            {message}
          </p>
        )}

        {jobs.length > 0 && (
          <div>
            <h3 className="text-sm font-semibold">研究紀錄</h3>
            <ul className="mt-1 space-y-1 text-xs">
              {jobs.slice(0, 6).map((j) => {
                const label = JOB_LABEL[j.status];
                const wait = j.next_retry_at ? Math.max(0, Math.ceil((Date.parse(j.next_retry_at) - clock) / 1000)) : 0;
                const names = j.requested_criteria.map((id) => project.criteria.find((c) => c.id === id)?.name ?? id).join("、");
                return (
                  <li key={j.id} className="flex flex-wrap items-center gap-2 rounded-md bg-slate-50 p-2">
                    <span className={`badge ${label.cls}`}>{label.text}</span>
                    <span className="text-slate-700">{names}</span>
                    <span className="text-slate-500">{fmtDate(j.retrieved_at ?? j.started_at)}</span>
                    {j.cached && <span className="badge bg-slate-100 text-slate-700">快取</span>}
                    {j.error_message_safe && <span className="w-full text-red-800">{j.error_message_safe}</span>}
                    {(j.status === "FAILED" || j.status === "RATE_LIMITED") && (
                      <button
                        type="button"
                        className="btn-ghost"
                        disabled={!enabled || !!running || wait > 0}
                        onClick={() => run(j.requested_criteria, { previous: j })}
                      >
                        {wait > 0 ? `${wait} 秒後可重試` : "重試"}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>

      <div ref={focusRef} className="space-y-4">
        {byCriterion.map(({ criterion, result, evidence, drafts }) => {
          if (!result && evidence.length === 0 && drafts.length === 0) return null;
          const s = result ? STATUS_LABEL[result.status] : null;
          const highlighted = focus?.alt === altId && focus.crit === criterion.id;
          return (
            <section
              key={criterion.id}
              id={`research-${altId}-${criterion.id}`}
              className={`card space-y-3 ${highlighted ? "ring-2 ring-indigo-400" : ""}`}
              aria-label={`${alt?.name} · ${criterion.name} 的研究結果`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold">{criterion.name}</h3>
                {s && (
                  <span className={`badge ${s.cls}`} title={s.hint}>
                    {s.text}
                  </span>
                )}
                {result?.cached && <span className="badge bg-slate-100 text-slate-700">快取結果</span>}
              </div>
              {s && <p className="text-xs text-slate-600">{s.hint}</p>}
              {result?.summary && <p className="text-sm text-slate-700">{result.summary}</p>}
              {result && result.limitations.length > 0 && (
                <ul className="list-disc pl-5 text-xs text-slate-600">
                  {result.limitations.map((l, i) => (
                    <li key={i}>{l}</li>
                  ))}
                </ul>
              )}
              {drafts.map((d) => (
                <ScoreDraftCard key={d.id} draft={d} project={project} update={update} />
              ))}
              <div className="grid gap-2 lg:grid-cols-2">
                {evidence.map((e) => (
                  <EvidenceCard key={e.id} item={e} project={project} update={update} />
                ))}
              </div>
            </section>
          );
        })}
        {general.length > 0 && (
          <section className="card space-y-2">
            <h3 className="font-semibold">一般資訊</h3>
            {general.map((e) => (
              <EvidenceCard key={e.id} item={e} project={project} update={update} />
            ))}
          </section>
        )}
        {alt && <ManualEvidenceForm key={alt.id} project={project} alternativeId={alt.id} update={update} />}
      </div>
    </div>
  );
}
