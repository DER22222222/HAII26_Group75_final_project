import { useEffect, useState } from "react";
import { exportProject } from "../features/decision/store";
import { api, ApiError, apiAvailable } from "../services/api";
import type { Project } from "../types/decision";

// Checked once per page load. Only the Docker local mode (SQLite volume) enables this.
let storagePromise: Promise<boolean> | null = null;
export function serverStorageAvailable(): Promise<boolean> {
  if (!apiAvailable) return Promise.resolve(false);
  storagePromise ??= api
    .storageStatus()
    .then((s) => s.server_storage)
    .catch(() => false);
  return storagePromise;
}

export function useServerStorage(): boolean {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    let alive = true;
    serverStorageAvailable().then((v) => alive && setAvailable(v));
    return () => {
      alive = false;
    };
  }, []);
  return available;
}

interface Props {
  project: Project;
  update: (fn: (p: Project) => Project) => void;
}

/** "Save to local server" button, shown only when the backend has a database. */
export function ServerStorage({ project, update }: Props) {
  const available = useServerStorage();
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  if (!available) return null;

  const save = async () => {
    setState("saving");
    setError(null);
    const doc = JSON.parse(exportProject(project));
    try {
      if (project.server_id) {
        try {
          await api.updateServerProject(project.server_id, doc);
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 404)) throw e;
          await api.createServerProject(project.server_id, doc);
        }
      } else {
        const created = await api.createServerProject(project.id, doc);
        update((p) => ({ ...p, server_id: created.id }));
      }
      setState("saved");
    } catch (e) {
      setState("error");
      setError(e instanceof ApiError ? e.message : "儲存失敗");
    }
  };

  return (
    <span className="flex items-center gap-1">
      <button type="button" className="btn-ghost" onClick={save} disabled={state === "saving"} title="儲存到 Docker 本機伺服器的 SQLite 資料庫">
        {state === "saving" ? "儲存中…" : "存到本機伺服器"}
      </button>
      {state === "saved" && <span className="text-xs text-emerald-700">已儲存</span>}
      {error && (
        <span className="text-xs text-red-700" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
