/**
 * Project persistence in the browser (localStorage), SSD v1.1 12.2.
 *
 * Free backend hosts have ephemeral disks and sleep when idle, so the
 * user's data lives on their own device and the hosted API stays stateless.
 * An AI failure can never corrupt saved data (NFR-05). Export/import JSON is
 * the recovery path; Docker local mode can also save to SQLite.
 */
import { useSyncExternalStore } from "react";
import { migrateProject } from "../../storage/migrate";
import type { DecisionInput, Project } from "../../types/decision";

const KEY = "decisio.projects.v2";
const LEGACY_KEYS = ["decisio.projects.v1"];
type State = Record<string, Project>;

function load(): State {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as State;
    for (const legacy of LEGACY_KEYS) {
      const old = localStorage.getItem(legacy);
      if (old) {
        const migrated = Object.fromEntries(
          Object.values(JSON.parse(old) as Record<string, object>).map((p) => {
            const m = migrateProject(p);
            return [m.id, m];
          }),
        );
        localStorage.setItem(KEY, JSON.stringify(migrated));
        return migrated;
      }
    }
  } catch {
    /* corrupt storage: start empty rather than crash */
  }
  return {};
}

let state: State = typeof localStorage === "undefined" ? {} : load();
const listeners = new Set<() => void>();

function commit(next: State) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage full or blocked: keep in memory */
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      state = load();
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export const newId = () => crypto.randomUUID().slice(0, 8);
export const now = () => new Date().toISOString();

export function useProjects(): State {
  return useSyncExternalStore(subscribe, () => state);
}

export function useProject(id: string | undefined): Project | undefined {
  return useSyncExternalStore(subscribe, () => (id ? state[id] : undefined));
}

export function createProject(input: DecisionInput & Partial<Project>, opts: { is_demo?: boolean } = {}): Project {
  const project = migrateProject({ ...structuredClone(input), id: newId(), created_at: now(), updated_at: now(), is_demo: opts.is_demo });
  commit({ ...state, [project.id]: project });
  return project;
}

export function updateProject(id: string, fn: (p: Project) => Project) {
  const current = state[id];
  if (!current) return;
  commit({ ...state, [id]: { ...fn(current), updated_at: now() } });
}

export function deleteProject(id: string) {
  const next = { ...state };
  delete next[id];
  commit(next);
}

export function deleteAllProjects() {
  commit({});
}

export function importProject(raw: unknown): Project {
  const p = raw as Partial<Project>;
  if (!p || !Array.isArray(p.criteria) || !Array.isArray(p.alternatives) || !Array.isArray(p.evaluations)) {
    throw new Error("檔案格式不正確");
  }
  const { id: _ignored, ...rest } = p;
  void _ignored;
  return createProject({ ...(rest as DecisionInput), title: String(p.title ?? "匯入的決策") });
}

/** Full project export, including sources, evidence and review history (SSD 12.7). */
export function exportProject(p: Project): string {
  const { server_id: _s, ...rest } = p;
  void _s;
  return JSON.stringify(rest, null, 2);
}
