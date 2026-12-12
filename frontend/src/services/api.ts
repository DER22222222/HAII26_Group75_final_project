import type {
  AIMeta,
  CalculationMode,
  CalculationResult,
  ChatResult,
  DecisionInput,
  DraftCriterion,
  ExplainResult,
  ParseResult,
  SensitivityResult,
} from "../types/decision";
import type { ResearchResponse, ResearchStatus } from "../types/research";

// Public build-time setting. Never put secrets in VITE_ variables: they ship to the browser.
const configured = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
export const API_BASE = (configured || (import.meta.env.DEV ? "http://localhost:8000" : "")).replace(/\/$/, "");
export const apiAvailable = API_BASE !== "";

const LANGUAGE = "zh-TW";
const TIMEOUT_MS = 70_000; // free hosts may need ~30-60 s to wake up
const RESEARCH_TIMEOUT_MS = 150_000; // search + extraction

export class ApiError extends Error {
  constructor(
    message: string,
    public status?: number,
    public retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit, timeoutMs = TIMEOUT_MS): Promise<T> {
  if (!apiAvailable) throw new ApiError("尚未設定後端網址（VITE_API_BASE_URL），AI 功能停用；決策計算仍可正常使用。");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE}/api/v1${path}`, {
      ...init,
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      const detail = body?.detail && typeof body.detail === "object" && !Array.isArray(body.detail) ? body.detail : body;
      const message =
        typeof detail?.message === "string"
          ? detail.message
          : res.status === 422
            ? "資料驗證失敗，請檢查輸入內容。"
            : `後端回應錯誤（HTTP ${res.status}）。`;
      const retry = Number(detail?.retry_after_seconds ?? res.headers.get("Retry-After"));
      throw new ApiError(message, res.status, Number.isFinite(retry) && retry > 0 ? retry : undefined);
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if ((e as Error).name === "AbortError") throw new ApiError("後端回應逾時。免費主機可能正在喚醒，請稍後再試。");
    throw new ApiError("無法連線到後端。免費主機可能正在喚醒或暫時離線；決策計算不受影響。");
  } finally {
    clearTimeout(timer);
  }
}

const post = <T>(path: string, body: unknown, timeoutMs?: number) =>
  request<T>(path, { method: "POST", body: JSON.stringify(body) }, timeoutMs);

export interface EvidenceRefPayload {
  id: string;
  alternative_id: string;
  criterion_id: string | null;
  claim_text: string;
  evidence_type: string;
  source_titles: string[];
}

export interface ResearchRequestPayload {
  alternative: { id: string; name: string; description: string; official_url: string | null };
  criteria: { id: string; name: string; description: string; criterion_type: string; score_direction_note: string }[];
  decision_context: string | null;
  user_research_interest: string | null;
  locale: string;
  prefer_official_sources: boolean;
  include_score_drafts: boolean;
  force_refresh: boolean;
}

export interface ServerProjectSummary {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export const api = {
  health: () => request<{ status: string; version: string }>("/health"),
  aiStatus: () => request<{ provider: string; model: string; configured: boolean }>("/ai/status"),
  calculate: (project: DecisionInput, mode: CalculationMode) => post<CalculationResult>("/calculate", { ...project, mode }),
  sensitivity: (project: DecisionInput, mode: CalculationMode) => post<SensitivityResult>("/sensitivity", { ...project, mode }),
  parse: (description: string) => post<{ draft: ParseResult; meta: AIMeta }>("/ai/parse", { description, language: LANGUAGE }),
  suggestCriteria: (project: DecisionInput) =>
    post<{ suggestions: { criteria: DraftCriterion[] }; meta: AIMeta }>("/ai/suggest-criteria", { project, language: LANGUAGE }),
  explain: (project: DecisionInput, mode: CalculationMode, evidence: EvidenceRefPayload[]) =>
    post<{ explanation: ExplainResult; calculation: CalculationResult | null; meta: AIMeta }>("/ai/explain", {
      project,
      mode,
      evidence,
      language: LANGUAGE,
    }),
  chat: (project: DecisionInput, mode: CalculationMode, messages: { role: "user" | "assistant"; content: string }[]) =>
    post<{ result: ChatResult; meta: AIMeta }>("/ai/chat", { project, mode, messages, language: LANGUAGE }),
  researchStatus: () => request<ResearchStatus>("/research/status"),
  research: (payload: ResearchRequestPayload) => post<ResearchResponse>("/research", payload, RESEARCH_TIMEOUT_MS),
  // Docker local mode only (SQLite volume).
  storageStatus: () => request<{ server_storage: boolean }>("/storage/status"),
  listServerProjects: () => request<ServerProjectSummary[]>("/projects"),
  getServerProject: (id: string) => request<{ id: string; document: Record<string, unknown> }>(`/projects/${encodeURIComponent(id)}`),
  createServerProject: (id: string, document: unknown) => post<{ id: string }>("/projects", { id, document }),
  updateServerProject: (id: string, document: unknown) =>
    request<{ id: string }>(`/projects/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify({ document }) }),
  deleteServerProject: (id: string) => request<void>(`/projects/${encodeURIComponent(id)}`, { method: "DELETE" }),
};
