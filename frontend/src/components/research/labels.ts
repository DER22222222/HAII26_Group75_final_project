import type { EvidenceStatus, EvidenceType, JobStatus, Level, SourceType } from "../../types/research";

export const STATUS_LABEL: Record<EvidenceStatus, { text: string; hint: string; cls: string }> = {
  FOUND: { text: "找到證據", hint: "有可引用的公開資訊，仍需你審核。", cls: "bg-emerald-50 text-emerald-800" },
  INSUFFICIENT: { text: "資訊不足", hint: "找到一些相關資訊，但不足以支持評分。", cls: "bg-amber-50 text-amber-900" },
  NOT_FOUND: { text: "查無資料", hint: "搜尋成功，但沒有找到相關的公開資訊。", cls: "bg-slate-100 text-slate-700" },
  CONFLICT: { text: "來源衝突", hint: "不同來源的說法不一致，請自行判斷或手動查證。", cls: "bg-orange-50 text-orange-900" },
  ERROR: { text: "研究失敗", hint: "服務或網路出錯，這不代表沒有資料；可稍後重試。", cls: "bg-red-50 text-red-800" },
};

export const JOB_LABEL: Record<JobStatus, { text: string; cls: string }> = {
  QUEUED: { text: "排隊中", cls: "bg-slate-100 text-slate-700" },
  RUNNING: { text: "研究中…", cls: "bg-sky-50 text-sky-800" },
  COMPLETED: { text: "完成", cls: "bg-emerald-50 text-emerald-800" },
  FAILED: { text: "失敗", cls: "bg-red-50 text-red-800" },
  RATE_LIMITED: { text: "達到使用上限", cls: "bg-amber-50 text-amber-900" },
};

export const SOURCE_TYPE_LABEL: Record<SourceType, string> = {
  OFFICIAL_INSTITUTION: "官方機構",
  OFFICIAL_DEPARTMENT: "官方系所",
  OFFICIAL_LAB_OR_FACULTY: "官方實驗室／教師",
  GOVERNMENT: "政府",
  SCHOLARLY: "學術資料",
  NEWS_OR_MEDIA: "新聞媒體",
  OTHER: "其他網站",
  USER_PROVIDED: "你提供的",
};

export const EVIDENCE_TYPE_LABEL: Record<EvidenceType, string> = {
  FACT: "事實",
  INTERPRETATION: "解讀",
  ESTIMATE: "估計",
  USER_OPINION: "個人看法",
};

export const LEVEL_LABEL: Record<Level, string> = { HIGH: "高", MEDIUM: "中", LOW: "低" };

export const REVIEW_LABEL: Record<string, { text: string; cls: string }> = {
  PENDING: { text: "待審核", cls: "bg-violet-50 text-violet-800" },
  CONFIRMED: { text: "已確認", cls: "bg-emerald-50 text-emerald-800" },
  REJECTED: { text: "已拒絕", cls: "bg-slate-100 text-slate-600" },
  NEEDS_CLARIFICATION: { text: "需要釐清", cls: "bg-amber-50 text-amber-900" },
  UNKNOWN: { text: "標為未知", cls: "bg-slate-100 text-slate-700" },
};

export const fmtDate = (iso: string | null | undefined) => {
  if (!iso) return "未提供";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "未提供" : d.toLocaleString("zh-TW", { dateStyle: "medium", timeStyle: "short" });
};
