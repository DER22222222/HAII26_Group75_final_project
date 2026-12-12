import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AINotice } from "../components/AINotice";
import { createProject, newId } from "../features/decision/store";
import { api, ApiError } from "../services/api";
import type { AIMeta, CriterionType, DecisionInput, ParseResult } from "../types/decision";

const EXAMPLES = [
  "我在三間研究所之間猶豫：北辰大學資工所、海岸科技大學 AI 所、山城大學 HCI 所。我很在意研究方向和指導教授，但也擔心生活費。",
  "我拿到兩個工作 offer：新創公司和外商。新創薪水低但成長快，外商穩定但通勤很遠。",
  "畢業後要在學校附近租屋，有三間候選：雅房、套房和合租公寓，預算有限。",
];

interface DraftRow {
  key: string;
  include: boolean;
  name: string;
  description: string;
  type: CriterionType;
  weight: number;
  note: string;
  fromAI: boolean;
}

interface AltRow {
  key: string;
  include: boolean;
  name: string;
  fromAI: boolean;
}

const blankCriterion = (): DraftRow => ({ key: newId(), include: true, name: "", description: "", type: "BENEFIT", weight: 20, note: "", fromAI: false });

export function SetupPage() {
  const navigate = useNavigate();
  const [description, setDescription] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [meta, setMeta] = useState<AIMeta | null>(null);
  const [draft, setDraft] = useState<ParseResult | null>(null);
  const [title, setTitle] = useState("");
  const [problem, setProblem] = useState("");
  const [criteria, setCriteria] = useState<DraftRow[]>([]);
  const [alternatives, setAlternatives] = useState<AltRow[]>([]);
  const [answers, setAnswers] = useState<Record<number, string>>({});

  const applyDraft = (d: ParseResult) => {
    setDraft(d);
    setTitle(d.title);
    setProblem(d.problem_statement);
    setCriteria(
      d.criteria.map((c) => ({ key: newId(), include: true, name: c.name, description: c.description, type: c.type, weight: Math.round(c.suggested_weight), note: c.score_direction_note ?? "", fromAI: true })),
    );
    setAlternatives(d.alternatives.map((a) => ({ key: newId(), include: true, name: a.name, fromAI: true })));
    setAnswers({});
  };

  const generate = async (text: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.parse(text);
      setMeta(res.meta);
      applyDraft(res.draft);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "產生草稿失敗");
    } finally {
      setLoading(false);
    }
  };

  const regenerateWithAnswers = () => {
    const qa = (draft?.clarifying_questions ?? [])
      .map((q, i) => (answers[i]?.trim() ? `問：${q}\n答：${answers[i].trim()}` : ""))
      .filter(Boolean)
      .join("\n");
    const text = `${description}\n\n補充說明：\n${qa}`;
    setDescription(text);
    generate(text);
  };

  const startManual = () => {
    setDraft({ title: "", problem_statement: description, criteria: [], alternatives: [], clarifying_questions: [] });
    setMeta(null);
    setTitle("我的決策");
    setProblem(description);
    setCriteria([blankCriterion(), blankCriterion(), blankCriterion()]);
    setAlternatives([
      { key: newId(), include: true, name: "選項 A", fromAI: false },
      { key: newId(), include: true, name: "選項 B", fromAI: false },
    ]);
  };

  const chosenCriteria = criteria.filter((c) => c.include && c.name.trim());
  const chosenAlternatives = alternatives.filter((a) => a.include && a.name.trim());

  const confirm = () => {
    const input: DecisionInput = {
      title: title.trim() || "我的決策",
      problem_statement: problem.trim(),
      criteria: chosenCriteria.map((c) => ({
        id: newId(),
        name: c.name.trim(),
        description: c.description.trim(),
        criterion_type: c.type,
        score_direction_note: c.note.trim(),
        weight: Math.max(0, Math.min(100, c.weight)),
        is_active: true,
        origin: c.fromAI ? "ai" : "user",
      })),
      alternatives: chosenAlternatives.map((a) => ({ id: newId(), name: a.name.trim(), description: "", official_url: null })),
      evaluations: [],
    };
    navigate(`/p/${createProject(input).id}`);
  };

  const patchCriterion = (key: string, patch: Partial<DraftRow>) => setCriteria((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const patchAlt = (key: string, patch: Partial<AltRow>) => setAlternatives((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <section className="card space-y-3">
        <h1 className="text-xl font-bold">描述你的決策</h1>
        <p className="text-sm text-slate-600">
          用自己的話說明你在煩惱什麼、有哪些選項、在意什麼。AI 會整理成「草稿」，你可以逐項修改、保留或刪除。
          請避免輸入身分證字號、電話等與決策無關的個人資料。
        </p>
        <label htmlFor="desc" className="sr-only">
          決策描述
        </label>
        <textarea
          id="desc"
          className="input min-h-32"
          maxLength={3000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="例如：我在三間研究所之間猶豫……"
        />
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-500">範例：</span>
          {EXAMPLES.map((ex, i) => (
            <button key={i} type="button" className="rounded-full bg-slate-100 px-2 py-1 text-slate-700 hover:bg-slate-200" onClick={() => setDescription(ex)}>
              {ex.slice(0, 14)}…
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" disabled={loading || description.trim().length < 5} onClick={() => generate(description)}>
            {loading ? "AI 整理中…" : "請 AI 產生草稿"}
          </button>
          <button type="button" className="btn-secondary" onClick={startManual} disabled={loading}>
            跳過 AI，手動建立
          </button>
        </div>
        {loading && <p className="text-xs text-slate-500" role="status">若後端在免費主機上休眠，第一次請求可能需要 30–60 秒。</p>}
        {error && (
          <p className="rounded-md bg-red-50 p-2 text-sm text-red-800" role="alert">
            {error} 你也可以選擇「手動建立」。
          </p>
        )}
      </section>

      {draft && (
        <section className="card space-y-5" aria-labelledby="draft-title">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="draft-title" className="text-lg font-bold">
              檢查草稿
            </h2>
            <span className="text-xs text-slate-500">標示「AI 建議」的項目在你按下「確認建立」前都不會生效</span>
          </div>
          {meta && <AINotice meta={meta} />}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">
              <span className="mb-1 block font-medium">標題</span>
              <input className="input" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className="text-sm sm:col-span-2">
              <span className="mb-1 block font-medium">問題描述</span>
              <textarea className="input min-h-16" value={problem} maxLength={2000} onChange={(e) => setProblem(e.target.value)} />
            </label>
          </div>

          <fieldset className="space-y-2">
            <legend className="font-semibold">評估準則</legend>
            <p className="text-xs text-slate-500">
              所有準則都用 0–10、越高越符合偏好。「成本型」準則（如學費、距離）請填「可接受程度」：10 = 負擔最低。請在「分數方向」寫下 10 與 0 各代表什麼。
            </p>
            {criteria.map((c) => (
              <div key={c.key} className={`grid gap-2 rounded-lg border p-2 sm:grid-cols-[auto_1fr_2fr_2fr_auto_auto] sm:items-center ${c.include ? "border-slate-200" : "border-dashed border-slate-300 opacity-60"}`}>
                <label className="flex items-center gap-1 text-xs">
                  <input type="checkbox" checked={c.include} onChange={(e) => patchCriterion(c.key, { include: e.target.checked })} />
                  保留
                </label>
                <div className="flex items-center gap-1">
                  <input aria-label="準則名稱" className="input" value={c.name} maxLength={80} placeholder="準則名稱" onChange={(e) => patchCriterion(c.key, { name: e.target.value })} />
                  {c.fromAI && <span className="badge shrink-0 bg-violet-50 text-violet-800 ring-1 ring-violet-200">AI 建議</span>}
                </div>
                <input aria-label="準則說明" className="input" value={c.description} maxLength={500} placeholder="說明（為什麼重要）" onChange={(e) => patchCriterion(c.key, { description: e.target.value })} />
                <input aria-label="分數方向" className="input" value={c.note} maxLength={300} placeholder="10 = …；0 = …" onChange={(e) => patchCriterion(c.key, { note: e.target.value })} />
                <select aria-label="準則類型" className="input w-auto" value={c.type} onChange={(e) => patchCriterion(c.key, { type: e.target.value as CriterionType })}>
                  <option value="BENEFIT">效益型</option>
                  <option value="COST">成本型（填可接受度）</option>
                  <option value="DESIRABILITY">可接受度型</option>
                </select>
                <label className="flex items-center gap-1 text-xs">
                  權重
                  <input type="number" min={0} max={100} className="input w-16" value={c.weight} onChange={(e) => patchCriterion(c.key, { weight: Number(e.target.value) })} />
                </label>
              </div>
            ))}
            <button type="button" className="btn-ghost" onClick={() => setCriteria((rows) => [...rows, blankCriterion()])}>
              ＋ 新增準則
            </button>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="font-semibold">候選方案</legend>
            {alternatives.length === 0 && <p className="text-sm text-slate-600">AI 沒有從描述中找到明確的選項，請自行新增（AI 不會替你捏造選項）。</p>}
            {alternatives.map((a) => (
              <div key={a.key} className="flex items-center gap-2">
                <input type="checkbox" aria-label={`保留 ${a.name}`} checked={a.include} onChange={(e) => patchAlt(a.key, { include: e.target.checked })} />
                <input aria-label="方案名稱" className="input" value={a.name} maxLength={80} onChange={(e) => patchAlt(a.key, { name: e.target.value })} />
                {a.fromAI && <span className="badge shrink-0 bg-violet-50 text-violet-800 ring-1 ring-violet-200">來自你的描述</span>}
              </div>
            ))}
            <button type="button" className="btn-ghost" onClick={() => setAlternatives((rows) => [...rows, { key: newId(), include: true, name: "", fromAI: false }])}>
              ＋ 新增方案
            </button>
          </fieldset>

          {draft.clarifying_questions.length > 0 && (
            <fieldset className="space-y-2 rounded-lg bg-indigo-50 p-3">
              <legend className="font-semibold text-indigo-900">AI 想先確認幾件事</legend>
              {draft.clarifying_questions.map((q, i) => (
                <label key={i} className="block text-sm">
                  <span className="mb-1 block text-indigo-950">{q}</span>
                  <input className="input" value={answers[i] ?? ""} onChange={(e) => setAnswers({ ...answers, [i]: e.target.value })} placeholder="（選填）你的回答" />
                </label>
              ))}
              <button type="button" className="btn-secondary" disabled={loading || !Object.values(answers).some((a) => a.trim())} onClick={regenerateWithAnswers}>
                依回答重新產生草稿
              </button>
            </fieldset>
          )}

          <div className="flex flex-wrap items-center justify-end gap-3 border-t pt-4">
            <span className="text-sm text-slate-600">
              將建立 {chosenCriteria.length} 個準則、{chosenAlternatives.length} 個方案
            </span>
            <button type="button" className="btn-primary" disabled={chosenCriteria.length === 0 || chosenAlternatives.length === 0} onClick={confirm}>
              確認建立
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
