import { useEffect, useState } from "react";
import { api, apiAvailable } from "../services/api";

type Status = { label: string; tone: string; title: string };

const TONES = {
  ok: "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200",
  warn: "bg-amber-50 text-amber-800 ring-1 ring-amber-200",
  off: "bg-slate-100 text-slate-700 ring-1 ring-slate-200",
};

/** Shows whether AI help is available. Decision maths works regardless. */
export function AIStatusBadge() {
  const [status, setStatus] = useState<Status>(
    apiAvailable
      ? { label: "連線中…", tone: TONES.off, title: "正在檢查 AI 服務（免費主機可能需要數十秒喚醒）" }
      : { label: "AI 未連線", tone: TONES.off, title: "未設定後端網址；決策計算仍可使用" },
  );

  useEffect(() => {
    if (!apiAvailable) return;
    let alive = true;
    api
      .aiStatus()
      .then((s) => {
        if (!alive) return;
        setStatus(
          s.configured
            ? { label: `AI：${s.provider}`, tone: TONES.ok, title: `模型 ${s.model}` }
            : { label: "AI：離線規則模式", tone: TONES.warn, title: "後端未設定 LLM 金鑰，使用規則式助理" },
        );
      })
      .catch(() => alive && setStatus({ label: "AI 暫時無法連線", tone: TONES.warn, title: "決策計算仍可正常使用" }));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <span className={`badge ${status.tone}`} title={status.title} role="status">
      <span aria-hidden="true" className="mr-1">●</span>
      {status.label}
    </span>
  );
}
