/**
 * Project persistence in the browser (localStorage).
 *
 * Free backend hosts have ephemeral disks and sleep when idle, so the
 * user's data lives on their own device and the API stays stateless. This
 * also means an AI failure can never corrupt saved data (NFR-05).
 */
import { useSyncExternalStore } from "react";
import type { DecisionInput, Project } from "../../types/decision";

const KEY = "decisio.projects.v1";
type State = Record<string, Project>;

function load(): State {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as State) : {};
  } catch {
    return {};
  }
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

export function createProject(input: DecisionInput, opts: { is_demo?: boolean } = {}): Project {
  const t = now();
  const project: Project = {
    ...structuredClone(input),
    id: newId(),
    created_at: t,
    updated_at: t,
    baseline_weights: Object.fromEntries(input.criteria.map((c) => [c.id, c.weight])),
    chat: [],
    explanation: null,
    pending_criteria: [],
    is_demo: opts.is_demo,
  };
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

export function importProject(raw: unknown): Project {
  const p = raw as Partial<Project>;
  if (!p || !Array.isArray(p.criteria) || !Array.isArray(p.alternatives) || !Array.isArray(p.evaluations)) {
    throw new Error("檔案格式不正確");
  }
  return createProject({
    title: String(p.title ?? "匯入的決策"),
    problem_statement: String(p.problem_statement ?? ""),
    criteria: p.criteria,
    alternatives: p.alternatives,
    evaluations: p.evaluations,
  });
}
