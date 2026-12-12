import { useEffect, useRef, useState } from "react";
import { setWeight, toDecisionInput } from "../features/decision/mutations";
import { newId, now } from "../features/decision/store";
import { api, ApiError } from "../services/api";
import type { ChatMessage, Project, SuggestionStatus } from "../types/decision";
import { AINotice } from "./AINotice";

interface Props {
  project: Project;
  update: (fn: (p: Project) => Project) => void;
}

const STARTERS = ["為什麼目前第一名是它？", "我其實比較在意生活成本", "我可能忽略了哪些面向？"];

export function AssistantPanel({ project, update }: Props) {
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const critName = (id: string) => project.criteria.find((c) => c.id === id)?.name ?? id;
  const totalWeight = project.criteria.filter((c) => c.is_active).reduce((s, c) => s + c.weight, 0) || 1;

  useEffect(() => {
    listRef.current?.lastElementChild?.scrollIntoView({ block: "nearest" });
  }, [project.chat.length]);

  const send = async (content: string) => {
    const message = content.trim();
    if (!message || loading) return;
    const userMsg: ChatMessage = { id: newId(), role: "user", content: message, created_at: now() };
    const history = [...project.chat, userMsg].slice(-12).map(({ role, content }) => ({ role, content }));
    update((p) => ({ ...p, chat: [...p.chat, userMsg] }));
    setText("");
    setLoading(true);
    setError(null);
    try {
      const res = await api.chat(toDecisionInput(project), project.calculation_mode, history);
      const reply: ChatMessage = {
        id: newId(),
        role: "assistant",
        content: res.result.reply,
        created_at: now(),
        meta: res.meta,
        clarifying_questions: res.result.clarifying_questions,
        suggestions: res.result.weight_suggestions.map((s) => ({ ...s, status: "pending" as SuggestionStatus })),
      };
      update((p) => ({ ...p, chat: [...p.chat, reply] }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "傳送失敗");
    } finally {
      setLoading(false);
    }
  };

  const resolveSuggestion = (msgId: string, index: number, status: SuggestionStatus) =>
    update((p) => {
      const msg = p.chat.find((m) => m.id === msgId);
      const s = msg?.suggestions?.[index];
      if (!msg || !s) return p;
      // Applying is an explicit user action; the AI never changes weights by itself.
      // Suggestions are normalized percentages; convert to a raw weight so the
      // computed share equals the suggestion: x / (others + x) = t.
      const others = p.criteria.filter((c) => c.is_active && c.id !== s.criterion_id).reduce((sum, c) => sum + c.weight, 0);
      const t = Math.min(s.suggested_weight, 99) / 100;
      const raw = others > 0 ? Math.round(((t * others) / (1 - t)) * 10) / 10 : s.suggested_weight;
      const next = status === "applied" ? setWeight(p, s.criterion_id, raw) : p;
      return {
        ...next,
        chat: next.chat.map((m) =>
          m.id === msgId ? { ...m, suggestions: m.suggestions?.map((x, i) => (i === index ? { ...x, status } : x)) } : m,
        ),
      };
    });

  return (
    <section className="card flex h-full max-h-[calc(100vh-8rem)] min-h-[420px] flex-col gap-3" aria-labelledby="assistant-title">
      <div>
        <h2 id="assistant-title" className="section-title">
          AI 助理
        </h2>
        <p className="text-xs text-slate-500">說說你的想法。AI 只會「提議」權重調整，要不要套用由你決定。</p>
      </div>
      <ol ref={listRef} className="flex-1 space-y-3 overflow-y-auto pr-1" aria-live="polite">
        {project.chat.length === 0 && (
          <li className="text-sm text-slate-600">
            可以問我目前結果的理由、告訴我你更在意什麼，或請我檢查有沒有遺漏的面向。
          </li>
        )}
        {project.chat.map((m) => (
          <li key={m.id} className={m.role === "user" ? "ml-6" : "mr-2"}>
            <div className={`rounded-lg p-2 text-sm ${m.role === "user" ? "bg-indigo-700 text-white" : "bg-slate-100 text-slate-900"}`}>
              <span className="sr-only">{m.role === "user" ? "你：" : "AI："}</span>
              <p className="whitespace-pre-wrap">{m.content}</p>
            </div>
            {m.meta && (m.meta.is_fallback || m.meta.notice) && (
              <div className="mt-1">
                <AINotice meta={m.meta} />
              </div>
            )}
            {m.suggestions?.map((s, i) => {
              const current = project.criteria.find((c) => c.id === s.criterion_id);
              const currentPct = current ? ((current.weight / totalWeight) * 100).toFixed(0) : "?";
              return (
                <div key={i} className="mt-2 rounded-lg border border-violet-200 bg-violet-50 p-2 text-sm">
                  <p className="font-semibold text-violet-900">
                    建議：「{critName(s.criterion_id)}」計算權重 {currentPct}% → {s.suggested_weight}%
                  </p>
                  <p className="text-xs text-violet-900">{s.reason}</p>
                  {s.status === "pending" ? (
                    <div className="mt-1 flex gap-2">
                      <button type="button" className="btn-primary py-1 text-xs" onClick={() => resolveSuggestion(m.id, i, "applied")}>
                        套用
                      </button>
                      <button type="button" className="btn-ghost py-1 text-xs" onClick={() => resolveSuggestion(m.id, i, "dismissed")}>
                        忽略
                      </button>
                    </div>
                  ) : (
                    <p className="mt-1 text-xs text-slate-600">{s.status === "applied" ? "✓ 已套用（可用「重設為基準」還原）" : "已忽略"}</p>
                  )}
                </div>
              );
            })}
            {m.clarifying_questions && m.clarifying_questions.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-1">
                {m.clarifying_questions.map((q) => (
                  <button key={q} type="button" className="rounded-full bg-white px-2 py-0.5 text-xs text-indigo-800 ring-1 ring-indigo-200 hover:bg-indigo-50" onClick={() => setText(q + " ")}>
                    {q}
                  </button>
                ))}
              </div>
            )}
          </li>
        ))}
        {loading && (
          <li className="text-sm text-slate-500" role="status">
            AI 思考中…
          </li>
        )}
      </ol>
      {error && (
        <p className="rounded-md bg-red-50 p-2 text-xs text-red-800" role="alert">
          {error}
        </p>
      )}
      {project.chat.length === 0 && (
        <div className="flex flex-wrap gap-1">
          {STARTERS.map((s) => (
            <button key={s} type="button" className="rounded-full bg-slate-100 px-2 py-1 text-xs hover:bg-slate-200" onClick={() => send(s)}>
              {s}
            </button>
          ))}
        </div>
      )}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <label htmlFor="chat-input" className="sr-only">
          訊息
        </label>
        <input id="chat-input" className="input" value={text} maxLength={2000} placeholder="輸入你的想法…" onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="btn-primary" disabled={loading || !text.trim()}>
          送出
        </button>
      </form>
    </section>
  );
}
