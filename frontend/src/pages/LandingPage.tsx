import { useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { DEMO_PROJECT } from "../features/decision/demo";
import { createProject, deleteProject, importProject, useProjects } from "../features/decision/store";

const STEPS = [
  { title: "用一句話描述", body: "說出你的兩難，AI 幫你整理成可編輯的準則與選項草稿。" },
  { title: "你來確認與評分", body: "每個 AI 建議都要經過你確認；評分與權重由你決定。" },
  { title: "即時看見取捨", body: "拖動權重，排名立即重算；看見什麼條件會讓第一名改變。" },
  { title: "AI 解釋，你做決定", body: "AI 只根據計算結果說明理由與風險，不替你下結論。" },
];

export function LandingPage() {
  const projects = Object.values(useProjects()).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const navigate = useNavigate();
  const fileInput = useRef<HTMLInputElement>(null);

  const openDemo = () => navigate(`/p/${createProject(DEMO_PROJECT, { is_demo: true }).id}`);

  const onImport = async (file: File) => {
    try {
      const p = importProject(JSON.parse(await file.text()));
      navigate(`/p/${p.id}`);
    } catch (e) {
      alert(`無法匯入：${(e as Error).message}`);
    }
  };

  return (
    <div className="space-y-10">
      <section className="grid items-center gap-8 lg:grid-cols-[1.2fr_1fr]">
        <div className="space-y-5">
          <p className="text-sm font-medium tracking-wide text-indigo-700">智慧人機互動 · 多準則決策支援</p>
          <h1 className="text-3xl font-bold leading-tight sm:text-4xl">
            不是讓 AI 替你選，
            <br />
            而是讓你看懂自己的選擇。
          </h1>
          <p className="max-w-xl text-slate-600">
            Decisio 結合對話式 AI 與透明的加權計分模型。AI 協助你整理問題、提出準則、解釋取捨；
            分數、權重與最終決定都在你手上，所有計算過程都可檢視。
          </p>
          <div className="flex flex-wrap gap-3">
            <Link to="/new" className="btn-primary px-4 py-2 text-base">
              開始新的決策
            </Link>
            <button type="button" onClick={openDemo} className="btn-secondary px-4 py-2 text-base">
              試用示範：研究所選校
            </button>
          </div>
        </div>
        <ol className="grid gap-3 sm:grid-cols-2">
          {STEPS.map((s, i) => (
            <li key={s.title} className="card">
              <p className="text-xs font-semibold text-indigo-700">步驟 {i + 1}</p>
              <p className="mt-1 font-semibold">{s.title}</p>
              <p className="mt-1 text-sm text-slate-600">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="section-title">我的決策專案</h2>
          <div className="flex gap-2">
            <button type="button" className="btn-ghost" onClick={() => fileInput.current?.click()}>
              匯入 JSON
            </button>
            <input
              ref={fileInput}
              type="file"
              accept="application/json"
              className="hidden"
              onChange={(e) => e.target.files?.[0] && onImport(e.target.files[0])}
            />
          </div>
        </div>
        <p className="text-xs text-slate-500">專案只儲存在這台裝置的瀏覽器中，不會上傳到伺服器保存。</p>
        {projects.length === 0 ? (
          <p className="card text-sm text-slate-600">還沒有專案。建立一個新決策，或先試用示範資料。</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {projects.map((p) => (
              <li key={p.id} className="card flex flex-col gap-2">
                <Link to={`/p/${p.id}`} className="font-semibold text-indigo-800 hover:underline">
                  {p.title || "未命名決策"}
                </Link>
                <p className="line-clamp-2 text-sm text-slate-600">{p.problem_statement}</p>
                <p className="text-xs text-slate-500">
                  {p.criteria.length} 個準則 · {p.alternatives.length} 個方案 · 更新於{" "}
                  {new Date(p.updated_at).toLocaleString("zh-TW")}
                </p>
                <div className="mt-auto flex justify-end">
                  <button
                    type="button"
                    className="btn-ghost text-red-700"
                    onClick={() => confirm(`刪除「${p.title}」？此動作無法復原。`) && deleteProject(p.id)}
                  >
                    刪除
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
