import type { DecisionInput } from "../../types/decision";

/** Fictional demonstration data. Kept identical to shared/fixtures/demo_project.json (checked by engine.test.ts). */
export const DEMO_PROJECT: DecisionInput = {
  title: "研究所選校（示範）",
  problem_statement: "比較三個虛構的研究所，考量研究契合度、指導風格、職涯發展與生活成本。",
  criteria: [
    { id: "research_fit", name: "研究契合度", description: "研究方向與個人興趣的契合程度", criterion_type: "benefit", weight: 35, is_active: true },
    { id: "advising_style", name: "指導風格", description: "指導教授的指導方式是否適合自己", criterion_type: "benefit", weight: 30, is_active: true },
    { id: "career_development", name: "職涯發展", description: "畢業後的就業與升學機會", criterion_type: "benefit", weight: 20, is_active: true },
    {
      id: "living_cost",
      name: "生活成本",
      description: "成本型準則：請輸入 0–10 的「可負擔程度」，10 = 最理想（最便宜）",
      criterion_type: "cost",
      weight: 15,
      is_active: true,
    },
  ],
  alternatives: [
    { id: "program-a", name: "北辰大學 資工所（虛構）", description: "研究資源豐富，但位於高物價都市" },
    { id: "program-b", name: "海岸科技大學 AI 所（虛構）", description: "指導制度完善，產學合作多" },
    { id: "program-c", name: "山城大學 HCI 所（虛構）", description: "生活成本低，研究方向相近" },
  ],
  evaluations: (
    [
      ["program-a", [9, 6, 7, 5]],
      ["program-b", [7, 9, 8, 6]],
      ["program-c", [8, 7, 6, 9]],
    ] as const
  ).flatMap(([alternative_id, scores]) =>
    ["research_fit", "advising_style", "career_development", "living_cost"].map((criterion_id, i) => ({
      alternative_id,
      criterion_id,
      score: scores[i],
      rationale: "",
      source_url: null,
      is_ai_estimate: false,
    })),
  ),
};
