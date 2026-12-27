import { useEffect, useState, useSyncExternalStore } from "react";
import { Check, Copy, FileText, Languages, Loader2, PenLine, Plus, Sparkles } from "lucide-react";
import { listCloudJobs, type CloudJob } from "../../../../lib/cloud/client";
import { recentScripts, scriptText, scriptWriterStore, setAccount, speakingTime, translateStore, type SavedScript, type Store } from "../../../../lib/cloud/text-tools-state";
import {
  CLOUD_LANGUAGES,
  SCRIPT_KINDS,
  SCRIPT_MAX_TRANSCRIPT,
  SCRIPT_PLATFORMS,
  SCRIPT_TONES,
  translateCaptionsFeature,
  type CloudLanguage,
  type CueText,
  type ScriptKind,
  type ScriptParams,
} from "../../../../lib/cloud/features";
import { useCloud, type CloudFeatureInfo } from "./CloudAccount";

/**
 * CLOUD TEXT TOOLS (Phase 4 M1): caption translation (Captions panel) and the AI script writer (AI tools panel), both
 * on the account's cloud AI credits (plans, packs, sign-up credits). They render nothing when the server has no cloud setup; when the feature exists but isn't
 * available (no AI key on the server), they say so instead of offering a button that would fail.
 */

const TRANSLATE: CloudFeatureInfo = { id: "translate-captions", label: "Caption translation", sends: "The text of your captions (not your video or audio)", uploadsMedia: false };
const SCRIPT: CloudFeatureInfo = { id: "script-writer", label: "AI script writer", sends: "Your brief and, if you choose, your project's caption text (not your video or audio)", uploadsMedia: false };

const field = "w-full rounded-md border border-(--color-border) bg-(--color-surface) px-2 py-1.5 text-caption";
const primaryBtn = "flex items-center justify-center gap-1.5 rounded-lg bg-primary-600 px-3 py-2 text-caption font-semibold text-white transition-colors hover:bg-primary-700 disabled:opacity-50";

function useFeature(id: string) {
  const cloud = useCloud();
  const f = cloud?.me?.features?.find((x) => x.id === id);
  return { cloud, feature: f, shown: !!cloud?.me?.configured && !!f };
}

const useStore = <T,>(store: Store<T>): T => useSyncExternalStore(store.subscribe, store.get, store.get);

/** The running job of each tool. Not tied to its panel: switching panels must not drop work that's being paid for. */
let translateAbort: AbortController | null = null;

/** Copies text and shows a tick for a moment. */
function CopyButton({ text, label, className, children }: { text: string; label?: string; className: string; children?: React.ReactNode }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const t = setTimeout(() => setState("idle"), 1800);
    return () => clearTimeout(t);
  }, [state]);
  return (
    <button
      type="button"
      className={className}
      aria-label={label}
      disabled={!text.trim()}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setState("copied");
        } catch {
          setState("failed");
        }
      }}
    >
      {state === "copied" ? <Check className="h-3.5 w-3.5 text-success-500" /> : <Copy className="h-3.5 w-3.5" />}
      {children && (state === "copied" ? "Copied" : state === "failed" ? "Couldn't copy" : children)}
    </button>
  );
}

/** Runs one job and returns its result, or throws a message for the user. */
async function run<T>(cloud: NonNullable<ReturnType<typeof useCloud>>, info: CloudFeatureInfo, params: unknown, onUpdate: (j: CloudJob) => void, signal: AbortSignal): Promise<T> {
  const done = await cloud.runCloudJob(info, params, { onUpdate, signal });
  if (done.status === "succeeded") return done.result as T;
  throw new Error(done.status === "cancelled" ? "Cancelled — your credits were refunded." : (done.error ?? "That didn't work. Your credits were refunded."));
}

function Unavailable({ feature }: { feature: { reason: "sign_in" | "plan" | "setup" | null } }) {
  const cloud = useCloud();
  if (feature.reason === "sign_in")
    return (
      <button type="button" onClick={cloud?.openAccount} className="text-left text-caption text-primary-500 underline">
        Sign in to use this (new accounts get free credits)
      </button>
    );
  if (feature.reason === "plan")
    return (
      <a href="/pricing" target="_blank" rel="noopener" className="text-caption text-primary-500 underline">
        Part of the Pro plan — see pricing
      </a>
    );
  return <p className="text-caption text-(--color-text-muted)">This AI feature isn't set up on this server yet.</p>;
}

const statusText = (j: CloudJob | null) => (!j ? "Starting…" : j.status === "queued" ? "Waiting in the queue…" : "Working…");

// ---------------------------------------------------------------------------
// Caption translation
// ---------------------------------------------------------------------------

export function TranslateCaptionsBox({ cues, trackName, onApply }: { cues: CueText[]; trackName: string | null; onApply: (translated: CueText[], target: CloudLanguage) => string | null }) {
  const { cloud, feature, shown } = useFeature(TRANSLATE.id);
  const [target, setTarget] = useState<CloudLanguage>("Hindi");
  const { job, message } = useStore(translateStore);
  if (!shown || !cloud || !feature) return null;

  const filled = cues.filter((c) => c.text.trim()).length;
  const credits = cues.length ? translateCaptionsFeature.estimate({ target, cues }).credits : 0;
  const busy = job !== undefined;

  return (
    <section className="mx-2 mt-3 flex flex-col gap-2 rounded-xl border border-(--color-border) p-3" data-testid="cloud-translate">
      <h3 className="flex items-center gap-1.5 text-caption font-semibold">
        <Languages className="h-4 w-4 text-accent-500" /> Translate captions
        <span className="ml-auto rounded-full bg-accent-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-accent-600">Cloud AI</span>
      </h3>
      {!feature.available ? (
        <Unavailable feature={feature} />
      ) : !filled ? (
        <p className="text-caption text-(--color-text-muted)">Generate or import captions first, then translate them into another language. Timing stays exactly the same.</p>
      ) : (
        <>
          <p className="text-caption text-(--color-text-muted)">
            Rewrites the {filled} caption{filled === 1 ? "" : "s"} on {trackName ? <b>{trackName}</b> : "this track"} in another language, keeping every caption's timing. Undo brings the original back.
          </p>
          <div className="flex gap-1.5">
            <select value={target} onChange={(e) => setTarget(e.target.value as CloudLanguage)} className={field} aria-label="Translate into" disabled={busy}>
              {CLOUD_LANGUAGES.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className={primaryBtn}
            disabled={busy}
            data-testid="cloud-translate-run"
            onClick={async () => {
              translateStore.set({ message: null, job: null });
              translateAbort = new AbortController();
              try {
                const r = await run<{ cues: CueText[] }>(cloud, TRANSLATE, { target, cues }, (j) => translateStore.set({ job: j }), translateAbort.signal);
                const err = onApply(r.cues, target);
                translateStore.set({ message: err ? { ok: false, text: err } : { ok: true, text: `Translated into ${target}.` } });
              } catch (e) {
                if ((e as { name?: string }).name !== "AbortError") translateStore.set({ message: { ok: false, text: (e as Error).message } });
              } finally {
                translateStore.set({ job: undefined });
              }
            }}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {busy ? statusText(job ?? null) : `Translate · ${credits} credit${credits === 1 ? "" : "s"}`}
          </button>
          {busy && (
            <button type="button" className="text-caption text-(--color-text-muted) underline" onClick={() => translateAbort?.abort()}>
              Stop waiting
            </button>
          )}
        </>
      )}
      {message && (
        <p className={`text-caption ${message.ok ? "text-success-600" : "text-danger-600"}`} role={message.ok ? "status" : "alert"}>
          {message.text}
        </p>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Script writer
// ---------------------------------------------------------------------------

const KIND_LABEL: Record<ScriptKind, string> = { script: "Full script", hooks: "Hooks", titles: "Titles", description: "Description", hashtags: "Hashtags" };

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const smallBtn = "flex items-center justify-center gap-1.5 rounded-lg border border-(--color-border) px-2.5 py-1.5 font-medium hover:border-primary-400 hover:bg-(--color-bg-subtle) disabled:opacity-45";

export function ScriptWriterBox({ transcript, onAddText, onToTranscript }: { transcript: string; onAddText: (text: string, label: string) => void; onToTranscript: (text: string) => void }) {
  const { cloud, feature, shown } = useFeature(SCRIPT.id);
  const { form: p, useTranscript, job, result, error, recent } = useStore(scriptWriterStore);
  const [showAll, setShowAll] = useState(false);
  const account = cloud?.me ? (cloud.me.email ?? null) : undefined;
  const available = !!feature?.available;
  const loadRecent = () =>
    listCloudJobs()
      .then((r) => scriptWriterStore.set({ recent: recentScripts(r.jobs) }))
      .catch(() => {}); // the list is a convenience; the writer works without it
  useEffect(() => {
    if (account === undefined) return;
    setAccount(scriptWriterStore, account);
    if (account && available) void loadRecent();
  }, [account, available]);
  if (!shown || !cloud || !feature) return null;

  const busy = job !== undefined;
  const hasTranscript = transcript.trim().length > 0;
  const sendTranscript = useTranscript && hasTranscript;
  const set = <K extends keyof typeof p>(k: K, v: (typeof p)[K]) => scriptWriterStore.set({ form: { ...scriptWriterStore.get().form, [k]: v } });

  return (
    <section className="mx-2 mt-4 flex flex-col gap-2 rounded-xl border border-(--color-border) p-3 text-caption" data-testid="cloud-script">
      <h3 className="flex items-center gap-1.5 font-semibold">
        <PenLine className="h-4 w-4 text-accent-500" /> AI script writer
        <span className="ml-auto rounded-full bg-accent-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-accent-600">Cloud AI</span>
      </h3>
      {!feature.available ? (
        <Unavailable feature={feature} />
      ) : (
        <>
          <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="What to write">
            {SCRIPT_KINDS.map((k) => (
              <button key={k} type="button" role="radio" aria-checked={p.kind === k} onClick={() => set("kind", k)} className={`rounded-full border px-2.5 py-1 ${p.kind === k ? "border-primary-500 bg-primary-500/10 font-semibold text-primary-600" : "border-(--color-border) text-(--color-text-muted)"}`}>
                {KIND_LABEL[k]}
              </button>
            ))}
          </div>
          <textarea
            value={p.brief}
            onChange={(e) => set("brief", e.target.value)}
            maxLength={2000}
            rows={3}
            placeholder={hasTranscript ? "Optional: what's the video about, who's it for, anything to include?" : "What's the video about? Who's it for? Anything to include?"}
            className={`${field} resize-y`}
            aria-label="Brief"
          />
          {hasTranscript && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={useTranscript} onChange={(e) => scriptWriterStore.set({ useTranscript: e.target.checked })} />
              Use this project's captions as the transcript{transcript.length > SCRIPT_MAX_TRANSCRIPT ? " (first part only)" : ""}
            </label>
          )}
          <div className="grid grid-cols-2 gap-1.5">
            <select value={p.platform} onChange={(e) => set("platform", e.target.value as ScriptParams["platform"])} className={field} aria-label="Platform">
              {SCRIPT_PLATFORMS.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            <select value={p.tone} onChange={(e) => set("tone", e.target.value as ScriptParams["tone"])} className={field} aria-label="Tone">
              {SCRIPT_TONES.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            <select value={p.language} onChange={(e) => set("language", e.target.value as ScriptParams["language"])} className={field} aria-label="Language">
              <option value="auto">Same language</option>
              {CLOUD_LANGUAGES.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
            {p.kind === "script" && (
              <select value={p.durationSec} onChange={(e) => set("durationSec", Number(e.target.value))} className={field} aria-label="Length">
                {[15, 30, 60, 90, 120, 180, 300, 600].map((s) => (
                  <option key={s} value={s}>
                    {s < 60 ? `${s} seconds` : `${s / 60} min`}
                  </option>
                ))}
              </select>
            )}
          </div>
          <button
            type="button"
            className={primaryBtn}
            disabled={busy || (!p.brief.trim() && !sendTranscript)}
            data-testid="cloud-script-run"
            onClick={async () => {
              scriptWriterStore.set({ error: null, job: null });
              const by = scriptWriterStore.get().account;
              const mine = () => scriptWriterStore.get().account === by;
              try {
                const items = (await run<{ items: { label: string; text: string }[] }>(cloud, SCRIPT, { ...p, transcript: sendTranscript ? transcript.slice(0, SCRIPT_MAX_TRANSCRIPT) : "" }, (j) => mine() && scriptWriterStore.set({ job: j }), new AbortController().signal)).items;
                if (!mine()) return;
                scriptWriterStore.set({ result: { kind: p.kind, items } });
                void loadRecent();
              } catch (e) {
                if (mine() && (e as { name?: string }).name !== "AbortError") scriptWriterStore.set({ error: (e as Error).message });
              } finally {
                if (mine()) scriptWriterStore.set({ job: undefined });
              }
            }}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {busy ? statusText(job ?? null) : `Write ${KIND_LABEL[p.kind].toLowerCase()} · 1 credit`}
          </button>
          {error && (
            <p className="text-danger-600" role="alert">
              {error}
            </p>
          )}
          {busy && <p className="text-(--color-text-muted)">You can use other panels meanwhile. The script will be here when you come back.</p>}
          {result && (
            <div className="grid grid-cols-2 gap-1.5">
              <CopyButton text={scriptText(result)} className={smallBtn}>
                Copy all
              </CopyButton>
              <button type="button" className={smallBtn} onClick={() => onToTranscript(scriptText(result))} title="Put it in Transcript › Script, where you can edit it" data-testid="script-to-transcript">
                <FileText className="h-3.5 w-3.5" /> Edit in Transcript
              </button>
            </div>
          )}
          {result && (
            <ol className="flex flex-col gap-1.5" data-testid="cloud-script-result">
              {result.items.map((it, i) => (
                <li key={i} className="rounded-lg bg-(--color-bg-subtle) p-2.5">
                  <div className="mb-1 flex items-center gap-1">
                    <span className="font-semibold">{it.label}</span>
                    <CopyButton text={it.text} label={`Copy ${it.label}`} className="ml-auto rounded p-1 text-(--color-text-muted) hover:text-(--color-text)" />
                    {it.text.length <= 140 && (
                      <button type="button" className="rounded p-1 text-(--color-text-muted) hover:text-(--color-text)" aria-label={`Add ${it.label} as text`} title="Add as text at the playhead" onClick={() => onAddText(it.text, it.label)}>
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <p className="whitespace-pre-wrap">{it.text}</p>
                </li>
              ))}
            </ol>
          )}
          {recent.length > 0 && (
            <div className="flex flex-col gap-1" data-testid="cloud-script-recent">
              <h4 className="mt-1 font-semibold">Recent scripts</h4>
              {(showAll ? recent : recent.slice(0, 4)).map((r: SavedScript) => (
                <button key={r.id} type="button" onClick={() => scriptWriterStore.set({ result: { kind: r.kind, items: r.items }, error: null })} className="flex flex-col rounded-lg px-2 py-1.5 text-left hover:bg-(--color-bg-subtle)">
                  <span className="w-full truncate">{r.items[0].text}</span>
                  <span className="text-[11px] text-(--color-text-faint)">
                    {KIND_LABEL[r.kind] ?? "Script"} · {when(r.createdAt)}
                  </span>
                </button>
              ))}
              {recent.length > 4 && !showAll && (
                <button type="button" onClick={() => setShowAll(true)} className="px-2 text-left text-(--color-text-muted) underline">
                  Show {recent.length - 4} more
                </button>
              )}
              <p className="px-2 text-[11px] text-(--color-text-faint)">Kept in your account for 30 days. A script in Transcript is saved with the project.</p>
            </div>
          )}
          <p className="text-(--color-text-faint)">AI-written — check facts before you publish.</p>
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// The project's script (Transcript panel)
// ---------------------------------------------------------------------------

/** An editable script that belongs to the project. Keeps its own text while typing, so keystrokes don't redraw the editor. */
export function ScriptEditor({ initial, onChange, onWriteWithAi }: { initial: string; onChange: (text: string) => void; onWriteWithAi: () => void }) {
  const [text, setText] = useState(initial);
  const { words, seconds } = speakingTime(text);
  return (
    <div className="flex flex-col gap-2 px-2 text-caption" data-testid="script-editor">
      <textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(e.target.value);
        }}
        rows={18}
        aria-label="Script"
        placeholder="Write or paste your script here, or let AI write a first version."
        className={`${field} resize-y p-3 text-body-sm leading-6`}
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-(--color-text-muted)">
          {words} word{words === 1 ? "" : "s"} · about {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")} spoken
        </span>
        <CopyButton text={text} className={smallBtn}>
          Copy all
        </CopyButton>
      </div>
      <button type="button" className={smallBtn} onClick={onWriteWithAi}>
        <Sparkles className="h-3.5 w-3.5" /> Write with AI
      </button>
      <p className="text-(--color-text-faint)">Saved with this project. It's your notes to read from: editing it doesn't change the video.</p>
    </div>
  );
}
