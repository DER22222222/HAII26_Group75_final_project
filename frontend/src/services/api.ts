import type {
  AIMeta,
  CalculationResult,
  ChatResult,
  DecisionInput,
  ExplainResult,
  ParseResult,
  SensitivityResult,
  DraftCriterion,
} from "../types/decision";

// Public build-time setting. Never put secrets in VITE_ variables: they ship to the browser.
const configured = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
export const API_BASE = (configured || (import.meta.env.DEV ? "http://localhost:8000" : "")).replace(/\/$/, "");
export const apiAvailable = API_BASE !== "";

const LANGUAGE = "zh-TW";
const TIMEOUT_MS = 70_000; // free hosts may need ~30-60 s to wake up

export class ApiError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  if (!apiAvailable) throw new ApiError("尚未設定後端網址（VITE_API_BASE_URL），AI 功能停用；決策計算仍可正常使用。");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE}/api/v1${path}`, {
      ...init,
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      const message =
        typeof body?.message === "string"
          ? body.message
          : res.status === 422
            ? "資料驗證失敗，請檢查輸入內容。"
            : `後端回應錯誤（HTTP ${res.status}）。`;
      throw new ApiError(message, res.status);
    }
    return (await res.json()) as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if ((e as Error).name === "AbortError") throw new ApiError("後端回應逾時。免費主機可能正在喚醒，請稍後再試。");
    throw new ApiError("無法連線到後端。免費主機可能正在喚醒或暫時離線；決策計算不受影響。");
  } finally {
    clearTimeout(timer);
  }
}

const post = <T>(path: string, body: unknown) => request<T>(path, { method: "POST", body: JSON.stringify(body) });

export const api = {
  health: () => request<{ status: string; version: string }>("/health"),
  aiStatus: () => request<{ provider: string; model: string; configured: boolean }>("/ai/status"),
  calculate: (project: DecisionInput) => post<CalculationResult>("/calculate", project),
  sensitivity: (project: DecisionInput) => post<SensitivityResult>("/sensitivity", project),
  parse: (description: string) => post<{ draft: ParseResult; meta: AIMeta }>("/ai/parse", { description, language: LANGUAGE }),
  suggestCriteria: (project: DecisionInput) =>
    post<{ suggestions: { criteria: DraftCriterion[] }; meta: AIMeta }>("/ai/suggest-criteria", { project, language: LANGUAGE }),
  explain: (project: DecisionInput) =>
    post<{ explanation: ExplainResult; calculation: CalculationResult | null; meta: AIMeta }>("/ai/explain", {
      project,
      language: LANGUAGE,
    }),
  chat: (project: DecisionInput, messages: { role: "user" | "assistant"; content: string }[]) =>
    post<{ result: ChatResult; meta: AIMeta }>("/ai/chat", { project, messages, language: LANGUAGE }),
};
