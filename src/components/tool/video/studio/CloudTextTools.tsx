import { useEffect, useRef, useState } from "react";
import { Check, Copy, Languages, Loader2, PenLine, Plus, Sparkles } from "lucide-react";
import type { CloudJob } from "../../../../lib/cloud/client";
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
  const [job, setJob] = useState<CloudJob | null | undefined>(undefined);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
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
              setMessage(null);
              setJob(null);
              abort.current = new AbortController();
              try {
                const r = await run<{ cues: CueText[] }>(cloud, TRANSLATE, { target, cues }, setJob, abort.current.signal);
                const err = onApply(r.cues, target);
                setMessage(err ? { ok: false, text: err } : { ok: true, text: `Translated into ${target}.` });
              } catch (e) {
                if ((e as { name?: string }).name !== "AbortError") setMessage({ ok: false, text: (e as Error).message });
              } finally {
                setJob(undefined);
              }
            }}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {busy ? statusText(job ?? null) : `Translate · ${credits} credit${credits === 1 ? "" : "s"}`}
          </button>
          {busy && (
            <button type="button" className="text-caption text-(--color-text-muted) underline" onClick={() => abort.current?.abort()}>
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

export function ScriptWriterBox({ transcript, onAddText }: { transcript: string; onAddText: (text: string, label: string) => void }) {
  const { cloud, feature, shown } = useFeature(SCRIPT.id);
  const [p, setP] = useState<Omit<ScriptParams, "transcript">>({ kind: "script", brief: "", platform: "YouTube", tone: "Casual", durationSec: 60, language: "auto" });
  const [useTranscript, setUseTranscript] = useState(true);
  const [job, setJob] = useState<CloudJob | null | undefined>(undefined);
  const [items, setItems] = useState<{ label: string; text: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  if (!shown || !cloud || !feature) return null;

  const busy = job !== undefined;
  const hasTranscript = transcript.trim().length > 0;
  const sendTranscript = useTranscript && hasTranscript;
  const set = <K extends keyof typeof p>(k: K, v: (typeof p)[K]) => setP((x) => ({ ...x, [k]: v }));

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
              <input type="checkbox" checked={useTranscript} onChange={(e) => setUseTranscript(e.target.checked)} />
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
              setError(null);
              setJob(null);
              abort.current = new AbortController();
              try {
                const r = await run<{ items: { label: string; text: string }[] }>(cloud, SCRIPT, { ...p, transcript: sendTranscript ? transcript.slice(0, SCRIPT_MAX_TRANSCRIPT) : "" }, setJob, abort.current.signal);
                setItems(r.items);
              } catch (e) {
                if ((e as { name?: string }).name !== "AbortError") setError((e as Error).message);
              } finally {
                setJob(undefined);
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
          {items.length > 0 && (
            <ol className="flex flex-col gap-1.5" data-testid="cloud-script-result">
              {items.map((it, i) => (
                <li key={i} className="rounded-lg bg-(--color-bg-subtle) p-2.5">
                  <div className="mb-1 flex items-center gap-1">
                    <span className="font-semibold">{it.label}</span>
                    <button
                      type="button"
                      className="ml-auto rounded p-1 text-(--color-text-muted) hover:text-(--color-text)"
                      aria-label={`Copy ${it.label}`}
                      onClick={() => {
                        void navigator.clipboard?.writeText(it.text).then(() => {
                          setCopied(i);
                          setTimeout(() => setCopied((c) => (c === i ? null : c)), 1500);
                        });
                      }}
                    >
                      {copied === i ? <Check className="h-3.5 w-3.5 text-success-500" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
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
          <p className="text-(--color-text-faint)">AI-written — check facts before you publish.</p>
        </>
      )}
    </section>
  );
}
