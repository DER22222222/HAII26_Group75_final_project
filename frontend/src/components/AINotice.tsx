import type { AIMeta } from "../types/decision";

/** Tells the user where AI content came from, and whether it is a fallback. */
export function AINotice({ meta }: { meta: AIMeta }) {
  if (!meta.notice && !meta.is_fallback) {
    return <p className="text-xs text-slate-500">由 {meta.provider}（{meta.model}）產生 · AI 內容僅供參考，請自行確認</p>;
  }
  return (
    <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-900 ring-1 ring-amber-200" role="status">
      <span className="font-semibold">{meta.is_fallback ? "備援模式：" : "離線模式："}</span>
      {meta.notice}
    </p>
  );
}
