import { countTool } from "../../../../lib/site/count";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Captions,
  Crop,
  Download,
  Hand,
  ImagePlus,
  Library,
  Loader2,
  Monitor,
  Moon,
  MousePointer2,
  MoveHorizontal,
  Music,
  Palette,
  PanelRight,
  Pause,
  Play,
  Redo2,
  Scissors,
  ScrollText,
  Search,
  Shapes,
  SkipBack,
  SkipForward,
  Sparkles,
  StepBack,
  StepForward,
  Sun,
  TextCursorInput,
  Type,
  Undo2,
  ZoomIn,
} from "lucide-react";
import CompositionPreview, { type PreviewApi } from "../composition/CompositionPreview";
import { TimelineEngine, type EditResult } from "../../../../lib/timeline/engine";
import { formatTimecode, secondsToFrames } from "../../../../lib/timeline/time-model";
import { timelineDurationFrames, type CompositionSettings } from "../../../../lib/timeline/model";
import { clipTimelineEnd, isTrimmableContent, type Clip } from "../../../../lib/timeline/clip";
import type { ClipVisual, ClipVisualPatch } from "../../../../lib/timeline/visual";
import { normalizeTextStyle, type TextStyle } from "../../../../lib/timeline/text-style";
import { normalizeShapeSpec, shapePreset, type ShapePreset } from "../../../../lib/timeline/shape-style";
import { GRAPHICS_LIBRARY } from "../../../../lib/graphics/library";
import { svgSpecFromMarkup } from "../../../../lib/graphics/svg";
import { setCompositionSettings, addTextLayer as addTextLayerOp, addTrack as addTrackOp, insertClip as insertClipOp, setClipAudio as setClipAudioOp, type AuthoredContentPatch } from "../../../../lib/timeline/operations";
import { activeMotionSlots, applyMotionPreset, type MotionSlot } from "../../../../lib/animation/motion-presets";
import { STICKERS } from "../../../../lib/graphics/stickers";
import { DEFAULT_BRAND_KIT, loadBrandKit, logoPosition, saveBrandKit, type BrandKit } from "../../../../lib/brand/brand-kit";
import type { StockItem } from "../../../../lib/stock/providers";
import TimelinePanel, { type TimelineApi, type TimelineTool } from "../composition/TimelinePanel";
import { FilmstripStore } from "../../../../lib/composition/filmstrip";
import { closeGaps, mainTrackId, moveClipsBy, rippleDeleteClips, slipClip } from "../../../../lib/timeline/edit-tools";
import { classifyImport, describeDecodeFailure, dragHasFiles, filesFromDataTransfer, refineImportKind } from "../../../../lib/composition/media-import";
import { createCanvasTextMeasurer, FinalRenderer, MediaFrameProvider, resolveClipLayer, safeZones, type ResolvedLayer, type SafeZonePreset } from "../../../../lib/composition";
import KeyframesPanel from "../composition/KeyframesPanel";
import EffectsPanel from "../composition/EffectsPanel";
import TransitionsPanel from "../composition/TransitionsPanel";
import { applyLook } from "../../../../lib/effects/looks";
import { transitionWindow } from "../../../../lib/transitions/model";
import { listTransitionDefinitions } from "../../../../lib/transitions/registry";
import { updateCaptionText as updateCaptionTextOp, updateEffectParams, updateMask } from "../../../../lib/timeline/operations";
import MasksPanel, { type BackgroundRemovalState } from "../composition/MasksPanel";
import { canRemoveBackground, generateClipMatte, matteSourceIdFor } from "../../../../lib/composition/matte-generation";
import type { MaskPatch } from "../../../../lib/masks/model";
import AIPanel from "../composition/AIPanel";
import { clearGreenScreen, detectScreenHue, greenScreenOf, setGreenScreen } from "../../../../lib/effects/green-screen";
import AiToolsHub, { aiToolById, BackgroundTool } from "./AiToolsHub";
import { CAPTION_PRESETS } from "../../../../lib/captions/caption-model";
import { AI_TOOLS, type AiTool, type AiToolId } from "./ai-tools-catalog";
import VideoExportPanel from "../composition/VideoExportPanel";
import type { RenderDeps } from "../../../../lib/render/job";
import { AIEditingSession } from "../../../../lib/ai/session";
import { createDefaultRegistry } from "../../../../lib/ai/registry";
import { createBrowserServices, createClipMediaSource } from "../../../../lib/ai/media-browser";
import { FACE_MODEL, OBJECT_MODEL, loadFaceDetector, loadObjectDetector, mediapipeAvailable } from "../../../../lib/ai/detectors-mediapipe";
import { applyToPoint } from "../../../../lib/composition/matrix";
import MultiSelectionPanel from "../composition/MultiSelectionPanel";
import AudioPanel from "../composition/AudioPanel";
import CaptionsPanel, { type GenerateOptions } from "../composition/CaptionsPanel";
import { parseSubtitles, toSrt, toVtt } from "../../../../lib/captions/subtitle-io";
import { segmentWords, SEGMENT_PROFILES, toMono16k } from "../../../../lib/captions/segmenter";
import { captionCuesOf } from "../../../../lib/timeline/operations";
import type { CaptionProgress } from "../../../../lib/captions/auto-caption";
import { AudioSourceStore } from "../../../../lib/audio/source-store";
import { AudioPlaybackEngine } from "../../../../lib/audio/playback";
import { clipPeakDb, encodeWav16, mixTimeline } from "../../../../lib/audio/engine-core";
import { cleanVoice } from "../../../../lib/audio/clean";
import { separateStems, resampleTo44k, STEM_SAMPLE_RATE } from "../../../../lib/audio/stems";
import { applyDucking, speechRegions } from "../../../../lib/audio/ducking";
import { beatsOnTimeline, detectBeats, snapCutsToBeats, splitOnBeats, type BeatAnalysis } from "../../../../lib/audio/beats";
import { toMonoChannels } from "../../../../lib/audio/dsp";
import { isFillerWord, rangesForPauses, rangesForWords, timelineWords, transcriptSources, type SourceWord } from "../../../../lib/transcript/transcript";
import { buildShortTimeline, findClips, type ClipCandidate } from "../../../../lib/transcript/clip-finder";
import { rippleDeleteRanges } from "../../../../lib/timeline/ripple";
import { swapBackground, type BackgroundChoice } from "../../../../lib/composition/background-swap";
import { exportGif } from "../../../../lib/export/gif";
import type { TimelineModel } from "../../../../lib/timeline/model";
import { cutoutFor } from "../../../../lib/captions/timeline-bridge";
import { AUDIO_ROLES, guessAudioRole, isAudibleKind } from "../../../../lib/audio/model";
import { valueAt } from "../../../../lib/animation/properties";
import { AssetRegistry } from "../../../../lib/project/asset-registry";
import { encodePng } from "../../../../lib/project/media-host";
import { fsAccessAvailable, pickMediaWithHandles } from "../../../../lib/project/file-target";
import type { ExportSettingsState, ProjectDocument } from "../../../../lib/project/document";
import type { ProjectMeta } from "../../../../lib/project/storage";
import { ProjectFileBar, useProjectPersistence, type PersistenceEditor, type ProjectFileActions } from "../composition/ProjectFileBar";
import { AudioExportBox, FinalRenderBox, PropertiesPanel } from "./StudioPanels";
import { Drawer, FLAT_PANELS, Kbd, Modal, RailButton, Splitter, Tabs, ToastStack, type InspectorTab, type Toast } from "./StudioChrome";
import { ColorPanel, HistoryPanel, LayersPanel } from "./DockPanels";
import { AudioMeters } from "./Monitors";
import SendToLaptop from "../../../site/SendToLaptop";
import { CommandSearch, ContextMenu, MenuBar } from "./MenuBar";
import { flattenMenus, keyLabel, matchesKeys, type Menu } from "./commands";
import { buildMenus, CANVAS_MENU, CLIP_MENU, DEFAULT_LAYOUT, nearestCut, pickCommands, toolCommands, TOOLS, WORKSPACES, type DockTab, type InOut, type StudioLayout } from "./studio-menus";
import { ASPECTS, AspectGlyph, CanvasSettings, ElementsDrawer, MediaDrawer, TextDrawer, type TextPreset } from "./LibraryDrawers";
import StartScreen from "./StartScreen";
import { CloudAccountButton, CloudProvider } from "./CloudAccount";
import { ScriptEditor, ScriptWriterBox, TranslateCaptionsBox } from "./CloudTextTools";
import { BrandDrawer, StockDrawer } from "./AssetDrawers";
import { CaptionTemplates, MotionPresetPicker } from "./TemplateGalleries";
import { AudioToolsSection, BackgroundSwapSection, ClipsPanel, GifExportBox, TranscriptPanel, type Busy } from "./AiToolsPanels";

/**
 * CLIPBENCH STUDIO — the full-screen editor. The composition engine (src/lib/composition), timeline engine,
 * audio, captions, masks, AI and export engines are driven from one app shell:
 *
 *   menu bar     every command (studio-menus.ts), project name / save state, search, undo/redo, Export
 *   tool bar     the editing tools, workspaces, canvas size
 *   left rail    Media, Text, Elements, Captions, Audio, Transitions, AI — each opens a library drawer
 *   center       the canvas (CompositionPreview) with its transport
 *   right dock   properties of the selection on top; Layers and History below
 *   bottom       the timeline and audio meters, then a status bar
 *
 * A fresh page opens the start screen over an empty editor (so storage and crash recovery are live at once);
 * `demo` boots straight into the sample project instead (the internal composition-preview page).
 */

const FPS = 30;
/** The sample project's footage (made with AI). */
const DEMO_CLIPS = [
  { id: "demo-market", url: "/videos/sample/market.mp4", name: "Night market.mp4" },
  { id: "demo-kitchen", url: "/videos/sample/kitchen.mp4", name: "Kitchen.mp4" },
  { id: "demo-noodles", url: "/videos/sample/noodles.mp4", name: "Noodles.mp4" },
];

type RailId = "media" | "stock" | "text" | "elements" | "captions" | "transcript" | "audio" | "transitions" | "ai" | "brand";
const RAIL: { id: RailId; label: string; icon: typeof ImagePlus; title: string; subtitle: string }[] = [
  { id: "media", label: "Media", icon: ImagePlus, title: "Media", subtitle: "Upload video, images and audio" },
  { id: "stock", label: "Stock", icon: Library, title: "Stock library", subtitle: "Free videos, photos and music" },
  { id: "text", label: "Text", icon: Type, title: "Text", subtitle: "Click a style to add it at the playhead" },
  { id: "elements", label: "Elements", icon: Shapes, title: "Elements", subtitle: "Stickers, emoji, shapes and graphics" },
  { id: "captions", label: "Captions", icon: Captions, title: "Captions", subtitle: "Pick a template, then generate or import" },
  { id: "transcript", label: "Transcript", icon: ScrollText, title: "Transcript & clips", subtitle: "Edit by deleting words · make shorts · keep your script" },
  { id: "audio", label: "Audio", icon: Music, title: "Audio", subtitle: "Clean voice, separate stems, duck music, sync to the beat" },
  { id: "transitions", label: "Transitions", icon: ArrowLeftRight, title: "Transitions", subtitle: "Between clips, or in and out of one" },
  { id: "ai", label: "AI tools", icon: Sparkles, title: "AI tools", subtitle: "Pick what you want to do" },
  { id: "brand", label: "Brand", icon: Palette, title: "Brand kit", subtitle: "Your logo, colors and fonts — on every project" },
];

/** Whether a clip has what an AI tool works on. */
function aiToolFits(tool: AiTool | null, c: Clip): boolean {
  if (!tool?.needs) return false;
  if (tool.needs === "sound") return isAudibleKind(c.content.kind);
  return canRemoveBackground(c) && (tool.needs === "picture" || isTrimmableContent(c.content));
}

const LAYOUT_KEY = "clipbench.studio.layout";
function readLayout(): StudioLayout {
  try {
    const v = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? "{}") as Partial<StudioLayout>;
    const num = (x: unknown, lo: number, hi: number, d: number) => (typeof x === "number" && x >= lo && x <= hi ? x : d);
    const D = DEFAULT_LAYOUT;
    return {
      ...D,
      ...v,
      leftW: num(v.leftW, 240, 560, D.leftW),
      rightW: num(v.rightW, 260, 560, D.rightW),
      lowerH: num(v.lowerH, 120, 900, D.lowerH),
      timelineH: Math.min(num(v.timelineH, 140, 1200, Math.min(D.timelineH, window.innerHeight * 0.32)), Math.round(window.innerHeight * 0.6)),
      // On a narrow window the properties float over the canvas, so they start closed.
      right: window.innerWidth >= 1024 && (v.right ?? D.right),
    };
  } catch {
    return DEFAULT_LAYOUT;
  }
}
const TOOL_ICONS = { select: MousePointer2, track: MoveHorizontal, blade: Scissors, slip: TextCursorInput, hand: Hand, zoom: ZoomIn } as const;

/** Even dimensions (encoders need them), longest side capped. */
function canvasFor(width: number, height: number, maxSide: number): { width: number; height: number } {
  const k = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(2, Math.round((width * k) / 2) * 2), height: Math.max(2, Math.round((height * k) / 2) * 2) };
}

/** The sample project: a small finished edit (cuts, a transition, a grade, titles) to look around in. */
async function buildDemoEngine(provider: MediaFrameProvider, audioStore: AudioSourceStore | null, registry: AssetRegistry): Promise<TimelineEngine> {
  const clips = await Promise.all(
    DEMO_CLIPS.map(async ({ id, url, name }) => {
      const { info, durationSec } = await provider.addVideo(id, url, FPS);
      // The video's own sound is decoded in the background.
      void audioStore?.add(id, url, name, { video: true });
      registry.setUrl(id, "video", name, url, { width: info.width, height: info.height, durationSec, fps: FPS });
      return { source: { sourceId: id, sourceDurationFrames: Math.max(1, secondsToFrames(durationSec, FPS, "floor")), label: name } };
    }),
  );
  const engine = new TimelineEngine(FPS, { width: 1920, height: 1080, background: "#0b0d10" });
  const must = <T extends object>(r: EditResult<T>) => {
    if (!r.ok) throw r.error;
    return r;
  };
  // Front-most first (trackIds[0] is on top).
  const title = must(engine.addTrack("text", "Title")).track;
  const sub = must(engine.addTrack("text", "Subtitle")).track;
  const accent = must(engine.addTrack("graphic", "Accent line")).track;
  const main = must(engine.addTrack("video", "Main video")).track;
  const back = must(engine.addTrack("overlay", "Blurred backdrop")).track;

  // Every clip gives up a few frames at each end, which the transitions between them use.
  const trim = Math.round(FPS * 0.35);
  let total = 0;
  let previous: { main: string; back: string } | null = null;
  for (const { source } of clips) {
    const range = { sourceInFrame: trim, sourceOutFrame: source.sourceDurationFrames - trim };
    const backdrop = must(engine.insertClip(back.id, { kind: "overlay", source: { ...source, label: "Backdrop" }, ...range }, total, { fit: "cover" })).clip;
    must(engine.addEffect(backdrop.id, "blur", { radius: 70 }));
    must(engine.addEffect(backdrop.id, "brightness", { amount: -0.3 }));
    // Same video as the main layer: its copy of the sound is off so it isn't doubled.
    must(engine.setClipAudio(backdrop.id, { muted: true }));
    const clip = must(engine.insertClip(main.id, { kind: "video", source, ...range }, total, { transform: { x: 1390 } })).clip;
    must(engine.setClipAudio(clip.id, { role: "original" }));
    engine.transact((tl) => applyLook(tl, clip.id, "cinema"));
    if (previous) {
      must(engine.addTransition({ fromClipId: previous.main, toClipId: clip.id, type: "cross-dissolve" }));
      must(engine.addTransition({ fromClipId: previous.back, toClipId: backdrop.id, type: "cross-dissolve" }));
    }
    previous = { main: clip.id, back: backdrop.id };
    total += range.sourceOutFrame - range.sourceInFrame;
  }

  const inFrame = Math.round(FPS * 0.5);
  must(
    engine.insertClip(accent.id, { kind: "graphic", shape: normalizeShapeSpec({ type: "rect", width: 120, height: 10, fill: "#f2b36b", strokeWidth: 0, cornerRadius: 0 }), durationFrames: total - inFrame }, inFrame, {
      transform: { x: 220, y: 350 },
    }),
  );
  must(engine.insertClip(title.id, { kind: "text", text: "Midnight\nnoodles", textStyle: normalizeTextStyle({ fontSize: 150, textAlign: "left", sizing: "box", boxWidth: 860 }), durationFrames: total - inFrame }, inFrame, { transform: { x: 590, y: 545 } }));
  must(
    engine.insertClip(sub.id, { kind: "text", text: "A sample project. Move things, cut them, change the colors.", textStyle: normalizeTextStyle({ fontSize: 40, textAlign: "left", sizing: "box", boxWidth: 860 }), durationFrames: total - inFrame * 2 }, inFrame * 2, {
      transform: { x: 590, y: 800 },
    }),
  );
  engine.resetHistory();
  return engine;
}

export default function StudioEditor({ demo = false }: { demo?: boolean }) {
  const provider = useMemo(() => (typeof window === "undefined" ? null : new MediaFrameProvider()), []);
  const measurer = useMemo(() => (typeof window === "undefined" ? null : createCanvasTextMeasurer()), []);
  const finalRenderer = useMemo(() => (provider && measurer ? new FinalRenderer(provider, measurer) : null), [provider, measurer]);
  // AUDIO (Phase 11): decoded sources + waveform peaks, and the Web Audio player whose clock drives playback.
  const audioStore = useMemo(() => (typeof window === "undefined" ? null : new AudioSourceStore()), []);
  const player = useMemo(() => (audioStore ? new AudioPlaybackEngine((id) => audioStore.buffer(id)) : null), [audioStore]);
  const engineRef = useRef<TimelineEngine | null>(null);
  /** PERSISTENCE (Phase 17): where every source's media came from, so a project can be saved and reopened. */
  const registry = useMemo(() => new AssetRegistry(), []);
  const exportSettingsRef = useRef<ExportSettingsState | null>(null);
  const [exportPanelKey, setExportPanelKey] = useState(0);
  const frameRef = useRef(0);
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [booting, setBooting] = useState<string | null>(demo ? "Loading the sample project…" : null);
  const [dragDepth, setDragDepth] = useState(0);

  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [sliderDraft, setSliderDraft] = useState<{ clipId: string; visual: ClipVisual } | null>(null);
  const [safeZonePreset, setSafeZonePreset] = useState<SafeZonePreset>("off");
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  /** Uncommitted inspector edit (text style / shape / SVG) — rendered live, committed as one undo step. */
  /** Effect param mid-scrub: rendered through a draft timeline made by the same pure op that will commit. */
  const [effectDraft, setEffectDraft] = useState<{ clipId: string; effectId: string; params: Record<string, number> } | null>(null);
  const [contentDraft, setContentDraft] = useState<{ clipId: string; patch: AuthoredContentPatch } | null>(null);
  const [styleClipboard, setStyleClipboard] = useState<TextStyle | null>(null);
  /** Selected transition (UI state, like clip selection — never in undo history). */
  const [selectedTransitionId, setSelectedTransitionId] = useState<string | null>(null);
  /** Transition preview: playback runs over this range once, then stops. */
  const [playRange, setPlayRange] = useState<{ start: number; end: number } | null>(null);
  /** Captions (Phase 12): which caption track the panel edits, and speech-to-text progress. */
  const [captionTrackId, setCaptionTrackId] = useState<string | null>(null);
  const [captionProgress, setCaptionProgress] = useState<CaptionProgress | null>(null);
  /** Masks (Phase 13): the mask being edited on the canvas, draw mode, and a mask param/handle mid-gesture (rendered through a draft timeline). */
  const [activeMask, setActiveMask] = useState<{ clipId: string; maskId: string } | null>(null);
  const [maskDrawing, setMaskDrawing] = useState<{ clipId: string; type: "polygon" | "freeform" } | null>(null);
  const [maskDraft, setMaskDraft] = useState<{ clipId: string; maskId: string; patch: MaskPatch } | null>(null);
  /** Background removal (existing matting engine -> matte input), per clip. */
  const [bgRemoval, setBgRemoval] = useState<BackgroundRemovalState & { clipId: string | null }>({ clipId: null, busy: null, error: null, report: null });
  const bgAbortRef = useRef<AbortController | null>(null);
  /** Person cutouts for caption designs (big word behind the person). */
  const [captionCut, setCaptionCut] = useState<{ busy: { done: number; total: number; modelFraction?: number; etaSec?: number } | null; error: string | null }>({ busy: null, error: null });
  const captionCutAbort = useRef<AbortController | null>(null);

  // --- shell state (never in the project) ---
  // A link can open the editor on an AI tool (?tool=shorts) or a caption style (?style=comic).
  const [link] = useState(() => {
    const q = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
    return { tool: AI_TOOLS.find((t) => t.id === q.get("tool")) ?? null, style: CAPTION_PRESETS.find((p) => p.id === q.get("style"))?.id ?? null };
  });
  const [showStart, setShowStart] = useState(!demo && !link.tool && !link.style);
  const [panel, setPanel] = useState<RailId | null>(link.style ? "captions" : link.tool ? ((link.tool.panel?.id as RailId | undefined) ?? "ai") : "media");
  const [inspectorTab, setInspectorTab] = useState("edit");
  const [exportOpen, setExportOpen] = useState(false);
  const [exportTab, setExportTab] = useState("video");
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [canvasMenu, setCanvasMenu] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [layout, setLayoutState] = useState<StudioLayout>(DEFAULT_LAYOUT);
  const [tool, setTool] = useState<TimelineTool>("select");
  const [clipboard, setClipboard] = useState<Clip[]>([]);
  const [inOut, setInOut] = useState<InOut>({ in: null, out: null });
  const [menuAt, setMenuAt] = useState<{ x: number; y: number; ids: string[] } | null>(null);
  /** A grade slider mid-drag (see ColorPanel). */
  const [gradeDraft, setGradeDraft] = useState<TimelineModel | null>(null);
  const [lookThumb, setLookThumb] = useState<{ clipId: string; url: string } | null>(null);
  const previewApi = useRef<PreviewApi | null>(null);
  const timelineApi = useRef<TimelineApi | null>(null);
  const films = useMemo(() => (provider ? new FilmstripStore(provider) : null), [provider]);
  /** This render's menus, for the keyboard handler. */
  const menusRef = useRef<Menu[]>([]);
  const addMediaRef = useRef<(files: File[]) => void>(() => {});
  const importInput = useRef<HTMLInputElement>(null);
  const subtitleInput = useRef<HTMLInputElement>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [recent, setRecent] = useState<ProjectMeta[]>([]);
  const [smallScreenOk, setSmallScreenOk] = useState(false);
  const [dark, setDark] = useState(true);
  const fileActionsRef = useRef<ProjectFileActions | null>(null);
  const [brand, setBrand] = useState<BrandKit>(DEFAULT_BRAND_KIT);
  /** The motion preset last picked per clip and slot (keyframes don't record a preset name) — chip highlighting only. */
  const [motionPicks, setMotionPicks] = useState<Record<string, Partial<Record<MotionSlot, string>>>>({});
  /** A caption template picked before any captions exist: applied to the first caption track created. */
  const pendingCaptionPresetRef = useRef<string | null>(link.style);
  const [pendingCaptionPreset, setPendingCaptionPreset] = useState<string | null>(link.style);
  // --- Phase 3 tools ---
  /** Word transcripts per SOURCE (source seconds) — the timeline transcript is derived from these. */
  const [transcripts, setTranscripts] = useState<ReadonlyMap<string, SourceWord[]>>(new Map());
  /** The same transcripts as a plain object, for the project snapshot (saved with the project). */
  const transcriptsRef = useRef<Record<string, SourceWord[]>>({});
  transcriptsRef.current = Object.fromEntries(transcripts);
  const [transcriptBusy, setTranscriptBusy] = useState<Busy | null>(null);
  /** The AI tool whose page is open; null = the list of tools. */
  const [aiTool, setAiTool] = useState<AiToolId | null>(link.tool && !link.tool.panel ? link.tool.id : null);
  const [transcriptTab, setTranscriptTab] = useState<"words" | "clips" | "script">(link.tool?.id === "shorts" ? "clips" : "words");
  /** The project's script. A ref, so typing doesn't redraw the editor; the key remounts its text box when it changes from outside. */
  const scriptRef = useRef("");
  const [scriptKey, setScriptKey] = useState(0);
  const [clipCandidates, setClipCandidates] = useState<ClipCandidate[] | null>(null);
  const [clipExport, setClipExport] = useState<{ cand: ClipCandidate; timeline: TimelineModel } | null>(null);
  const [audioBusy, setAudioBusy] = useState<Busy | null>(null);
  const [beatInfo, setBeatInfo] = useState<{ clipId: string; analysis: BeatAnalysis; offsetSec: number } | null>(null);
  const [gifBusy, setGifBusy] = useState<Busy | null>(null);
  const [gifResult, setGifResult] = useState<{ url: string; bytes: number } | null>(null);
  const toolAbortRef = useRef<AbortController | null>(null);
  /** Derived transcript, recomputed only when the timeline or the transcripts change (not every playback frame). */
  const wordsCache = useRef<{ tl: unknown; tr: unknown; words: ReturnType<typeof timelineWords> } | null>(null);
  /** Set when the user starts from footage: the canvas then takes the first video's (or image's) size. */
  const matchCanvasRef = useRef(false);
  const toastId = useRef(0);

  const toast = useCallback((kind: Toast["kind"], text: Toast["text"], ttlMs = kind === "info" ? 5000 : 0) => {
    const id = ++toastId.current;
    setToasts((ts) => [...ts.slice(-3), { id, kind, text }]);
    if (ttlMs) setTimeout(() => setToasts((ts) => ts.filter((t) => t.id !== id)), ttlMs);
  }, []);
  const setNotice = useCallback((text: string | null) => text && toast("info", text), [toast]);

  useEffect(() => {
    setLayoutState(readLayout());
    setDark(document.documentElement.classList.contains("dark"));
    void loadBrandKit().then(setBrand);
  }, []);
  const setLayout = useCallback((patch: Partial<StudioLayout>) => setLayoutState((l) => ({ ...l, ...patch })), []);
  const layoutReady = useRef(false);
  useEffect(() => {
    if (!layoutReady.current) {
      layoutReady.current = true; // the first run still holds the defaults, not what was saved
      return;
    }
    const t = setTimeout(() => {
      try {
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
      } catch {
        /* a remembered layout is a convenience */
      }
    }, 300);
    return () => clearTimeout(t);
  }, [layout]);
  useEffect(() => films?.setPaused(playing), [films, playing]);
  useEffect(() => () => films?.dispose(), [films]);
  const scopeFrame = useCallback(() => previewApi.current?.output() ?? null, []);
  const scopeVersion = useCallback(() => previewApi.current?.version() ?? 0, []);
  const onPreviewView = useCallback(() => bump(), []);
  const updateBrand = useCallback(
    (patch: Partial<BrandKit>) =>
      setBrand((b) => {
        const next = { ...b, ...patch };
        void saveBrandKit(next).then((ok) => !ok && toast("warning", "Couldn't save the brand kit in this browser (storage is blocked) — it works until you close the tab.", 8000));
        return next;
      }),
    [toast],
  );

  /** Final rendering engine (Phase 15): the sources it reads — exact-frame decoders, decoded PCM and its status. */
  const renderDeps = useMemo<RenderDeps | null>(
    () =>
      provider && measurer && audioStore
        ? {
            provider,
            measurer,
            pcm: (id) => audioStore.pcm(id),
            audioState: (id) => {
              const st = audioStore.status(id).state;
              return st === "ready" || st === "loading" || st === "no-audio" || st === "error" ? st : "missing";
            },
          }
        : null,
    [provider, measurer, audioStore],
  );
  /** AI editing engine (Phase 14): one session per editor — analysis never edits; apply actions go through engine.transact. */
  const aiSession = useMemo(() => {
    if (!provider) return null;
    const aiRegistry = createDefaultRegistry({ loadFace: loadFaceDetector, loadObject: loadObjectDetector, available: mediapipeAvailable, faceModel: FACE_MODEL, objectModel: OBJECT_MODEL });
    const services = createBrowserServices({
      registerCanvas: (id, canvas) => {
        provider.addStill(id, canvas);
        // AI-made images exist nowhere else: kept (as PNG) in the project.
        void encodePng(canvas).then((png) => registry.setGenerated(id, "still", "AI image", "ai", [{ frame: 0, bytes: png, width: canvas.width, height: canvas.height }]));
      },
    });
    return new AIEditingSession(aiRegistry, services, (clip) => createClipMediaSource(clip, FPS, provider, (id) => audioStore?.pcm(id)));
  }, [provider, audioStore, registry]);

  /** Puts a new engine in the editor and resets every per-project UI state. */
  const adoptEngine = useCallback(
    (engine: TimelineEngine) => {
      engineRef.current = engine;
      setPlaying(false);
      setFrame(0);
      setSelectedTransitionId(null);
      setCaptionTrackId(null);
      setActiveMask(null);
      setMaskDrawing(null);
      setInOut({ in: null, out: null });
      player?.update(engine.timeline);
      bump();
    },
    [player],
  );

  // --- boot: an empty editor (start screen on top), or the sample project ---
  useEffect(() => {
    if (!provider) return;
    if (!demo) {
      const engine = new TimelineEngine(FPS, { width: 1920, height: 1080, background: "#000000" });
      engine.resetHistory();
      adoptEngine(engine);
      return;
    }
    let cancelled = false;
    buildDemoEngine(provider, audioStore, registry)
      .then((engine) => !cancelled && adoptEngine(engine))
      .catch((e) => !cancelled && setLoadError((e as Error).message))
      .finally(() => !cancelled && setBooting(null));
    return () => {
      cancelled = true;
    };
  }, [provider]);

  const loadDemo = async () => {
    if (!provider) return;
    setShowStart(false);
    setBooting("Loading the sample project…");
    try {
      adoptEngine(await buildDemoEngine(provider, audioStore, registry));
      setPanel("media");
    } catch (e) {
      toast("error", `Could not load the sample project: ${(e as Error).message}`);
    } finally {
      setBooting(null);
    }
  };

  useEffect(() => () => provider?.dispose(), [provider]);
  useEffect(() => () => player?.dispose(), [player]);
  // Waveforms / decode status arriving re-render the timeline and inspector.
  useEffect(() => audioStore?.onChange(() => bump()), [audioStore]);
  // The media list in the Media drawer follows the registry.
  useEffect(() => registry.onChange(() => bump()), [registry]);

  // The AI tools list shows which tools are at work: redraw when one starts or ends (not on every progress step).
  useEffect(() => {
    if (!aiSession) return;
    let before = "";
    return aiSession.queue.subscribe(() => {
      const now = aiSession.queue.jobs.map((j) => j.status).join();
      if (now !== before) bump();
      before = now;
    });
  }, [aiSession]);

  const engine = engineRef.current;
  const timeline = engine?.timeline ?? null;
  const duration = timeline ? Math.max(1, timelineDurationFrames(timeline)) : 1;
  frameRef.current = frame;

  const persistenceEditor = useMemo<PersistenceEditor | null>(
    () =>
      engine && provider && audioStore
        ? {
            engine,
            provider,
            audio: audioStore,
            aiStore: aiSession?.store ?? null,
            registry,
            fps: FPS,
            getFrame: () => frameRef.current,
            exportSettings: exportSettingsRef,
            transcripts: transcriptsRef,
            script: scriptRef,
            onLoaded: (doc: ProjectDocument) => {
              setTranscripts(new Map(Object.entries(doc.transcripts ?? {})));
              scriptRef.current = doc.script ?? "";
              setScriptKey((k) => k + 1);
              setClipCandidates(null);
              setPlaying(false);
              setSelectedTransitionId(null);
              setShowStart(false);
              setFrame(Math.min(doc.ui.frame, Math.max(0, timelineDurationFrames(doc.timeline) - 1)));
              setExportPanelKey((k) => k + 1);
              player?.update(engine.timeline);
              bump();
            },
          }
        : null,
    [engine, provider, audioStore, aiSession, registry, player],
  );
  const persistence = useProjectPersistence(persistenceEditor);
  // Recent projects for the start screen: every project this browser has autosaved or saved.
  useEffect(() => {
    if (!persistence || !showStart) return;
    void persistence.store
      .listMeta()
      .then((m) => setRecent([...m].sort((a, b) => b.updatedAt - a.updatedAt)))
      .catch(() => setRecent([]));
  }, [persistence?.store, showStart]);
  const onFileActions = useCallback((a: ProjectFileActions) => {
    fileActionsRef.current = a;
  }, []);

  // --- playback clock: wall-clock based, so dropped render frames don't slow playback down ---
  // SYNC (AUDIO_ENGINE_ARCHITECTURE.md §4): while playing, the AudioContext clock is the master — the frame shown is
  // whatever the listener is hearing, so picture follows sound and dropped render frames never cause drift.
  useEffect(() => {
    provider?.setPlaying(playing);
    if (!playing) {
      player?.stop();
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const f0 = frame;
    const tl0 = engineRef.current?.timeline;
    if (player && tl0) player.play(tl0, f0);
    const tick = () => {
      // Audio clock when it's running; wall clock otherwise (no audio device / autoplay-blocked context) so the picture never freezes.
      const f = player?.clockRunning ? Math.floor(player.currentFrameExact()) : f0 + Math.floor(((performance.now() - t0) / 1000) * FPS);
      if (playRange && f >= playRange.end) {
        setFrame(Math.min(playRange.end, duration - 1));
        setPlaying(false);
        setPlayRange(null);
        return;
      }
      if (f >= duration) {
        // Loop: restart sound from the top in step with the picture.
        const tl = engineRef.current?.timeline;
        if (player && tl) player.play(tl, 0);
      }
      setFrame(f % duration);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, duration, provider, playRange]);

  const apply = useCallback(
    (r: EditResult) => {
      if (!r.ok) toast("warning", `Edit rejected: ${r.error.message}`, 6000);
      // Edits while playing (volume, mute, trim, move...) are heard immediately: re-schedule from the current position.
      if (r.ok) player?.update(r.timeline);
      bump();
    },
    [player, toast],
  );

  // Every visual edit commits AT THE PLAYHEAD: animated properties get a keyframe there (auto-key), static ones change as before.
  const commitVisuals = useCallback((patches: Record<string, ClipVisualPatch>) => engine && apply(engine.setClipVisualsAtFrame(patches, frame)), [engine, apply, frame]);
  /** Selection lives in TimelineEngine (outside undo history, pruned on delete/undo) — the UI only mirrors it. */
  const setSelection = useCallback(
    (ids: string[]) => {
      engine?.selectMany(ids);
      setSelectedTransitionId(null);
      bump();
    },
    [engine],
  );
  /** Selecting a transition parks the playhead on its cut, so the preview shows it mid-way. */
  const selectTransition = useCallback(
    (id: string | null) => {
      setSelectedTransitionId(id);
      if (!engine || !id) return;
      engine.clearSelection();
      const t = engine.timeline.transitions?.[id];
      const w = t && transitionWindow(engine.timeline, t);
      if (w) {
        setPlaying(false);
        setFrame(Math.min(Math.max(w.start, w.cut), w.end - 1));
      }
      bump();
    },
    [engine],
  );
  const seek = useCallback((f: number) => {
    setPlaying(false);
    setFrame(f);
  }, []);

  // Debug handle for in-browser verification (dev only).
  useEffect(() => {
    if (import.meta.env.DEV && engine) (window as unknown as Record<string, unknown>).__composition = { engine, provider, finalRenderer, measurer, audioStore, player, aiSession, renderDeps };
  }, [engine, provider, finalRenderer, measurer, audioStore, player, aiSession, renderDeps]);

  // --- keyboard: every shortcut comes from the menus, so a key does exactly what its menu item does ---
  useEffect(() => {
    const typing = (e: Event) => !!(e.target as HTMLElement)?.closest?.("input:not([type=range]):not([type=checkbox]), textarea, select, [contenteditable=true]");
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector("[aria-modal=true]:not(.hidden *)")) return;
      const all = flattenMenus(menusRef.current);
      const hit = all.find(({ command: c }) => (c.keys && matchesKeys(e, c.keys)) || (c.altKeys && matchesKeys(e, c.altKeys)))?.command;
      // The project bar saves by itself (it also works while typing).
      if (hit && hit.id !== "save" && hit.id !== "save-as" && (!typing(e) || hit.id === "search" || hit.id === "export")) {
        if (hit.disabled || !hit.run) return;
        // Space and arrows belong to a focused button or slider.
        if (/^( |arrow\w+|home|end)$/.test(hit.keys ?? "") && (e.target as HTMLElement)?.closest("[role=menu], [role=separator], input[type=range]")) return;
        e.preventDefault();
        hit.run();
        return;
      }
      if (typing(e) || !engine || (e.target as HTMLElement)?.closest("input[type=range]")) return;
      if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        const step = (e.shiftKey ? FPS : 1) * (e.key === "ArrowLeft" ? -1 : 1);
        const d = Math.max(1, timelineDurationFrames(engine.timeline));
        setPlaying(false);
        setFrame((f) => Math.min(d - 1, Math.max(0, f + step)));
      }
    };
    // Files copied elsewhere (a screenshot, say) can be pasted straight in.
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])];
      if (typing(e) || files.length === 0) return;
      e.preventDefault();
      addMediaRef.current(files);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("paste", onPaste);
    };
  }, [engine]);

  // The Looks tiles show the selected clip's own picture, without its current grade.
  const lookClip = engine && engine.selection.selectedClipIds.size === 1 ? engine.timeline.clips[[...engine.selection.selectedClipIds][0]] : undefined;
  useEffect(() => {
    const c = lookClip?.content;
    if (!films || !lookClip || inspectorTab !== "color" || lookThumb?.clipId === lookClip.id || !c || !("source" in c) || !c.source) return;
    const sourceId = c.source.sourceId;
    const at = isTrimmableContent(c) ? (c.sourceInFrame + (c.sourceOutFrame - c.sourceInFrame) / 3) / FPS : 0;
    const draw = () => {
      const t = films.tile(sourceId, at);
      if (!t) return false;
      const small = document.createElement("canvas");
      small.width = 160;
      small.height = 120;
      const k = Math.max(160 / t.width, 120 / t.height);
      small.getContext("2d")!.drawImage(t, (160 - t.width * k) / 2, (120 - t.height * k) / 2, t.width * k, t.height * k);
      setLookThumb({ clipId: lookClip.id, url: small.toDataURL("image/jpeg", 0.8) });
      return true;
    };
    if (!draw()) return films.onChange(() => void draw());
  }, [films, lookClip, inspectorTab, lookThumb]);

  /**
   * Adds picked/dropped files to the project:
   *  - video goes on the MAIN video track (created at the back when missing), appended after what's there — the way
   *    every editor builds a sequence; its soundtrack plays as the clip's original audio;
   *  - images go on their own new track at the FRONT, starting at the PLAYHEAD (full-frame on an empty canvas,
   *    half-size over existing footage); SVGs become graphics; audio gets its own track;
   *  - when the user started from footage, the canvas takes the first video's (or image's) size.
   * Every rejection or decode failure is reported by file name with a concrete fix; one bad file doesn't stop the rest.
   */
  const addMediaFiles = async (files: File[], handles: (FileSystemFileHandle | undefined)[] = []) => {
    if (!engine || !provider) return;
    const errors: string[] = [];
    const added: string[] = [];
    const relinked: string[] = [];
    const at = frame;
    const hasVisual = () => Object.values(engine.timeline.clips).some((cl) => cl.content.kind !== "audio" && cl.content.kind !== "caption");
    const matchCanvas = (w: number, h: number, maxSide: number) => {
      if (!matchCanvasRef.current || hasVisual()) return;
      matchCanvasRef.current = false;
      const r = engine.setCompositionSettings(canvasFor(w, h, maxSide));
      if (r.ok) engine.resetHistory(); // the starting canvas isn't an edit to undo
    };
    for (const [fi, file] of files.entries()) {
      const handle = handles[fi];
      const c = await refineImportKind(file, classifyImport(file));
      if (!c.ok) {
        errors.push(c.message);
        continue;
      }
      const id = `upload-${Date.now()}-${added.length}-${Math.random().toString(36).slice(2, 7)}`;
      const url = URL.createObjectURL(file);
      try {
        let r: EditResult<{ clip: Clip }>;
        if (c.kind === "audio") {
          URL.revokeObjectURL(url);
          if (!audioStore) throw new Error("audio unavailable");
          // RELINK: a project loaded without its audio references sources by id; re-adding a file with the same name
          // restores that source in place (every clip using it plays again) instead of adding a duplicate clip.
          const missingIds = new Set<string>();
          for (const clip of Object.values(engine.timeline.clips)) {
            const cc = clip.content;
            if (cc.kind === "audio" && cc.source.label === file.name && audioStore.status(cc.source.sourceId).state !== "ready") missingIds.add(cc.source.sourceId);
          }
          if (missingIds.size > 0) {
            for (const sid of missingIds) {
              const st = await audioStore.add(sid, file, file.name);
              if (st.state !== "ready") errors.push(st.state === "error" ? st.message : `${file.name}: no audio could be decoded.`);
              else {
                if (st.warning) errors.push(st.warning);
                await registry.setFile(sid, "audio", file, { durationSec: st.durationSec }, handle);
              }
            }
            relinked.push(file.name);
            continue;
          }
          const st = await audioStore.add(id, file, file.name);
          if (st.state !== "ready") {
            audioStore.remove(id);
            errors.push(st.state === "error" ? st.message : `${file.name}: no audio could be decoded.`);
            continue;
          }
          if (st.warning) errors.push(st.warning);
          const n = Math.max(1, Math.floor(st.durationSec * FPS));
          const role = guessAudioRole(file.name);
          const roleLabel = AUDIO_ROLES.find((x) => x.role === role)?.label ?? "Audio";
          const t = engine.addTrack("audio", `${roleLabel}: ${file.name}`);
          if (!t.ok) throw t.error;
          await registry.setFile(id, "audio", file, { durationSec: st.durationSec }, handle);
          r = engine.insertClip(t.track.id, { kind: "audio", source: { sourceId: id, label: file.name, sourceDurationFrames: n }, sourceInFrame: 0, sourceOutFrame: n }, at);
          if (r.ok) engine.setClipAudio(r.clip.id, { role });
        } else if (c.kind === "svg") {
          URL.revokeObjectURL(url);
          const { width, height } = engine.timeline.composition;
          const svg = svgSpecFromMarkup(await file.text(), Math.min(width, height) * 0.5);
          r = engine.addGraphicLayer({ graphic: { svg }, atFrame: at, durationFrames: 5 * FPS, name: file.name });
        } else if (c.kind === "video") {
          const { info, durationSec } = await provider.addVideo(id, url, FPS, file);
          void audioStore?.add(id, url, file.name, { video: true });
          await registry.setFile(id, "video", file, { width: info.width, height: info.height, durationSec, fps: FPS }, handle);
          const n = Math.max(1, secondsToFrames(durationSec, FPS, "floor"));
          matchCanvas(info.width, info.height, 3840);
          const tl = engine.timeline;
          let mainId = [...tl.trackIds].reverse().find((tid) => tl.tracks[tid].kind === "video");
          if (!mainId) {
            const t = engine.addTrack("video", "Main video");
            if (!t.ok) throw t.error;
            mainId = t.track.id;
          }
          const end = engine.timeline.tracks[mainId].clipIds.reduce((m, cid) => Math.max(m, clipTimelineEnd(engine.timeline.clips[cid])), 0);
          r = engine.insertClip(mainId, { kind: "video", source: { sourceId: id, label: file.name, sourceDurationFrames: n }, sourceInFrame: 0, sourceOutFrame: n }, end);
          if (r.ok) engine.setClipAudio(r.clip.id, { role: "original" });
        } else {
          const info = await provider.addImage(id, file);
          URL.revokeObjectURL(url); // images are decoded to a bitmap; the URL isn't needed
          await registry.setFile(id, "image", file, { width: info.width, height: info.height }, handle);
          matchCanvas(info.width, info.height, 1920);
          const full = !hasVisual();
          const t = engine.addTrack("image", file.name);
          if (!t.ok) throw t.error;
          engine.reorderTrack(t.track.id, 0);
          r = engine.insertClip(t.track.id, { kind: "image", source: { sourceId: id, label: file.name }, durationFrames: 5 * FPS }, at, full ? undefined : { transform: { scaleX: 0.5, scaleY: 0.5 } });
        }
        if (!r.ok) throw r.error;
        engine.select(r.clip.id);
        added.push(file.name);
      } catch (e) {
        URL.revokeObjectURL(url);
        provider.remove(id);
        audioStore?.remove(id);
        registry.remove(id);
        errors.push(describeDecodeFailure(file, c.kind, e));
      }
    }
    matchCanvasRef.current = false;
    if (errors.length) {
      toast(
        "error",
        <ul className="list-disc space-y-0.5 pl-4" data-testid="import-errors">
          {errors.map((m, i) => (
            <li key={i}>{m}</li>
          ))}
        </ul>,
      );
    }
    if (added.length > 0 || relinked.length > 0) {
      setNotice([added.length ? `Added ${added.join(", ")}.` : "", relinked.length ? `Relinked missing audio: ${relinked.join(", ")}.` : ""].filter(Boolean).join(" "));
    }
    player?.update(engine.timeline);
    bump();
  };
  const pickMedia = fsAccessAvailable()
    ? async () => {
        // With the File System Access picker the browser hands out READ handles, so a reopened project finds its media again.
        const picked = await pickMediaWithHandles({ "video/*": [".mp4", ".mov", ".webm", ".m4v"], "image/*": [".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"], "audio/*": [".wav", ".mp3", ".m4a", ".aac", ".ogg", ".flac"] }).catch(() => []);
        if (picked.length) await addMediaFiles(picked.map((x) => x.file), picked.map((x) => x.handle));
      }
    : undefined;

  addMediaRef.current = (files) => void addMediaFiles(files);

  const toggleTheme = () => {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    document.documentElement.classList.toggle("light", !next);
    try {
      localStorage.setItem("studio-theme", next ? "dark" : "light");
    } catch {
      /* theme choice is a convenience */
    }
    setDark(next);
  };

  if (loadError) return <p className="m-6 rounded-lg border border-danger-500/40 bg-danger-500/10 p-4 text-body-sm">Could not load the sample project: {loadError}</p>;
  if (!engine || !timeline || !provider || !measurer || !finalRenderer) {
    return (
      <div className="flex h-dvh items-center justify-center gap-2 bg-(--color-bg) text-body-sm text-(--color-text-muted)">
        <Loader2 className="h-4 w-4 animate-spin" /> {booting ?? "Starting the editor…"}
      </div>
    );
  }

  const selectedIds = [...engine.selection.selectedClipIds];
  // A transition dropped by an edit (clips moved apart / deleted) or undone simply stops being selected.
  const selectedTransition = selectedTransitionId ? (timeline.transitions?.[selectedTransitionId] ?? null) : null;
  // CAPTIONS PIPELINE (CAPTIONS_ARCHITECTURE.md §3): timeline audio mix (Phase 11 mixer, honoring mute/solo) -> 16 kHz
  // mono -> speech-to-text (in-browser Whisper) -> word timestamps -> segments -> caption clips. Word times come out in
  // TIMELINE seconds, so captions land where the speech is no matter how the clips are arranged.
  const generateCaptions = async (opts: GenerateOptions) => {
    if (!audioStore) return;
    // Read the engine's CURRENT state (not this render's snapshot): generation is async and must caption what's there now.
    const tl = engine.timeline;
    const selIds = [...engine.selection.selectedClipIds];
    const selNow = selIds.length === 1 ? tl.clips[selIds[0]] : undefined;
    const sel = selNow && isAudibleKind(selNow.content.kind) ? selNow : null;
    const startSec = opts.scope === "selection" && sel ? sel.timelineStart / FPS : 0;
    const endSec = opts.scope === "selection" && sel ? clipTimelineEnd(sel) / FPS : Math.max(1, timelineDurationFrames(tl)) / FPS;
    // "Selected clip only" hears ONLY that clip: its track soloed (solo is derived, so this view never touches the project).
    const source = opts.scope === "selection" && sel ? { ...tl, tracks: Object.fromEntries(Object.entries(tl.tracks).map(([id, t]) => [id, { ...t, solo: id === sel.trackId, muted: false }])) } : tl;
    const mix = mixTimeline(source, (id) => audioStore.pcm(id), { sampleRate: 16000, startSec, endSec });
    if (mix.peak === 0) {
      setNotice("There's no audible audio to caption (check mute/solo, or that the audio has finished loading).");
      return;
    }
    setCaptionProgress({ phase: "downloading", fraction: 0 });
    try {
      const { transcribeAudio16k } = await import("../../../../lib/captions/auto-caption");
      const { words } = await transcribeAudio16k(toMono16k(mix.channels, 16000), { modelTier: opts.tier, language: opts.language || undefined, onProgress: setCaptionProgress });
      const cues = segmentWords(words.map((w) => ({ text: w.text, start: w.start + startSec, end: w.end + startSec })), SEGMENT_PROFILES[opts.profile]);
      if (cues.length === 0) {
        setNotice("No speech was recognized in that audio.");
        return;
      }
      const target = opts.replace && captionTrackId && engine.timeline.tracks[captionTrackId]?.kind === "caption" ? captionTrackId : undefined;
      const r = engine.importCaptionCues(cues, { target, name: "Captions" });
      apply(r);
      if (r.ok) {
        setCaptionTrackId(r.trackId);
        applyPendingCaptionPreset(r.trackId);
        setNotice(`Generated ${r.clips.length} captions (${words.length} words) from ${(endSec - startSec).toFixed(1)} s of audio.`);
      }
    } catch (e) {
      toast("error", `Captioning failed: ${(e as Error).message}`);
    } finally {
      setCaptionProgress(null);
    }
  };
  const importSubtitleFile = async (file: File) => {
    if (!/\.(srt|vtt)$/i.test(file.name)) return setNotice(`${file.name}: not an .srt or .vtt file.`);
    if (file.size > 20 * 1024 * 1024) return setNotice(`${file.name}: subtitle file over 20 MB — that's not a subtitle file.`);
    const parsed = parseSubtitles(await file.text(), file.name);
    if (parsed.cues.length === 0) return setNotice(`${file.name}: no captions could be read.${parsed.warnings.length ? ` ${parsed.warnings.slice(0, 3).join(" ")}` : ""}`);
    const r = engine.importCaptionCues(parsed.cues, { name: file.name.replace(/\.(srt|vtt)$/i, "") });
    apply(r);
    if (r.ok) {
      setCaptionTrackId(r.trackId);
      applyPendingCaptionPreset(r.trackId);
      const notes = [`Imported ${r.clips.length} captions from ${file.name} (${parsed.format.toUpperCase()}).`];
      if (r.adjusted) notes.push(`${r.adjusted} overlapping/too-short cue timing(s) adjusted to fit a track.`);
      if (parsed.warnings.length) notes.push(`Skipped: ${parsed.warnings.length} block(s) — ${parsed.warnings.slice(0, 2).join(" ")}`);
      setNotice(notes.join(" "));
    }
  };
  const exportSubtitles = (trackId: string, format: "srt" | "vtt" | "vtt-words") => {
    const tl = engine.timeline;
    const cues = captionCuesOf(tl, trackId);
    const text = format === "srt" ? toSrt(cues) : toVtt(cues, { language: tl.tracks[trackId].caption?.language, wordTimings: format === "vtt-words" });
    const url = URL.createObjectURL(new Blob([text], { type: format === "srt" ? "application/x-subrip" : "text/vtt" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${tl.tracks[trackId].name.replace(/[^\w.-]+/g, "_")}.${format === "srt" ? "srt" : "vtt"}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setNotice(`Exported ${cues.length} captions as ${format === "srt" ? "SRT" : format === "vtt" ? "WebVTT" : "WebVTT with word timings"}.`);
    (window as unknown as Record<string, unknown>).__lastSubtitleExport = text; // dev verification hook
  };
  const addTransitionAt = (fromClipId: string | null, toClipId: string | null, type = fromClipId && toClipId ? "cross-dissolve" : "fade") => {
    const r = engine.addTransition({ fromClipId, toClipId, type });
    apply(r);
    if (r.ok) selectTransition(r.transition.id);
  };
  const addShape = (choice: string) => {
    const { width, height } = engine.timeline.composition;
    const lib = GRAPHICS_LIBRARY.find((g) => g.id === choice);
    const graphic = lib ? { svg: svgSpecFromMarkup(lib.markup, Math.min(width, height) * 0.25) } : { shape: shapePreset(choice as ShapePreset, width, height) };
    const r = engine.addGraphicLayer({ graphic, atFrame: frame, durationFrames: 5 * FPS, name: lib?.label });
    apply(r);
    if (r.ok) setNotice(`Added ${lib?.label ?? choice} at ${formatTimecode(frame, FPS)}.`);
  };
  const addText = (preset: TextPreset) => {
    const { width, height } = engine.timeline.composition;
    const short = Math.min(width, height);
    const left = preset.style.textAlign === "left";
    let clipId: string | null = null;
    // Text + its motion presets are ONE undo step.
    const r = engine.transact((tl) => {
      const added = addTextLayerOp(tl, {
        text: preset.text,
        atFrame: frame,
        durationFrames: (preset.motion ? 4 : 3) * FPS,
        name: preset.label,
        // Size relative to the composition, so a preset reads the same on 1920x1080, 1080x1920 and 1080x1080.
        style: { ...preset.style, fontSize: Math.round(short * preset.size), maxWidth: Math.round(width * 0.8) },
        visual: left ? { transform: { x: Math.round(width * 0.08), y: Math.round(height * 0.8), anchorX: 0, anchorY: 0.5 } } : undefined,
      });
      clipId = added.clip.id;
      let next = added.timeline;
      for (const slot of ["in", "loop", "out"] as const) {
        const id = preset.motion?.[slot];
        if (id) next = applyMotionPreset(next, added.clip.id, slot, id);
      }
      return next;
    });
    apply(r);
    if (r.ok && clipId) {
      const id: string = clipId;
      engine.select(id);
      if (preset.motion) setMotionPicks((m) => ({ ...m, [id]: { ...preset.motion } }));
      else setEditingTextId(id);
      bump();
    }
  };
  const addSticker = (id: string) => {
    const st = STICKERS.find((x) => x.id === id);
    if (!st) return;
    const { width, height } = engine.timeline.composition;
    const r = engine.addGraphicLayer({ graphic: { svg: svgSpecFromMarkup(st.markup, Math.min(width, height) * 0.3) }, atFrame: frame, durationFrames: 4 * FPS, name: st.label });
    apply(r);
  };
  const addEmoji = (emoji: string) => {
    const { width, height } = engine.timeline.composition;
    const r = engine.addTextLayer({ text: emoji, atFrame: frame, durationFrames: 3 * FPS, name: "Emoji", style: { fontSize: Math.round(Math.min(width, height) * 0.16), fontWeight: 400 } });
    apply(r);
  };
  const importStock = async (file: File, item: StockItem) => {
    await addMediaFiles([file]);
    if (item.attribution) toast("info", <span>Credit required: <i>{item.attribution}</i> Add it to your description or end card.</span>, 15000);
  };
  const applyMotion = (clipId: string, slot: MotionSlot, presetId: string | null) => {
    const r = engine.transact((tl) => applyMotionPreset(tl, clipId, slot, presetId));
    apply(r);
    if (r.ok) setMotionPicks((m) => ({ ...m, [clipId]: { ...m[clipId], [slot]: presetId ?? undefined } }));
  };
  /** Applies a caption template to the caption track being edited — or remembers it until captions exist. */
  const pickCaptionTemplate = (presetId: string) => {
    const target = captionTargetTrack();
    if (target) {
      apply(engine.applyCaptionPreset(target, presetId));
      return;
    }
    pendingCaptionPresetRef.current = presetId;
    setPendingCaptionPreset(presetId);
    setNotice("Template chosen — it's applied as soon as captions are generated or imported.");
  };
  const captionTargetTrack = () => {
    const tl = engine.timeline;
    const sel = selectedClip?.content.kind === "caption" ? selectedClip.trackId : null;
    return sel ?? (captionTrackId && tl.tracks[captionTrackId]?.kind === "caption" ? captionTrackId : (tl.trackIds.find((t) => tl.tracks[t].kind === "caption") ?? null));
  };
  /** The text of each caption on a track, in order (what the cloud text tools send). */
  const captionTexts = (trackId: string | null) =>
    trackId ? engine.timeline.tracks[trackId].clipIds.map((id) => ({ id, text: (engine.timeline.clips[id].content as { text?: string }).text ?? "" })) : [];
  /** Cloud caption translation: every cue's new text in ONE undo step; captions deleted meanwhile are skipped. */
  const applyTranslation = (cues: { id: string; text: string }[], language: string): string | null => {
    const r = engine.transact((tl) => cues.reduce((t, c) => (t.clips[c.id] && c.text.trim() ? updateCaptionTextOp(t, c.id, c.text) : t), tl));
    apply(r);
    if (r.ok) setNotice(`Captions translated into ${language} — undo restores the original.`);
    return r.ok ? null : r.error.message;
  };
  const addScriptText = (text: string, label: string) => {
    const { width, height } = engine.timeline.composition;
    apply(engine.addTextLayer({ text, atFrame: frame, durationFrames: 4 * FPS, name: label, style: { fontSize: Math.round(Math.min(width, height) * 0.06), maxWidth: Math.round(width * 0.8) } }));
  };
  const setScript = (text: string) => {
    scriptRef.current = text;
    persistence?.manager.markEdited();
  };
  /** Script writer → Transcript › Script. What's already there stays: the new text goes below it. */
  const scriptToTranscript = (text: string) => {
    const had = scriptRef.current.trim();
    const already = had.includes(text.trim());
    if (!already) {
      setScript(had ? `${had}\n\n${text}` : text);
      setScriptKey((k) => k + 1);
    }
    setTranscriptTab("script");
    setPanel("transcript");
    if (had && !already) setNotice("Added below the script you already had.");
  };
  /** A freshly created caption track takes the template picked earlier. */
  const applyPendingCaptionPreset = (trackId: string) => {
    const pending = pendingCaptionPresetRef.current;
    if (!pending) return;
    pendingCaptionPresetRef.current = null;
    setPendingCaptionPreset(null);
    apply(engine.applyCaptionPreset(trackId, pending));
  };
  // ------------------------------------------------------------------ Phase 3: AI & audio tools
  const startTool = () => {
    toolAbortRef.current?.abort();
    const ac = new AbortController();
    toolAbortRef.current = ac;
    return ac.signal;
  };
  const isAbort = (e: unknown) => (e as { name?: string })?.name === "AbortError";
  /** The bottom-most video track — the main sequence. */
  const mainVideoTrack = () => [...engine.timeline.trackIds].reverse().find((t) => engine.timeline.tracks[t].kind === "video") ?? null;
  /** A clip's sound, exactly the span it plays (source in -> out). */
  const clipPcm = (clip: Clip) => {
    if (!audioStore || !isTrimmableContent(clip.content)) return null;
    const pcm = audioStore.pcm(clip.content.source.sourceId);
    if (!pcm) return null;
    const a = Math.round((clip.content.sourceInFrame / FPS) * pcm.sampleRate);
    const b = Math.min(pcm.channels[0].length, a + Math.round(((clipTimelineEnd(clip) - clip.timelineStart) / FPS) * pcm.sampleRate));
    return { channels: pcm.channels.map((c) => c.subarray(a, b)), sampleRate: pcm.sampleRate, offsetSec: clip.content.sourceInFrame / FPS };
  };
  /** Stores processed audio IN the project (generated asset) and decodes it for playback. */
  const addGeneratedAudio = async (channels: Float32Array[], sampleRate: number, label: string, generator: string) => {
    const bytes = encodeWav16(channels, sampleRate);
    const id = `gen-${generator}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const durationSec = channels[0].length / sampleRate;
    await registry.setGenerated(id, "audio", label, generator, [{ frame: 0, bytes, width: 0, height: 0 }], { durationSec });
    const st = await audioStore!.add(id, new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "audio/wav" }), label);
    if (st.state !== "ready") throw new Error("the processed audio couldn't be decoded");
    return { id, frames: Math.max(1, Math.floor(durationSec * FPS)) };
  };
  /** New audio tracks aligned with `clip`, whose own sound is muted (non-destructive: unmute or undo to go back). One undo step. */
  const placeProcessedAudio = (clip: Clip, items: { id: string; frames: number; name: string; role: "voiceover" | "music" }[]) => {
    const fades = clip.audio ? { fadeInFrames: clip.audio.fadeInFrames, fadeOutFrames: clip.audio.fadeOutFrames } : {};
    return engine.transact((tl) => {
      let next = tl;
      for (const it of items) {
        const t = addTrackOp(next, "audio", it.name);
        const ins = insertClipOp(t.timeline, t.track.id, { kind: "audio", source: { sourceId: it.id, label: it.name, sourceDurationFrames: it.frames }, sourceInFrame: 0, sourceOutFrame: Math.min(it.frames, clipTimelineEnd(clip) - clip.timelineStart) }, clip.timelineStart);
        next = setClipAudioOp(ins.timeline, ins.clip.id, { role: it.role, ...fades });
      }
      return setClipAudioOp(next, clip.id, { muted: true });
    });
  };
  const clipName = (clip: Clip) => (clip.content as { source?: { label?: string } }).source?.label ?? timeline.tracks[clip.trackId]?.name ?? "clip";

  const runCleanAudio = async (clip: Clip, strength: number) => {
    const src = clipPcm(clip);
    if (!src) return toast("warning", "That clip's audio isn't decoded yet (or it has none).", 6000);
    const signal = startTool();
    setAudioBusy({ label: "Cleaning audio…", fraction: 0 });
    try {
      const { audio, report } = await cleanVoice(toMonoChannels(src.channels), src.sampleRate, { strength, normalize: true }, (f) => setAudioBusy({ label: "Cleaning audio…", fraction: f }), signal);
      const g = await addGeneratedAudio([audio], src.sampleRate, `Clean voice · ${clipName(clip)}`, "clean-audio");
      apply(placeProcessedAudio(clip, [{ ...g, name: `Clean voice · ${clipName(clip)}`, role: "voiceover" }]));
      setNotice(`Cleaned: noise floor ${report.noiseFloorDb.toFixed(0)} dBFS reduced up to ${report.reductionDb.toFixed(0)} dB, level ${report.gainDb >= 0 ? "+" : ""}${report.gainDb.toFixed(1)} dB. The original sound is muted, not deleted.`);
    } catch (e) {
      if (!isAbort(e)) toast("error", `Clean audio failed: ${(e as Error).message}`);
    } finally {
      setAudioBusy(null);
    }
  };
  const runStems = async (clip: Clip) => {
    const src = clipPcm(clip);
    if (!src) return toast("warning", "That clip's audio isn't decoded yet (or it has none).", 6000);
    const signal = startTool();
    setAudioBusy({ label: "Preparing audio…", fraction: null });
    try {
      const at44 = await resampleTo44k(src.channels, src.sampleRate);
      const out = await separateStems(at44, (p) => setAudioBusy({ label: p.phase === "downloading" ? "Downloading the separation model (~40 MB, once)…" : "Separating vocals and music…", fraction: p.fraction }), signal);
      setAudioBusy({ label: "Saving stems…", fraction: null });
      const v = await addGeneratedAudio(out.vocals, STEM_SAMPLE_RATE, `Vocals · ${clipName(clip)}`, "stems-vocals");
      const m = await addGeneratedAudio(out.accompaniment, STEM_SAMPLE_RATE, `Music · ${clipName(clip)}`, "stems-music");
      apply(
        placeProcessedAudio(clip, [
          { ...v, name: `Vocals · ${clipName(clip)}`, role: "voiceover" },
          { ...m, name: `Music · ${clipName(clip)}`, role: "music" },
        ]),
      );
      setNotice("Separated into Vocals and Music tracks — mute or delete either one. The original sound is muted.");
    } catch (e) {
      if (!isAbort(e)) toast("error", `Separation failed: ${(e as Error).message}`);
    } finally {
      setAudioBusy(null);
    }
  };
  const runDucking = (duckDb: number) => {
    if (!audioStore) return;
    const tl = engine.timeline;
    const isMusicClip = (c: Clip) => c.audio?.role === "music";
    const music = Object.values(tl.clips).filter((c) => isMusicClip(c) && !c.audio?.muted);
    // Voice = everything audible except music: music tracks are muted in a throwaway copy for the analysis mix.
    const voiceOnly: TimelineModel = { ...tl, tracks: Object.fromEntries(Object.entries(tl.tracks).map(([id, t]) => [id, t.clipIds.some((cid) => isMusicClip(tl.clips[cid])) ? { ...t, muted: true, solo: false } : t])) };
    const dur = Math.max(1, timelineDurationFrames(tl)) / FPS;
    const mix = mixTimeline(voiceOnly, (id) => audioStore.pcm(id), { sampleRate: 16000, startSec: 0, endSec: dur });
    if (mix.peak === 0) return toast("warning", "No speech to duck under — the non-music tracks are silent.", 6000);
    const regions = speechRegions(toMonoChannels(mix.channels), 16000);
    const r = engine.transact((t0) => applyDucking(t0, music.map((c) => c.id), regions, { duckDb, attackSec: 0.3, releaseSec: 0.8 }).timeline);
    apply(r);
    if (r.ok) setNotice(`Ducked ${music.length} music clip${music.length > 1 ? "s" : ""} under ${regions.length} stretch${regions.length > 1 ? "es" : ""} of speech (gain keyframes — editable in Motion).`);
  };
  const runBeats = async (clip: Clip) => {
    const src = clipPcm(clip);
    if (!src) return toast("warning", "That clip's audio isn't decoded yet.", 6000);
    const signal = startTool();
    setAudioBusy({ label: "Listening for the beat…", fraction: null });
    try {
      const analysis = await detectBeats(toMonoChannels(src.channels), src.sampleRate, signal);
      setBeatInfo({ clipId: clip.id, analysis, offsetSec: src.offsetSec });
    } catch (e) {
      if (!isAbort(e)) toast("error", `Beat detection failed: ${(e as Error).message}`);
    } finally {
      setAudioBusy(null);
    }
  };
  const beatFrames = () => (beatInfo && engine.timeline.clips[beatInfo.clipId] ? beatsOnTimeline(engine.timeline, beatInfo.clipId, beatInfo.analysis.beats.map((b) => b + beatInfo.offsetSec)) : []);
  const runSplitOnBeats = (every: number) => {
    const track = mainVideoTrack();
    if (!track) return toast("warning", "Add video to the main track first.", 6000);
    let cuts = 0;
    const r = engine.transact((tl) => {
      const out = splitOnBeats(tl, track, beatFrames(), every);
      cuts = out.cuts;
      return out.timeline;
    });
    apply(r);
    if (r.ok) setNotice(`Cut the main video on ${cuts} beats. Rearrange or delete pieces to make it pop.`);
  };
  const runSnapToBeats = () => {
    const track = mainVideoTrack();
    if (!track) return;
    let snapped = 0;
    const r = engine.transact((tl) => {
      const out = snapCutsToBeats(tl, track, beatFrames(), Math.round(FPS / 2));
      snapped = out.snapped;
      return out.timeline;
    });
    apply(r);
    if (r.ok) setNotice(snapped ? `Moved ${snapped} cut${snapped > 1 ? "s" : ""} onto the beat.` : "Every cut already sits on a beat (or there are no cuts between clips on the main track).");
  };

  // --- transcript ---
  const transcribeSources = async (): Promise<ReadonlyMap<string, SourceWord[]> | null> => {
    if (!audioStore) return null;
    const todo = transcriptSources(engine.timeline).filter((id) => !transcripts.has(id) && audioStore.pcm(id));
    if (todo.length === 0) return transcripts;
    const next = new Map(transcripts);
    try {
      const { transcribeAudio16k } = await import("../../../../lib/captions/auto-caption");
      for (const [i, id] of todo.entries()) {
        const pcm = audioStore.pcm(id)!;
        const label = todo.length > 1 ? ` (${i + 1}/${todo.length})` : "";
        setTranscriptBusy({ label: `Preparing${label}…`, fraction: null });
        const { words } = await transcribeAudio16k(toMono16k(pcm.channels, pcm.sampleRate), {
          modelTier: "fast",
          onProgress: (p) => setTranscriptBusy({ label: p.phase === "downloading" ? "Downloading speech model (once)…" : `Transcribing${label}…`, fraction: p.fraction }),
        });
        next.set(id, words.map((w) => ({ text: w.text, start: w.start, end: w.end })));
        setTranscripts(new Map(next));
        // Saved with the project: autosave picks the new transcript up.
        persistence?.manager.markEdited();
      }
      return next;
    } catch (e) {
      toast("error", `Transcription failed: ${(e as Error).message}`);
      return null;
    } finally {
      setTranscriptBusy(null);
    }
  };
  const cutWords = (ranges: [number, number][], what: string) => {
    if (ranges.length === 0) return;
    let removed = 0;
    const r = engine.transact((tl) => {
      const out = rippleDeleteRanges(tl, ranges);
      removed = out.removedFrames;
      return out.timeline;
    });
    apply(r);
    if (r.ok) setNotice(`${what} — ${(removed / FPS).toFixed(1)} s cut from every track. ⌘Z to undo.`);
  };
  const runFindClips = async (minSec: number, maxSec: number) => {
    const tr = await transcribeSources();
    if (!tr || !audioStore) return;
    setTranscriptBusy({ label: "Scoring moments…", fraction: null });
    await new Promise((r) => setTimeout(r, 0));
    try {
      const tl = engine.timeline;
      const words = timelineWords(tl, tr);
      // Loudness envelope (250 ms windows) of the whole mix, for the energy signal.
      const dur = Math.max(1, timelineDurationFrames(tl)) / FPS;
      const mix = mixTimeline(tl, (id) => audioStore.pcm(id), { sampleRate: 4000, startSec: 0, endSec: dur });
      const mono = toMonoChannels(mix.channels);
      const win = 1000;
      const env = Array.from({ length: Math.ceil(mono.length / win) }, (_, i) => {
        let s2 = 0;
        for (let j = i * win; j < Math.min(mono.length, (i + 1) * win); j++) s2 += mono[j] * mono[j];
        return 10 * Math.log10(Math.max(1e-10, s2 / win));
      });
      const loudness = (a: number, b: number) => {
        const i0 = Math.floor(a * 4);
        const i1 = Math.max(i0 + 1, Math.ceil(b * 4));
        const slice = env.slice(i0, i1);
        return slice.reduce((x, y) => x + y, 0) / Math.max(1, slice.length);
      };
      setClipCandidates(findClips(words, { minSec, maxSec, count: 5, loudness }));
    } finally {
      setTranscriptBusy(null);
    }
  };

  // --- background swap ---
  const runSwap = async (clip: Clip, choice: BackgroundChoice | { kind: "image-file"; file: File }) => {
    let c: BackgroundChoice;
    if (choice.kind === "image-file") {
      if (!provider) return;
      const id = `bg-${Date.now().toString(36)}`;
      try {
        const info = await provider.addImage(id, choice.file);
        await registry.setFile(id, "image", choice.file, { width: info.width, height: info.height });
      } catch (e) {
        provider.remove(id);
        return toast("error", describeDecodeFailure(choice.file, "image", e));
      }
      c = { kind: "media", sourceId: id, label: choice.file.name, mediaKind: "image" };
    } else c = choice;
    const r = engine.transact((tl) => swapBackground(tl, clip.id, c).timeline);
    apply(r);
    if (r.ok) {
      engine.select(clip.id);
      setNotice("New background placed behind the subject — it's its own track, so you can trim, move or animate it.");
    }
  };

  // --- GIF ---
  const runGif = async (o: { fps: number; width: number; startSec: number; endSec: number; loop: boolean }) => {
    if (!finalRenderer) return;
    const signal = startTool();
    setGifBusy({ label: "Rendering GIF…", fraction: 0 });
    try {
      const blob = await exportGif(engine.timeline, finalRenderer, o, (f) => setGifBusy({ label: "Rendering GIF…", fraction: f }), signal);
      setGifResult((old) => {
        if (old) URL.revokeObjectURL(old.url);
        return { url: URL.createObjectURL(blob), bytes: blob.size };
      });
    } catch (e) {
      if (!isAbort(e)) toast("error", `GIF export failed: ${(e as Error).message}`);
    } finally {
      setGifBusy(null);
    }
  };

  const addLogo = async () => {
    const logo = brand.logo;
    if (!logo || !provider) return;
    const file = new File([logo.blob], logo.name, { type: logo.type });
    const id = `brand-logo-${Date.now().toString(36)}`;
    try {
      const info = await provider.addImage(id, file);
      await registry.setFile(id, "image", file, { width: info.width, height: info.height });
      const { width: cw, height: ch } = engine.timeline.composition;
      const sc = (brand.logoSize * cw) / info.width;
      const pos = logoPosition(brand.logoCorner, info.width * sc, info.height * sc, cw, ch);
      const dur = Math.max(5 * FPS, timelineDurationFrames(engine.timeline));
      const t = engine.addTrack("image", "Logo");
      if (!t.ok) throw t.error;
      engine.reorderTrack(t.track.id, 0);
      const r = engine.insertClip(t.track.id, { kind: "image", source: { sourceId: id, label: logo.name }, durationFrames: dur }, 0, { fit: "none", transform: { x: pos.x, y: pos.y, scaleX: sc, scaleY: sc }, opacity: brand.logoOpacity });
      apply(r);
      if (r.ok) {
        engine.select(r.clip.id);
        setNotice("Logo added across the whole video — drag it on the canvas to adjust.");
      }
    } catch (e) {
      provider.remove(id);
      registry.remove(id);
      toast("error", `Couldn't add the logo: ${(e as Error).message}`);
    }
  };
  /** Recolors the selection with a brand color: text color, shape fill, or the caption track's text color. */
  const applyBrandColor = (color: string) => {
    if (!selectedClip) return;
    const c = selectedClip.content;
    if (c.kind === "text") apply(engine.updateAuthoredContent(selectedClip.id, { textStyle: { color } }));
    else if (c.kind === "graphic" && c.shape) apply(engine.updateAuthoredContent(selectedClip.id, { shape: { fill: true, fillColor: color } }));
    else if (c.kind === "caption") apply(engine.setCaptionTrackSettings(selectedClip.trackId, { style: { color } }));
  };
  const addBrandText = (kind: "heading" | "body") => {
    const primary = brand.colors[0] ?? "#7c3aed";
    addText(
      kind === "heading"
        ? { id: "brand-heading", label: "Brand title", text: brand.name, size: 0.075, style: { fontFamily: brand.headingFont, fontWeight: 800, color: "#ffffff", background: true, backgroundColor: primary, backgroundOpacity: 1, padding: 24, borderRadius: 14 } }
        : { id: "brand-body", label: "Brand text", text: "Your message here", size: 0.04, style: { fontFamily: brand.bodyFont, fontWeight: 500, color: "#ffffff", shadow: true } },
    );
  };
  const revealAsset = (assetId: string) => {
    const clip = Object.values(engine.timeline.clips).find((c) => (c.content as { source?: { sourceId: string } }).source?.sourceId === assetId);
    if (!clip) return setNotice("That file isn't on the timeline any more.");
    setSelection([clip.id]);
    seek(clip.timelineStart);
  };
  /** Opens an AI tool on its own page (or the panel it lives in), on a clip that suits it. */
  const openAiTool = (id: AiToolId) => {
    const t = aiToolById(id)!;
    countTool(id);
    if (t.panel) {
      if (id === "shorts") setTranscriptTab("clips");
      if (id === "edit-text") setTranscriptTab("words");
      setPanel(t.panel.id as RailId);
      return;
    }
    if (t.needs && !(selectedClip && aiToolFits(t, selectedClip))) {
      const here = Object.values(timeline.clips).filter((c) => aiToolFits(t, c));
      const under = here.filter((c) => frame >= c.timelineStart && frame < clipTimelineEnd(c));
      const only = under.length === 1 ? under[0] : here.length === 1 ? here[0] : null;
      if (only) setSelection([only.id]);
    }
    setAiTool(id);
    setPanel("ai");
  };
  const setComposition = (patch: Partial<CompositionSettings>) => apply(engine.setCompositionSettings(patch));

  const selectedClip = selectedIds.length === 1 ? timeline.clips[selectedIds[0]] : undefined;
  const overrides = sliderDraft ? { [sliderDraft.clipId]: sliderDraft.visual } : undefined;
  const zones = safeZones(safeZonePreset, timeline.composition.width, timeline.composition.height);
  const selectedLayer = selectedClip ? resolveClipLayer(timeline, selectedClip.id, frame, { getSourceInfo: (id) => provider.getSourceInfo(id), measurer }) : null;
  const activeMaskId = activeMask && selectedClip && activeMask.clipId === selectedClip.id && selectedClip.masks?.some((m) => m.id === activeMask.maskId) ? activeMask.maskId : null;
  const locked = selectedClip ? (timeline.tracks[selectedClip.trackId]?.locked ?? false) : false;
  if (!wordsCache.current || wordsCache.current.tl !== timeline || wordsCache.current.tr !== transcripts) wordsCache.current = { tl: timeline, tr: transcripts, words: timelineWords(timeline, transcripts) };
  const words = wordsCache.current.words;
  const keyframeControl = (clip: Clip) => (path: string) => {
    const track = clip.animation?.tracks[path];
    const key = track?.keyframes.find((k) => k.frame === frame - clip.timelineStart);
    return {
      state: (!track ? "static" : key ? "key" : "animated") as "static" | "key" | "animated",
      onToggle: () => apply(!track ? engine.setPropertyAnimated(clip.id, path, true, frame) : key ? engine.removeKeyframe(clip.id, path, key.id) : engine.addKeyframe(clip.id, path, frame)),
    };
  };

  /**
   * BACKGROUND REMOVAL (MASK_COMPOSITING_ARCHITECTURE.md §7): the existing matting engine runs on the layer's own media
   * (video: every frame of the clip), its alpha becomes a matte source, and the layer's matte points at it —
   * ONE undo step, fully non-destructive (remove/invert/combine with masks any time).
   */
  /** Runs the matting engine over a clip and stores the result in the project; the caller decides what points at it. */
  const makeMatte = async (clip: Clip, signal: AbortSignal, onProgress: (p: { done: number; total: number; modelFraction?: number; etaSec?: number }) => void) => {
    // Time-left estimate from the frames done so far, timed from the first finished frame (so the model download/load doesn't skew it).
    let timing: { at: number; done: number } | null = null;
    const out = await generateClipMatte(provider, clip, {
      fps: FPS,
      signal,
      onProgress: (pr) => {
        let etaSec: number | undefined;
        if (pr.phase === "frames" && pr.done > 0) {
          timing ??= { at: performance.now(), done: pr.done };
          const n = pr.done - timing.done;
          if (n >= 3) etaSec = (((performance.now() - timing.at) / 1000) * (pr.total - pr.done)) / n;
        }
        onProgress({ done: pr.done, total: pr.total, modelFraction: pr.modelFraction, etaSec });
      },
    });
    const sourceId = matteSourceIdFor(clip);
    const label = `Background removal (${clip.content.source?.label ?? clip.id})`;
    // The matte exists only here: it goes into the project (still: PNG; video: its matte-track chunks) before anything points at it.
    if (out.kind === "still") {
      provider.addStill(sourceId, out.image);
      await registry.setGenerated(sourceId, "still", label, "background-removal", [{ frame: 0, bytes: await encodePng(out.image), width: out.image.width, height: out.image.height }]);
    } else {
      const chunks = out.chunks.map((c) => c.bytes);
      provider.addMatteTrack(sourceId, chunks);
      await registry.setGenerated(sourceId, "matte-track", label, "background-removal", out.chunks.map((c) => ({ frame: c.firstFrame, bytes: c.bytes, width: out.width, height: out.height })));
    }
    return { sourceId, report: out.report };
  };

  /** The clip's own picture at the playhead (or its nearest frame) and where that is in the source. */
  const pictureOf = async (clip: Clip) => {
    const c = clip.content;
    const info = "source" in c && c.source ? provider.getSourceInfo(c.source.sourceId) : undefined;
    if (!info || !("source" in c) || !c.source) return null;
    const at = isTrimmableContent(c) ? Math.max(c.sourceInFrame, Math.min(c.sourceOutFrame - 1, c.sourceInFrame + frameRef.current - clip.timelineStart)) : 0;
    const image = await provider.getExactFrame({ sourceId: c.source.sourceId, sourceFrame: at, slotKey: `${clip.id}#picture` });
    return { image, width: info.width, height: info.height, time: at / FPS };
  };
  /** Finds the green or blue behind the subject and keys it out. False when there is no such screen. */
  const keyScreen = async (clip: Clip): Promise<boolean> => {
    const pic = await pictureOf(clip).catch(() => null);
    if (!pic) return false;
    const small = document.createElement("canvas");
    small.width = 160;
    small.height = Math.max(1, Math.round((160 * pic.height) / pic.width));
    const g = small.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(pic.image, 0, 0, small.width, small.height);
    const hue = detectScreenHue(g.getImageData(0, 0, small.width, small.height).data, small.width, small.height);
    if (hue === null || !engine.timeline.clips[clip.id]) return false;
    apply(engine.transact((tl) => setGreenScreen(tl, clip.id, { hue })));
    return true;
  };
  /** Cuts the subject out (unless it already is) and puts solid chroma green behind it. */
  const putOnGreen = async (clip: Clip) => {
    if (!clip.visual?.matte) await removeBackground(clip);
    const now = engine.timeline.clips[clip.id];
    if (now?.visual?.matte) await runSwap(now, { kind: "color", color: "#00b140" });
  };

  const removeBackground = async (clip: Clip) => {
    bgAbortRef.current?.abort();
    const ac = new AbortController();
    bgAbortRef.current = ac;
    setBgRemoval({ clipId: clip.id, busy: { done: 0, total: 1 }, error: null, report: null });
    try {
      const { sourceId, report } = await makeMatte(clip, ac.signal, (busy) => setBgRemoval((s) => (s.clipId === clip.id ? { ...s, busy } : s)));
      const current = engine.timeline.clips[clip.id];
      if (current) apply(engine.setClipVisualsAtFrame({ [clip.id]: { matte: { sourceId, invert: false, decontaminate: true } } }, frame));
      setBgRemoval({ clipId: clip.id, busy: null, error: null, report });
    } catch (e) {
      const aborted = (e as { name?: string })?.name === "AbortError";
      setBgRemoval({ clipId: clip.id, busy: null, error: aborted ? null : (e as Error).message, report: null });
    } finally {
      if (bgAbortRef.current === ac) bgAbortRef.current = null;
    }
  };

  /** The front-most picture under each caption: what a design's big word would stand behind, and which of them still need a cutout. */
  const captionSubjects = (tl: TimelineModel, trackId: string) => {
    const track = tl.tracks[trackId];
    const below = tl.trackIds.slice(tl.trackIds.indexOf(trackId) + 1).map((id) => tl.tracks[id]).filter((t) => t.visible && t.kind !== "audio");
    const subjects = new Map<string, Clip>();
    for (const id of track.clipIds) {
      const cap = tl.clips[id];
      const end = clipTimelineEnd(cap);
      for (let f = cap.timelineStart; f < end; ) {
        const hit = below.flatMap((t) => t.clipIds.map((c) => tl.clips[c])).find((c) => canRemoveBackground(c) && f >= c.timelineStart && f < clipTimelineEnd(c));
        if (hit) subjects.set(hit.id, hit);
        f = hit ? clipTimelineEnd(hit) : f + FPS;
      }
    }
    const cutouts = track.caption?.cutouts;
    const covered = (c: Clip) => {
      if (c.visual?.matte) return true;
      const src = c.content.source!.sourceId;
      const [a, b] = isTrimmableContent(c.content) ? [c.content.sourceInFrame, c.content.sourceOutFrame - 1] : [0, 0];
      return !!cutoutFor(cutouts, src, a) && !!cutoutFor(cutouts, src, b);
    };
    return { subjects: [...subjects.values()], needed: [...subjects.values()].filter((c) => !covered(c)) };
  };

  /** Cuts the person out of every clip under the captions (the picture itself is left alone) so a design's big word can go behind them. */
  const cutOutForCaptions = async (trackId: string) => {
    captionCutAbort.current?.abort();
    const ac = new AbortController();
    captionCutAbort.current = ac;
    const { needed } = captionSubjects(engine.timeline, trackId);
    const lengths = needed.map((c) => (isTrimmableContent(c.content) ? c.content.sourceOutFrame - c.content.sourceInFrame : 1));
    const total = lengths.reduce((a, b) => a + b, 0) || 1;
    setCaptionCut({ busy: { done: 0, total }, error: null });
    try {
      let before = 0;
      const made: string[] = [];
      for (const [i, clip] of needed.entries()) {
        const { sourceId } = await makeMatte(clip, ac.signal, (pr) => {
          const rest = lengths.slice(i + 1).reduce((a, b) => a + b, 0);
          const etaSec = pr.etaSec !== undefined && pr.total > pr.done ? pr.etaSec * (1 + rest / (pr.total - pr.done)) : pr.etaSec;
          if (captionCutAbort.current === ac) setCaptionCut({ busy: { done: before + pr.done, total, modelFraction: i === 0 ? pr.modelFraction : undefined, etaSec }, error: null });
        });
        made.push(sourceId);
        before += lengths[i];
      }
      const track = engine.timeline.tracks[trackId];
      if (track && made.length) apply(engine.setCaptionTrackSettings(trackId, { cutouts: [...(track.caption?.cutouts ?? []), ...made] }));
      if (captionCutAbort.current === ac) setCaptionCut({ busy: null, error: null });
    } catch (e) {
      if (captionCutAbort.current === ac) setCaptionCut({ busy: null, error: (e as { name?: string })?.name === "AbortError" ? null : (e as Error).message });
    } finally {
      if (captionCutAbort.current === ac) captionCutAbort.current = null;
    }
  };
  // Dev-only test handle: the same actions the UI buttons run (persistence tests build projects through them).
  if (import.meta.env.DEV && typeof window !== "undefined") Object.assign(((window as unknown as Record<string, Record<string, unknown>>).__compositionActions ??= {}), { apply, addMediaFiles, removeBackground, generateCaptions });

  // --- the inspector: what the selection offers ---
  const isVisual = !!selectedClip && selectedClip.content.kind !== "audio";
  const isAudible = !!selectedClip && !!audioStore && isAudibleKind(selectedClip.content.kind) && isTrimmableContent(selectedClip.content);
  const tabs: InspectorTab[] = selectedClip
    ? [
        { id: "edit", label: isVisual ? "Edit" : "Audio" },
        ...(isVisual ? [{ id: "color", label: "Color" }, { id: "effects", label: "Effects" }, { id: "cutout", label: "Cutout" }] : []),
        ...(isVisual && isAudible ? [{ id: "audio", label: "Audio" }] : []),
        { id: "motion", label: "Motion" },
      ]
    : [];
  const tab = tabs.some((t) => t.id === inspectorTab) ? inspectorTab : "edit";

  const audioPanel = (clip: Clip) =>
    audioStore &&
    isTrimmableContent(clip.content) && (
      <AudioPanel
        key={`audio-${clip.id}`}
        clip={clip}
        frame={frame}
        fps={FPS}
        locked={timeline.tracks[clip.trackId]?.locked ?? false}
        status={audioStore.status(clip.content.source.sourceId)}
        peakDb={(() => {
          const c = clip.content;
          const src = isTrimmableContent(c) ? audioStore.pcm(c.source.sourceId) : undefined;
          return src ? clipPeakDb(clip, src, FPS) : null;
        })()}
        volumeAtPlayhead={valueAt(clip, "audio.volume", frame - clip.timelineStart, timeline.composition)}
        gainAtPlayhead={valueAt(clip, "audio.gainDb", frame - clip.timelineStart, timeline.composition)}
        onChange={(patch) => apply(engine.setClipAudio(clip.id, patch, frame))}
        onNormalize={(target) => {
          const c = clip.content;
          const src = isTrimmableContent(c) ? audioStore.pcm(c.source.sourceId) : undefined;
          if (src) apply(engine.normalizeClipAudio(clip.id, clipPeakDb(clip, src, FPS), target));
        }}
        keyframes={keyframeControl(clip)}
      />
    );

  const transitionsPanel = (
    <TransitionsPanel
      timeline={timeline}
      transition={selectedTransition}
      clip={selectedTransition ? null : isVisual ? (selectedClip ?? null) : null}
      locked={timeline.tracks[selectedTransition?.trackId ?? selectedClip?.trackId ?? ""]?.locked ?? false}
      onAdd={addTransitionAt}
      onSelect={selectTransition}
      onUpdate={(patch) => selectedTransition && apply(engine.updateTransition(selectedTransition.id, patch))}
      onRemove={() => {
        if (!selectedTransition) return;
        apply(engine.removeTransition(selectedTransition.id));
        setSelectedTransitionId(null);
      }}
      onPreview={(start, end) => {
        setFrame(Math.max(0, start - FPS / 2));
        setPlayRange({ start, end: Math.min(duration, end + FPS / 2) });
        setPlaying(true);
      }}
    />
  );

  const inspector = (() => {
    if (selectedTransition) return <div className={FLAT_PANELS}>{transitionsPanel}</div>;
    if (selectedIds.length > 1) {
      return (
        <div className={FLAT_PANELS}>
          <MultiSelectionPanel
            layers={selectedIds.map((id) => resolveClipLayer(timeline, id, frame, { getSourceInfo: (sid) => provider.getSourceInfo(sid), measurer })).filter((l): l is ResolvedLayer => l !== null)}
            lockedClipIds={new Set(selectedIds.filter((id) => timeline.tracks[timeline.clips[id]?.trackId]?.locked))}
            composition={timeline.composition}
            safeZones={zones}
            onCommit={commitVisuals}
            onDuplicate={() => apply(engine.duplicateClipsAsLayers(selectedIds, { x: 24, y: 24 }))}
            onDelete={() => apply(engine.deleteClips(selectedIds))}
          />
        </div>
      );
    }
    if (!selectedClip) {
      return (
        <div className="flex flex-col gap-6 px-4 py-4">
          <CanvasSettings composition={timeline.composition} onChange={setComposition} brandColors={brand.colors} />
          <ul className="space-y-1.5 border-t border-(--color-border) pt-4 text-[12px] text-(--color-text-muted)">
            <li>Select a clip on the canvas or the timeline to edit it here.</li>
            <li>
              Looking for something? Press <Kbd>{keyLabel("mod+k")}</Kbd> and type it.
            </li>
          </ul>
        </div>
      );
    }
    const clip = selectedClip;
    return (
      <div className="flex flex-col">
        <div className={FLAT_PANELS}>
          {tab === "edit" &&
            (isVisual ? (
              <PropertiesPanel
                key={clip.id}
                clip={clip}
                layerBox={selectedLayer?.box ?? null}
                safeZones={zones}
                composition={timeline.composition}
                locked={locked}
                draft={sliderDraft?.clipId === clip.id ? sliderDraft.visual : null}
                onDraft={(visual) => setSliderDraft(visual ? { clipId: clip.id, visual } : null)}
                onCommit={(patch) => {
                  setSliderDraft(null);
                  commitVisuals({ [clip.id]: patch });
                }}
                textLayout={selectedLayer?.content.type === "text" ? selectedLayer.content.layout : null}
                visualAtPlayhead={selectedLayer?.visual ?? null}
                keyframes={keyframeControl(clip)}
                text={
                  clip.content.kind === "text"
                    ? {
                        canPasteStyle: styleClipboard !== null,
                        onDraft: (patch) => setContentDraft(patch ? { clipId: clip.id, patch: { textStyle: patch } } : null),
                        onCommit: (patch) => {
                          setContentDraft(null);
                          apply(engine.updateAuthoredContent(clip.id, { textStyle: patch }));
                        },
                        onEditText: () => setEditingTextId(clip.id),
                        onCopyStyle: () => {
                          const c = clip.content;
                          if (c.kind === "text") setStyleClipboard(normalizeTextStyle(c.textStyle));
                          setNotice("Text style copied.");
                        },
                        onPasteStyle: () => styleClipboard && apply(engine.updateAuthoredContent(clip.id, { textStyle: styleClipboard })),
                      }
                    : undefined
                }
                graphic={
                  clip.content.kind === "graphic" && (clip.content.shape || clip.content.svg)
                    ? {
                        onDraft: (patch) => setContentDraft(patch ? { clipId: clip.id, patch } : null),
                        onCommit: (patch) => {
                          setContentDraft(null);
                          apply(engine.updateAuthoredContent(clip.id, patch));
                        },
                      }
                    : undefined
                }
              />
            ) : (
              audioPanel(clip)
            ))}
          {tab === "audio" && audioPanel(clip)}
          {tab === "color" && (
            <ColorPanel key={clip.id} timeline={timeline} clip={clip} frame={frame} locked={locked} thumbnail={lookThumb?.clipId === clip.id ? lookThumb.url : null} onDraft={setGradeDraft} apply={(edit) => apply(engine.transact(edit))} scope={{ frame: scopeFrame, version: scopeVersion }} />
          )}
          {tab === "effects" && (
            <EffectsPanel
              clip={clip}
              frame={frame}
              composition={timeline.composition}
              locked={locked}
              onAdd={(type) => apply(engine.addEffect(clip.id, type))}
              onRemove={(id) => apply(engine.removeEffect(clip.id, id))}
              onMove={(id, i) => apply(engine.moveEffect(clip.id, id, i))}
              onToggle={(id, on) => apply(engine.setEffectEnabled(clip.id, id, on))}
              onDraft={(id, params) => setEffectDraft(params ? { clipId: clip.id, effectId: id, params } : null)}
              onCommit={(id, params) => {
                setEffectDraft(null);
                apply(engine.updateEffectParams(clip.id, id, params, frame));
              }}
              keyframes={keyframeControl(clip)}
            />
          )}
          {tab === "cutout" && (
            <BackgroundSwapSection
              hasCutout={!!clip.visual?.matte || !!greenScreenOf(timeline, clip.id)}
              canBlur={isTrimmableContent(clip.content)}
              brandColors={brand.colors}
              onColor={(color) => void runSwap(clip, { kind: "color", color })}
              onImage={(file) => void runSwap(clip, { kind: "image-file", file })}
              onBlur={(radius) => void runSwap(clip, { kind: "blur", radius })}
            />
          )}
          {tab === "cutout" && (
            <MasksPanel
              clip={
                maskDraft?.clipId === clip.id
                  ? (() => {
                      try {
                        return updateMask(timeline, maskDraft.clipId, maskDraft.maskId, maskDraft.patch, frame).clips[clip.id];
                      } catch {
                        return clip;
                      }
                    })()
                  : clip
              }
              frame={frame}
              composition={timeline.composition}
              locked={locked}
              activeMaskId={activeMaskId}
              drawing={maskDrawing?.clipId === clip.id ? maskDrawing.type : null}
              onActiveMask={(id) => setActiveMask(id ? { clipId: clip.id, maskId: id } : null)}
              onDraw={(type) => setMaskDrawing(type ? { clipId: clip.id, type } : null)}
              onAdd={(type) => {
                const r = engine.addMask(clip.id, type);
                apply(r);
                if (r.ok) setActiveMask({ clipId: clip.id, maskId: r.mask.id });
              }}
              onRemove={(id) => apply(engine.removeMask(clip.id, id))}
              onMove={(id, i) => apply(engine.moveMask(clip.id, id, i))}
              onDuplicate={(id) => {
                const r = engine.duplicateMask(clip.id, id);
                apply(r);
                if (r.ok) setActiveMask({ clipId: clip.id, maskId: r.mask.id });
              }}
              onDraft={(id, patch) => setMaskDraft(patch ? { clipId: clip.id, maskId: id, patch } : null)}
              onCommit={(id, patch) => {
                setMaskDraft(null);
                apply(engine.updateMask(clip.id, id, patch, frame));
              }}
              keyframes={keyframeControl(clip)}
              matte={clip.visual?.matte}
              matteStatus={!clip.visual?.matte ? "none" : provider.getSourceInfo(clip.visual.matte.sourceId) ? "ready" : "missing"}
              canRemoveBackground={canRemoveBackground(clip)}
              bgRemoval={bgRemoval.clipId === clip.id ? bgRemoval : { busy: null, error: null, report: null }}
              onRemoveBackground={() => void removeBackground(clip)}
              onCancelRemoveBackground={() => bgAbortRef.current?.abort()}
              onMattePatch={(matte) => commitVisuals({ [clip.id]: { matte } })}
            />
          )}
          {tab === "motion" && isVisual && (
            <MotionPresetPicker active={activeMotionSlots(timeline, clip.id)} lastPicked={motionPicks[clip.id] ?? {}} locked={locked} onPick={(slot, id) => applyMotion(clip.id, slot, id)} />
          )}
          {tab === "motion" && (
            <KeyframesPanel
              clip={clip}
              frame={frame}
              fps={FPS}
              locked={locked}
              onSeek={seek}
              onMove={(path, id, f) => apply(engine.moveKeyframe(clip.id, path, id, f))}
              onUpdate={(path, id, patch) => apply(engine.updateKeyframe(clip.id, path, id, patch))}
              onRemove={(path, id) => apply(engine.removeKeyframe(clip.id, path, id))}
            />
          )}
        </div>
      </div>
    );
  })();

  const drawer = (() => {
    const def = RAIL.find((r) => r.id === panel);
    if (!def) return null;
    let body: React.ReactNode = null;
    switch (def.id) {
      case "stock":
        body = <StockDrawer onImport={importStock} />;
        break;
      case "transcript": {
        const sources = transcriptSources(timeline);
        body = (
          <div className="flex flex-col gap-3">
            <div className="px-2">
              <Tabs
                tabs={[
                  { id: "words", label: "Edit by text" },
                  { id: "clips", label: "Make clips" },
                  { id: "script", label: "Script" },
                ]}
                active={transcriptTab}
                onChange={(id) => setTranscriptTab(id as "words" | "clips" | "script")}
              />
            </div>
            {transcriptTab === "script" ? (
              <ScriptEditor key={scriptKey} initial={scriptRef.current} onChange={setScript} onWriteWithAi={() => openAiTool("script")} />
            ) : transcriptTab === "words" ? (
              <TranscriptPanel
                words={words}
                hasSpeechClips={sources.length > 0}
                untranscribed={sources.filter((id) => !transcripts.has(id)).length}
                busy={transcriptBusy}
                currentSec={frame / FPS}
                pauseCount={rangesForPauses(words, FPS).length}
                onTranscribe={() => void transcribeSources()}
                onSeek={(sec) => seek(Math.round(sec * FPS))}
                onDelete={(keys) => cutWords(rangesForWords(words, keys, FPS), `Deleted ${keys.size} word${keys.size > 1 ? "s" : ""}`)}
                onRemoveFillers={() => {
                  const keys = new Set(words.filter((w) => isFillerWord(w.text)).map((w) => w.key));
                  cutWords(rangesForWords(words, keys, FPS), `Removed ${keys.size} filler word${keys.size > 1 ? "s" : ""}`);
                }}
                onShortenPauses={() => cutWords(rangesForPauses(words, FPS), "Shortened long pauses")}
              />
            ) : (
              <ClipsPanel
                hasTranscript={sources.length > 0 && sources.every((id) => transcripts.has(id))}
                candidates={clipCandidates}
                busy={transcriptBusy}
                onFind={(a, b) => void runFindClips(a, b)}
                onPreview={(c) => {
                  const a = Math.round(c.start * FPS);
                  setFrame(a);
                  setPlayRange({ start: a, end: Math.round(c.end * FPS) });
                  setPlaying(true);
                }}
                onExport={(c) => setClipExport({ cand: c, timeline: buildShortTimeline(engine.timeline, c, words, { captions: true }) })}
                onEdit={(c) => {
                  const r = engine.transact((tl) => buildShortTimeline(tl, c, words, { captions: true }));
                  apply(r);
                  if (r.ok) {
                    setFrame(0);
                    setClipCandidates(null);
                    setNotice("This is now a vertical short with captions. Export it, then press ⌘Z to return to the full video and make the next one.");
                  }
                }}
              />
            )}
          </div>
        );
        break;
      }
      case "brand":
        body = (
          <BrandDrawer
            kit={brand}
            onChange={updateBrand}
            onAddLogo={() => void addLogo()}
            onApplyColor={applyBrandColor}
            onAddBrandText={addBrandText}
            canApplyColor={!!selectedClip && (selectedClip.content.kind === "text" || selectedClip.content.kind === "caption" || (selectedClip.content.kind === "graphic" && !!selectedClip.content.shape))}
          />
        );
        break;
      case "media":
        body = <MediaDrawer assets={registry.all()} onFiles={(f) => void addMediaFiles(f)} onPick={pickMedia} onReveal={revealAsset} />;
        break;
      case "text":
        body = <TextDrawer onAdd={addText} />;
        break;
      case "elements":
        body = <ElementsDrawer onAdd={addShape} onSticker={addSticker} onEmoji={addEmoji} />;
        break;
      case "captions": {
        const target = captionTargetTrack();
        const subjects = target ? captionSubjects(timeline, target) : { subjects: [], needed: [] };
        body = (
          <>
          <CaptionTemplates activePresetId={target ? (timeline.tracks[target].caption?.presetId ?? null) : null} hasCaptions={!!target} pendingId={pendingCaptionPreset} onPick={pickCaptionTemplate} />
          <CaptionsPanel
            timeline={timeline}
            frame={frame}
            activeTrackId={selectedClip?.content.kind === "caption" ? selectedClip.trackId : captionTrackId}
            selectedClipId={selectedClip?.id ?? null}
            hasAudioSelection={!!selectedClip && isAudibleKind(selectedClip.content.kind)}
            generating={captionProgress}
            onActiveTrack={setCaptionTrackId}
            onGenerate={(o) => void generateCaptions(o)}
            onImport={(f) => void importSubtitleFile(f)}
            onExport={exportSubtitles}
            onPreset={(id, preset) => apply(engine.applyCaptionPreset(id, preset))}
            onStyle={(id, style) => apply(engine.setCaptionTrackSettings(id, { style }))}
            onTrackSettings={(id, patch) => apply(engine.setCaptionTrackSettings(id, patch))}
            onText={(id, text) => apply(text.trim() ? engine.updateCaptionText(id, text) : engine.deleteClips([id]))}
            onSpeaker={(id, sp) => apply(engine.setCaptionSpeaker(id, sp))}
            onTiming={(id, s0, e0) => apply(engine.setCaptionTiming(id, s0, e0))}
            onSelect={(id) => {
              setSelection([id]);
              setPlaying(false);
              const c = engine.timeline.clips[id];
              if (c) setFrame(c.timelineStart);
            }}
            onDelete={(id) => apply(engine.deleteClips([id]))}
            onSplit={(id) => apply(engine.splitClip(id, frame))}
            onMerge={(id) => apply(engine.mergeCaptionWithNext(id))}
            onEmphasis={(id, n) => apply(engine.setCaptionEmphasis(id, n))}
            cutout={{ ...captionCut, needed: subjects.needed.length, made: subjects.subjects.length > 0 }}
            onCutout={(id) => void cutOutForCaptions(id)}
            onCancelCutout={() => captionCutAbort.current?.abort()}
          />
          <TranslateCaptionsBox cues={captionTexts(target)} trackName={target ? timeline.tracks[target].name : null} onApply={applyTranslation} />
          </>
        );
        break;
      }
      case "audio":
        body = (
          <div className="flex flex-col gap-4 px-2">
            <label className="flex cursor-pointer items-center gap-3 rounded-2xl border-2 border-dashed border-(--color-border-strong) px-4 py-5 transition-colors hover:border-primary-400 hover:bg-(--color-bg-subtle)">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary-500/15 text-primary-500">
                <Music className="h-5 w-5" />
              </span>
              <span>
                <span className="block text-body-sm font-semibold">Add music or voiceover</span>
                <span className="block text-caption text-(--color-text-muted)">MP3, WAV, M4A, OGG or FLAC — starts at the playhead</span>
              </span>
              <input
                type="file"
                multiple
                accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
                className="sr-only"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  e.target.value = "";
                  if (files.length) void addMediaFiles(files);
                }}
              />
            </label>
            {selectedClip && isAudible && layout.right ? (
              // The properties panel shows these already.
              tab !== "audio" &&
              isVisual && (
                <button type="button" onClick={() => setInspectorTab("audio")} className="rounded-lg border border-(--color-border) px-3 py-2 text-left text-[12px] hover:bg-(--studio-hover)">
                  Volume, fades and gain of {clipName(selectedClip)}
                </button>
              )
            ) : selectedClip && isAudible ? (
              <div className={`rounded-xl border border-(--color-border) ${FLAT_PANELS}`}>{audioPanel(selectedClip)}</div>
            ) : (
              <p className="rounded-xl bg-(--color-bg-subtle) px-3 py-3 text-caption text-(--color-text-muted)">Select a video or audio clip on the timeline to set its volume, fades and gain, or to normalize it.</p>
            )}
            <AudioToolsSection
              clipLabel={selectedClip && isAudible ? clipName(selectedClip) : null}
              canProcess={!!selectedClip && isAudible && !!audioStore && isTrimmableContent(selectedClip.content) && audioStore.status(selectedClip.content.source.sourceId).state === "ready"}
              isMusic={!!selectedClip && (selectedClip.audio?.role === "music" || timeline.tracks[selectedClip.trackId]?.kind === "audio")}
              busy={audioBusy}
              beats={beatInfo && timeline.clips[beatInfo.clipId] ? beatInfo.analysis : null}
              canDuck={Object.values(timeline.clips).some((c) => c.audio?.role === "music") && Object.values(timeline.clips).some((c) => isAudibleKind(c.content.kind) && c.audio?.role !== "music")}
              onClean={(st) => selectedClip && void runCleanAudio(selectedClip, st)}
              onStems={() => selectedClip && void runStems(selectedClip)}
              onDetectBeats={() => selectedClip && void runBeats(selectedClip)}
              onSplitBeats={runSplitOnBeats}
              onSnapBeats={runSnapToBeats}
              onDuck={runDucking}
              onCancel={() => toolAbortRef.current?.abort()}
            />
            <div>
              <h3 className="mb-2 px-1 text-caption font-semibold tracking-wide text-(--color-text-muted) uppercase">Export the mix</h3>
              {audioStore && <AudioExportBox store={audioStore} timeline={timeline} />}
            </div>
          </div>
        );
        break;
      case "transitions": {
        const cut = nearestCut(timeline, frame, selectedClip?.trackId ?? mainTrackId(timeline));
        body = (
          <div className="flex flex-col gap-4">
            <section className="px-2">
              <h3 className="studio-heading">At the cut nearest the playhead</h3>
              <div className="grid grid-cols-2 gap-1.5">
                {listTransitionDefinitions()
                  .filter((d) => d.type !== "cut")
                  .map((d) => (
                    <button key={d.type} type="button" disabled={!cut} onClick={() => addTransitionAt(cut![0], cut![1], d.type)} title={d.description} data-transition-type={d.type} className="group overflow-hidden rounded-md border border-(--color-border) text-left hover:border-primary-400 disabled:opacity-45">
                      <TransitionSample type={d.type} />
                      <span className="block truncate px-2 py-1.5 text-[12px]">{d.label}</span>
                    </button>
                  ))}
              </div>
              {!cut && <p className="mt-2 text-[12px] text-(--color-text-muted)">A transition goes between two clips that touch. Split a clip or add a second one first.</p>}
            </section>
            {(selectedTransition || isVisual) && <div className="border-t border-(--color-border) pt-3">{transitionsPanel}</div>}
          </div>
        );
        break;
      }
      case "ai": {
        const toolDefn = aiToolById(aiTool);
        const fits = (c: Clip) => aiToolFits(toolDefn, c);
        const clip = selectedClip && fits(selectedClip) ? selectedClip : null;
        const isVideo = !!clip && isTrimmableContent(clip.content);
        const swap = clip && (
          <BackgroundSwapSection
            hasCutout
            canBlur={isVideo && !!clip.visual?.matte}
            brandColors={brand.colors}
            onColor={(color) => void runSwap(clip, { kind: "color", color })}
            onImage={(file) => void runSwap(clip, { kind: "image-file", file })}
            onBlur={(radius) => void runSwap(clip, { kind: "blur", radius })}
          />
        );
        const screen = clip ? greenScreenOf(timeline, clip.id) : undefined;
        body = (
          <AiToolsHub
            tool={toolDefn}
            onOpen={openAiTool}
            onHome={() => setAiTool(null)}
            clip={clip && { id: clip.id, label: clipName(clip) }}
            choices={toolDefn ? timeline.trackIds.flatMap((t) => timeline.tracks[t].clipIds.map((id) => timeline.clips[id])).filter(fits).map((c) => ({ id: c.id, label: clipName(c) })) : []}
            onPickClip={(id) => {
              const c = timeline.clips[id];
              setSelection([id]);
              if (frame < c.timelineStart || frame >= clipTimelineEnd(c)) seek(c.timelineStart);
            }}
            onAddMedia={() => setPanel("media")}
            working={new Set(AI_TOOLS.filter((t) => (t.id === "remove-bg" && !!bgRemoval.busy) || aiSession?.queue.jobs.some((j) => t.features?.includes(j.feature) && (j.status === "queued" || j.status === "processing"))).map((t) => t.id))}
          >
            {aiTool === "script" ? (
              <ScriptWriterBox transcript={captionTexts(captionTargetTrack()).map((c) => c.text.trim()).filter(Boolean).join(" ")} onAddText={addScriptText} onToTranscript={scriptToTranscript} />
            ) : clip && (aiTool === "remove-bg" || aiTool === "green-screen" || aiTool === "add-green" || aiTool === "change-bg") ? (
              <BackgroundTool
                key={`${aiTool}-${clip.id}`}
                mode={aiTool}
                locked={locked}
                isVideo={isVideo}
                cutOut={!!clip.visual?.matte}
                removal={bgRemoval.clipId === clip.id ? bgRemoval : { busy: null, error: null, report: null }}
                onRemove={() => void removeBackground(clip)}
                onCancel={() => bgAbortRef.current?.abort()}
                onRestore={() => commitVisuals({ [clip.id]: { matte: null } })}
                onAddGreen={() => void putOnGreen(clip)}
                screen={screen?.enabled ? (screen.params as { hue: number; strength: number; softness: number; spill: number }) : null}
                onKeyScreen={() => keyScreen(clip)}
                onScreen={(params) => apply(engine.transact((tl) => setGreenScreen(tl, clip.id, params)))}
                onScreenDraft={(params) => setEffectDraft(params && screen ? { clipId: clip.id, effectId: screen.id, params } : null)}
                onClearScreen={() => apply(engine.transact((tl) => clearGreenScreen(tl, clip.id)))}
                onOpen={openAiTool}
                swap={swap}
              />
            ) : (
              aiSession &&
              clip &&
              toolDefn?.features && (
                <AIPanel
                  key={`${toolDefn.id}-${clip.id}`}
                  session={aiSession}
                  features={toolDefn.features}
                  action={toolDefn.action!}
                  timeline={timeline}
                  clip={clip}
                  frame={frame}
                  onApply={(edit) => {
                    const r = engine.transact(edit);
                    apply(r);
                    return r.ok ? null : r.error.message;
                  }}
                  onSeek={seek}
                  sourceSize={(c) => {
                    const id = (c.content as { source?: { sourceId: string } }).source?.sourceId;
                    return id ? (provider.getSourceInfo(id) ?? null) : null;
                  }}
                  pictureToComp={(clipId, f) => {
                    const layer = resolveClipLayer(engine.timeline, clipId, f, { getSourceInfo: (id) => provider.getSourceInfo(id), measurer });
                    return layer ? (nx, ny) => applyToPoint(layer.matrix, { x: nx * layer.width, y: ny * layer.height }) : null;
                  }}
                  layers={timeline.trackIds.filter((t) => timeline.tracks[t].kind !== "audio" && timeline.tracks[t].kind !== "caption").flatMap((t) => timeline.tracks[t].clipIds.map((id) => ({ id, label: clipName(timeline.clips[id]) })))}
                  pictureAt={() => pictureOf(clip)}
                  fitCanvas={(tl, aspect) => {
                    const { width, height } = tl.composition;
                    const shape = Math.abs(width / height / aspect - 1) > 0.02 && ASPECTS.find((x) => Math.abs(x.width / x.height / aspect - 1) < 0.02);
                    return shape ? setCompositionSettings(tl, { width: shape.width, height: shape.height }) : tl;
                  }}
                />
              )
            )}
          </AiToolsHub>
        );
        break;
      }
    }
    return (
      <Drawer title={def.title} subtitle={def.id === "ai" && aiTool ? undefined : def.subtitle} width={layout.leftW} onClose={() => setPanel(null)}>
        {body}
      </Drawer>
    );
  })();

  const aspectNow = ASPECTS.find((a) => a.width === timeline.composition.width && a.height === timeline.composition.height);
  /** Any tool ends cropping, like in every other editor. */
  const pickTool = (t: TimelineTool) => {
    previewApi.current?.setMode("transform");
    setTool(t);
  };
  const openTab = (id: string) => {
    setInspectorTab(id);
    setLayout({ right: true });
  };
  const applyWorkspace = (id: string, reset = false) => {
    const w = WORKSPACES.find((x) => x.id === id)!;
    setLayoutState((l) => ({ ...(reset ? DEFAULT_LAYOUT : l), ...w.layout, timelineH: Math.min(w.layout.timelineH ?? 290, Math.round(window.innerHeight * 0.36)), workspace: id }));
    setPanel(w.panel as RailId | null);
    setInspectorTab(w.tab);
  };
  const peakSource = selectedClip && isAudible && isTrimmableContent(selectedClip.content) ? audioStore?.pcm(selectedClip.content.source.sourceId) : undefined;
  const menus = buildMenus({
    engine,
    frame,
    duration,
    fps: FPS,
    selectedIds,
    selectedClip,
    clipboard,
    inOut,
    tool,
    panel,
    panels: RAIL.map((r) => ({ id: r.id, label: r.title })),
    layout,
    dark,
    safeZone: safeZonePreset,
    // Read when a command runs, not when the menus were built: both views change on their own (zoom, snapping).
    get preview() {
      return previewApi.current;
    },
    get timelineView() {
      return timelineApi.current;
    },
    captionTrack: captionTargetTrack(),
    apply,
    commitVisuals,
    setSelection,
    seek,
    setClipboard,
    setInOut,
    setTool: pickTool,
    setLayout,
    setWorkspace: applyWorkspace,
    resetLayout: () => applyWorkspace(layout.workspace, true),
    openPanel: (id) => setPanel(id as RailId),
    togglePanel: (id) => setPanel((p) => (p === id ? null : (id as RailId))),
    openTab,
    setSafeZone: setSafeZonePreset,
    toggleTheme,
    togglePlay: () => setPlaying((p) => !p),
    history: () => {
      player?.update(engine.timeline);
      bump();
    },
    notify: setNotice,
    file: {
      // Everything is autosaved per project, so a new project is simply a fresh page.
      newProject: () => window.location.assign(window.location.pathname),
      open: () => fileActionsRef.current?.open(),
      save: () => fileActionsRef.current?.save(),
      saveAs: () => fileActionsRef.current?.saveAs(),
      versions: () => fileActionsRef.current?.versions(),
      importMedia: () => (pickMedia ? void pickMedia() : importInput.current?.click()),
      importSubtitles: () => subtitleInput.current?.click(),
      exportSubtitles: (f) => {
        const t = captionTargetTrack();
        if (t) exportSubtitles(t, f);
      },
      exportVideo: () => setExportOpen(true),
    },
    addText,
    addShape,
    addTransition: addTransitionAt,
    applyMotion,
    normalize: selectedClip && peakSource ? () => apply(engine.normalizeClipAudio(selectedClip.id, clipPeakDb(selectedClip, peakSource, FPS))) : null,
    openAiTool,
    openTranscript: (t) => {
      setTranscriptTab(t);
      setPanel("transcript");
    },
    setComposition,
    openSearch: () => setSearchOpen(true),
    openShortcuts: () => setShortcutsOpen(true),
  });
  const withTools: Menu[] = [...menus, { id: "tools", label: "Tools", items: toolCommands(tool, pickTool) }];
  menusRef.current = showStart ? [] : withTools;
  const openMenu = (e: React.MouseEvent, ids: string[]) => setMenuAt({ x: e.clientX, y: e.clientY, ids });
  const trackMenu = (e: React.MouseEvent, trackId: string) => {
    const ids = timeline.tracks[trackId].clipIds;
    if (ids.length) setSelection([ids[0]]);
    openMenu(e, ["to-front", "forward", "backward", "to-back", "-", "clip-track-lock", "clip-track-hide", "-", "close-gaps"]);
  };
  const cropping = previewApi.current?.mode === "crop";
  const toolDef = TOOLS.find((t) => t.id === tool)!;
  const iconBtn = "studio-icon";
  const divider = <span className="mx-1 h-4 w-px bg-(--color-border-strong)" aria-hidden="true" />;

  return (
    <CloudProvider>
    <div
      className="relative flex h-dvh flex-col overflow-hidden bg-(--color-bg) text-(--color-text)"
      onDragEnter={(e) => {
        if (!dragHasFiles(e.dataTransfer)) return;
        e.preventDefault();
        setDragDepth((d) => d + 1);
      }}
      onDragOver={(e) => {
        if (!dragHasFiles(e.dataTransfer)) return;
        e.preventDefault(); // required, or the browser opens the file instead of dropping it here
        e.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(e) => {
        if (!dragHasFiles(e.dataTransfer)) return;
        setDragDepth((d) => Math.max(0, d - 1));
      }}
      onDrop={(e) => {
        const files = filesFromDataTransfer(e.dataTransfer);
        setDragDepth(0);
        if (files.length === 0) return;
        e.preventDefault();
        const subs = files.filter((f) => /\.(srt|vtt)$/i.test(f.name));
        for (const f of subs) void importSubtitleFile(f);
        const media = files.filter((f) => !subs.includes(f));
        if (media.length) void addMediaFiles(media);
      }}
      data-testid="studio"
    >
      <input
        ref={importInput}
        type="file"
        multiple
        accept="image/*,video/*,.mov,.heic,.heif,audio/*,.svg"
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) void addMediaFiles(files);
        }}
      />
      <input
        ref={subtitleInput}
        type="file"
        accept=".srt,.vtt"
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void importSubtitleFile(file);
        }}
      />
      {dragDepth > 0 && (
        <div className="pointer-events-none absolute inset-3 z-50 flex flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-primary-400 bg-primary-500/10 backdrop-blur-sm" data-testid="drop-overlay">
          <ImagePlus className="h-8 w-8 text-primary-400" />
          <span className="text-h3 font-semibold">Drop to add to your project</span>
          <span className="text-body-sm text-(--color-text-muted)">Video joins the main track · images and audio land at the playhead · .srt/.vtt become captions</span>
        </div>
      )}

      {/* ---------------- menu bar ---------------- */}
      <header className="relative z-40 flex h-10 shrink-0 items-center gap-1.5 bg-(--color-surface) px-2">
        <a href="/" className="grid h-7 w-7 shrink-0 place-items-center rounded-[5px] bg-primary-600 text-white" aria-label="Clipbench home" title="Clipbench home">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M4 6.5C4 5.12 5.12 4 6.5 4h9C16.88 4 18 5.12 18 6.5v11c0 1.38-1.12 2.5-2.5 2.5h-9A2.5 2.5 0 0 1 4 17.5v-11Z" fill="currentColor" opacity="0.9" />
            <path d="m20 9 3-1.6v9.2L20 15" fill="currentColor" />
          </svg>
        </a>
        <MenuBar menus={menus} />
        <div className="flex min-w-0 flex-1 justify-center px-2">{persistence ? <ProjectFileBar p={persistence} registry={registry} compact hideRecovery={showStart} onActions={onFileActions} /> : <span className="text-[12px] font-medium">Untitled project</span>}</div>
        <button type="button" onClick={() => setSearchOpen(true)} className="hidden h-7 items-center gap-2 rounded-[4px] border border-(--color-border) bg-(--studio-well) px-2 text-[12px] text-(--color-text-muted) hover:border-(--color-border-strong) hover:text-(--color-text) md:flex" data-testid="search-button">
          <Search className="h-3.5 w-3.5" /> Search <span className="text-[11.5px] text-(--color-text-faint)">{keyLabel("mod+k")}</span>
        </button>
        <button type="button" disabled={!engine.canUndo} onClick={() => (engine.undo(), player?.update(engine.timeline), bump())} className={iconBtn} aria-label="Undo" title={`Undo (${keyLabel("mod+z")})`}>
          <Undo2 className="h-4 w-4" />
        </button>
        <button type="button" disabled={!engine.canRedo} onClick={() => (engine.redo(), player?.update(engine.timeline), bump())} className={iconBtn} aria-label="Redo" title={`Redo (${keyLabel("mod+shift+z")})`}>
          <Redo2 className="h-4 w-4" />
        </button>
        <span className="hidden md:block">
          <CloudAccountButton />
        </span>
        <button type="button" onClick={toggleTheme} className={`${iconBtn} hidden xl:grid`} aria-label={dark ? "Switch to light theme" : "Switch to dark theme"} title="Light or dark interface">
          {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
        <button type="button" onClick={() => setExportOpen(true)} className="ml-1 flex h-7 items-center gap-1.5 rounded-[4px] bg-primary-600 px-3 text-[12px] font-semibold text-white hover:bg-primary-500" data-testid="export-button" title={`Export (${keyLabel("mod+e")})`}>
          <Download className="h-3.5 w-3.5" /> Export
        </button>
      </header>

      {/* ---------------- tool bar ---------------- */}
      <div className="relative z-30 mt-px flex h-9 shrink-0 items-center gap-0.5 bg-(--color-surface) px-2" role="toolbar" aria-label="Tools" data-testid="tool-bar">
        {TOOLS.map((t) => {
          const Icon = TOOL_ICONS[t.id];
          return (
            <button key={t.id} type="button" onClick={() => pickTool(t.id)} aria-pressed={tool === t.id && !cropping} className={iconBtn} aria-label={`${t.label} tool`} title={`${t.label} (${t.key.toUpperCase()}) — ${t.hint}`} data-tool={t.id}>
              <Icon className="h-4 w-4" />
            </button>
          );
        })}
        {divider}
        <button type="button" disabled={!isVisual || locked} onClick={() => previewApi.current?.setMode(cropping ? "transform" : "crop")} aria-pressed={cropping} className={iconBtn} aria-label="Crop" title="Crop the selected layer">
          <Crop className="h-4 w-4" />
        </button>
        <button type="button" onClick={() => setPanel("text")} className={iconBtn} aria-label="Add text" title="Text styles">
          <Type className="h-4 w-4" />
        </button>
        <button type="button" onClick={() => setPanel("elements")} className={iconBtn} aria-label="Add a shape or sticker" title="Shapes and stickers">
          <Shapes className="h-4 w-4" />
        </button>
        <div className="mx-auto hidden items-stretch self-stretch lg:flex" role="tablist" aria-label="Workspace" data-testid="workspaces">
          {WORKSPACES.map((w) => (
            <button key={w.id} type="button" role="tab" aria-selected={layout.workspace === w.id} title={w.hint} onClick={() => applyWorkspace(w.id)} className={`relative px-3 text-[12px] ${layout.workspace === w.id ? "text-(--color-text) after:absolute after:inset-x-3 after:bottom-0 after:h-[2px] after:bg-primary-500" : "text-(--color-text-muted) hover:text-(--color-text)"}`}>
              {w.label}
            </button>
          ))}
        </div>
        <span className="flex-1 lg:hidden" />
        <div className="relative">
          <button type="button" onClick={() => setCanvasMenu((o) => !o)} aria-expanded={canvasMenu} className="flex h-7 items-center gap-2 rounded-[4px] px-2 text-[12px] text-(--color-text-muted) hover:bg-(--studio-hover) hover:text-(--color-text)" title="Canvas size" data-testid="canvas-size-button">
            <AspectGlyph width={timeline.composition.width} height={timeline.composition.height} size={14} />
            {aspectNow ? `${aspectNow.label} ${aspectNow.id === "4k" ? "" : aspectNow.ratio}` : `${timeline.composition.width}×${timeline.composition.height}`}
          </button>
          {canvasMenu && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setCanvasMenu(false)} aria-hidden="true" />
              <div className="studio-pop studio-scroll absolute top-full right-0 z-50 mt-1 max-h-[70vh] w-80 max-w-[90vw] overflow-y-auto p-4">
                <CanvasSettings composition={timeline.composition} onChange={setComposition} brandColors={brand.colors} />
              </div>
            </>
          )}
        </div>
        <button type="button" onClick={() => setLayout({ right: !layout.right })} className={iconBtn} aria-label="Properties panel" aria-expanded={layout.right} title="Show or hide the properties panel">
          <PanelRight className={`h-4 w-4 ${layout.right ? "text-primary-500" : ""}`} />
        </button>
      </div>

      {/* ---------------- workspace ---------------- */}
      <div className="relative mt-[3px] flex min-h-0 flex-1">
        <nav className="studio-scroll flex w-[64px] shrink-0 flex-col gap-0.5 overflow-y-auto bg-(--color-surface) p-1" aria-label="Libraries">
          {RAIL.map((r) => (
            <RailButton key={r.id} icon={r.icon} label={r.label} active={panel === r.id} onClick={() => setPanel((p) => (p === r.id ? null : r.id))} badge={r.id === "captions" && !!captionProgress} />
          ))}
        </nav>
        <span className="w-px shrink-0" />
        {drawer}
        {drawer ? <Splitter axis="x" value={layout.leftW} min={240} max={() => Math.min(560, window.innerWidth * 0.4)} grows={1} initial={DEFAULT_LAYOUT.leftW} label="Resize the library" onChange={(leftW) => setLayout({ leftW })} /> : <span className="w-[2px] shrink-0" />}

        {/* canvas + transport */}
        <main className="relative flex min-w-0 flex-1 flex-col bg-(--color-surface)">
              <CompositionPreview
                className="min-h-0 flex-1"
                apiRef={previewApi}
                tool={tool === "hand" || tool === "zoom" ? tool : null}
                onModeChange={onPreviewView}
                onViewChange={onPreviewView}
                onTogglePlay={() => setPlaying((p) => !p)}
                onContextMenu={(e, clipId) => {
                  if (clipId && !selectedIds.includes(clipId)) setSelection([clipId]);
                  openMenu(e, clipId ? CLIP_MENU : CANVAS_MENU);
                }}
                timeline={timeline}
                frame={frame}
                playing={playing}
                provider={provider}
                measurer={measurer}
                selectedClipIds={selectedIds}
                onSelectionChange={setSelection}
                onCommitVisuals={commitVisuals}
                onDuplicate={(ids) => apply(engine.duplicateClipsAsLayers(ids, { x: 24, y: 24 }))}
                onDelete={(ids) => apply(engine.deleteClips(ids))}
                editingTextClipId={editingTextId}
                onEditingTextClipIdChange={setEditingTextId}
                onCommitText={(clipId, text) => {
                  const c = engine.timeline.clips[clipId]?.content;
                  if (c?.kind === "caption") {
                    // Manual caption correction on the canvas: empty removes the caption, otherwise word timings are kept/re-spread.
                    if (text.trim() === "") apply(engine.deleteClips([clipId]));
                    else if (text !== c.text) apply(engine.updateCaptionText(clipId, text));
                    return;
                  }
                  if (!c || c.kind !== "text") return;
                  // Empty text on commit removes the layer (undoable) — an invisible, unselectable empty text layer is never what the user meant.
                  if (text.trim() === "") apply(engine.deleteClips([clipId]));
                  else if (text !== c.text) apply(engine.updateAuthoredContent(clipId, { text }));
                }}
                onCommitEdits={(edits) => apply(engine.editClips(edits, frame))}
                contentDrafts={contentDraft ? { [contentDraft.clipId]: contentDraft.patch } : undefined}
                draftTimeline={(() => {
                  try {
                    if (gradeDraft) return gradeDraft;
                    if (effectDraft) return updateEffectParams(timeline, effectDraft.clipId, effectDraft.effectId, effectDraft.params, frame);
                    if (maskDraft) return updateMask(timeline, maskDraft.clipId, maskDraft.maskId, maskDraft.patch, frame);
                  } catch {
                    /* an invalid draft renders the committed state */
                  }
                  return null;
                })()}
                maskEditing={
                  selectedClip && selectedClip.content.kind !== "audio" && (selectedClip.masks?.length || maskDrawing?.clipId === selectedClip.id)
                    ? {
                        clipId: selectedClip.id,
                        activeMaskId,
                        drawing: maskDrawing?.clipId === selectedClip.id ? maskDrawing.type : null,
                        locked,
                        onSelectMask: (maskId) => setActiveMask({ clipId: selectedClip.id, maskId }),
                        onDraft: (maskId, patch) => setMaskDraft(patch ? { clipId: selectedClip.id, maskId, patch } : null),
                        onCommit: (maskId, patch) => {
                          setMaskDraft(null);
                          apply(engine.updateMask(selectedClip.id, maskId, patch, frame));
                        },
                        onCreatePath: (type, layerPoints) => {
                          setMaskDrawing(null);
                          const r = engine.addMask(selectedClip.id, type, { layerPoints });
                          apply(r);
                          if (r.ok) setActiveMask({ clipId: selectedClip.id, maskId: r.mask.id });
                        },
                        onCancelDraw: () => setMaskDrawing(null),
                      }
                    : null
                }
                onAddGuide={(axis, position) => apply(engine.addGuide(axis, position))}
                onMoveGuide={(id, position) => apply(engine.moveGuide(id, position))}
                onRemoveGuide={(id) => apply(engine.removeGuide(id))}
                visualOverrides={overrides}
                safeZonePreset={safeZonePreset}
                onSafeZonePresetChange={setSafeZonePreset}
              />
              <Transport frame={frame} duration={duration} playing={playing} onPlay={() => setPlaying((p) => !p)} onSeek={seek} />
              <ToastStack toasts={toasts} onDismiss={(id) => setToasts((ts) => ts.filter((t) => t.id !== id))} />
            </main>

        {/* right dock: properties, then layers / history */}
        {layout.right && (
          <>
            <Splitter axis="x" value={layout.rightW} min={260} max={() => Math.min(560, window.innerWidth * 0.4)} grows={-1} initial={DEFAULT_LAYOUT.rightW} label="Resize the properties" onChange={(rightW) => setLayout({ rightW })} />
            <div style={{ width: layout.rightW }} className="absolute inset-y-0 right-0 z-20 flex max-w-[calc(100vw-64px)] shrink-0 flex-col shadow-xl lg:static lg:shadow-none">
              <aside className="flex min-h-0 flex-1 flex-col bg-(--color-surface)" aria-label="Properties" data-testid="inspector">
                <Tabs tabs={selectedClip && !selectedTransition ? tabs : [{ id: "canvas", label: selectedTransition ? "Transition" : selectedIds.length > 1 ? `${selectedIds.length} layers` : "Canvas" }]} active={selectedClip && !selectedTransition ? tab : "canvas"} onChange={setInspectorTab} />
                <div className="studio-scroll min-h-0 flex-1 overflow-y-auto">{inspector}</div>
              </aside>
              {layout.lower && (
                <>
                  <Splitter axis="y" value={layout.lowerH} min={120} max={() => window.innerHeight * 0.5} grows={-1} initial={DEFAULT_LAYOUT.lowerH} label="Resize the layers" onChange={(lowerH) => setLayout({ lowerH })} />
                  <section style={{ height: layout.lowerH }} className="flex max-h-[60%] shrink-0 flex-col bg-(--color-surface)" aria-label="Layers and history">
                    <Tabs
                      tabs={[
                        { id: "layers", label: "Layers" },
                        { id: "history", label: "History" },
                      ]}
                      active={layout.lowerTab}
                      onChange={(id) => setLayout({ lowerTab: id as DockTab })}
                    />
                    <div className="min-h-0 flex-1">
                      {layout.lowerTab === "layers" ? (
                        <LayersPanel engine={engine} frame={frame} selectedIds={selectedIds} onSelect={setSelection} apply={apply} onMenu={trackMenu} />
                      ) : (
                        <HistoryPanel
                          entries={engine.historyEntries()}
                          onGo={(i) => {
                            engine.goToHistory(i);
                            player?.update(engine.timeline);
                            bump();
                          }}
                        />
                      )}
                    </div>
                  </section>
                </>
              )}
            </div>
          </>
        )}
      </div>

      {/* ---------------- timeline ---------------- */}
      <Splitter axis="y" value={layout.timelineH} min={140} max={() => window.innerHeight * 0.65} grows={-1} initial={DEFAULT_LAYOUT.timelineH} label="Resize the timeline" onChange={(timelineH) => setLayout({ timelineH })} />
      <section className="flex shrink-0 gap-[3px]" style={{ height: layout.timelineH }} aria-label="Timeline area">
        <div className="relative min-w-0 flex-1">
          <TimelinePanel
            timeline={timeline}
            frame={frame}
            selectedClipIds={selectedIds}
            onSeek={seek}
            onSelectionChange={setSelection}
            onMoveClip={(id, start) => apply(engine.moveClip(id, start))}
            onMoveToTrack={(id, start, trackId) => apply(engine.moveClip(id, start, trackId))}
            onMoveClips={(ids, d) => apply(engine.transact((tl) => moveClipsBy(tl, ids, d)))}
            onSlip={(id, d) => apply(engine.transact((tl) => slipClip(tl, id, d)))}
            onTrimClip={(id, edge, f) => apply(engine.trimClip(id, edge, f))}
            onDelete={(ids) => apply(engine.deleteClips(ids))}
            onRippleDelete={(ids) => apply(engine.transact((tl) => rippleDeleteClips(tl, ids)))}
            onCloseGaps={() => {
              const main = mainTrackId(engine.timeline);
              if (main) apply(engine.transact((tl) => closeGaps(tl, main)));
            }}
            onMoveKeyframes={(id, from, to) => apply(engine.moveKeyframesAtFrame(id, from, to))}
            selectedTransitionId={selectedTransition?.id ?? null}
            onSelectTransition={selectTransition}
            onAddTransition={addTransitionAt}
            onResizeTransition={(id, d) => apply(engine.updateTransition(id, { duration: d }))}
            onDeleteTransition={(id) => {
              apply(engine.removeTransition(id));
              setSelectedTransitionId(null);
            }}
            onSplit={(id, f) => apply(engine.splitClip(id, f))}
            audio={audioStore ? { state: (id) => audioStore.status(id).state, peaks: (id) => audioStore.peaks(id) } : undefined}
            onToggleTrackMute={(id) => apply(engine.setTrackMuted(id, !engine.timeline.tracks[id].muted))}
            onToggleTrackSolo={(id) => apply(engine.setTrackSolo(id, !engine.timeline.tracks[id].solo))}
            onToggleTrackVisible={(id) => apply(engine.setTrackVisible(id, !engine.timeline.tracks[id].visible))}
            onToggleTrackLock={(id) => apply(engine.setTrackLocked(id, !engine.timeline.tracks[id].locked))}
            tool={tool}
            playing={playing}
            films={films}
            inOut={inOut}
            onClipMenu={(e, id) => {
              if (!selectedIds.includes(id)) setSelection([id]);
              openMenu(e, CLIP_MENU);
            }}
            onTrackMenu={trackMenu}
            apiRef={timelineApi}
            onViewChange={onPreviewView}
          />
          {timeline.trackIds.length === 0 && (
            <button type="button" onClick={() => (pickMedia ? void pickMedia() : importInput.current?.click())} className="absolute top-1/2 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-[5px] border border-dashed border-(--color-border-strong) px-4 py-2.5 text-[13px] text-(--color-text-muted) hover:border-primary-400 hover:text-(--color-text)">
              <ImagePlus className="h-4 w-4" /> Drop media here, or click to choose files
            </button>
          )}
        </div>
        {layout.meters && (
          <div className="hidden shrink-0 bg-(--color-surface) sm:block">
            <AudioMeters player={player} playing={playing} />
          </div>
        )}
      </section>

      {/* ---------------- status bar ---------------- */}
      <footer className="mt-px flex h-6 shrink-0 items-center gap-4 bg-(--color-surface) px-3 text-[11px] whitespace-nowrap text-(--color-text-muted)" data-testid="status-bar">
        <span className="min-w-0 flex-1 truncate">
          {cropping ? "Crop: drag the edges of the layer, then press Escape." : `${toolDef.label}: ${toolDef.hint}`}
        </span>
        {(inOut.in !== null || inOut.out !== null) && <span className="hidden text-accent-600 sm:inline dark:text-accent-300">Marked {formatTimecode((inOut.out ?? duration) - (inOut.in ?? 0), FPS)}</span>}
        <span className="hidden sm:inline">{selectedIds.length === 0 ? "Nothing selected" : selectedClip ? `${clipName(selectedClip)}, ${((clipTimelineEnd(selectedClip) - selectedClip.timelineStart) / FPS).toFixed(1)} s` : `${selectedIds.length} clips selected`}</span>
        <span className="hidden font-mono md:inline">
          {timeline.composition.width}×{timeline.composition.height} · {FPS} fps
        </span>
      </footer>

      {/* ---------------- overlays ---------------- */}
      {showStart && (
        <StartScreen
          recent={recent}
          recoverable={persistence?.recoverable ?? []}
          onBlank={(width, height) => {
            // A fresh engine rather than an edit: the new project starts clean (nothing to save, nothing to undo).
            adoptEngine(new TimelineEngine(FPS, { width, height, background: "#000000" }));
            setShowStart(false);
            setPanel("media");
          }}
          onFiles={(files) => {
            matchCanvasRef.current = true;
            setShowStart(false);
            void addMediaFiles(files);
          }}
          onOpenProject={() => fileActionsRef.current?.open()}
          onOpenRecent={(m) => fileActionsRef.current?.openRecent(m)}
          onRecover={(r) => fileActionsRef.current?.recover(r)}
          onDemo={() => void loadDemo()}
          onTool={(id) => {
            setShowStart(false);
            openAiTool(id);
          }}
          onStyle={(id) => {
            setShowStart(false);
            setPanel("captions");
            pickCaptionTemplate(id);
          }}
          onClose={() => setShowStart(false)}
        />
      )}
      {booting && (
        <div className="absolute inset-0 z-50 flex items-center justify-center gap-2 bg-(--color-bg)/80 text-body-sm backdrop-blur-sm">
          <Loader2 className="h-4 w-4 animate-spin" /> {booting}
        </div>
      )}
      {!smallScreenOk && (
        <div className="absolute inset-0 z-[60] flex flex-col items-center justify-center gap-4 bg-(--color-bg) p-8 text-center md:hidden">
          <Monitor className="h-10 w-10 text-primary-400" />
          <h2 className="text-h3 font-semibold">Clipbench Studio is built for bigger screens</h2>
          <p className="max-w-sm text-body-sm text-(--color-text-muted)">Send yourself the link and open it on a computer. For a small job, use a quick tool right here.</p>
          <div className="w-full max-w-xs">
            <SendToLaptop />
          </div>
          <a href="/start#tools" className="py-2 text-body-sm font-semibold underline">
            Use a quick tool
          </a>
          <button type="button" onClick={() => setSmallScreenOk(true)} className="text-caption text-(--color-text-muted) underline">
            Continue anyway
          </button>
        </div>
      )}

      <Modal open={exportOpen} title="Export" onClose={() => setExportOpen(false)} wide keepMounted testId="export-dialog">
        <div className="-mx-5 -mt-5 mb-4 px-3">
          <Tabs
            tabs={[
              { id: "video", label: "Video" },
              { id: "gif", label: "GIF" },
              { id: "audio", label: "Audio" },
              { id: "frame", label: "Still picture" },
            ]}
            active={exportTab}
            onChange={setExportTab}
          />
        </div>
        {/* Hidden rather than removed: an export keeps running while another tab is open. */}
        <div className="[&>*>div]:rounded-none [&>*>div]:border-0 [&>*>div]:bg-transparent [&>*>div]:p-0">
          <div hidden={exportTab !== "video"}>
            {renderDeps && (
              <VideoExportPanel
                key={exportPanelKey}
                timeline={timeline}
                deps={renderDeps}
                initial={exportSettingsRef.current}
                onSettingsChange={(st) => {
                  exportSettingsRef.current = st;
                  persistence?.manager.markEdited();
                }}
              />
            )}
          </div>
          <div hidden={exportTab !== "gif"}>
            <GifExportBox durationSec={duration / FPS} compWidth={timeline.composition.width} busy={gifBusy} result={gifResult} onExport={(o) => void runGif(o)} onCancel={() => toolAbortRef.current?.abort()} />
          </div>
          <div hidden={exportTab !== "audio"}>{audioStore && <AudioExportBox store={audioStore} timeline={timeline} />}</div>
          <div hidden={exportTab !== "frame"}>
            <FinalRenderBox renderer={finalRenderer} timeline={timeline} frame={frame} />
          </div>
        </div>
      </Modal>

      {clipExport && renderDeps && (
        <Modal open title={`Export short · “${clipExport.cand.title}”`} onClose={() => setClipExport(null)} wide testId="clip-export-dialog">
          <p className="mb-3 text-caption text-(--color-text-muted)">
            {Math.round(clipExport.cand.end - clipExport.cand.start)} s · 1080×1920 · one-word captions from the transcript. Your project isn't changed. Keep this dialog open until the export finishes.
          </p>
          <div className="[&>div]:rounded-none [&>div]:border-0 [&>div]:bg-transparent [&>div]:p-0">
            <VideoExportPanel timeline={clipExport.timeline} deps={renderDeps} initial={null} onSettingsChange={() => {}} />
          </div>
        </Modal>
      )}

      {menuAt && <ContextMenu at={menuAt} items={pickCommands(menus, menuAt.ids)} onClose={() => setMenuAt(null)} />}
      {searchOpen && <CommandSearch menus={withTools} onClose={() => setSearchOpen(false)} />}

      <Modal open={shortcutsOpen} title="Keyboard shortcuts" wide onClose={() => setShortcutsOpen(false)}>
        <div className="columns-1 gap-8 sm:columns-2">
          {[withTools[withTools.length - 1], ...menus].map((m) => {
            const keyed = flattenMenus([m]).filter((x) => x.command.keys);
            if (keyed.length === 0) return null;
            return (
              <section key={m.id} className="mb-5 break-inside-avoid">
                <h3 className="studio-heading">{m.label}</h3>
                <ul className="flex flex-col gap-1.5 text-[12px]">
                  {keyed.map(({ command: c }) => (
                    <li key={c.id} className="flex items-center justify-between gap-4">
                      <span className="text-(--color-text-muted)">{c.label}</span>
                      <Kbd>{keyLabel(c.keys!)}</Kbd>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          <section className="break-inside-avoid text-[12px] text-(--color-text-muted)">
            <h3 className="studio-heading text-(--color-text)">On the canvas and timeline</h3>
            <ul className="flex flex-col gap-1.5">
              <li>← and → step one frame, with Shift one second. With a layer selected on the canvas they move the layer.</li>
              <li>Scroll with {keyLabel("mod")} or Alt held to zoom the timeline.</li>
              <li>Hold Space and drag to move the canvas.</li>
              <li>Hold {keyLabel("mod")} while dragging a layer to turn snapping off.</li>
            </ul>
          </section>
        </div>
      </Modal>
    </div>
    </CloudProvider>
  );
}

/** Two swatches changing over the way the transition does (it moves on hover). */
function TransitionSample({ type }: { type: string }) {
  const b: Record<string, string> = {
    fade: "opacity-60 group-hover:opacity-100",
    dissolve: "opacity-60 [mask-image:repeating-conic-gradient(#000_0_25%,#0004_0_50%)] [mask-size:6px_6px] group-hover:opacity-100",
    "cross-dissolve": "opacity-50 group-hover:opacity-100",
    slide: "translate-x-1/2 group-hover:translate-x-0",
    push: "translate-x-1/2 group-hover:translate-x-0",
    wipe: "[clip-path:inset(0_0_0_50%)] group-hover:[clip-path:inset(0)]",
    zoom: "scale-50 group-hover:scale-100",
  };
  return (
    <span className="relative block h-12 overflow-hidden bg-[linear-gradient(135deg,#1e3a5f,#3f7cac)]" aria-hidden="true">
      <span className={`absolute inset-0 bg-[linear-gradient(135deg,#c2703d,#f3c98b)] transition-all duration-500 ${b[type] ?? "opacity-50"}`} />
    </span>
  );
}

function Transport({ frame, duration, playing, onPlay, onSeek }: { frame: number; duration: number; playing: boolean; onPlay: () => void; onSeek: (f: number) => void }) {
  return (
    <div className="grid h-10 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-t border-(--color-border) bg-(--color-surface) px-3" data-testid="transport">
      <span className="truncate font-mono text-[12px] tabular-nums" data-testid="timecode">
        {formatTimecode(frame, FPS)} <span className="hidden text-(--color-text-faint) sm:inline">/ {formatTimecode(duration, FPS)}</span>
      </span>
      <div className="flex items-center gap-0.5">
        <button type="button" onClick={() => onSeek(0)} className="studio-icon" aria-label="Go to start" title="Go to start (Home)">
          <SkipBack className="h-4 w-4" />
        </button>
        <button type="button" onClick={() => onSeek(Math.max(0, frame - 1))} className="studio-icon" aria-label="Previous frame" title="Previous frame (←)">
          <StepBack className="h-4 w-4" />
        </button>
        <button type="button" onClick={onPlay} className="mx-1 grid h-8 w-8 place-items-center rounded-full bg-(--color-text) text-(--color-surface) hover:opacity-90" aria-label={playing ? "Pause" : "Play"} title="Play or pause (Space)">
          {playing ? <Pause className="h-3.5 w-3.5" fill="currentColor" /> : <Play className="ml-0.5 h-3.5 w-3.5" fill="currentColor" />}
        </button>
        <button type="button" onClick={() => onSeek(Math.min(duration - 1, frame + 1))} className="studio-icon" aria-label="Next frame" title="Next frame (→)">
          <StepForward className="h-4 w-4" />
        </button>
        <button type="button" onClick={() => onSeek(duration - 1)} className="studio-icon" aria-label="Go to end" title="Go to end (End)">
          <SkipForward className="h-4 w-4" />
        </button>
      </div>
      <input type="range" min={0} max={duration - 1} step={1} value={frame} onChange={(e) => onSeek(Number(e.target.value))} className="studio-range w-full max-w-52 justify-self-end" aria-label="Playhead" />
    </div>
  );
}
