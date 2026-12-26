import type { TimelineEngine, EditResult } from "../../../../lib/timeline/engine";
import type { TimelineModel, CompositionSettings } from "../../../../lib/timeline/model";
import { clipTimelineEnd, type Clip } from "../../../../lib/timeline/clip";
import type { ClipVisualPatch } from "../../../../lib/timeline/visual";
import { closeGaps, editPoints, mainTrackId, moveClipsBy, pasteAttributes, pasteClips, rippleDeleteClips, splitAllAt } from "../../../../lib/timeline/edit-tools";
import { keepRange, rippleDeleteRange } from "../../../../lib/timeline/ripple";
import { splitClip } from "../../../../lib/timeline/operations";
import { EFFECT_DEFINITIONS } from "../../../../lib/effects/registry";
import { activeLook, applyLook, LOOKS } from "../../../../lib/effects/looks";
import { listTransitionDefinitions } from "../../../../lib/transitions/registry";
import { MOTION_PRESETS, type MotionSlot } from "../../../../lib/animation/motion-presets";
import { isAudibleKind } from "../../../../lib/audio/model";
import type { SafeZonePreset } from "../../../../lib/composition";
import type { PreviewApi } from "../composition/CompositionPreview";
import type { TimelineApi, TimelineTool } from "../composition/TimelinePanel";
import { ASPECTS, TEXT_PRESETS, type TextPreset } from "./LibraryDrawers";
import type { Command, Menu, MenuEntry } from "./commands";

/** THE EDITOR'S COMMANDS — built fresh on every render from the current selection, so what's greyed out is always right. */

export interface ToolDef {
  id: TimelineTool;
  label: string;
  key: string;
  hint: string;
}
export const TOOLS: ToolDef[] = [
  { id: "select", label: "Selection", key: "v", hint: "Click to select, drag to move, drag an edge to trim. Shift-click adds to the selection." },
  { id: "track", label: "Select forward", key: "a", hint: "Click a clip to select everything after it, on every track. Shift keeps to one track." },
  { id: "blade", label: "Razor", key: "b", hint: "Click a clip on the timeline to cut it there." },
  { id: "slip", label: "Slip", key: "y", hint: "Drag a video or audio clip to show another part of it without moving it." },
  { id: "hand", label: "Hand", key: "h", hint: "Drag the canvas or the timeline to move around." },
  { id: "zoom", label: "Zoom", key: "z", hint: "Click to zoom in, hold Option or Alt and click to zoom out." },
];

export type DockTab = "layers" | "history";
export interface StudioLayout {
  workspace: string;
  leftW: number;
  rightW: number;
  right: boolean;
  lower: boolean;
  lowerTab: DockTab;
  lowerH: number;
  meters: boolean;
  timelineH: number;
}
export const DEFAULT_LAYOUT: StudioLayout = { workspace: "editing", leftW: 300, rightW: 312, right: true, lower: true, lowerTab: "layers", lowerH: 210, meters: true, timelineH: 290 };

export const WORKSPACES: { id: string; label: string; hint: string; panel: string | null; tab: string; layout: Partial<StudioLayout> }[] = [
  { id: "essentials", label: "Essentials", hint: "A calm layout with only the basics", panel: "media", tab: "edit", layout: { right: true, lower: false, meters: false, timelineH: 230 } },
  { id: "editing", label: "Editing", hint: "Media, properties, layers and a tall timeline", panel: "media", tab: "edit", layout: { right: true, lower: true, lowerTab: "layers", meters: true, timelineH: 290 } },
  { id: "color", label: "Color", hint: "Looks, grading sliders and scopes", panel: null, tab: "color", layout: { right: true, rightW: 340, lower: false, meters: false, timelineH: 220 } },
  { id: "audio", label: "Audio", hint: "Volume, clean-up and meters", panel: "audio", tab: "audio", layout: { right: true, lower: false, meters: true, timelineH: 360 } },
  { id: "captions", label: "Captions", hint: "Generate, style and correct captions", panel: "captions", tab: "edit", layout: { leftW: 360, right: true, lower: false, meters: false, timelineH: 230 } },
  { id: "graphics", label: "Graphics", hint: "Text, stickers, shapes and layers", panel: "elements", tab: "edit", layout: { right: true, lower: true, lowerTab: "layers", lowerH: 260, meters: false, timelineH: 220 } },
];

export interface InOut {
  in: number | null;
  out: number | null;
}

export interface StudioContext {
  engine: TimelineEngine;
  frame: number;
  duration: number;
  fps: number;
  selectedIds: string[];
  selectedClip: Clip | undefined;
  clipboard: Clip[];
  inOut: InOut;
  tool: TimelineTool;
  panel: string | null;
  panels: { id: string; label: string }[];
  layout: StudioLayout;
  dark: boolean;
  safeZone: SafeZonePreset;
  preview: PreviewApi | null;
  timelineView: TimelineApi | null;
  captionTrack: string | null;
  canRemoveBackground: boolean;
  apply: (r: EditResult) => void;
  commitVisuals: (p: Record<string, ClipVisualPatch>) => void;
  setSelection: (ids: string[]) => void;
  seek: (f: number) => void;
  setClipboard: (clips: Clip[]) => void;
  setInOut: (r: InOut) => void;
  setTool: (t: TimelineTool) => void;
  setLayout: (p: Partial<StudioLayout>) => void;
  setWorkspace: (id: string) => void;
  resetLayout: () => void;
  openPanel: (id: string) => void;
  togglePanel: (id: string) => void;
  openTab: (id: string) => void;
  setSafeZone: (z: SafeZonePreset) => void;
  toggleTheme: () => void;
  togglePlay: () => void;
  history: () => void;
  notify: (text: string) => void;
  file: { newProject: () => void; open: () => void; save: () => void; saveAs: () => void; versions: () => void; importMedia: () => void; importSubtitles: () => void; exportSubtitles: (f: "srt" | "vtt" | "vtt-words") => void; exportVideo: () => void };
  addText: (p: TextPreset) => void;
  addShape: (id: string) => void;
  addTransition: (from: string | null, to: string | null, type: string) => void;
  applyMotion: (clipId: string, slot: MotionSlot, id: string | null) => void;
  normalize: (() => void) | null;
  removeBackground: (clip: Clip) => void;
  openTranscript: (tab: "words" | "clips") => void;
  setComposition: (p: Partial<CompositionSettings>) => void;
  openSearch: () => void;
  openShortcuts: () => void;
}

/** The cut nearest the playhead on a track with room for a transition: the two clips that touch there. */
export function nearestCut(tl: TimelineModel, frame: number, trackId: string | null): [string, string] | null {
  if (!trackId) return null;
  const clips = tl.tracks[trackId].clipIds.map((id) => tl.clips[id]).sort((a, b) => a.timelineStart - b.timelineStart);
  let best: [string, string] | null = null;
  let dist = Infinity;
  for (let i = 1; i < clips.length; i++) {
    const cut = clips[i].timelineStart;
    if (clipTimelineEnd(clips[i - 1]) === cut && Math.abs(cut - frame) < dist) {
      dist = Math.abs(cut - frame);
      best = [clips[i - 1].id, clips[i].id];
    }
  }
  return best;
}

export function buildMenus(c: StudioContext): Menu[] {
  const { engine, frame, fps, selectedIds, selectedClip: clip } = c;
  const tl = engine.timeline;
  const some = selectedIds.length > 0;
  const none = !some;
  const kind = clip?.content.kind;
  const visual = !!clip && kind !== "audio";
  const locked = !!clip && tl.tracks[clip.trackId].locked;
  const noVisual = !visual || locked;
  const audible = !!clip && isAudibleKind(clip.content.kind);
  const empty = c.duration <= 1 || tl.trackIds.length === 0;
  const edit = (fn: (t: TimelineModel) => TimelineModel) => c.apply(engine.transact(fn));
  const main = mainTrackId(tl);
  const inside = clip && frame > clip.timelineStart && frame < clipTimelineEnd(clip);
  // With nothing selected, "split" and "trim to playhead" mean the main clip under the playhead — what editors expect.
  const underId = clip ? (inside ? clip.id : null) : ((main && tl.tracks[main].clipIds.find((id) => frame > tl.clips[id].timelineStart && frame < clipTimelineEnd(tl.clips[id]))) || null);
  const points = editPoints(tl);
  const range = c.inOut.in !== null || c.inOut.out !== null ? ([c.inOut.in ?? 0, c.inOut.out ?? c.duration] as const) : null;
  const track = clip ? tl.trackIds.indexOf(clip.trackId) : -1;
  const cut = nearestCut(tl, frame, clip ? clip.trackId : main);
  const vis = (patch: ClipVisualPatch) => clip && c.commitVisuals({ [clip.id]: patch });
  const { width: W, height: H } = tl.composition;
  const tr = clip?.visual?.transform;
  const copy = () => c.setClipboard(selectedIds.map((id) => tl.clips[id]).filter(Boolean));
  const look = visual ? activeLook(tl, clip.id) : null;
  const go = (id: string, label: string, panel: string, also = ""): Command => ({ id, label, also, run: () => c.openPanel(panel) });
  const nudge = (id: string, label: string, keys: string, d: number): Command => ({ id, label, keys, disabled: none, run: () => edit((t) => moveClipsBy(t, selectedIds, d)) });

  return [
    {
      id: "file",
      label: "File",
      items: [
        { id: "new", label: "New project", run: c.file.newProject },
        { id: "open", label: "Open project…", run: c.file.open, also: "load clipbench file" },
        { id: "save", label: "Save", keys: "mod+s", run: c.file.save },
        { id: "save-as", label: "Save as…", keys: "mod+shift+s", run: c.file.saveAs },
        { id: "versions", label: "Version history", run: c.file.versions, also: "restore backup autosave" },
        "-",
        { id: "import", label: "Import media…", keys: "mod+i", run: c.file.importMedia, also: "upload add video image audio" },
        { id: "import-subs", label: "Import subtitles…", run: c.file.importSubtitles, also: "srt vtt captions" },
        go("stock", "Browse stock library", "stock", "free footage photos music"),
        "-",
        { id: "export", label: "Export…", keys: "mod+e", disabled: empty, run: c.file.exportVideo, also: "render download mp4 gif png audio wav" },
        {
          id: "export-subs",
          label: "Export subtitles",
          disabled: !c.captionTrack,
          items: [
            { id: "export-srt", label: "Subtitles as SRT", disabled: !c.captionTrack, run: () => c.file.exportSubtitles("srt") },
            { id: "export-vtt", label: "Subtitles as WebVTT", disabled: !c.captionTrack, run: () => c.file.exportSubtitles("vtt") },
            { id: "export-vttw", label: "Subtitles as WebVTT with word timings", disabled: !c.captionTrack, run: () => c.file.exportSubtitles("vtt-words") },
          ],
        },
        "-",
        { id: "home", label: "Clipbench home", href: "/" },
      ],
    },
    {
      id: "edit",
      label: "Edit",
      items: [
        { id: "undo", label: "Undo", keys: "mod+z", disabled: !engine.canUndo, run: () => (engine.undo(), c.history()) },
        { id: "redo", label: "Redo", keys: "mod+shift+z", altKeys: "mod+y", disabled: !engine.canRedo, run: () => (engine.redo(), c.history()) },
        "-",
        { id: "cut", label: "Cut", keys: "mod+x", disabled: none, run: () => (copy(), c.apply(engine.deleteClips(selectedIds))) },
        { id: "copy", label: "Copy", keys: "mod+c", disabled: none, run: copy },
        {
          id: "paste",
          label: "Paste at playhead",
          keys: "mod+v",
          disabled: c.clipboard.length === 0,
          run: () => {
            let ids: string[] = [];
            const r = engine.transact((t) => {
              const p = pasteClips(t, c.clipboard, frame);
              ids = p.clipIds;
              return p.timeline;
            });
            c.apply(r);
            if (r.ok) c.setSelection(ids);
          },
        },
        { id: "paste-attrs", label: "Paste attributes", keys: "mod+shift+v", disabled: none || c.clipboard.length !== 1, run: () => edit((t) => pasteAttributes(t, c.clipboard[0], selectedIds)), also: "copy effects style grade" },
        { id: "duplicate", label: "Duplicate", keys: "mod+d", disabled: none, run: () => c.apply(engine.duplicateClipsAsLayers(selectedIds, { x: 24, y: 24 })) },
        "-",
        { id: "delete", label: "Delete", keys: "delete", disabled: none, run: () => c.apply(engine.deleteClips(selectedIds)) },
        { id: "ripple-delete", label: "Delete and close gap", keys: "shift+delete", disabled: none, run: () => edit((t) => rippleDeleteClips(t, selectedIds)), also: "ripple" },
        "-",
        { id: "select-all", label: "Select all", keys: "mod+a", disabled: empty, run: () => c.setSelection(Object.keys(tl.clips)) },
        { id: "deselect", label: "Deselect all", keys: "escape", disabled: none, run: () => c.setSelection([]) },
        "-",
        { id: "search", label: "Search every tool…", keys: "mod+k", run: c.openSearch, also: "command palette find" },
      ],
    },
    {
      id: "clip",
      label: "Clip",
      items: [
        { id: "split", label: "Split at playhead", keys: "s", altKeys: "mod+b", disabled: !underId, run: () => edit((t) => splitClip(t, underId!, frame).timeline), also: "cut razor blade" },
        { id: "trim-start", label: "Trim start to playhead", keys: "q", disabled: !underId, run: () => c.apply(engine.trimClip(underId!, "start", frame)), also: "cut beginning" },
        { id: "trim-end", label: "Trim end to playhead", keys: "w", disabled: !underId, run: () => c.apply(engine.trimClip(underId!, "end", frame)), also: "cut ending" },
        nudge("nudge-left", "Move 1 frame earlier", "alt+arrowleft", -1),
        nudge("nudge-right", "Move 1 frame later", "alt+arrowright", 1),
        nudge("nudge-left-s", "Move 1 second earlier", "alt+shift+arrowleft", -fps),
        nudge("nudge-right-s", "Move 1 second later", "alt+shift+arrowright", fps),
        "-",
        {
          id: "transform",
          label: "Transform",
          disabled: noVisual,
          items: [
            { id: "fit", label: "Fit inside canvas", disabled: noVisual, run: () => vis({ fit: "contain", transform: { x: W / 2, y: H / 2, scaleX: 1, scaleY: 1 } }) },
            { id: "fill", label: "Fill the canvas", disabled: noVisual, run: () => vis({ fit: "cover", transform: { x: W / 2, y: H / 2, scaleX: 1, scaleY: 1 } }), also: "cover" },
            { id: "center", label: "Center", disabled: noVisual, run: () => vis({ transform: { x: W / 2, y: H / 2 } }) },
            "-",
            { id: "flip-h", label: "Flip horizontally", keys: "shift+h", disabled: noVisual, run: () => vis({ transform: { flipX: !tr?.flipX } }), also: "mirror" },
            { id: "flip-v", label: "Flip vertically", keys: "shift+v", disabled: noVisual, run: () => vis({ transform: { flipY: !tr?.flipY } }), also: "mirror" },
            { id: "rot-r", label: "Rotate 90° right", disabled: noVisual, run: () => vis({ transform: { rotation: (tr?.rotation ?? 0) + 90 } }) },
            { id: "rot-l", label: "Rotate 90° left", disabled: noVisual, run: () => vis({ transform: { rotation: (tr?.rotation ?? 0) - 90 } }) },
            "-",
            { id: "crop", label: "Crop", disabled: noVisual, checked: c.preview?.mode === "crop", run: () => c.preview?.setMode(c.preview.mode === "crop" ? "transform" : "crop") },
            { id: "reset-transform", label: "Reset position, size and crop", disabled: noVisual, run: () => vis({ transform: { x: W / 2, y: H / 2, scaleX: 1, scaleY: 1, rotation: 0, flipX: false, flipY: false }, crop: { top: 0, right: 0, bottom: 0, left: 0 } }) },
          ],
        },
        {
          id: "arrange",
          label: "Arrange",
          disabled: noVisual,
          items: [
            { id: "to-front", label: "Bring to front", keys: "mod+shift+]", disabled: noVisual || track <= 0, run: () => c.apply(engine.reorderTrack(clip!.trackId, 0)) },
            { id: "forward", label: "Bring forward", keys: "mod+]", disabled: noVisual || track <= 0, run: () => c.apply(engine.reorderTrack(clip!.trackId, track - 1)) },
            { id: "backward", label: "Send backward", keys: "mod+[", disabled: noVisual || track >= tl.trackIds.length - 1, run: () => c.apply(engine.reorderTrack(clip!.trackId, track + 1)) },
            { id: "to-back", label: "Send to back", keys: "mod+shift+[", disabled: noVisual || track >= tl.trackIds.length - 1, run: () => c.apply(engine.reorderTrack(clip!.trackId, tl.trackIds.length - 1)) },
          ],
        },
        {
          id: "audio-menu",
          label: "Audio",
          disabled: !audible,
          items: [
            { id: "mute", label: "Mute clip", disabled: !audible || locked, checked: !!clip?.audio?.muted, run: () => c.apply(engine.setClipAudio(clip!.id, { muted: !clip!.audio?.muted })) },
            { id: "normalize", label: "Normalize loudness", disabled: !c.normalize || locked, run: () => c.normalize?.(), also: "volume peak level" },
            { id: "volume", label: "Volume, fades and gain…", disabled: !audible, run: () => c.openTab("audio") },
          ],
        },
        "-",
        { id: "clip-track-lock", label: "Lock layer", disabled: !clip, checked: locked, run: () => c.apply(engine.setTrackLocked(clip!.trackId, !locked)) },
        { id: "clip-track-hide", label: "Hide layer", disabled: !visual, checked: visual && !tl.tracks[clip.trackId].visible, run: () => c.apply(engine.setTrackVisible(clip!.trackId, !tl.tracks[clip!.trackId].visible)) },
        { id: "keyframes", label: "Animate and keyframes…", disabled: !clip, run: () => c.openTab("motion") },
      ],
    },
    {
      id: "sequence",
      label: "Sequence",
      items: [
        { id: "play", label: "Play or pause", keys: " ", altKeys: "k", disabled: empty, run: c.togglePlay },
        {
          id: "goto",
          label: "Go to",
          disabled: empty,
          items: [
            { id: "goto-start", label: "Start", keys: "home", run: () => c.seek(0) },
            { id: "goto-end", label: "End", keys: "end", run: () => c.seek(c.duration - 1) },
            { id: "prev-edit", label: "Previous cut", keys: "arrowup", run: () => c.seek([...points].reverse().find((p) => p < frame) ?? 0) },
            { id: "next-edit", label: "Next cut", keys: "arrowdown", run: () => c.seek(Math.min(c.duration - 1, points.find((p) => p > frame) ?? c.duration - 1)) },
            { id: "goto-in", label: "In point", keys: "shift+i", disabled: c.inOut.in === null, run: () => c.seek(c.inOut.in!) },
            { id: "goto-out", label: "Out point", keys: "shift+o", disabled: c.inOut.out === null, run: () => c.seek(Math.max(0, c.inOut.out! - 1)) },
          ],
        },
        "-",
        { id: "mark-in", label: "Mark in", keys: "i", disabled: empty, run: () => c.setInOut({ in: frame, out: c.inOut.out !== null && c.inOut.out > frame ? c.inOut.out : null }), also: "range start" },
        { id: "mark-out", label: "Mark out", keys: "o", disabled: empty, run: () => c.setInOut({ in: c.inOut.in !== null && c.inOut.in <= frame ? c.inOut.in : null, out: frame + 1 }), also: "range end" },
        { id: "clear-marks", label: "Clear in and out", keys: "alt+x", disabled: !range, run: () => c.setInOut({ in: null, out: null }) },
        { id: "cut-range", label: "Cut out the marked part", keys: "shift+x", disabled: !range, run: () => (edit((t) => rippleDeleteRange(t, range![0], range![1])), c.setInOut({ in: null, out: null }), c.seek(range![0])), also: "extract remove ripple" },
        { id: "keep-range", label: "Keep only the marked part", disabled: !range, run: () => (edit((t) => keepRange(t, range![0], range![1], c.duration)), c.setInOut({ in: null, out: null }), c.seek(0)), also: "trim" },
        "-",
        { id: "split-all", label: "Split every track at playhead", keys: "shift+s", disabled: empty, run: () => edit((t) => splitAllAt(t, frame)), also: "cut all" },
        { id: "close-gaps", label: "Close gaps on the main track", disabled: !main, run: () => edit((t) => closeGaps(t, main!)) },
        "-",
        {
          id: "canvas",
          label: "Canvas size",
          items: [
            ...ASPECTS.map((a): Command => ({ id: `canvas-${a.id}`, label: `${a.label} — ${a.width}×${a.height}`, checked: W === a.width && H === a.height, run: () => c.setComposition({ width: a.width, height: a.height }), also: `resize ${a.ratio} aspect` })),
            "-" as const,
            { id: "canvas-more", label: "Custom size and background…", run: () => (c.setSelection([]), c.setLayout({ right: true })) },
          ],
        },
      ],
    },
    {
      id: "text",
      label: "Text",
      items: [
        ...TEXT_PRESETS.map((g): Command => ({ id: `text-${g.group}`, label: g.group, items: g.items.map((p): Command => ({ id: `text-${p.id}`, label: p.label, run: () => c.addText(p), also: "add title text" })) })),
        go("text-all", "All text styles…", "text"),
        "-",
        go("captions", "Captions…", "captions", "subtitles generate auto transcribe"),
        go("script", "Write a script…", "ai", "ai hook title"),
        go("brand-text", "Brand fonts and colors…", "brand", "logo"),
      ],
    },
    {
      id: "effects",
      label: "Effects",
      items: [
        {
          id: "looks",
          label: "Looks",
          disabled: noVisual,
          items: [
            { id: "look-none", label: "Original (no look)", disabled: noVisual, run: () => edit((t) => applyLook(t, clip!.id, null)) },
            ...LOOKS.map((l): Command => ({ id: `look-${l.id}`, label: l.label, disabled: noVisual, checked: look === l.id, run: () => edit((t) => applyLook(t, clip!.id, l.id)), also: "look filter grade color" })),
          ],
        },
        ...(["color", "detail", "stylize"] as const).flatMap((cat): MenuEntry[] => {
          const items = EFFECT_DEFINITIONS.filter((d) => d.category === cat);
          return [{ id: `fx-${cat}`, label: { color: "Color", detail: "Blur and sharpen", stylize: "Stylize" }[cat], disabled: noVisual, items: items.map((d): Command => ({ id: `fx-${d.type}`, label: d.label, disabled: noVisual, run: () => (c.apply(engine.addEffect(clip!.id, d.type)), c.openTab("effects")), also: "add effect filter" })) }];
        }),
        "-",
        {
          id: "transitions",
          label: "Transition at nearest cut",
          disabled: !cut,
          items: listTransitionDefinitions().filter((d) => d.type !== "cut").map((d): Command => ({ id: `tr-${d.type}`, label: d.label, disabled: !cut, run: () => c.addTransition(cut![0], cut![1], d.type), also: "transition" })),
        },
        { id: "fade-in", label: "Fade in", disabled: noVisual, run: () => c.addTransition(null, clip!.id, "fade") },
        { id: "fade-out", label: "Fade out", disabled: noVisual, run: () => c.addTransition(clip!.id, null, "fade") },
        "-",
        ...(["in", "out", "loop"] as const).map((slot): Command => ({
          id: `motion-${slot}`,
          label: { in: "Animate in", out: "Animate out", loop: "Animate in a loop" }[slot],
          disabled: noVisual,
          items: [
            { id: `motion-${slot}-none`, label: "None", disabled: noVisual, run: () => c.applyMotion(clip!.id, slot, null) },
            ...MOTION_PRESETS.filter((m) => m.slot === slot).map((m): Command => ({ id: `motion-${m.id}`, label: m.label, disabled: noVisual, run: () => c.applyMotion(clip!.id, slot, m.id), also: "animation motion" })),
          ],
        })),
        { id: "masks", label: "Masks and cutout…", disabled: noVisual, run: () => c.openTab("cutout"), also: "feather shape" },
      ],
    },
    {
      id: "ai",
      label: "AI",
      items: [
        { id: "remove-bg", label: "Remove background", disabled: !c.canRemoveBackground || locked, run: () => (c.openTab("cutout"), c.removeBackground(clip!)), also: "cutout green screen" },
        { id: "swap-bg", label: "Replace or blur background…", disabled: noVisual, run: () => c.openTab("cutout") },
        "-",
        go("auto-captions", "Auto captions…", "captions", "subtitles speech"),
        { id: "edit-by-text", label: "Edit by deleting words…", run: () => c.openTranscript("words"), also: "transcript filler um pauses silence" },
        { id: "shorts", label: "Turn a long video into shorts…", run: () => c.openTranscript("clips"), also: "clips reels highlights" },
        "-",
        go("clean", "Clean up voice…", "audio", "noise denoise"),
        go("stems", "Separate vocals and music…", "audio", "stems karaoke"),
        go("duck", "Lower music under speech…", "audio", "ducking"),
        go("beats", "Cut to the beat…", "audio", "music sync"),
        "-",
        go("ai-tools", "Detect scenes, silence and faces…", "ai", "reframe auto cut"),
        go("translate", "Translate captions…", "captions", "language"),
        go("cloud", "Cloud AI and credits…", "ai", "plan account"),
      ],
    },
    {
      id: "view",
      label: "View",
      items: [
        { id: "zoom-in", label: "Zoom canvas in", keys: "mod+=", run: () => c.preview?.zoomStep(1) },
        { id: "zoom-out", label: "Zoom canvas out", keys: "mod+-", run: () => c.preview?.zoomStep(-1) },
        { id: "zoom-fit", label: "Fit canvas on screen", keys: "mod+0", checked: !!c.preview?.fit, run: () => c.preview?.fitView() },
        { id: "zoom-100", label: "Actual size (100%)", keys: "mod+1", run: () => c.preview?.zoomTo(1) },
        { id: "fullscreen", label: "Full screen preview", keys: "f", run: () => c.preview?.fullscreen() },
        "-",
        { id: "tl-in", label: "Zoom timeline in", keys: "=", altKeys: "+", run: () => c.timelineView?.zoomIn() },
        { id: "tl-out", label: "Zoom timeline out", keys: "-", run: () => c.timelineView?.zoomOut() },
        { id: "tl-fit", label: "Fit timeline", keys: "\\", run: () => c.timelineView?.fit() },
        "-",
        { id: "rulers", label: "Rulers", checked: !!c.preview?.rulers, run: () => c.preview?.toggleRulers() },
        { id: "guides", label: "Guides", checked: !!c.preview?.guides, run: () => c.preview?.toggleGuides() },
        { id: "snap-canvas", label: "Snap on the canvas", checked: !!c.preview?.snapping, run: () => c.preview?.toggleSnapping() },
        { id: "snap-tl", label: "Snap on the timeline", keys: "n", checked: !!c.timelineView?.snapping, run: () => c.timelineView?.toggleSnapping() },
        {
          id: "safe",
          label: "Safe areas",
          items: ([["off", "Off"], ["broadcast", "TV title and action"], ["social", "Social app buttons"]] as [SafeZonePreset, string][]).map(([id, label]): Command => ({ id: `safe-${id}`, label: id === "off" ? "No safe areas" : label, checked: c.safeZone === id, run: () => c.setSafeZone(id) })),
        },
        "-",
        { id: "theme", label: "Dark interface", checked: c.dark, run: c.toggleTheme, also: "light theme appearance" },
      ],
    },
    {
      id: "window",
      label: "Window",
      items: [
        { id: "workspaces", label: "Workspace", items: [...WORKSPACES.map((w, i): Command => ({ id: `ws-${w.id}`, label: `${w.label} workspace`, keys: `alt+${i + 1}`, checked: c.layout.workspace === w.id, run: () => c.setWorkspace(w.id), also: "layout" })), "-", { id: "ws-reset", label: "Reset this workspace", run: c.resetLayout }] },
        "-",
        ...c.panels.map((p): Command => ({ id: `panel-${p.id}`, label: p.label, checked: c.panel === p.id, run: () => c.togglePanel(p.id), also: "panel" })),
        "-",
        { id: "win-props", label: "Properties", checked: c.layout.right, run: () => c.setLayout({ right: !c.layout.right }), also: "inspector panel" },
        { id: "win-color", label: "Color and scopes", disabled: noVisual, run: () => c.openTab("color"), also: "waveform histogram vectorscope" },
        ...(["layers", "history"] as DockTab[]).map((t): Command => ({
          id: `win-${t}`,
          label: t === "layers" ? "Layers" : "History",
          checked: c.layout.right && c.layout.lower && c.layout.lowerTab === t,
          run: () => c.setLayout(c.layout.right && c.layout.lower && c.layout.lowerTab === t ? { lower: false } : { right: true, lower: true, lowerTab: t }),
          also: "panel",
        })),
        { id: "win-meters", label: "Audio meters", checked: c.layout.meters, run: () => c.setLayout({ meters: !c.layout.meters }), also: "volume level" },
      ],
    },
    {
      id: "help",
      label: "Help",
      items: [
        { id: "shortcuts", label: "Keyboard shortcuts", keys: "?", run: c.openShortcuts },
        { id: "tools-page", label: "All quick tools", href: "/tools" },
        { id: "pricing", label: "Plans and credits", href: "/pricing" },
        { id: "contact", label: "Contact support", href: "/contact" },
      ],
    },
  ];
}

/** The tool strip's keys, as commands (they also show up in the search). */
export function toolCommands(tool: TimelineTool, setTool: (t: TimelineTool) => void): Command[] {
  return TOOLS.map((t) => ({ id: `tool-${t.id}`, label: `${t.label} tool`, keys: t.key, altKeys: t.id === "blade" ? "c" : undefined, checked: tool === t.id, run: () => setTool(t.id) }));
}

/** Right-click menus: a short pick from the same commands. "-" keeps groups apart; ones that can't run now are left out. */
export function pickCommands(menus: Menu[], ids: string[]): MenuEntry[] {
  const byId = new Map<string, Command>();
  const walk = (items: MenuEntry[]) => items.forEach((it) => it !== "-" && (byId.set(it.id, it), it.items && walk(it.items)));
  menus.forEach((m) => walk(m.items));
  const out: MenuEntry[] = [];
  for (const id of ids) {
    if (id === "-") {
      if (out.length && out[out.length - 1] !== "-") out.push("-");
      continue;
    }
    const cmd = byId.get(id);
    if (cmd && !cmd.disabled) out.push(cmd);
  }
  while (out[out.length - 1] === "-") out.pop();
  return out;
}
export const CLIP_MENU = ["cut", "copy", "paste", "paste-attrs", "duplicate", "-", "split", "trim-start", "trim-end", "-", "transform", "arrange", "looks", "motion-in", "motion-out", "fade-in", "fade-out", "-", "remove-bg", "mute", "normalize", "-", "clip-track-lock", "clip-track-hide", "-", "delete", "ripple-delete"];
export const CANVAS_MENU = ["paste", "select-all", "-", "canvas", "zoom-fit", "zoom-100", "fullscreen", "-", "rulers", "guides", "snap-canvas", "safe"];
