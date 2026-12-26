import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, Captions, Eye, EyeOff, Film, Image as ImageIcon, Lock, LockOpen, Music, RotateCcw, Shapes, Trash2, Type, Volume2, VolumeX } from "lucide-react";
import type { EditResult, TimelineEngine } from "../../../../lib/timeline/engine";
import type { TimelineModel } from "../../../../lib/timeline/model";
import { clipTimelineEnd, type Clip } from "../../../../lib/timeline/clip";
import { withTrack } from "../../../../lib/timeline/track";
import { effectParamPath } from "../../../../lib/effects/model";
import { getEffectDefinition } from "../../../../lib/effects/registry";
import { activeLook, applyLook, LOOKS, setGrade } from "../../../../lib/effects/looks";
import { valueAt } from "../../../../lib/animation/properties";
import { Scopes } from "./Monitors";

/** The right-hand dock: Layers and History, and the Color page of the inspector. */

const KIND_ICON = { video: Film, overlay: Film, image: ImageIcon, text: Type, graphic: Shapes, caption: Captions, audio: Music } as const;
const mini = "grid h-6 w-6 shrink-0 place-items-center rounded-[4px] text-(--color-text-muted) hover:bg-(--studio-hover) hover:text-(--color-text) disabled:opacity-30";

export function LayersPanel({ engine, frame, selectedIds, onSelect, apply, onMenu }: { engine: TimelineEngine; frame: number; selectedIds: string[]; onSelect: (ids: string[]) => void; apply: (r: EditResult) => void; onMenu: (e: React.MouseEvent, trackId: string) => void }) {
  const tl = engine.timeline;
  const [renaming, setRenaming] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; over: number } | null>(null);
  const current = tl.trackIds.find((id) => tl.tracks[id].clipIds.some((c) => selectedIds.includes(c))) ?? null;
  const at = current ? tl.trackIds.indexOf(current) : -1;
  return (
    <div className="flex h-full flex-col" data-testid="layers-panel">
      <ul className="studio-scroll min-h-0 flex-1 overflow-y-auto">
        {tl.trackIds.length === 0 && <li className="px-4 py-6 text-center text-[12px] text-(--color-text-muted)">Everything you add becomes a layer here. The top one is in front.</li>}
        {tl.trackIds.map((trackId, index) => {
          const track = tl.tracks[trackId];
          const clips = track.clipIds.map((id) => tl.clips[id]);
          const active = clips.find((c) => frame >= c.timelineStart && frame < clipTimelineEnd(c)) ?? clips[0];
          const selected = clips.some((c) => selectedIds.includes(c.id));
          const Icon = KIND_ICON[track.kind];
          const audio = track.kind === "audio";
          return (
            <li
              key={trackId}
              draggable={renaming !== trackId}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/x-layer", trackId);
                setDrag({ id: trackId, over: index });
              }}
              onDragOver={(e) => {
                if (!drag) return;
                e.preventDefault();
                e.stopPropagation();
                if (drag.over !== index) setDrag({ ...drag, over: index });
              }}
              onDrop={(e) => {
                if (!drag) return;
                e.preventDefault();
                e.stopPropagation();
                if (tl.trackIds.indexOf(drag.id) !== index) apply(engine.reorderTrack(drag.id, index));
                setDrag(null);
              }}
              onDragEnd={() => setDrag(null)}
              onContextMenu={(e) => (e.preventDefault(), onMenu(e, trackId))}
              className={`flex h-8 items-center gap-1 border-b border-(--color-border) px-1.5 text-[12px] ${selected ? "bg-primary-500/20" : "hover:bg-(--studio-hover)"} ${drag && drag.over === index && drag.id !== trackId ? "shadow-[inset_0_2px_0_var(--color-primary-500)]" : ""}`}
            >
              {audio ? (
                <button type="button" className={mini} onClick={() => apply(engine.setTrackMuted(trackId, !track.muted))} aria-label={track.muted ? "Unmute track" : "Mute track"}>
                  {track.muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                </button>
              ) : (
                <button type="button" className={mini} onClick={() => apply(engine.setTrackVisible(trackId, !track.visible))} aria-label={track.visible ? "Hide layer" : "Show layer"}>
                  {track.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5 opacity-50" />}
                </button>
              )}
              <span className="grid h-5 w-6 shrink-0 place-items-center rounded-[3px] bg-(--studio-well) text-(--color-text-muted)">
                <Icon className="h-3 w-3" />
              </span>
              {renaming === trackId ? (
                <input
                  autoFocus
                  defaultValue={track.name}
                  aria-label="Layer name"
                  onFocus={(e) => e.target.select()}
                  onBlur={(e) => {
                    const name = e.target.value.trim();
                    setRenaming(null);
                    if (name && name !== track.name) apply(engine.transact((t) => ({ ...t, tracks: { ...t.tracks, [trackId]: withTrack(t.tracks[trackId], { name }) } })));
                  }}
                  onKeyDown={(e) => (e.key === "Enter" || e.key === "Escape") && (e.key === "Escape" && (e.currentTarget.value = track.name), e.currentTarget.blur())}
                  className="min-w-0 flex-1 rounded-[3px] border border-primary-500 bg-(--studio-well) px-1 py-0.5 outline-none"
                />
              ) : (
                <button
                  type="button"
                  onClick={(e) => {
                    if (!active) return;
                    if (e.shiftKey) onSelect(selectedIds.includes(active.id) ? selectedIds.filter((id) => id !== active.id) : [...selectedIds, active.id]);
                    else onSelect([active.id]);
                  }}
                  onDoubleClick={() => setRenaming(trackId)}
                  className="min-w-0 flex-1 truncate py-1 text-left"
                  title={`${track.name} — double-click to rename, drag to reorder`}
                >
                  {track.name}
                </button>
              )}
              <button type="button" className={`${mini} ${track.locked ? "!text-primary-500" : "opacity-60"}`} onClick={() => apply(engine.setTrackLocked(trackId, !track.locked))} aria-label={track.locked ? "Unlock layer" : "Lock layer"}>
                {track.locked ? <Lock className="h-3 w-3" /> : <LockOpen className="h-3 w-3" />}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="flex h-8 shrink-0 items-center gap-0.5 border-t border-(--color-border) px-1.5">
        <button type="button" className={mini} disabled={at <= 0} onClick={() => apply(engine.reorderTrack(current!, at - 1))} aria-label="Bring forward" title="Bring forward">
          <ArrowUp className="h-3.5 w-3.5" />
        </button>
        <button type="button" className={mini} disabled={at < 0 || at === tl.trackIds.length - 1} onClick={() => apply(engine.reorderTrack(current!, at + 1))} aria-label="Send backward" title="Send backward">
          <ArrowDown className="h-3.5 w-3.5" />
        </button>
        <span className="flex-1 px-2 text-[11px] text-(--color-text-faint)">Top is in front</span>
        <button type="button" className={mini} disabled={!current} onClick={() => apply(engine.removeTrack(current!))} aria-label="Delete layer" title="Delete this layer and its clips">
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

export function HistoryPanel({ entries, onGo }: { entries: { label: string; current: boolean }[]; onGo: (index: number) => void }) {
  const now = entries.findIndex((e) => e.current);
  return (
    <ol className="studio-scroll h-full overflow-y-auto py-1" data-testid="history-panel">
      {entries
        .map((e, i) => (
          <li key={i}>
            <button type="button" onClick={() => onGo(i)} aria-current={e.current ? "step" : undefined} className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] ${e.current ? "bg-primary-500/20 text-(--color-text)" : i > now ? "text-(--color-text-faint) italic hover:bg-(--studio-hover)" : "text-(--color-text-muted) hover:bg-(--studio-hover)"}`}>
              <span className="w-6 text-right font-mono text-[10px] text-(--color-text-faint)">{i || ""}</span>
              <span className="truncate">{e.label}</span>
            </button>
          </li>
        ))
        .reverse()}
    </ol>
  );
}

// ---------------------------------------------------------------------------

const BASIC: { type: string; key: string; label: string; track: string }[] = [
  { type: "temperature", key: "amount", label: "Temperature", track: "linear-gradient(to right,#3b82f6,#a3a3a3,#f59e0b)" },
  { type: "tint", key: "amount", label: "Tint", track: "linear-gradient(to right,#22c55e,#a3a3a3,#d946ef)" },
  { type: "exposure", key: "stops", label: "Exposure", track: "linear-gradient(to right,#111,#888,#fff)" },
  { type: "contrast", key: "amount", label: "Contrast", track: "" },
  { type: "brightness", key: "amount", label: "Brightness", track: "linear-gradient(to right,#111,#888,#fff)" },
  { type: "saturation", key: "amount", label: "Saturation", track: "linear-gradient(to right,#888,#b45309,#dc2626)" },
];
const CREATIVE: typeof BASIC = [
  { type: "sharpen", key: "amount", label: "Sharpen", track: "" },
  { type: "vignette", key: "amount", label: "Vignette", track: "" },
  { type: "grain", key: "amount", label: "Film grain", track: "" },
  { type: "glow", key: "intensity", label: "Glow", track: "" },
];

/** COLOR — looks, the everyday grading sliders and scopes in one place. Every slider is one of the clip's own effects, so the Effects tab shows the same values. */
export function ColorPanel({
  timeline,
  clip,
  frame,
  locked,
  thumbnail,
  onDraft,
  apply,
  scope,
}: {
  timeline: TimelineModel;
  clip: Clip;
  frame: number;
  locked: boolean;
  thumbnail: string | null;
  /** Shows an uncommitted timeline while a slider is dragged. */
  onDraft: (tl: TimelineModel | null) => void;
  apply: (edit: (tl: TimelineModel) => TimelineModel) => void;
  scope: { frame: () => CanvasImageSource | null; version: () => number };
}) {
  const look = activeLook(timeline, clip.id);
  const hasGrade = (clip.effects ?? []).some((e) => [...BASIC, ...CREATIVE].some((b) => b.type === e.type));
  const slider = (d: (typeof BASIC)[number]) => {
    const p = getEffectDefinition(d.type)!.params.find((x) => x.key === d.key)!;
    const own = clip.effects?.find((e) => e.type === d.type);
    const value = own ? valueAt(clip, effectParamPath(own.id, d.key), frame - clip.timelineStart, timeline.composition) : 0;
    return (
      <GradeSlider
        key={d.type}
        label={d.label}
        value={value}
        min={p.min}
        max={d.type === "exposure" ? 3 : p.max}
        low={d.type === "exposure" ? -3 : p.min}
        step={p.step}
        scale={p.unit === "%" ? 100 : 1}
        track={d.track}
        off={own?.enabled === false}
        disabled={locked}
        onDraft={(v) => onDraft(v === null ? null : setGrade(timeline, clip.id, d.type, d.key, v, frame))}
        onCommit={(v) => apply((tl) => setGrade(tl, clip.id, d.type, d.key, v, frame))}
      />
    );
  };
  return (
    <div className="flex flex-col gap-4 p-3" data-testid="color-panel">
      <Scopes frame={scope.frame} version={scope.version} />
      <section>
        <h3 className="studio-heading">Looks</h3>
        <div className="grid grid-cols-3 gap-1.5">
          <LookTile label="Original" css="none" on={!hasGrade} thumbnail={thumbnail} disabled={locked} onPick={() => hasGrade && apply((tl) => applyLook(tl, clip.id, null))} />
          {LOOKS.map((l) => (
            <LookTile key={l.id} label={l.label} css={l.css} on={look === l.id} thumbnail={thumbnail} disabled={locked} onPick={() => apply((tl) => applyLook(tl, clip.id, l.id))} />
          ))}
        </div>
      </section>
      <section className="flex flex-col gap-2.5">
        <h3 className="studio-heading !mb-0 flex items-center justify-between">
          Basic correction
          <button type="button" disabled={!hasGrade || locked} onClick={() => apply((tl) => applyLook(tl, clip.id, null))} className="flex items-center gap-1 text-[11px] font-normal text-(--color-text-muted) hover:text-(--color-text) disabled:opacity-40">
            <RotateCcw className="h-3 w-3" /> Reset
          </button>
        </h3>
        {BASIC.map(slider)}
      </section>
      <section className="flex flex-col gap-2.5">
        <h3 className="studio-heading !mb-0">Creative</h3>
        {CREATIVE.map(slider)}
      </section>
    </div>
  );
}

function LookTile({ label, css, on, thumbnail, disabled, onPick }: { label: string; css: string; on: boolean; thumbnail: string | null; disabled: boolean; onPick: () => void }) {
  return (
    <button type="button" onClick={onPick} disabled={disabled} aria-pressed={on} data-look={label} className={`overflow-hidden rounded-[4px] border text-left disabled:opacity-40 ${on ? "border-primary-500 ring-1 ring-primary-500" : "border-(--color-border) hover:border-(--color-border-strong)"}`}>
      <span className="block aspect-[4/3] bg-[linear-gradient(135deg,#334155,#c08457_55%,#fcd9b6)] bg-cover bg-center" style={{ filter: css, ...(thumbnail ? { backgroundImage: `url(${thumbnail})` } : {}) }} />
      <span className="block truncate px-1.5 py-1 text-[11px]">{label}</span>
    </button>
  );
}

/** Drag, type, use the arrow keys, or double-click the name to go back to zero. One undo step per change. */
function GradeSlider({ label, value, low, min, max, step, scale, track, off, disabled, onDraft, onCommit }: { label: string; value: number; low: number; min: number; max: number; step: number; scale: number; track: string; off: boolean; disabled: boolean; onDraft: (v: number | null) => void; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState<number | null>(null);
  const [text, setText] = useState<string | null>(null);
  const last = useRef(value);
  const shown = draft ?? value;
  const finish = () => {
    if (draft === null) return;
    setDraft(null);
    onDraft(null);
    if (last.current !== value) onCommit(last.current);
  };
  const commitText = () => {
    if (text === null) return;
    const n = Number(text) / scale;
    setText(null);
    if (text.trim() !== "" && Number.isFinite(n) && Math.abs(n - value) > 1e-6) onCommit(Math.min(max, Math.max(min, n)));
  };
  return (
    <div className={`grid grid-cols-[78px_1fr_46px] items-center gap-2 text-[12px] ${off ? "opacity-50" : ""}`}>
      <span className="truncate text-(--color-text-muted)" onDoubleClick={() => !disabled && value !== 0 && onCommit(Math.max(min, 0))} title="Double-click to reset">
        {label}
      </span>
      <input
        type="range"
        aria-label={label}
        min={low}
        max={max}
        step={step}
        value={shown}
        disabled={disabled}
        onChange={(e) => {
          last.current = Number(e.target.value);
          setDraft(last.current);
          onDraft(last.current);
        }}
        onPointerUp={finish}
        onKeyUp={finish}
        onBlur={finish}
        className="studio-range w-full"
        style={track ? ({ "--track": track } as React.CSSProperties) : undefined}
      />
      <input
        type="text"
        inputMode="decimal"
        aria-label={`${label} value`}
        disabled={disabled}
        value={text ?? String(Number((shown * scale).toFixed(scale === 1 ? 2 : 0)))}
        onFocus={(e) => (setText(e.target.value), e.target.select())}
        onChange={(e) => setText(e.target.value)}
        onBlur={commitText}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        className="w-full rounded-[3px] border border-(--color-border) bg-(--studio-well) px-1 py-0.5 text-right font-mono text-[11px] outline-none focus:border-primary-500"
      />
    </div>
  );
}
