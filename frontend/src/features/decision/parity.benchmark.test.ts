// Benchmark B1 (parity part): the TypeScript engine must give the same
// scores, ranks, status and reversal thresholds as the Python engine on the
// seeded cases exported by `python -m benchmarks.b1_engine`.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { CalculationMode, DecisionInput } from "../../types/decision";
import { calculate, sensitivity } from "./engine";

const file = resolve(__dirname, "../../../../shared/benchmarks/engine_cases.json");

interface Expected {
  ranking: { id: string; score: number | null; rank: number | null }[];
  status: string;
}
interface ParityCase {
  case: DecisionInput;
  expected: Record<CalculationMode, Expected> & { reversals: Record<string, number | null> };
}

describe.skipIf(!existsSync(file))("B1 parity: TS engine vs Python engine", () => {
  const { cases } = JSON.parse(readFileSync(file, "utf-8")) as { cases: ParityCase[] };

  it(`matches ${cases.length} seeded cases in both modes`, () => {
    let mismatches = 0;
    for (const { case: data, expected } of cases) {
      for (const mode of ["CONFIRMED_ONLY", "PROVISIONAL"] as const) {
        const got = calculate(data, undefined, mode);
        const exp = expected[mode];
        if (got.status !== exp.status) mismatches++;
        got.ranking.forEach((r, i) => {
          const e = exp.ranking[i];
          const scoreOk = e.score === null ? r.score === null : r.score !== null && Math.abs(r.score - e.score) < 1e-9;
          if (r.alternative_id !== e.id || r.rank !== e.rank || !scoreOk) mismatches++;
        });
      }
    }
    expect(mismatches).toBe(0);
  });

  it("reports the same nearest reversal thresholds", () => {
    let mismatches = 0;
    for (const { case: data, expected } of cases) {
      const sens = sensitivity(data);
      for (const c of sens.criteria) {
        const exp = expected.reversals[c.criterion_id];
        const got = c.nearest_reversal?.threshold_weight ?? null;
        if ((exp === null) !== (got === null) || (exp !== null && got !== null && Math.abs(exp - got) > 1e-6)) mismatches++;
      }
    }
    expect(mismatches).toBe(0);
  });
});
