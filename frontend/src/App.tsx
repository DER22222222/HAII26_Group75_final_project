import { useCallback, useState } from "react";
import { Link, Route, Routes } from "react-router-dom";
import { AIStatusBadge } from "./components/AIStatusBadge";
import { HelpPanel } from "./components/HelpPanel";
import { LandingPage } from "./pages/LandingPage";
import { SetupPage } from "./pages/SetupPage";
import { WorkspacePage } from "./pages/WorkspacePage";

const HELP_SEEN_KEY = "decisio.help.seen";

/** Open the guide once on a first visit when there is room beside the page. */
function initialHelpOpen(): boolean {
  try {
    if (localStorage.getItem(HELP_SEEN_KEY)) return false;
    localStorage.setItem(HELP_SEEN_KEY, "1");
  } catch {
    return false;
  }
  return window.innerWidth >= 1280;
}

export default function App() {
  const [helpOpen, setHelpOpen] = useState(initialHelpOpen);
  const closeHelp = useCallback(() => setHelpOpen(false), []);
  return (
    <div className={`flex min-h-screen flex-col ${helpOpen ? "xl:pr-[400px]" : ""}`}>
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-4 px-4 py-3">
          <Link to="/" className="flex items-center gap-2 font-semibold text-slate-900">
            <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="h-7 w-7" />
            <span className="text-lg">Decisio</span>
            <span className="hidden text-sm font-normal text-slate-500 sm:inline">AI 協助理解，決定由你做出</span>
          </Link>
          <div className="flex items-center gap-2">
            <AIStatusBadge />
            <button
              type="button"
              className="btn-secondary"
              aria-expanded={helpOpen}
              aria-controls="help-panel"
              onClick={() => setHelpOpen((o) => !o)}
            >
              ? 使用說明
            </button>
          </div>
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
      <HelpPanel open={helpOpen} onClose={closeHelp} />
    </div>
  );
}
