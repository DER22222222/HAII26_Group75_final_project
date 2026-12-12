import type { DecisionInput } from "../../types/decision";

const NOTES: Record<string, string> = {
  research_fit: "10 = 研究方向與我的興趣高度重疊；0 = 幾乎無關",
  advising_style: "10 = 指導方式非常適合我；0 = 很不適合",
  career_development: "10 = 就業／升學機會非常好；0 = 很差",
  living_cost: "10 = 最可負擔（負擔最低）；0 = 負擔最高",
};

/**
 * Fictional demonstration data (SSD v1.1 1.6). Decision-relevant fields are
 * kept identical to shared/fixtures/demo_project.json (checked by engine.test.ts).
 */
export const DEMO_PROJECT: DecisionInput = {
  title: "研究所選校（示範）",
  problem_statement: "比較三個虛構的研究所，考量研究契合度、指導風格、職涯發展與生活成本。",
  criteria: [
    { id: "research_fit", name: "研究契合度", description: "研究方向與個人興趣的契合程度", criterion_type: "BENEFIT", score_direction_note: NOTES.research_fit, weight: 35, is_active: true },
    { id: "advising_style", name: "指導風格", description: "指導教授的指導方式是否適合自己", criterion_type: "BENEFIT", score_direction_note: NOTES.advising_style, weight: 30, is_active: true },
    { id: "career_development", name: "職涯發展", description: "畢業後的就業與升學機會", criterion_type: "BENEFIT", score_direction_note: NOTES.career_development, weight: 20, is_active: true },
    { id: "living_cost", name: "生活成本", description: "學費、住宿與生活開銷的可負擔程度", criterion_type: "DESIRABILITY", score_direction_note: NOTES.living_cost, weight: 15, is_active: true },
  ],
  alternatives: [
    { id: "program-a", name: "北辰大學 資工所（虛構）", description: "研究資源豐富，但位於高物價都市", official_url: null },
    { id: "program-b", name: "海岸科技大學 AI 所（虛構）", description: "指導制度完善，產學合作多", official_url: null },
    { id: "program-c", name: "山城大學 HCI 所（虛構）", description: "生活成本低，研究方向相近", official_url: null },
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
      evidence_ids: [],
      score_origin: "HUMAN" as const,
      review_status: "CONFIRMED" as const,
      confidence_note: null,
    })),
  ),
};
