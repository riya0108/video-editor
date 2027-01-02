import type { CloudJob } from "./client";
import type { ScriptKind, ScriptParams } from "./features";

/**
 * What the cloud text tools (script writer, caption translation) are doing, kept OUTSIDE their panels: a panel is
 * removed when another one opens, and a script that was paid for — or is still being written — must survive that.
 * In memory only; finished scripts also come back from the account's job list (recentScripts).
 */

export interface Store<T> {
  get(): T;
  set(patch: Partial<T>): void;
  subscribe(fn: () => void): () => void;
}

export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial;
  const subs = new Set<() => void>();
  return {
    get: () => state,
    set(patch) {
      state = { ...state, ...patch };
      subs.forEach((f) => f());
    },
    subscribe(fn) {
      subs.add(fn);
      return () => void subs.delete(fn);
    },
  };
}

export interface ScriptItem {
  label: string;
  text: string;
}
export interface ScriptResult {
  kind: ScriptKind;
  items: ScriptItem[];
}
export interface SavedScript extends ScriptResult {
  id: string;
  createdAt: string;
}

export interface ScriptWriterState {
  form: Omit<ScriptParams, "transcript">;
  useTranscript: boolean;
  /** undefined = idle, null = being submitted. */
  job: CloudJob | null | undefined;
  result: ScriptResult | null;
  error: string | null;
  recent: SavedScript[];
  /** The account all of this belongs to: another person signing in on this browser must not see it. */
  account: string | null;
}

const freshScriptWriter = (): ScriptWriterState => ({
  form: { kind: "script", brief: "", platform: "YouTube", tone: "Casual", durationSec: 60, language: "auto" },
  useTranscript: true,
  job: undefined,
  result: null,
  error: null,
  recent: [],
  account: null,
});
export const scriptWriterStore = createStore<ScriptWriterState>(freshScriptWriter());

/** Call with the signed-in account (null = signed out); a different one starts from a clean slate. */
export function setAccount(store: Store<ScriptWriterState>, account: string | null): void {
  const s = store.get();
  if (s.account === account) return;
  store.set(s.account === null ? { account } : { ...freshScriptWriter(), account });
}

export interface TranslateState {
  job: CloudJob | null | undefined;
  message: { ok: boolean; text: string } | null;
}
export const translateStore = createStore<TranslateState>({ job: undefined, message: null });

/** Finished scripts in the account's job list, newest first. Anything malformed is skipped. */
export function recentScripts(jobs: readonly CloudJob[]): SavedScript[] {
  return jobs.flatMap((j) => {
    if (j.feature !== "script-writer" || j.status !== "succeeded") return [];
    const r = j.result as Partial<ScriptResult> | null;
    const items = Array.isArray(r?.items) ? r.items.filter((i) => typeof i?.label === "string" && typeof i?.text === "string") : [];
    return items.length ? [{ id: j.id, createdAt: j.createdAt, kind: r!.kind ?? "script", items }] : [];
  });
}

/** Everything as one text: a script's sections are only the words to say (no headings); lists go one per line. */
export function scriptText(r: ScriptResult): string {
  return r.items.map((i) => i.text.trim()).join(r.kind === "script" ? "\n\n" : "\n");
}

/** Spoken length at a natural pace — the same 150 words a minute the script writer aims for. */
export function speakingTime(text: string): { words: number; seconds: number } {
  const words = text.split(/\s+/).filter(Boolean).length;
  return { words, seconds: Math.round(words / 2.5) };
}
