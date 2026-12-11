import { Link, Route, Routes } from "react-router-dom";
import { AIStatusBadge } from "./components/AIStatusBadge";
import { LandingPage } from "./pages/LandingPage";
import { SetupPage } from "./pages/SetupPage";
import { WorkspacePage } from "./pages/WorkspacePage";

export default function App() {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-4 px-4 py-3">
          <Link to="/" className="flex items-center gap-2 font-semibold text-slate-900">
            <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="h-7 w-7" />
            <span className="text-lg">Decisio</span>
            <span className="hidden text-sm font-normal text-slate-500 sm:inline">AI 協助理解，決定由你做出</span>
          </Link>
          <AIStatusBadge />
        </div>
      </header>
      <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-6">
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/new" element={<SetupPage />} />
          <Route path="/p/:id" element={<WorkspacePage />} />
          <Route
            path="*"
            element={
              <p>
                找不到頁面。<Link to="/" className="text-indigo-700 underline">回首頁</Link>
              </p>
            }
          />
        </Routes>
      </main>
      <footer className="border-t border-slate-200 bg-white py-3 text-center text-xs text-slate-500">
        Decisio · HAII 2026 Group 75 · 示範資料皆為虛構 · 本工具不提供財務、法律或醫療等專業建議
      </footer>
    </div>
  );
}
