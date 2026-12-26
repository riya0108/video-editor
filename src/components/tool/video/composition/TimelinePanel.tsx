import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AudioLines, Eye, EyeOff, FoldHorizontal, Lock, LockOpen, Magnet, Maximize2, Minus, Plus, Rows3, Scissors, Trash2 } from "lucide-react";
import AudioWaveform from "./AudioWaveform";
import type { WaveformPeaks } from "../../../../lib/audio/engine-core";
import { isAudibleKind } from "../../../../lib/audio/model";
import { isTrimmableContent } from "../../../../lib/timeline/clip";
import type { FilmstripStore } from "../../../../lib/composition/filmstrip";
import type { TimelineModel } from "../../../../lib/timeline/model";
import { clipDurationFrames, clipTimelineEnd, type Clip } from "../../../../lib/timeline/clip";
import { collectSnapPoints, snapToNearest } from "../../../../lib/timeline/snapping";
import { formatTimecode } from "../../../../lib/timeline/time-model";
import { transitionWindow } from "../../../../lib/transitions/model";
import { getTransitionDefinition } from "../../../../lib/transitions/registry";

/**
 * TIMELINE VIEW for the composition engine (TEXT_ENGINE_ARCHITECTURE.md §7).
 * A thin view over existing engine operations — no timeline logic lives
 * here: moving calls moveClip, edge-dragging calls trimClip (which already
 * clamps and rejects overlaps), snapping uses timeline/snapping.ts. A drag
 * renders live locally and commits ONE engine edit (one undo step) on release.
 *
 * Rows follow the layer stack: top row = front-most track (same order as the
 * Layers list and the canvas z-order).
 *
 * Tools (the shell's tool strip): select moves and trims; blade splits where you click; track selects everything from
 * a clip onward; slip changes which part of the source shows; hand scrolls; zoom zooms.
 */
export type TimelineTool = "select" | "track" | "blade" | "slip" | "hand" | "zoom";

/** What the menus can ask of the view. */
export interface TimelineApi {
  zoomIn: () => void;
  zoomOut: () => void;
  fit: () => void;
  readonly snapping: boolean;
  toggleSnapping: () => void;
}

export interface TimelinePanelProps {
  timeline: TimelineModel;
  frame: number;
  selectedClipIds: readonly string[];
  onSeek: (frame: number) => void;
  onSelectionChange: (ids: string[]) => void;
  onMoveClip: (clipId: string, newStart: number) => void;
  onTrimClip: (clipId: string, edge: "start" | "end", newFrame: number) => void;
  onDelete: (ids: string[]) => void;
  /** Drag a keyframe diamond: move every property's keyframe at that frame. Absolute frames. */
  onMoveKeyframes?: (clipId: string, fromFrame: number, toFrame: number) => void;
  /** Transitions (Phase 10): bars over their windows (click = select, drag an edge = resize), ＋ at bare cuts between adjacent clips. */
  selectedTransitionId?: string | null;
  onSelectTransition?: (transitionId: string | null) => void;
  onAddTransition?: (fromClipId: string | null, toClipId: string | null) => void;
  onResizeTransition?: (transitionId: string, duration: number) => void;
  onDeleteTransition?: (transitionId: string) => void;
  /** Split the selected clip at the playhead (makes two adjacent clips — the place transitions go between). */
  onSplit?: (clipId: string, atFrame: number) => void;
  /** Audio (Phase 11): per-source decode state + waveform peaks, and track mute/solo. */
  audio?: {
    state: (sourceId: string) => string;
    peaks: (sourceId: string) => WaveformPeaks | undefined;
  };
  onToggleTrackMute?: (trackId: string) => void;
  onToggleTrackSolo?: (trackId: string) => void;
  onToggleTrackVisible: (trackId: string) => void;
  onToggleTrackLock: (trackId: string) => void;
  tool: TimelineTool;
  playing: boolean;
  films: FilmstripStore | null;
  inOut: { in: number | null; out: number | null };
  onMoveClips: (clipIds: string[], delta: number) => void;
  onMoveToTrack: (clipId: string, newStart: number, trackId: string) => void;
  onSlip: (clipId: string, delta: number) => void;
  onRippleDelete: (ids: string[]) => void;
  onCloseGaps: () => void;
  onClipMenu: (e: React.MouseEvent, clipId: string) => void;
  onTrackMenu: (e: React.MouseEvent, trackId: string) => void;
  apiRef?: { current: TimelineApi | null };
  /** Snapping was switched, so menus showing it can redraw. */
  onViewChange?: () => void;
}

type Drag =
  | { type: "move"; clipId: string; startX: number; origStart: number; moved: boolean }
  | { type: "trim"; clipId: string; edge: "start" | "end"; startX: number; orig: number; moved: boolean }
  | { type: "group"; clipId: string; ids: string[]; startX: number; delta: number; moved: boolean }
  | { type: "slip"; clipId: string; startX: number; delta: number; moved: boolean }
  | { type: "hand"; x: number; y: number }
  | { type: "seek" };

const HEADER_W = 184;
/** Row heights by track kind, for the three sizes of the height button. */
const ROW_H = { video: [34, 58, 92], audio: [30, 46, 78], other: [24, 28, 38] } as const;
const rowHeight = (kind: string, size: number) => (kind === "video" || kind === "image" || kind === "overlay" ? ROW_H.video : kind === "audio" ? ROW_H.audio : ROW_H.other)[size];
const HEIGHT_KEY = "clipbench.studio.trackHeight";
/** Zoom limits in pixels per second: from a two-hour project in one view to single frames. */
const MIN_PPS = 0.15;
const MAX_PPS = 900;

/** One hue per kind of clip, the same in the track tag and the clip. */
const KIND: Record<string, { tag: string; hue: string; clip: string }> = {
  video: { tag: "V", hue: "oklch(62% .11 258)", clip: "oklch(43% .085 258)" },
  overlay: { tag: "V", hue: "oklch(62% .11 258)", clip: "oklch(43% .085 258)" },
  image: { tag: "V", hue: "oklch(66% .1 225)", clip: "oklch(45% .075 225)" },
  text: { tag: "T", hue: "oklch(66% .14 320)", clip: "oklch(46% .115 320)" },
  graphic: { tag: "G", hue: "oklch(66% .13 292)", clip: "oklch(46% .11 292)" },
  caption: { tag: "C", hue: "oklch(72% .12 65)", clip: "oklch(47% .09 60)" },
  audio: { tag: "A", hue: "oklch(68% .12 160)", clip: "oklch(41% .075 162)" },
};
const EDGE_PX = 6;
const SNAP_PX = 8;

export default function TimelinePanel({
  timeline,
  frame,
  selectedClipIds,
  onSeek,
  onSelectionChange,
  onMoveClip,
  onTrimClip,
  onDelete,
  onMoveKeyframes,
  selectedTransitionId,
  onSelectTransition,
  onAddTransition,
  onResizeTransition,
  onDeleteTransition,
  onSplit,
  audio,
  onToggleTrackMute,
  onToggleTrackSolo,
  onToggleTrackVisible,
  onToggleTrackLock,
  tool,
  playing,
  films,
  inOut,
  onMoveClips,
  onMoveToTrack,
  onSlip,
  onRippleDelete,
  onCloseGaps,
  onClipMenu,
  onTrackMenu,
  apiRef,
  onViewChange,
}: TimelinePanelProps) {
  const transDrag = useRef<{ id: string; startX: number; orig: number; sign: number; moved: boolean } | null>(null);
  const [transLive, setTransLive] = useState<{ id: string; duration: number } | null>(null);
  const keyDrag = useRef<{ clipId: string; from: number; startX: number; moved: boolean } | null>(null);
  const [keyLive, setKeyLive] = useState<{ clipId: string; from: number; to: number } | null>(null);
  const laneRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const [live, setLive] = useState<{ clipId: string; start: number; end: number } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  /** The visible part of the lanes, in pixels. */
  const [win, setWin] = useState({ left: 0, width: 800 });
  /** Pixels per second; null = the whole project fits the panel. */
  const [pps, setPps] = useState<number | null>(null);
  const [snapping, setSnapping] = useState(true);
  const [size, setSize] = useState(1);
  /** Where the blade would cut, and the track a clip is being dragged onto. */
  const [bladeAt, setBladeAt] = useState<{ clipId: string; frame: number } | null>(null);
  const [overTrack, setOverTrack] = useState<string | null>(null);
  const overRef = useRef<string | null>(null);
  const [offset, setOffset] = useState<{ ids: string[]; delta: number; slip?: boolean } | null>(null);
  const [, redraw] = useState(0);
  useEffect(() => films?.onChange(() => redraw((n) => n + 1)), [films]);
  useEffect(() => {
    try {
      const v = Number(localStorage.getItem(HEIGHT_KEY) ?? 1);
      if ([0, 1, 2].includes(v)) setSize(v);
    } catch {
      /* the default height is fine */
    }
  }, []);
  const fps = timeline.frameRate;
  const contentEnd = Math.max(fps * 5, ...Object.values(timeline.clips).map(clipTimelineEnd));
  const fitFrames = Math.ceil((contentEnd + Math.max(fps, contentEnd * 0.04)) / fps) * fps;
  const totalFrames = pps === null ? fitFrames : Math.max(fitFrames, Math.ceil((win.width / pps) * fps));
  const laneW = pps === null ? win.width : (totalFrames / fps) * pps;

  // The lanes' window: scroll position and width, measured without the track headers.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const read = () => setWin((w) => (w.left === el.scrollLeft && w.width === el.clientWidth - HEADER_W ? w : { left: el.scrollLeft, width: Math.max(50, el.clientWidth - HEADER_W) }));
    const ro = new ResizeObserver(read);
    ro.observe(el);
    el.addEventListener("scroll", read, { passive: true });
    read();
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", read);
    };
  }, []);

  /** The time that must stay under the same pixel through a zoom. */
  const anchor = useRef<{ sec: number; x: number } | null>(null);
  const zoomBy = useCallback(
    (k: number, atX?: number) => {
      const el = scroller.current;
      if (!el) return;
      const now = laneW / (totalFrames / fps);
      const head = (frame / fps) * now - el.scrollLeft;
      // Around the pointer; else around the playhead when it's in view; else around the middle.
      const x = atX ?? (head >= 0 && head <= win.width ? head : win.width / 2);
      anchor.current = { sec: (el.scrollLeft + x) / now, x };
      const next = Math.min(MAX_PPS, Math.max(MIN_PPS, now * k));
      setPps(next * (fitFrames / fps) <= win.width ? null : next); // zoomed all the way out = fit
    },
    [laneW, totalFrames, fps, frame, win.width, fitFrames],
  );
  useLayoutEffect(() => {
    const a = anchor.current;
    anchor.current = null;
    if (a && scroller.current) scroller.current.scrollLeft = pps === null ? 0 : a.sec * pps - a.x;
  }, [pps]);
  // While playing, turn the page when the playhead leaves the view.
  useEffect(() => {
    const el = scroller.current;
    if (!playing || !el || pps === null) return;
    const x = (frame / fps) * pps - el.scrollLeft;
    if (x < 0 || x > win.width - 12) el.scrollLeft = Math.max(0, (frame / fps) * pps - 40);
  }, [playing, frame, pps, fps, win.width]);
  const wheel = useRef(zoomBy);
  wheel.current = zoomBy;
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey && !e.altKey) return;
      e.preventDefault();
      wheel.current(Math.exp(-e.deltaY * 0.008), Math.max(0, e.clientX - el.getBoundingClientRect().left - HEADER_W));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);
  useEffect(() => onViewChange?.(), [snapping, onViewChange]);
  useEffect(() => {
    if (!apiRef) return;
    apiRef.current = { zoomIn: () => zoomBy(1.6), zoomOut: () => zoomBy(1 / 1.6), fit: () => setPps(null), snapping, toggleSnapping: () => setSnapping((v) => !v) };
  });

  const laneWidth = () => laneRef.current?.clientWidth ?? 1;
  const pxPerFrame = () => laneWidth() / totalFrames;
  const frameAt = (clientX: number) => {
    const r = laneRef.current!.getBoundingClientRect();
    return Math.max(0, Math.round((clientX - r.left) / pxPerFrame()));
  };
  const snapTo = (f: number, exclude: string[], withPlayhead = true) =>
    snapping ? snapToNearest(f, collectSnapPoints(timeline, { excludeClipIds: exclude, extra: [...(withPlayhead ? [frame] : []), ...[inOut.in, inOut.out].filter((x): x is number => x !== null)] }), SNAP_PX / pxPerFrame()) : f;
  const snap = (f: number, excludeId: string) => snapTo(f, [excludeId]);
  /** Where the blade cuts: the frame under the pointer, drawn to the playhead when close. */
  const bladeFrame = (clientX: number) => (snapping ? snapToNearest(frameAt(clientX), [frame], SNAP_PX / pxPerFrame()) : frameAt(clientX));

  const onClipPointerDown = (e: React.PointerEvent, clip: Clip) => {
    if (tool === "hand" || tool === "zoom") return; // the lane handles these
    e.stopPropagation();
    if (e.button === 2) {
      if (!selectedClipIds.includes(clip.id)) onSelectionChange([clip.id]);
      return;
    }
    if (e.button !== 0) return;
    const locked = timeline.tracks[clip.trackId]?.locked;
    if (tool === "blade") {
      const f = bladeFrame(e.clientX);
      if (!locked && f > clip.timelineStart && f < clipTimelineEnd(clip)) onSplit?.(clip.id, f);
      setBladeAt(null);
      return;
    }
    if (tool === "track") {
      // Everything from here on; Shift keeps to this track.
      const from = (e.shiftKey ? timeline.tracks[clip.trackId].clipIds : Object.keys(timeline.clips)).filter((id) => timeline.clips[id].timelineStart >= clip.timelineStart && !timeline.tracks[timeline.clips[id].trackId].locked);
      onSelectionChange(from);
      if (from.length) dragRef.current = { type: "group", clipId: clip.id, ids: from, startX: e.clientX, delta: 0, moved: false };
      return grab(e);
    }
    if (tool === "slip") {
      onSelectionChange([clip.id]);
      if (!locked && isTrimmableContent(clip.content)) dragRef.current = { type: "slip", clipId: clip.id, startX: e.clientX, delta: 0, moved: false };
      return grab(e);
    }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const additive = e.shiftKey;
    if (additive) onSelectionChange(selectedClipIds.includes(clip.id) ? selectedClipIds.filter((id) => id !== clip.id) : [...selectedClipIds, clip.id]);
    else if (!selectedClipIds.includes(clip.id)) onSelectionChange([clip.id]);
    if (additive || timeline.tracks[clip.trackId]?.locked) return;
    const nearStart = e.clientX - r.left <= EDGE_PX;
    const nearEnd = r.right - e.clientX <= EDGE_PX;
    if (!nearStart && !nearEnd && selectedClipIds.length > 1 && selectedClipIds.includes(clip.id)) {
      const ids = selectedClipIds.filter((id) => !timeline.tracks[timeline.clips[id]?.trackId]?.locked);
      dragRef.current = { type: "group", clipId: clip.id, ids, startX: e.clientX, delta: 0, moved: false };
      return grab(e);
    }
    dragRef.current = nearStart || nearEnd
      ? { type: "trim", clipId: clip.id, edge: nearStart ? "start" : "end", startX: e.clientX, orig: nearStart ? clip.timelineStart : clipTimelineEnd(clip), moved: false }
      : { type: "move", clipId: clip.id, startX: e.clientX, origStart: clip.timelineStart, moved: false };
    grab(e);
  };
  const grab = (e: React.PointerEvent) => {
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* best-effort */
    }
  };
  /** Pressing on empty timeline: seek, or scroll / zoom with those tools. */
  const onLanePointerDown = (e: React.PointerEvent) => {
    if (e.button === 1 || (tool === "hand" && e.button === 0)) dragRef.current = { type: "hand", x: e.clientX, y: e.clientY };
    else if (e.button !== 0) return;
    else if (tool === "zoom") return zoomBy(e.altKey ? 1 / 1.6 : 1.6, e.clientX - scroller.current!.getBoundingClientRect().left - HEADER_W);
    else {
      onSelectionChange([]);
      dragRef.current = { type: "seek" };
      onSeek(Math.min(totalFrames - 1, frameAt(e.clientX)));
    }
    grab(e);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    if (d.type === "seek") return onSeek(Math.min(totalFrames - 1, frameAt(e.clientX)));
    if (d.type === "hand") {
      const el = scroller.current!;
      el.scrollLeft -= e.clientX - d.x;
      el.scrollTop -= e.clientY - d.y;
      d.x = e.clientX;
      d.y = e.clientY;
      return;
    }
    const df = Math.round((e.clientX - d.startX) / pxPerFrame());
    if (!d.moved && Math.abs(e.clientX - d.startX) < 3) return;
    d.moved = true;
    const clip = timeline.clips[d.clipId];
    if (!clip) return;
    if (d.type === "slip") {
      d.delta = -df; // dragging right shows an earlier part, like pulling the film along
      return setOffset({ ids: [d.clipId], delta: d.delta, slip: true });
    }
    if (d.type === "group") {
      const first = Math.min(...d.ids.map((id) => timeline.clips[id].timelineStart));
      const lead = clip.timelineStart + df;
      d.delta = Math.max(-first, snapTo(lead, d.ids) - clip.timelineStart);
      return setOffset({ ids: d.ids, delta: d.delta });
    }
    if (d.type === "move") {
      // Over another track of the same kind: drop it there.
      const row = (document.elementsFromPoint(e.clientX, e.clientY).find((el) => (el as HTMLElement).dataset?.trackRow) as HTMLElement | undefined)?.dataset.trackRow;
      const target = row && row !== clip.trackId && timeline.tracks[row]?.kind === clip.content.kind && !timeline.tracks[row].locked ? row : null;
      if (target !== overRef.current) setOverTrack((overRef.current = target));
      const dur = clipDurationFrames(clip);
      let start = Math.max(0, d.origStart + df);
      // Snap whichever edge is closer to a snap point.
      const sStart = snap(start, clip.id);
      const sEnd = snap(start + dur, clip.id) - dur;
      start = Math.abs(sStart - start) <= Math.abs(sEnd - start) ? sStart : Math.max(0, sEnd);
      setLive({ clipId: clip.id, start, end: start + dur });
    } else {
      const f = snap(Math.max(0, d.orig + df), clip.id);
      setLive(d.edge === "start" ? { clipId: clip.id, start: Math.min(f, clipTimelineEnd(clip) - 1), end: clipTimelineEnd(clip) } : { clipId: clip.id, start: clip.timelineStart, end: Math.max(f, clip.timelineStart + 1) });
    }
  };

  const onPointerUp = () => {
    const d = dragRef.current;
    dragRef.current = null;
    if (d?.type === "group" && d.moved && d.delta) onMoveClips(d.ids, d.delta);
    else if (d?.type === "slip" && d.moved && d.delta) onSlip(d.clipId, d.delta);
    else if ((d?.type === "move" || d?.type === "trim") && d.moved && live) {
      if (d.type === "trim") onTrimClip(d.clipId, d.edge, d.edge === "start" ? live.start : live.end);
      else if (overRef.current) onMoveToTrack(d.clipId, live.start, overRef.current);
      else onMoveClip(d.clipId, live.start);
    }
    overRef.current = null;
    setOverTrack(null);
    setOffset(null);
    setLive(null);
  };

  /** Transition bars + ＋ buttons for one track row (positions in % of the lane, like the clips). */
  const renderTransitions = (trackId: string) => {
    const track = timeline.tracks[trackId];
    const list = Object.values(timeline.transitions ?? {}).filter((t) => t.trackId === trackId);
    const pct = (f: number) => `${(f / totalFrames) * 100}%`;
    const out: React.ReactNode[] = [];
    for (const t of list) {
      const shown = transLive?.id === t.id ? { ...t, duration: transLive.duration } : t;
      const w = transitionWindow(timeline, shown);
      if (!w) continue;
      const selected = t.id === selectedTransitionId;
      const label = getTransitionDefinition(t.type)?.label ?? t.type;
      const edge = (side: "start" | "end") => (
        <span
          role="separator"
          aria-label={`Resize ${label} transition (${side})`}
          className="absolute inset-y-0 z-10 w-1.5 cursor-ew-resize bg-white/70"
          style={side === "start" ? { left: 0 } : { right: 0 }}
          onPointerDown={(e) => {
            e.stopPropagation();
            onSelectTransition?.(t.id);
            if (track.locked) return;
            // Centered windows grow on both sides, so an edge moves half as fast as the duration changes.
            const k = t.fromClipId !== null && t.toClipId !== null && t.alignment === "center" ? 2 : 1;
            transDrag.current = { id: t.id, startX: e.clientX, orig: t.duration, sign: (side === "end" ? 1 : -1) * k, moved: false };
            try {
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            } catch {
              /* best-effort */
            }
          }}
          onPointerMove={(e) => {
            const d = transDrag.current;
            if (!d || d.id !== t.id) return;
            if (!d.moved && Math.abs(e.clientX - d.startX) < 3) return;
            d.moved = true;
            setTransLive({ id: t.id, duration: Math.max(1, d.orig + d.sign * Math.round((e.clientX - d.startX) / pxPerFrame())) });
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            const d = transDrag.current;
            transDrag.current = null;
            if (d?.moved && transLive && transLive.id === t.id) {
              const fitted = transitionWindow(timeline, { ...t, duration: transLive.duration });
              if (fitted && fitted.duration !== t.duration) onResizeTransition?.(t.id, fitted.duration);
            }
            setTransLive(null);
          }}
        />
      );
      out.push(
        <div
          key={t.id}
          role="button"
          aria-label={`${label} transition`}
          aria-pressed={selected}
          data-transition-id={t.id}
          title={`${label} · ${w.duration} frames (${formatTimecode(w.start, fps)} → ${formatTimecode(w.end, fps)})${t.enabled ? "" : " · disabled"}`}
          onPointerDown={(e) => {
            e.stopPropagation();
            onSelectTransition?.(t.id);
          }}
          className={`absolute top-0.5 bottom-0.5 z-30 flex items-center justify-center overflow-hidden rounded border text-[10px] font-semibold text-white shadow ${selected ? "border-primary-300 ring-2 ring-primary-300" : "border-white/80"} ${t.enabled ? "" : "opacity-50"}`}
          style={{
            left: pct(w.start),
            width: pct(w.end - w.start),
            minWidth: 8,
            // Solid backing so the clip label underneath doesn't show through the stripes.
            backgroundColor: "rgba(17,24,39,.85)",
            backgroundImage: "repeating-linear-gradient(135deg, rgba(255,255,255,.22) 0 4px, transparent 4px 8px)",
          }}
        >
          {edge("start")}
          <span className="pointer-events-none truncate px-1.5">{label}</span>
          {edge("end")}
        </div>,
      );
    }
    // ＋ at every bare cut between adjacent clips — not on caption tracks (dozens of back-to-back cues would bury the
    // row; caption transitions are added from the Transitions panel), and not where the clips are too narrow to click.
    const clips = track.kind === "caption" ? [] : track.clipIds.map((id) => timeline.clips[id]);
    for (let i = 1; i < clips.length; i++) {
      const a = clips[i - 1];
      const b = clips[i];
      if (clipTimelineEnd(a) !== b.timelineStart || list.some((t) => t.fromClipId === a.id || t.toClipId === b.id)) continue;
      if (Math.min(clipDurationFrames(a), clipDurationFrames(b)) * (laneW / totalFrames) < 16) continue;
      out.push(
        <button
          key={`add-${a.id}-${b.id}`}
          type="button"
          disabled={track.locked}
          aria-label={`Add transition at ${formatTimecode(b.timelineStart, fps)}`}
          title="Add a transition here"
          data-add-transition={`${a.id}|${b.id}`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => onAddTransition?.(a.id, b.id)}
          className="absolute top-1/2 z-30 flex h-4 w-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white bg-(--color-text) text-[11px] leading-none text-(--color-bg) shadow hover:scale-110 disabled:opacity-30"
          style={{ left: pct(b.timelineStart) }}
        >
          +
        </button>,
      );
    }
    return out;
  };

  const selectedOne = selectedClipIds.length === 1 ? timeline.clips[selectedClipIds[0]] : undefined;
  const splittable = selectedOne && frame > selectedOne.timelineStart && frame < clipTimelineEnd(selectedOne) && !timeline.tracks[selectedOne.trackId]?.locked ? selectedOne : undefined;

  // Ruler: labels at least ~70 px apart, small ticks between them, and only what's in view (a long project zoomed in has thousands).
  const pxSec = laneW / (totalFrames / fps);
  const frameStep = [1 / fps, 2 / fps, 5 / fps, 10 / fps, 0.5].find((st) => pxSec * st >= 70);
  const step = frameStep ?? [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800].find((st) => pxSec * st >= 70) ?? 3600;
  const firstTick = Math.max(0, Math.floor(win.left / pxSec / step));
  const ticks = Array.from({ length: Math.ceil(win.width / (pxSec * step)) + 2 }, (_, i) => (firstTick + i) * step).filter((s) => s * fps <= totalFrames);
  const fmtRuler = (sec: number) => {
    const tc = formatTimecode(Math.round(sec * fps), fps);
    return step < 1 ? tc.slice(3) : sec >= 3600 ? tc.slice(0, 8) : tc.slice(3, 8);
  };
  /** Track names like an editing desk: V1 is the lowest picture track, A1 the highest sound track. */
  const tags: Record<string, string> = {};
  const seen: Record<string, number> = {};
  for (const id of [...timeline.trackIds].reverse()) {
    const k = timeline.tracks[id].kind;
    if (k !== "audio") tags[id] = `${KIND[k].tag}${(seen[KIND[k].tag] = (seen[KIND[k].tag] ?? 0) + 1)}`;
  }
  timeline.trackIds.filter((id) => timeline.tracks[id].kind === "audio").forEach((id, i) => (tags[id] = `A${i + 1}`));
  const playheadX = `${(frame / totalFrames) * 100}%`;

  const tb = "grid h-6 w-6 place-items-center rounded-[4px] text-(--color-text-muted) hover:bg-(--studio-hover) hover:text-(--color-text) disabled:opacity-30 disabled:hover:bg-transparent";
  const hb = "grid h-5 w-5 shrink-0 place-items-center rounded-[3px] text-(--color-text-faint) hover:bg-(--studio-hover) hover:text-(--color-text)";
  const cursor = { select: "", track: "cursor-e-resize", blade: "cursor-crosshair", slip: "cursor-ew-resize", hand: "cursor-grab", zoom: "cursor-zoom-in" }[tool];
  const zoomValue = Math.log(pxSec / MIN_PPS) / Math.log(MAX_PPS / MIN_PPS);

  return (
    <section
      className="flex h-full min-h-0 flex-col bg-(--color-surface) text-caption select-none"
      aria-label="Timeline"
      tabIndex={0}
      onKeyDown={(e) => {
        if ((e.key === "Delete" || e.key === "Backspace") && selectedTransitionId && onDeleteTransition) {
          e.preventDefault();
          e.stopPropagation();
          onDeleteTransition(selectedTransitionId);
        }
      }}
      data-testid="timeline-panel"
    >
      <div className="flex h-8 shrink-0 items-center gap-0.5 border-b border-(--color-border) px-2">
        <span className="mr-2 w-[88px] font-mono text-[12px] text-primary-600 tabular-nums dark:text-primary-300" data-testid="timeline-timecode">
          {formatTimecode(frame, fps)}
        </span>
        <button type="button" className={`${tb} ${snapping ? "!text-primary-600 dark:!text-primary-300" : ""}`} aria-pressed={snapping} onClick={() => setSnapping((v) => !v)} aria-label="Snap on the timeline" title="Snap to clips and the playhead">
          <Magnet className="h-3.5 w-3.5" />
        </button>
        <button type="button" className={tb} disabled={!splittable} onClick={() => splittable && onSplit?.(splittable.id, frame)} aria-label="Split selected clip at playhead" title="Split the selected clip at the playhead (S)">
          <Scissors className="h-3.5 w-3.5" />
        </button>
        <button type="button" className={tb} disabled={selectedClipIds.length === 0} onClick={() => onDelete([...selectedClipIds])} aria-label="Delete selected clips" title="Delete, leaving the gap (⌫)">
          <Trash2 className="h-3.5 w-3.5" />
        </button>
        <button type="button" className={tb} disabled={selectedClipIds.length === 0} onClick={() => onRippleDelete([...selectedClipIds])} aria-label="Delete and close the gap" title="Delete and close the gap (⇧⌫)">
          <FoldHorizontal className="h-3.5 w-3.5" />
        </button>
        <button type="button" className={tb} onClick={onCloseGaps} disabled={timeline.trackIds.length === 0} aria-label="Close all gaps" title="Close every gap on the main track">
          <AudioLines className="h-3.5 w-3.5 rotate-90" />
        </button>
        <span className="flex-1" />
        <button
          type="button"
          className={tb}
          onClick={() => {
            const next = (size + 1) % 3;
            setSize(next);
            try {
              localStorage.setItem(HEIGHT_KEY, String(next));
            } catch {
              /* only remembered for convenience */
            }
          }}
          aria-label="Track height"
          title="Track height: small, medium, large"
        >
          <Rows3 className="h-3.5 w-3.5" />
        </button>
        <button type="button" className={tb} onClick={() => zoomBy(1 / 1.6)} aria-label="Zoom timeline out" title="Zoom out (−)">
          <Minus className="h-3.5 w-3.5" />
        </button>
        <input type="range" min={0} max={1} step={0.005} value={Math.min(1, Math.max(0, zoomValue))} onChange={(e) => zoomBy((MIN_PPS * Math.pow(MAX_PPS / MIN_PPS, Number(e.target.value))) / pxSec)} className="studio-range w-28" aria-label="Timeline zoom" title="Zoom (⌘ + scroll)" />
        <button type="button" className={tb} onClick={() => zoomBy(1.6)} aria-label="Zoom timeline in" title="Zoom in (=)">
          <Plus className="h-3.5 w-3.5" />
        </button>
        <button type="button" className={`${tb} ${pps === null ? "!text-primary-600 dark:!text-primary-300" : ""}`} aria-pressed={pps === null} onClick={() => setPps(null)} aria-label="Fit the whole project" title="Fit the whole project (\\)">
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      </div>

      <div ref={scroller} className="studio-scroll min-h-0 flex-1 overflow-auto" data-testid="timeline-scroller">
        <div style={{ width: laneW + HEADER_W }} className="relative min-h-full" onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
          {/* ruler */}
          <div className="sticky top-0 z-40 flex h-6 border-b border-(--color-border) bg-(--studio-well)">
            <div style={{ width: HEADER_W }} className="sticky left-0 z-10 shrink-0 border-r border-(--color-border) bg-(--studio-well)" />
            <div
              className="relative flex-1 cursor-pointer overflow-hidden"
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                dragRef.current = { type: "seek" };
                grab(e);
                onSeek(Math.min(totalFrames - 1, frameAt(e.clientX)));
              }}
              ref={laneRef}
              data-testid="timeline-ruler"
            >
              {(inOut.in !== null || inOut.out !== null) && (
                <span className="absolute inset-y-0 border-x border-accent-400 bg-accent-400/25" style={{ left: `${((inOut.in ?? 0) / totalFrames) * 100}%`, right: `${(1 - (inOut.out ?? contentEnd) / totalFrames) * 100}%` }} data-testid="in-out-range" />
              )}
              {ticks.map((s) => (
                <span key={s.toFixed(4)} className="absolute top-0 h-full border-l border-(--color-border-strong) pl-1 font-mono text-[10px] leading-4 text-(--color-text-faint)" style={{ left: `${((s * fps) / totalFrames) * 100}%`, width: pxSec * step }}>
                  {fmtRuler(s)}
                  <span className="absolute inset-x-0 bottom-0 h-1.5 bg-[repeating-linear-gradient(to_right,var(--color-border-strong)_0_1px,transparent_1px_20%)]" aria-hidden="true" />
                </span>
              ))}
              <span className="pointer-events-none absolute top-0 z-10 h-full" style={{ left: playheadX }}>
                <svg viewBox="0 0 11 14" className="absolute top-1.5 -left-[5.5px] h-3.5 w-[11px] fill-primary-500" aria-hidden="true">
                  <path d="M0 1a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v7l-5.5 6L0 8z" />
                </svg>
              </span>
            </div>
          </div>

          {timeline.trackIds.map((trackId) => {
            const track = timeline.tracks[trackId];
            const k = KIND[track.kind];
            const h = rowHeight(track.kind, size);
            const audible = isAudibleKind(track.kind);
            return (
              <div key={trackId} data-track-row={trackId} className={`flex border-b border-(--color-border) ${overTrack === trackId ? "bg-primary-500/15" : ""}`} style={{ height: h }}>
                <div style={{ width: HEADER_W }} onContextMenu={(e) => (e.preventDefault(), onTrackMenu(e, trackId))} className="sticky left-0 z-30 flex shrink-0 items-center gap-0.5 border-r border-(--color-border) bg-(--color-surface) pr-1.5 pl-1" title={track.name}>
                  <span className="mr-1 h-[calc(100%-6px)] w-[3px] shrink-0 rounded-full" style={{ background: k.hue }} aria-hidden="true" />
                  <span className="w-6 shrink-0 font-mono text-[10px] font-semibold" style={{ color: k.hue }}>
                    {tags[trackId]}
                  </span>
                  <span className={`min-w-0 flex-1 truncate text-[11px] ${track.visible ? "" : "text-(--color-text-faint) line-through"}`}>{track.name}</span>
                  {audible && onToggleTrackMute && (
                    <>
                      <button type="button" onClick={() => onToggleTrackMute(trackId)} className={`${hb} text-[10px] font-bold ${track.muted ? "!bg-danger-500 !text-white" : ""}`} aria-label={`${track.muted ? "Unmute" : "Mute"} track ${track.name}`} aria-pressed={track.muted} title="Mute">
                        M
                      </button>
                      <button type="button" onClick={() => onToggleTrackSolo?.(trackId)} className={`${hb} text-[10px] font-bold ${track.solo ? "!bg-warning-500 !text-black" : ""}`} aria-label={`${track.solo ? "Unsolo" : "Solo"} track ${track.name}`} aria-pressed={track.solo} title="Solo: hear only soloed tracks">
                        S
                      </button>
                    </>
                  )}
                  {track.kind !== "audio" && (
                    <button type="button" onClick={() => onToggleTrackVisible(trackId)} className={hb} aria-label={`${track.visible ? "Hide" : "Show"} track ${track.name}`} aria-pressed={!track.visible} title={track.visible ? "Hide" : "Show"}>
                      {track.visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3 text-primary-500" />}
                    </button>
                  )}
                  <button type="button" onClick={() => onToggleTrackLock(trackId)} className={hb} aria-label={`${track.locked ? "Unlock" : "Lock"} track ${track.name}`} aria-pressed={track.locked} title={track.locked ? "Unlock" : "Lock"}>
                    {track.locked ? <Lock className="h-3 w-3 text-primary-500" /> : <LockOpen className="h-3 w-3" />}
                  </button>
                </div>
                <div className={`relative flex-1 bg-(--studio-lane) ${track.locked ? "bg-[repeating-linear-gradient(135deg,transparent_0_6px,var(--color-border)_6px_7px)]" : ""} ${cursor}`} onPointerDown={onLanePointerDown}>
                  {track.clipIds.map((id) => {
                    const clip = timeline.clips[id];
                    const moving = offset && !offset.slip && offset.ids.includes(id) ? offset.delta : 0;
                    const start = live?.clipId === id ? live.start : clip.timelineStart + moving;
                    const end = live?.clipId === id ? live.end : clipTimelineEnd(clip) + moving;
                    // Off-screen clips on a zoomed-in timeline cost nothing.
                    const x0 = (start / totalFrames) * laneW;
                    const x1 = (end / totalFrames) * laneW;
                    if (pps !== null && (x1 < win.left - 50 || x0 > win.left + win.width + 50)) return null;
                    const selected = selectedClipIds.includes(id);
                    const c = clip.content;
                    const label = c.kind === "text" || c.kind === "caption" ? (c.speaker ? `${c.speaker}: ` : "") + (c.text || "(empty)") : c.kind === "graphic" && c.shape ? `${track.name} · ${c.shape.type}` : c.kind === "graphic" && c.svg ? `${track.name} · SVG` : c.source?.label ?? track.name;
                    const audioState = c.kind === "audio" && isTrimmableContent(c) && audio ? audio.state(c.source.sourceId) : null;
                    const audioProblem = audioState === "missing" || audioState === "error";
                    const peaks = isTrimmableContent(c) ? audio?.peaks(c.source.sourceId) : undefined;
                    const film = (c.kind === "video" || c.kind === "image" || c.kind === "overlay") && films && h >= 50;
                    const fx = (clip.effects?.length ?? 0) > 0 || (clip.masks?.length ?? 0) > 0;
                    return (
                      <div
                        key={id}
                        role="button"
                        aria-label={`${clip.content.kind} clip ${label}`}
                        aria-pressed={selected}
                        data-clip-id={id}
                        onPointerDown={(e) => onClipPointerDown(e, clip)}
                        onPointerMove={(e) => tool === "blade" && setBladeAt({ clipId: id, frame: bladeFrame(e.clientX) })}
                        onPointerLeave={() => bladeAt && setBladeAt(null)}
                        onContextMenu={(e) => (e.preventDefault(), onClipMenu(e, id))}
                        data-audio-state={audioState ?? undefined}
                        className={`group/clip absolute top-[2px] bottom-[2px] overflow-hidden rounded-[3px] text-white ${tool === "select" ? "cursor-default" : cursor} ${selected ? "z-20 outline-2 -outline-offset-1 outline-(--studio-select)" : "outline-1 -outline-offset-1 outline-white/15"} ${track.locked ? "opacity-60" : ""} ${track.visible ? "" : "opacity-40"}`}
                        style={{ left: `${(start / totalFrames) * 100}%`, width: `${Math.max(0.05, ((end - start) / totalFrames) * 100)}%`, background: audioProblem ? "var(--color-danger-600)" : k.clip }}
                        title={`${label} · ${formatTimecode(start, fps)} → ${formatTimecode(end, fps)}`}
                      >
                        {film && <Film clip={clip} store={films} fps={fps} width={x1 - x0} from={win.left - x0} view={win.width} height={h - 4} slip={offset?.slip && offset.ids[0] === id ? offset.delta : 0} />}
                        {peaks && c.kind === "audio" && <AudioWaveform clip={clip} peaks={peaks} fps={fps} comp={timeline.composition} color="oklch(82% .1 160 / .85)" />}
                        {peaks && film && !clip.audio?.muted && (
                          <span className="absolute inset-x-0 bottom-0 h-[30%] bg-black/45">
                            <AudioWaveform clip={clip} peaks={peaks} fps={fps} comp={timeline.composition} color="oklch(85% .08 240 / .9)" />
                          </span>
                        )}
                        <span className={`pointer-events-none absolute inset-x-0 top-0 flex items-center gap-1 truncate px-1.5 text-[10px] leading-[15px] font-medium ${film ? "bg-black/45" : peaks ? "bg-black/25" : "inset-y-0"}`}>
                          {fx && <span className="rounded-[2px] bg-primary-400 px-0.5 text-[8px] leading-[11px] font-bold text-black" title="Has effects or masks">fx</span>}
                          <span className="truncate">
                            {label}
                            {audioState === "loading" && " · decoding…"}
                            {audioProblem && (audioState === "missing" ? " · missing audio" : " · can't play")}
                          </span>
                        </span>
                        {offset?.slip && offset.ids[0] === id && <span className="absolute inset-x-0 bottom-1 text-center font-mono text-[10px]">{`${offset.delta > 0 ? "+" : ""}${offset.delta}f`}</span>}
                        {bladeAt?.clipId === id && <span className="pointer-events-none absolute inset-y-0 z-30 w-px bg-white shadow-[0_0_0_1px_rgb(0_0_0/.5)]" style={{ left: `${((bladeAt.frame - start) / Math.max(1, end - start)) * 100}%` }} />}
                        {selected && selectedClipIds.length === 1 && clip.animation && (
                          // Keyframe diamonds (union of all animated properties), positioned within the bar.
                        [...new Set(Object.values(clip.animation.tracks).flatMap((t) => t.keyframes.map((k) => k.frame)))]
                          .filter((f) => f >= 0 && f < clipDurationFrames(clip)) // keys outside the clip still shape the curve, but aren't shown
                          .map((f) => {
                            const abs = clip.timelineStart + f;
                            const shown = keyLive && keyLive.clipId === id && keyLive.from === abs ? keyLive.to : abs;
                            return (
                              <span
                                key={f}
                                role="button"
                                aria-label={`Keyframe at ${formatTimecode(abs, fps)}`}
                                title={`Keyframe ${formatTimecode(abs, fps)} — click to jump, drag to move`}
                                data-keyframe-frame={abs}
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  keyDrag.current = { clipId: id, from: abs, startX: e.clientX, moved: false };
                                  try {
                                    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                                  } catch {
                                    /* best-effort */
                                  }
                                }}
                                onPointerMove={(e) => {
                                  const k = keyDrag.current;
                                  if (!k) return;
                                  if (!k.moved && Math.abs(e.clientX - k.startX) < 3) return;
                                  k.moved = true;
                                  const to = Math.max(clip.timelineStart, Math.min(clipTimelineEnd(clip) - 1, k.from + Math.round((e.clientX - k.startX) / pxPerFrame())));
                                  setKeyLive({ clipId: id, from: k.from, to });
                                }}
                                onPointerUp={(e) => {
                                  e.stopPropagation();
                                  const k = keyDrag.current;
                                  keyDrag.current = null;
                                  if (k?.moved && keyLive && keyLive.to !== k.from) onMoveKeyframes?.(id, k.from, keyLive.to);
                                  else if (k) onSeek(k.from);
                                  setKeyLive(null);
                                }}
                                className="absolute top-1/2 z-20 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 cursor-ew-resize border border-white bg-amber-400 shadow"
                                style={{ left: `${((shown - start) / Math.max(1, end - start)) * 100}%` }}
                              />
                            );
                          })
                        )}
                        {tool === "select" && !track.locked && (
                          <>
                            <span className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize bg-white/0 group-hover/clip:bg-white/45" />
                            <span className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize bg-white/0 group-hover/clip:bg-white/45" />
                          </>
                        )}
                      </div>
                    );
                  })}
                  {track.kind !== "audio" && renderTransitions(trackId)}
                </div>
              </div>
            );
          })}
          {/* the playhead, over every row but under the headers */}
          <div className="pointer-events-none absolute top-6 bottom-0 z-[25]" style={{ left: HEADER_W, width: laneW }} aria-hidden="true">
            <span className="absolute inset-y-0 w-px bg-primary-500" style={{ left: playheadX }} data-testid="playhead" />
          </div>
        </div>
      </div>
    </section>
  );
}

/** The pictures along a clip: only the part in view is drawn, on one canvas. */
function Film({ clip, store, fps, width, from, view, height, slip }: { clip: Clip; store: FilmstripStore; fps: number; width: number; from: number; view: number; height: number; slip: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const a = Math.max(0, Math.min(width, from));
  const b = Math.max(a, Math.min(width, from + view));
  useEffect(() => {
    const canvas = ref.current;
    const c = clip.content;
    if (!canvas || b - a < 1 || !("source" in c) || !c.source) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round((b - a) * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext("2d")!;
    ctx.scale(dpr, dpr);
    const inFrame = isTrimmableContent(c) ? c.sourceInFrame + slip : 0;
    const len = clipDurationFrames(clip);
    const any = store.tile(c.source.sourceId, inFrame / fps);
    const tw = any ? Math.max(12, (height * any.width) / any.height) : height * 1.78;
    for (let x = Math.floor(a / tw) * tw; x < b; x += tw) {
      const t = store.tile(c.source.sourceId, (inFrame + (Math.min(width, x + tw / 2) / width) * len) / fps);
      if (t) ctx.drawImage(t, x - a, 0, tw, height);
    }
  });
  return <canvas ref={ref} className="pointer-events-none absolute top-0" style={{ left: a, width: b - a, height }} aria-hidden="true" data-testid="filmstrip" />;
}
