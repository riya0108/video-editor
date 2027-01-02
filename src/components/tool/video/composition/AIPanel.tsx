import { useEffect, useReducer, useRef, useState } from "react";
import { Loader2, RotateCcw, X } from "lucide-react";
import type { Clip } from "../../../../lib/timeline/clip";
import type { TimelineModel } from "../../../../lib/timeline/model";
import type { AIEditingSession } from "../../../../lib/ai/session";
import type { AIJob } from "../../../../lib/ai/jobs";
import { AIError } from "../../../../lib/ai/errors";
import type { AnyProvider } from "../../../../lib/ai/registry";
import type { Availability } from "../../../../lib/ai/provider";
import type { AIFeatureId, AIResult, AIResultItem, Box } from "../../../../lib/ai/types";
import * as apply from "../../../../lib/ai/apply";

/**
 * AI PANEL (AI_EDITING_ARCHITECTURE.md §8) — runs one AI tool on the selected clip and shows what it found:
 *  - its options and one main button; when the tool can't run here, why;
 *  - progress with a way to stop, and errors with a way to try again;
 *  - what it found: untick, jump to, rename; then one button that turns it into an edit (one undo step, media untouched).
 */

export interface AIPanelProps {
  session: AIEditingSession;
  /** What this page can run; the first is the default, more than one shows a choice. */
  features: readonly AIFeatureId[];
  /** The main button. */
  action: string;
  timeline: TimelineModel;
  clip: Clip | null;
  frame: number;
  /** Runs a pure timeline edit as one undo step; returns an error message or null. */
  onApply: (edit: (tl: TimelineModel) => TimelineModel) => string | null;
  onSeek: (frame: number) => void;
  /** Source pixel size of a clip's media (for reframe / removal placement). */
  sourceSize: (clip: Clip) => { width: number; height: number } | null;
  /** Maps a normalized point of the analysed clip's picture to composition px at a frame (for "attach layer"). */
  pictureToComp: (clipId: string, frame: number) => ((nx: number, ny: number) => { x: number; y: number }) | null;
  /** Other layers that can be attached to a track. */
  layers: { id: string; label: string }[];
  /** The timeline with its canvas in another shape (unchanged when it already has it). */
  fitCanvas: (tl: TimelineModel, aspect: number) => TimelineModel;
  /** The clip's picture at the playhead and its time in the source, to draw a box on. */
  pictureAt: () => Promise<{ image: CanvasImageSource; width: number; height: number; time: number } | null>;
}

const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

/** "3 quiet gaps" and so on — the first line of a result. */
function found(r: AIResult): string {
  const n = r.items.filter((i) => !(r.feature === "scene-detection" && i.kind === "shot")).length;
  const many = (one: string, more = `${one}s`) => (n === 0 ? `No ${more} found` : `Found ${n} ${n === 1 ? one : more}`);
  switch (r.feature) {
    case "shot-detection":
      return many("shot");
    case "scene-detection":
      return many("scene");
    case "object-detection":
      return many("thing");
    case "face-detection":
      return many("face");
    case "speaker-detection":
      return n ? `Heard ${new Set(r.items.map((i) => (i.kind === "speaker-turn" ? i.speaker : ""))).size} voice(s)` : "No voices found";
    case "silence-detection":
      return many("quiet gap");
    case "filler-detection":
      return many("filler word");
    case "highlight-detection":
      return many("good moment");
    case "broll-suggestions":
      return many("idea");
    case "auto-reframe":
      return "New framing is ready";
    case "object-removal":
      return "Ready to remove";
    case "object-tracking":
      return n ? "Got it. What should follow it?" : "Couldn't follow that";
  }
}

function itemSummary(it: AIResultItem): string {
  switch (it.kind) {
    case "shot":
    case "scene":
      return `${fmt(it.start)} to ${fmt(it.end)}`;
    case "detection-track":
      return `${it.label.charAt(0).toUpperCase()}${it.label.slice(1)}, ${fmt(it.start)} to ${fmt(it.end)}`;
    case "speaker-turn":
      return `${fmt(it.start)} to ${fmt(it.end)}`;
    case "silence":
      return `${fmt(it.start)}, ${(it.end - it.start).toFixed(1)} s long`;
    case "filler":
      return `“${it.text}” at ${fmt(it.start)}`;
    case "reframe":
      return `Follows the ${it.subject}`;
    case "highlight":
      return `${fmt(it.start)} to ${fmt(it.end)}: ${it.reasons.join(", ")}`;
    case "object-removal":
      return it.cameraMotion > 3 ? "The camera moves here, so the patch may show." : "Covers the spot with the background behind it.";
    case "track":
      return it.lostTimes.length ? "Lost sight of it for part of the clip" : "Followed all the way";
    case "broll":
      return `${fmt(it.start)}: “${it.query}”`;
  }
}

const aspectOf = (r: AIResult) => r.items.reduce((a, i) => (i.kind === "reframe" ? i.aspect : a), 16 / 9);

/** The clip's own picture: drag to draw a box (0..1 of the picture). */
function RegionPicker({ load, value, onChange }: { load: AIPanelProps["pictureAt"]; value: Box | null; onChange: (b: Box, time: number) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const time = useRef(0);
  const from = useRef<{ x: number; y: number } | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const loadRef = useRef(load);
  loadRef.current = load;
  const refresh = () => {
    setState("loading");
    loadRef.current().then(
      (p) => {
        const c = canvas.current;
        if (!c) return;
        if (!p) return setState("failed");
        const k = Math.min(1, 640 / Math.max(p.width, p.height));
        c.width = Math.round(p.width * k);
        c.height = Math.round(p.height * k);
        c.getContext("2d")!.drawImage(p.image, 0, 0, c.width, c.height);
        time.current = p.time;
        setState("ready");
      },
      () => setState("failed"),
    );
  };
  useEffect(refresh, []);
  const at = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  return (
    <div className="flex flex-col gap-1.5">
      <div
        className="relative mx-auto w-fit cursor-crosshair touch-none overflow-hidden rounded-lg bg-(--color-bg-subtle) select-none"
        data-testid="region-picker"
        onPointerDown={(e) => {
          if (state !== "ready") return;
          e.currentTarget.setPointerCapture(e.pointerId);
          from.current = at(e);
        }}
        onPointerMove={(e) => {
          const a = from.current;
          if (!a) return;
          const b = at(e);
          onChange({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }, time.current);
        }}
        onPointerUp={() => (from.current = null)}
        onPointerCancel={() => (from.current = null)}
      >
        <canvas ref={canvas} className="block max-h-72 max-w-full" role="img" aria-label="The clip at the playhead. Drag to draw a box." />
        {value && <span className="pointer-events-none absolute border-2 border-primary-400 bg-primary-500/20 shadow-[0_0_0_9999px_rgba(0,0,0,.45)]" style={{ left: pct(value.x), top: pct(value.y), width: pct(value.w), height: pct(value.h) }} />}
        {state !== "ready" && <span className="absolute inset-0 grid place-items-center text-caption text-(--color-text-muted)">{state === "loading" ? "Loading picture…" : "Couldn't show the picture"}</span>}
      </div>
      <button type="button" className="self-center text-[11px] text-(--color-text-muted) underline" onClick={refresh}>
        Use the picture at the playhead
      </button>
    </div>
  );
}

const pct = (v: number) => `${Math.round(v * 1000) / 10}%`;
const MAIN = "flex w-full items-center justify-center gap-2 rounded-lg bg-primary-600 px-3 py-2.5 text-body-sm font-semibold text-white hover:bg-primary-700 disabled:pointer-events-none disabled:opacity-45";
const SELECT = "w-full rounded-md border border-(--color-border) bg-(--color-surface) px-2 py-1.5";

const itemStart = (it: AIResultItem): number | null => ("start" in it ? it.start : it.kind === "track" ? it.keys[0]?.time ?? null : it.kind === "reframe" ? it.keys[0]?.time ?? null : null);

export default function AIPanel(p: AIPanelProps) {
  const { session, clip } = p;
  const [, rerender] = useReducer((x: number) => x + 1, 0);
  const [caps, setCaps] = useState<{ feature: AIFeatureId; provider: AnyProvider | null; availability: Availability }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [feature, setFeature] = useState<AIFeatureId>(p.features[0]);
  const [aspect, setAspect] = useState(9 / 16);
  const [speakers, setSpeakers] = useState<number | "auto">("auto");
  const [precision, setPrecision] = useState<"fast" | "precise">("fast");
  const [region, setRegion] = useState<{ box: Box; time: number } | null>(null);
  const [attachTo, setAttachTo] = useState<string>("");

  useEffect(() => session.queue.subscribe(() => rerender()), [session]);
  useEffect(() => session.store.subscribe(() => rerender()), [session]);
  useEffect(() => {
    void session.registry.capabilities(session.services).then(setCaps);
  }, [session]);

  // Following or erasing something found on this page shows its result here too.
  const shows = (f: AIFeatureId) => p.features.includes(f) || (p.features.includes("object-detection") && (f === "object-tracking" || f === "object-removal"));
  const results = clip ? session.store.list({ clipId: clip.id }).filter((r) => shows(r.feature)) : [];
  const job = clip ? [...session.queue.jobs].reverse().find((j) => j.clipId === clip.id && shows(j.feature)) : undefined;
  const running = job?.status === "queued" || job?.status === "processing";
  const availability = caps.find((c) => c.feature === feature)?.availability;
  const needsBox = feature === "object-tracking" || feature === "object-removal";
  const boxOk = !!region && region.box.w > 0.01 && region.box.h > 0.01;

  const run = async (feature: AIFeatureId, params: Record<string, unknown> = {}) => {
    if (!clip) return;
    setError(null);
    setNotice(null);
    try {
      await session.run(feature, clip, params);
    } catch (e) {
      setError(e instanceof AIError ? e.message : String(e));
    }
  };
  const paramsFor = (f: AIFeatureId): Record<string, unknown> => (f === "shot-detection" || f === "scene-detection" ? { precision } : f === "auto-reframe" ? { aspect } : f === "speaker-detection" ? (speakers === "auto" ? {} : { speakers }) : f === "object-tracking" ? { region: region?.box, startTime: region?.time } : f === "object-removal" ? { region: region?.box } : {});

  const doApply = (edit: (tl: TimelineModel) => TimelineModel, ok: string) => {
    setError(null);
    try {
      const err = p.onApply(edit);
      if (err) setError(err);
      else setNotice(ok);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const toFrame = (r: AIResult, t: number) => {
    const c = p.timeline.clips[r.target.clipId];
    return c ? apply.sourceToTimeline(p.timeline, c, t) : null;
  };

  const others = p.layers.filter((l) => l.id !== clip?.id);

  const resultActions = (r: AIResult) => {
    const btn = MAIN;
    const size = clip ? p.sourceSize(clip) : null;
    switch (r.feature) {
      case "shot-detection":
      case "scene-detection":
      case "highlight-detection":
        return (
          <button type="button" className={btn} onClick={() => doApply((tl) => apply.splitAtBoundaries(tl, r).timeline, "Done. The clip is split at every ticked spot.")}>
            Split the clip here
          </button>
        );
      case "silence-detection":
      case "filler-detection":
        return (
          <>
            <button type="button" className={btn} onClick={() => doApply((tl) => apply.removeRanges(tl, r, { closeGaps: true }).timeline, "Done. The ticked parts are cut out. Undo brings them back.")} title="Later clips on this track move left; other tracks stay where they are">
              Cut out the ticked parts
            </button>
            <button type="button" className="text-[11px] text-(--color-text-muted) underline" onClick={() => doApply((tl) => apply.removeRanges(tl, r, { closeGaps: false }).timeline, "Done. The ticked parts are cut out and their gaps left empty.")}>
              Cut, but leave empty gaps
            </button>
          </>
        );
      case "speaker-detection":
        return (
          <button type="button" className={btn} onClick={() => doApply((tl) => apply.labelCaptionSpeakers(tl, r).timeline, "Done. Your captions now show who is speaking.")}>
            Add the names to my captions
          </button>
        );
      case "auto-reframe":
        return (
          <button type="button" className={btn} disabled={!size} onClick={() => size && doApply((tl) => apply.applyReframe(p.fitCanvas(tl, aspectOf(r)), r, size).timeline, "Done. The video has the new shape and the clip follows the person.")}>
            Use this framing
          </button>
        );
      case "broll-suggestions":
        return (
          <button type="button" className={btn} onClick={() => doApply((tl) => apply.addBrollPlaceholders(tl, r).timeline, "Done. Empty spots added to the timeline.")}>
            Add empty spots to the timeline
          </button>
        );
      default:
        return null;
    }
  };

  const itemActions = (r: AIResult, it: AIResultItem) => {
    const b = "rounded-md px-2 py-1 border border-(--color-border) hover:border-primary-400 hover:bg-(--color-bg-subtle)";
    if (it.kind === "detection-track" || it.kind === "track") {
      const first = it.kind === "track" ? it.keys[0] : it.detections[0];
      const box = first?.box;
      return (
        <span className="flex flex-wrap gap-1">
          <button type="button" className={b} onClick={() => doApply((tl) => apply.maskFromTrack(tl, r, it.id, { mode: "blur" }).timeline, "Done. It stays blurred as it moves.")}>
            Blur it
          </button>
          {r.feature !== "face-detection" && (
            <button type="button" className={b} onClick={() => doApply((tl) => apply.maskFromTrack(tl, r, it.id, { mode: "mask" }).timeline, "Done. Only that part shows now.")}>
              Show only this
            </button>
          )}
          {it.kind === "detection-track" && r.feature !== "face-detection" && box && (
            <>
              <button type="button" className={b} onClick={() => void run("object-tracking", { region: box, startTime: first.time, label: it.label })}>
                Follow it
              </button>
              <button type="button" className={b} onClick={() => void run("object-removal", { region: { x: Math.max(0, box.x - box.w * 0.15), y: Math.max(0, box.y - box.h * 0.15), w: Math.min(1, box.w * 1.3), h: Math.min(1, box.h * 1.3) } })}>
                Erase it
              </button>
            </>
          )}
          {it.kind === "track" && others.length > 0 && (
            <select value={attachTo} onChange={(e) => setAttachTo(e.target.value)} className={SELECT} aria-label="Layer that follows it">
              <option value="">Make a layer follow it…</option>
              {others.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
          )}
          {it.kind === "track" && attachTo && (
            <button type="button" className={b} onClick={() => doApply((tl) => apply.attachLayerToTrack(tl, r, it.id, attachTo, (cid, f) => { const m = p.pictureToComp(cid, f); return m ? { boxCenterToComp: m } : null; }).timeline, "Done. That layer now moves with it.")}>
              Attach it
            </button>
          )}
        </span>
      );
    }
    if (it.kind === "object-removal") {
      const size = clip ? p.sourceSize(clip) : null;
      return (
        <button type="button" className={MAIN} disabled={!size} onClick={() => size && doApply((tl) => apply.addObjectRemovalLayer(tl, r, it.id, { width: Number(r.metrics.plateWidth), height: Number(r.metrics.plateHeight) }, size).timeline, "Done. It's covered by a new layer above the clip.")}>
          Erase it from the clip
        </button>
      );
    }
    return null;
  };

  const single = (r: AIResult) => r.feature === "auto-reframe" || r.feature === "object-removal" || r.feature === "object-tracking";
  const label = (text: string, control: React.ReactNode) => (
    <label className="flex flex-col gap-1">
      <span className="font-medium">{text}</span>
      {control}
    </label>
  );

  return (
    <div className="flex flex-col gap-3 text-caption" data-testid="ai-panel">
      {p.features.length > 1 &&
        label(
          "Split at",
          <select value={feature} onChange={(e) => setFeature(e.target.value as AIFeatureId)} className={SELECT}>
            <option value="shot-detection">Every camera cut</option>
            <option value="scene-detection">Only where the scene changes</option>
          </select>,
        )}
      {(feature === "shot-detection" || feature === "scene-detection") &&
        label(
          "How carefully",
          <select value={precision} onChange={(e) => setPrecision(e.target.value as "fast" | "precise")} className={SELECT}>
            <option value="fast">Quick</option>
            <option value="precise">Every frame (slower, finds jump cuts)</option>
          </select>,
        )}
      {feature === "auto-reframe" &&
        label(
          "Shape",
          <select value={aspect} onChange={(e) => setAspect(Number(e.target.value))} className={SELECT}>
            <option value={9 / 16}>Vertical 9:16 (Reels, Shorts, TikTok)</option>
            <option value={1}>Square 1:1</option>
            <option value={4 / 5}>Portrait 4:5 (Instagram post)</option>
            <option value={16 / 9}>Wide 16:9 (YouTube)</option>
          </select>,
        )}
      {feature === "speaker-detection" &&
        label(
          "How many people speak?",
          <select value={String(speakers)} onChange={(e) => setSpeakers(e.target.value === "auto" ? "auto" : Number(e.target.value))} className={SELECT}>
            <option value="auto">Not sure, find out</option>
            {[2, 3, 4].map((n) => (
              <option key={n} value={n}>
                {n} people
              </option>
            ))}
          </select>,
        )}
      {needsBox && clip && <RegionPicker key={clip.id} load={p.pictureAt} value={region?.box ?? null} onChange={(box, time) => setRegion({ box, time })} />}

      <button type="button" className={results.length && !running ? `${MAIN} !bg-transparent !text-(--color-text) border border-(--color-border)` : MAIN} disabled={!clip || running || availability?.available === false || (needsBox && !boxOk)} onClick={() => void run(feature, paramsFor(feature))} data-run={feature}>
        {running && <Loader2 className="h-4 w-4 animate-spin" />}
        {running ? "Working…" : needsBox && !boxOk ? "Draw a box first" : results.length ? `${p.action} again` : p.action}
      </button>
      {availability && !availability.available && <p className="text-(--color-text-muted)">This tool can't run here: {availability.reason}</p>}

      {running && job && (
        <div className="flex flex-col gap-1.5" role="status">
          <span className="h-1.5 overflow-hidden rounded-full bg-(--color-border)">
            <span className="block h-full bg-primary-500" style={{ width: pct(job.progress) }} />
          </span>
          <span className="flex justify-between text-(--color-text-muted)">
            {Math.round(job.progress * 100)}% done
            <button type="button" className="underline" onClick={() => session.queue.cancel(job.id)}>
              Stop
            </button>
          </span>
        </div>
      )}
      {job?.status === "failed" && job.error && (
        <div className="flex items-start gap-2 rounded-lg bg-danger-500/10 px-3 py-2" role="alert">
          <span className="flex-1">{job.error.message}</span>
          <button type="button" className="flex items-center gap-1 underline" onClick={() => session.queue.retry(job.id)}>
            <RotateCcw className="h-3 w-3" /> Try again
          </button>
        </div>
      )}
      {error && (
        <p className="rounded-lg bg-danger-500/10 px-3 py-2" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="rounded-lg bg-success-500/10 px-3 py-2" role="status">
          {notice}
        </p>
      )}

      {results.map((r) => {
        const items = r.items.filter((it) => !(r.feature === "scene-detection" && it.kind === "shot"));
        const ticks = items.length > 0 && !single(r) && r.feature !== "object-detection" && r.feature !== "face-detection";
        const all = items.every((i) => i.accepted);
        return (
          <section key={r.id} className="flex flex-col gap-2.5 rounded-xl border border-(--color-border) p-3" data-result-feature={r.feature} data-result-id={r.id}>
            <header className="flex items-center gap-2">
              <h4 className="flex-1 text-body-sm font-semibold">{found(r)}</h4>
              <button type="button" onClick={() => session.store.remove(r.id)} className="rounded p-1 text-(--color-text-muted) hover:bg-(--color-bg-subtle)" aria-label="Clear this result">
                <X className="h-3.5 w-3.5" />
              </button>
            </header>
            {(r.feature === "object-removal" ? [] : r.warnings).map((w) => (
              <p key={w} className="text-(--color-text-muted)">
                {w}
              </p>
            ))}
            {ticks && items.length > 1 && (
              <button type="button" className="self-start text-(--color-text-muted) underline" onClick={() => session.store.setAllAccepted(r.id, !all)}>
                {all ? "Untick all" : "Tick all"}
              </button>
            )}
            {items.length > 0 && (
              <ol className="flex max-h-72 flex-col gap-1.5 overflow-auto">
                {items.slice(0, 200).map((it) => {
                  const start = itemStart(it);
                  const f = start !== null ? toFrame(r, start) : null;
                  return (
                    <li key={it.id} className="flex flex-wrap items-center gap-2" data-item-kind={it.kind}>
                      {ticks && <input type="checkbox" checked={it.accepted} onChange={(e) => session.store.updateItem(r.id, it.id, { accepted: e.target.checked })} aria-label={`Use ${itemSummary(it)}`} />}
                      {it.kind === "speaker-turn" && (
                        <input
                          defaultValue={it.speaker}
                          onBlur={(e) => {
                            try {
                              if (e.target.value !== it.speaker) session.store.updateItem(r.id, it.id, { speaker: e.target.value });
                            } catch (err) {
                              setError((err as Error).message);
                            }
                          }}
                          className="w-24 rounded border border-(--color-border) bg-(--color-surface) px-1.5 py-0.5"
                          aria-label="Speaker name"
                        />
                      )}
                      <button type="button" className={`min-w-0 flex-1 text-left enabled:hover:underline ${ticks && !it.accepted ? "opacity-50" : ""}`} disabled={f === null} onClick={() => f !== null && p.onSeek(f)} title="Go to this moment">
                        {itemSummary(it)}
                      </button>
                      {itemActions(r, it)}
                    </li>
                  );
                })}
              </ol>
            )}
            {items.length > 0 && <div className="flex flex-col items-center gap-1.5">{resultActions(r)}</div>}
          </section>
        );
      })}
    </div>
  );
}
