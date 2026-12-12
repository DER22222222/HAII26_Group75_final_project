import type { CalculationResult, Project } from "../types/decision";
import { resetToBaseline, saveAsBaseline, setWeight } from "../features/decision/mutations";

interface Props {
  project: Project;
  result: CalculationResult | null;
  update: (fn: (p: Project) => Project) => void;
}

const pct = (x: number | undefined) => (x === undefined ? "—" : `${(x * 100).toFixed(1)}%`);

export function WeightPanel({ project, result, update }: Props) {
  const active = project.criteria.filter((c) => c.is_active);
  const changed = project.criteria.some((c) => (project.baseline_weights[c.id] ?? c.weight) !== c.weight);

  return (
    <section className="card space-y-3" aria-labelledby="weights-title">
      <div className="flex items-center justify-between">
        <h2 id="weights-title" className="section-title">
          準則權重
        </h2>
        <span className="text-xs text-slate-500">拖動或輸入 0–100</span>
      </div>
      {active.length === 0 && <p className="text-sm text-slate-600">沒有啟用中的準則。</p>}
      <ul className="space-y-3">
        {active.map((c) => {
          const baseline = project.baseline_weights[c.id];
          return (
            <li key={c.id}>
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <label htmlFor={`w-${c.id}`} className="font-medium">
                  {c.name}
                  {c.criterion_type !== "BENEFIT" && <span className="ml-1 text-xs text-slate-500">（可接受度）</span>}
                </label>
                <span className="text-xs text-slate-600" title="實際用於計算的正規化權重（總和 100%）">
                  計算權重 <strong className="text-slate-900">{pct(result?.weights_normalized[c.id])}</strong>
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  id={`w-${c.id}`}
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={c.weight}
                  onChange={(e) => update((p) => setWeight(p, c.id, Number(e.target.value)))}
                  className="w-full accent-indigo-700"
                  aria-valuetext={`原始值 ${c.weight}，計算權重 ${pct(result?.weights_normalized[c.id])}`}
                />
                <input
                  type="number"
                  min={0}
                  max={100}
                  aria-label={`${c.name} 原始權重`}
                  className="input w-16"
                  value={c.weight}
                  onChange={(e) => update((p) => setWeight(p, c.id, Number(e.target.value)))}
                />
              </div>
              {baseline !== undefined && baseline !== c.weight && (
                <p className="text-xs text-slate-500">基準：{baseline}</p>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-slate-500">
        滑桿是「原始值」，系統會自動換算成總和 100% 的「計算權重」。調整時排名在瀏覽器內立即重算，不需呼叫 AI。
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-secondary" disabled={!changed} onClick={() => update(resetToBaseline)}>
          重設為基準
        </button>
        <button type="button" className="btn-ghost" disabled={!changed} onClick={() => update(saveAsBaseline)}>
          將目前設為基準
        </button>
      </div>
    </section>
  );
}
