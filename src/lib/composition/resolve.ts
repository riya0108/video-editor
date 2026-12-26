import { clipTimelineEnd, isTrimmableContent, type Clip, type ClipKind } from "../timeline/clip";
import { allTracks, type TimelineModel } from "../timeline/model";
import { normalizeShapeSpec, normalizeSvgSpec, type SvgSpec } from "../timeline/shape-style";
import { applyAnimation } from "../animation/properties";
import type { EvaluatedEffect } from "../effects/process";
import { activeTransitionAt, transitionSeed, transitionsByTrack } from "../transitions/model";
import type { TransitionDirection, TransitionParams } from "../transitions/registry";
import { getCaptionDesign, layoutCaptionDesign, type CaptionDesignFrame, type RunBlock, type TextRun } from "../captions/caption-designs";
import { captionPlace, clipBaseVisual, captionSettingsOf, cutoutFor, withConcreteVisual } from "../captions/timeline-bridge";
import { captionDisplayText, captionTextStyle, type CaptionTrackSettings } from "../captions/caption-model";
import { captionMotionAt } from "../captions/caption-animation";
import { normalizeTextStyle, type BlendMode, type ClipVisual, type FitMode, type ShapeSpec, type TextStyle } from "../timeline/visual";
import { compose, rectsIntersect, rotateDegrees, scale, transformedBounds, translate, type Matrix2D, type Rect } from "./matrix";
import { layoutText, type TextLayout, type TextMeasurer } from "./text-layout";
import type { Mask } from "../masks/model";

/**
 * SCENE RESOLUTION — turns (timeline, frame) into a flat, ordered list of
 * fully-computed layers: which source frame, what matrix, what crop, what
 * opacity/blend/matte. Pure and deterministic; no canvas, no media.
 *
 * This is the ONE place layout is decided. Both the preview renderer and the
 * final renderer draw a ResolvedFrame, so they cannot disagree about where
 * anything is — preview only differs in resolution, sampling quality and
 * frame-exactness, never in geometry. See COMPOSITION_ARCHITECTURE.md §4.
 */

/** Intrinsic pixel size of a sourced asset (video frame / image), as decoded. */
export interface SourceInfo {
  width: number;
  height: number;
}

export interface ResolveContext {
  getSourceInfo(sourceId: string): SourceInfo | undefined;
  measurer: TextMeasurer;
  /**
   * Transient visual overrides keyed by clip id — e.g. a layer mid-drag in the
   * preview, so the gesture renders live without pushing an undo entry per
   * pointermove. Never used by the final renderer.
   */
  visualOverrides?: Readonly<Record<string, ClipVisual>>;
}

export type LayerContent =
  | { type: "media"; sourceId: string; sourceFrame: number; still: boolean }
  /** `runs` (caption designs): individually placed words, drawn instead of `layout`'s lines. */
  | { type: "text"; layout: TextLayout; style: TextStyle; runs?: TextRun[] }
  | { type: "shape"; shape: ShapeSpec }
  /** Embedded SVG: rasterized by the renderer at the exact pixel size it's drawn at (lib/composition/svg-raster.ts). */
  | { type: "svg"; svg: SvgSpec };

/** A layer taking part in a transition (Phase 10). Both sides of a pair are adjacent in `layers`, from then to. */
export interface ResolvedTransition {
  id: string;
  type: string;
  /** Eased progress 0..1. */
  progress: number;
  params: TransitionParams;
  direction?: TransitionDirection;
  role: "from" | "to";
  /** Between two clips (false = clip/timeline boundary, one side only). */
  paired: boolean;
  seed: number;
  /** This layer is shown outside its own clip span (source handle or held edge frame) — not hit-testable. */
  outsideClip: boolean;
}

export interface ResolvedLayer {
  clipId: string;
  trackId: string;
  kind: ClipKind;
  content: LayerContent;
  /** Content-space size: source pixels for media, composition pixels for text/shapes. */
  width: number;
  height: number;
  /** The fitted box (composition px, before the user transform's scale) — width/height controls are box x scale. */
  box: { width: number; height: number };
  /** Maps content-space pixels -> composition pixels. */
  matrix: Matrix2D;
  /** Visible region, content-space pixels (crop applied). */
  crop: Rect;
  opacity: number;
  blendMode: BlendMode;
  matte?: { sourceId: string; sourceFrame: number; invert: boolean; channel: "alpha" | "luma"; decontaminate: boolean };
  /** Enabled masks in order, params already keyframe-evaluated (Phase 13). Empty = unmasked (the unchanged draw path). */
  masks: Mask[];
  /** Axis-aligned composition-pixel bounds of the visible (cropped) region. */
  bounds: Rect;
  /** Enabled effects in stack order, params already keyframe-evaluated (Phase 9). Empty = the unchanged draw path. */
  effects: EvaluatedEffect[];
  visual: ClipVisual;
  /** Present while the layer is part of an active transition. */
  transition?: ResolvedTransition;
  /**
   * Set on the extra layers a caption design adds (its big word, and the person drawn again over it): the clip they
   * belong to. They're only painted — never selected, snapped to or hit.
   */
  derivedFrom?: string;
}

/** The layers that stand for clips — what the editor selects, snaps to and outlines. */
export function clipLayers(frame: ResolvedFrame): ResolvedLayer[] {
  return frame.layers.filter((l) => !l.derivedFrom);
}

export interface ResolvedFrame {
  frame: number;
  width: number;
  height: number;
  background: string;
  /** Paint order: index 0 is drawn first (backmost). */
  layers: ResolvedLayer[];
  /** Sources referenced by an active clip whose size isn't known yet (still loading, or missing) — those layers are omitted. */
  missingSources: string[];
}

/** Size of the box a source is fitted to in the composition, before the user transform. */
export function fitBox(srcW: number, srcH: number, compW: number, compH: number, fit: FitMode): { width: number; height: number } {
  switch (fit) {
    case "none":
      return { width: srcW, height: srcH };
    case "fill":
      return { width: compW, height: compH };
    case "cover": {
      const k = Math.max(compW / srcW, compH / srcH);
      return { width: srcW * k, height: srcH * k };
    }
    case "contain":
    default: {
      const k = Math.min(compW / srcW, compH / srcH);
      return { width: srcW * k, height: srcH * k };
    }
  }
}

/**
 * content px -> composition px, read right to left:
 *   1. scale content to the fitted box
 *   2. move the anchor point to the origin
 *   3. scale (with flips)
 *   4. rotate about the anchor
 *   5. move the anchor to (x, y)
 */
export function layerMatrix(contentW: number, contentH: number, boxW: number, boxH: number, visual: ClipVisual): Matrix2D {
  const t = visual.transform;
  return compose(
    translate(t.x, t.y),
    rotateDegrees(t.rotation),
    scale(t.scaleX * (t.flipX ? -1 : 1), t.scaleY * (t.flipY ? -1 : 1)),
    translate(-t.anchorX * boxW, -t.anchorY * boxH),
    scale(boxW / contentW, boxH / contentH),
  );
}

export function cropRect(contentW: number, contentH: number, visual: ClipVisual): Rect {
  const c = visual.crop;
  return {
    x: c.left * contentW,
    y: c.top * contentH,
    width: contentW * (1 - c.left - c.right),
    height: contentH * (1 - c.top - c.bottom),
  };
}

/**
 * Source frame shown at clip-relative `local`. Inside the clip it's the usual in + local. Outside (a transition showing
 * the clip past its out point / before its in point) it uses the source's handle frames when they exist and holds the
 * edge frame otherwise — never a frame the source doesn't have.
 */
export function sourceFrameAt(c: { sourceInFrame: number; sourceOutFrame: number; source: { sourceDurationFrames?: number } }, local: number): number {
  const f = c.sourceInFrame + local;
  const last = c.source.sourceDurationFrames !== undefined ? c.source.sourceDurationFrames - 1 : c.sourceOutFrame - 1;
  return Math.max(0, Math.min(Math.max(last, c.sourceOutFrame - 1), f));
}

export function isClipActiveAt(clip: Clip, frame: number): boolean {
  return frame >= clip.timelineStart && frame < clipTimelineEnd(clip);
}

export function effectiveVisual(timeline: TimelineModel, clip: Clip, overrides?: Readonly<Record<string, ClipVisual>>): ClipVisual {
  return overrides?.[clip.id] ?? clipBaseVisual(timeline, clip);
}

export function resolveFrame(timeline: TimelineModel, frame: number, ctx: ResolveContext): ResolvedFrame {
  const { width: compW, height: compH, background } = timeline.composition;
  const compRect: Rect = { x: 0, y: 0, width: compW, height: compH };
  const layers: ResolvedLayer[] = [];
  const missing = new Set<string>();
  const backdrops: { caption: ResolvedLayer; layer: ResolvedLayer }[] = [];

  // trackIds[0] is frontmost (model.ts) -> paint back-to-front by walking the list in reverse.
  const tracks = allTracks(timeline).reverse();
  const transitions = timeline.transitions ? transitionsByTrack(timeline) : undefined;
  for (const track of tracks) {
    if (!track.visible || track.kind === "audio") continue;
    // TRANSITIONS (TRANSITIONS_ARCHITECTURE.md §4): inside a transition window the track contributes BOTH sides — the
    // outgoing clip (continuing past its out point) and the incoming one (starting before its in point) — tagged so
    // the draw core composites them through the transition's compositor at this track's z-position.
    const active = transitions && activeTransitionAt(timeline, transitions.get(track.id), frame);
    if (active) {
      const { transition: t, window: w } = active;
      const paired = w.from !== null && w.to !== null;
      for (const [clip, role] of [[w.from, "from"], [w.to, "to"]] as const) {
        if (!clip) continue;
        const layer = resolveClip(timeline, clip, frame, ctx, missing);
        // Opacity culling only: a layer parked off-canvas may slide/push INTO view during the transition.
        if (!layer || layer.opacity <= 0) continue;
        layer.transition = {
          id: t.id,
          type: t.type,
          progress: active.progress,
          params: t.params,
          direction: t.direction,
          role,
          paired,
          seed: transitionSeed(t.id),
          outsideClip: !isClipActiveAt(clip, frame),
        };
        layers.push(layer);
      }
      continue;
    }
    // A track holds non-overlapping clips, so at most one is active per track per frame.
    const clipId = track.clipIds.find((id) => {
      const c = timeline.clips[id];
      return c !== undefined && isClipActiveAt(c, frame);
    });
    if (!clipId) continue;
    const clip = timeline.clips[clipId];
    const layer = resolveClip(timeline, clip, frame, ctx, missing);
    if (!layer) continue;
    // Culling: invisible or fully off-canvas layers cost nothing downstream.
    if (layer.opacity <= 0) continue;
    const big = clip.content.kind === "caption" ? captionBackdrop(timeline, clip, layer, frame, ctx) : null;
    if (big) backdrops.push({ caption: layer, layer: big });
    if (!big && !rectsIntersect(layer.bounds, compRect)) continue;
    layers.push(layer);
  }
  for (const b of backdrops) placeBackdrop(timeline, layers, b.caption, b.layer, ctx, missing);

  return { frame, width: compW, height: compH, background, layers, missingSources: [...missing] };
}

/**
 * Resolves one clip regardless of whether it's on screen at the playhead —
 * for property panels and numeric controls, which need a clip's box size
 * even when it's off-canvas, hidden, culled, or not active at the current
 * frame. Evaluated at `frame` clamped into the clip's span.
 */
export function resolveClipLayer(timeline: TimelineModel, clipId: string, frame: number, ctx: ResolveContext): ResolvedLayer | null {
  const clip = timeline.clips[clipId];
  if (!clip || clip.content.kind === "audio") return null;
  const f = Math.min(Math.max(frame, clip.timelineStart), clipTimelineEnd(clip) - 1);
  return resolveClip(timeline, clip, f, ctx, new Set());
}

/**
 * Clip content objects are immutable (every edit makes a new one), so a
 * layout can be cached against the content object itself: it's rebuilt only
 * when that clip's text/style actually changes, or when the measurer's
 * generation bumps (a web font finished loading) — not every frame.
 */
const shapeCache = new WeakMap<object, ShapeSpec>();
function cachedShape(raw: object): ShapeSpec {
  let s = shapeCache.get(raw);
  if (!s) shapeCache.set(raw, (s = normalizeShapeSpec(raw)));
  return s;
}

/** The {text, textStyle} a caption renders as — cached per (content, track settings, composition width) object identity so layout caching still hits. */
const captionTextCache = new WeakMap<object, { settings: CaptionTrackSettings; compW: number; byText: Map<string, { text: string; textStyle: unknown }> }>();
/** `shownText` (word-by-word animations) replaces the segment's text; each distinct text is cached once per segment. */
function captionTextContent(c: { text?: string; speaker?: string }, settings: CaptionTrackSettings, comp: { width: number }, shownText?: string) {
  let hit = captionTextCache.get(c);
  if (!hit || hit.settings !== settings || hit.compW !== comp.width) {
    hit = { settings, compW: comp.width, byText: new Map() };
    captionTextCache.set(c, hit);
  }
  const raw = shownText ?? c.text ?? "";
  let value = hit.byText.get(raw);
  if (!value) {
    const speakerColor = c.speaker ? settings.speakerColors?.[c.speaker] : undefined;
    value = { text: captionDisplayText(raw, settings.style), textStyle: captionTextStyle(settings.style, comp, speakerColor) };
    hit.byText.set(raw, value);
  }
  return value;
}

/** This frame of a caption drawn with a word-by-word design, or null when the track uses a plain style. */
function captionDesignFrame(timeline: TimelineModel, clip: Clip, visual: ClipVisual, frame: number, ctx: ResolveContext): CaptionDesignFrame | null {
  const c = clip.content;
  if (c.kind !== "caption") return null;
  const settings = captionSettingsOf(timeline, clip.trackId);
  const design = getCaptionDesign(settings.style.design);
  if (!design) return null;
  const speakerColor = c.speaker ? settings.speakerColors?.[c.speaker] : undefined;
  const { index, list } = captionPlace(timeline, clip);
  const ax = visual.transform.anchorX;
  return layoutCaptionDesign({
    design,
    style: speakerColor ? { ...settings.style, color: speakerColor } : settings.style,
    text: c.text ?? "",
    words: c.words,
    emphasis: c.emphasis,
    localSec: (frame - clip.timelineStart) / timeline.frameRate,
    durationSec: (clipTimelineEnd(clip) - clip.timelineStart) / timeline.frameRate,
    comp: timeline.composition,
    measurer: ctx.measurer,
    index,
    list,
    align: ax < 0.25 ? "left" : ax > 0.75 ? "right" : "center",
  });
}

/** "Headline" captions swap sides every other caption, until a caption is placed by hand. */
function designVisual(timeline: TimelineModel, clip: Clip, visual: ClipVisual, placed: boolean): ClipVisual {
  const s = captionSettingsOf(timeline, clip.trackId).style;
  if (placed || s.design !== "headline" || s.textAlign !== "left" || captionPlace(timeline, clip).index % 2 === 0) return visual;
  return { ...visual, transform: { ...visual.transform, x: timeline.composition.width - visual.transform.x, anchorX: 1 } };
}

function blockLayout(b: RunBlock, style: TextStyle): TextLayout {
  const text = b.runs.map((r) => r.text).join(" ");
  return { lines: [{ text, width: b.width, paragraphEnd: true }], width: b.width, height: b.height, contentWidth: b.width, contentTop: 0, lineHeightPx: b.height, ascent: style.fontSize * 0.8, descent: style.fontSize * 0.2, overflowed: false };
}

/** The big word / number of a caption design as its own layer. It follows the caption when that is moved, scaled or faded. */
function captionBackdrop(timeline: TimelineModel, clip: Clip, caption: ResolvedLayer, frame: number, ctx: ResolveContext): ResolvedLayer | null {
  if (caption.content.type !== "text" || !caption.content.runs) return null;
  const b = captionDesignFrame(timeline, clip, caption.visual, frame, ctx)?.backdrop;
  if (!b || b.runs.every((r) => r.opacity <= 0)) return null;
  const { width: compW, height: compH } = timeline.composition;
  const s = captionSettingsOf(timeline, clip.trackId).style;
  const t = caption.visual.transform;
  const home = clip.visual || ctx.visualOverrides?.[clip.id] ? { dx: t.x - s.x * compW, dy: t.y - s.y * compH } : { dx: 0, dy: 0 };
  const visual: ClipVisual = { ...caption.visual, matte: undefined, transform: { ...t, x: b.cx + home.dx, y: b.cy + home.dy, anchorX: 0.5, anchorY: 0.5 } };
  const matrix = layerMatrix(b.width, b.height, b.width, b.height, visual);
  const crop: Rect = { x: -b.bleed, y: -b.bleed, width: b.width + b.bleed * 2, height: b.height + b.bleed * 2 };
  return {
    ...caption,
    clipId: `${clip.id}~backdrop`,
    derivedFrom: clip.id,
    content: { type: "text", layout: blockLayout(b, caption.content.style), style: caption.content.style, runs: b.runs },
    width: b.width,
    height: b.height,
    box: { width: b.width, height: b.height },
    matrix,
    crop,
    blendMode: b.blendMode,
    matte: undefined,
    masks: [],
    effects: [],
    bounds: transformedBounds(matrix, crop),
    visual,
  };
}

/**
 * Slots a design's big layer into the paint order: right above the picture it belongs to, with the person painted once
 * more on top when there's a cutout of them — or straight below a clip whose background is already removed. Without
 * either it goes just under its own caption, in front of the picture.
 */
function placeBackdrop(timeline: TimelineModel, layers: ResolvedLayer[], caption: ResolvedLayer, big: ResolvedLayer, ctx: ResolveContext, missing: Set<string>) {
  const at = layers.indexOf(caption);
  const cutouts = captionSettingsOf(timeline, caption.trackId).cutouts;
  const area = timeline.composition.width * timeline.composition.height;
  for (let i = at - 1; i >= 0; i--) {
    const l = layers[i];
    if (l.content.type !== "media" || l.derivedFrom || l.transition) continue;
    if (l.matte && !l.matte.invert) return void layers.splice(i, 0, big);
    const id = l.matte ? undefined : cutoutFor(cutouts, l.content.sourceId, l.content.sourceFrame);
    if (id) {
      if (!ctx.getSourceInfo(id)) {
        missing.add(id);
        break;
      }
      layers.splice(i + 1, 0, big, { ...l, clipId: `${l.clipId}~person`, derivedFrom: l.clipId, matte: { sourceId: id, sourceFrame: l.content.sourceFrame, invert: false, channel: "alpha", decontaminate: true } });
      return;
    }
    // Anything that fills most of the frame would hide a word placed under it.
    if (l.bounds.width * l.bounds.height > area * 0.5) break;
  }
  layers.splice(at, 0, big);
}

const layoutCache = new WeakMap<object, { measurer: TextMeasurer; generation: number; result: { layout: TextLayout; style: TextStyle } }>();

export function cachedTextLayout(content: { text?: string; textStyle?: unknown }, measurer: TextMeasurer): { layout: TextLayout; style: TextStyle } {
  const generation = measurer.generation ?? 0;
  const hit = layoutCache.get(content);
  if (hit && hit.measurer === measurer && hit.generation === generation) return hit.result;
  // Normalized defensively here too: a style from any source (old project, hand-edited file, a bug) renders with valid values instead of throwing mid-frame.
  const style = normalizeTextStyle(content.textStyle);
  const result = { layout: layoutText(content.text ?? "", style, measurer), style };
  layoutCache.set(content, { measurer, generation, result });
  return result;
}

function resolveClip(timeline: TimelineModel, rawClip: Clip, frame: number, ctx: ResolveContext, missing: Set<string>): ResolvedLayer | null {
  // KEYFRAME EVALUATION (KEYFRAME_ENGINE_ARCHITECTURE.md §1): the one place animation enters rendering, for every layer
  // kind. A static clip comes back as the same object (unchanged path). A live drag override already carries the
  // evaluated values being edited, so it takes precedence over the keyframes.
  // Animated captions evaluate against their concrete placement (their track's, until individually placed).
  const clip = ctx.visualOverrides?.[rawClip.id] ? rawClip : applyAnimation(rawClip.animation ? withConcreteVisual(timeline, rawClip) : rawClip, frame - rawClip.timelineStart, timeline.composition);
  let visual = effectiveVisual(timeline, clip, ctx.visualOverrides);
  const { width: compW, height: compH } = timeline.composition;
  const c = clip.content;

  let content: LayerContent;
  let width: number;
  let height: number;
  let fit: FitMode = visual.fit;
  let sourceFrame = 0;
  let bleed = 0;

  if (isTrimmableContent(c)) {
    const info = ctx.getSourceInfo(c.source.sourceId);
    if (!info) {
      missing.add(c.source.sourceId);
      return null;
    }
    sourceFrame = sourceFrameAt(c, frame - clip.timelineStart);
    content = { type: "media", sourceId: c.source.sourceId, sourceFrame, still: false };
    ({ width, height } = info);
  } else if (c.kind === "caption") {
    // CAPTION -> TEXT LAYER (CAPTIONS_ARCHITECTURE.md §4): the Text Engine lays it out and draws it; only the style
    // comes from the caption track (plus a speaker color), so captions can never render differently from text.
    if (!c.text) return null;
    const settings = captionSettingsOf(timeline, clip.trackId);
    // CAPTION ANIMATION (caption-animation.ts): the track style's entrance / word-by-word motion, evaluated here so
    // preview and export animate identically.
    const fps = timeline.frameRate;
    visual = designVisual(timeline, clip, visual, !!clip.visual || !!ctx.visualOverrides?.[clip.id]);
    const design = captionDesignFrame(timeline, clip, visual, frame, ctx);
    const motion = design ? null : captionMotionAt(settings.style.animation, c.text, c.words, (frame - clip.timelineStart) / fps, (clipTimelineEnd(clip) - clip.timelineStart) / fps, settings.style.fontSize);
    if (motion) {
      if (motion.opacity <= 0) return null;
      const t = visual.transform;
      visual = { ...visual, opacity: visual.opacity * motion.opacity, transform: { ...t, scaleX: t.scaleX * motion.scale, scaleY: t.scaleY * motion.scale, y: t.y + motion.dy } };
    }
    if (design) {
      const style = captionTextStyle(settings.style, timeline.composition);
      content = { type: "text", layout: blockLayout(design, style), style, runs: design.runs };
      ({ width, height, bleed } = design);
    } else {
      const { layout, style } = cachedTextLayout(captionTextContent(c, settings, timeline.composition, motion?.text), ctx.measurer);
      content = { type: "text", layout, style };
      ({ width, height } = layout);
    }
    fit = "none";
  } else if (c.kind === "text") {
    if (!c.text) return null;
    const { layout, style } = cachedTextLayout(c, ctx.measurer);
    content = { type: "text", layout, style };
    ({ width, height } = layout);
    fit = "none";
  } else if (c.kind === "graphic" && c.shape) {
    // Normalized defensively (old projects, hand-edited files): a bad shape renders with valid values instead of throwing mid-frame.
    const shape = cachedShape(c.shape);
    content = { type: "shape", shape };
    width = shape.width;
    height = shape.height;
    fit = "none";
  } else if (c.kind === "graphic" && c.svg) {
    const svg = normalizeSvgSpec(c.svg);
    if (!svg) return null;
    content = { type: "svg", svg };
    width = svg.width;
    height = svg.height;
    fit = "none";
  } else if (c.source) {
    const info = ctx.getSourceInfo(c.source.sourceId);
    if (!info) {
      missing.add(c.source.sourceId);
      return null;
    }
    content = { type: "media", sourceId: c.source.sourceId, sourceFrame: 0, still: true };
    ({ width, height } = info);
  } else {
    return null;
  }
  if (!(width > 0 && height > 0)) return null;

  let matte: ResolvedLayer["matte"];
  if (visual.matte) {
    if (!ctx.getSourceInfo(visual.matte.sourceId)) {
      // Drawing the layer unmatted would flash the removed background into the frame — omit it until the matte is known instead.
      missing.add(visual.matte.sourceId);
      return null;
    }
    matte = { sourceId: visual.matte.sourceId, sourceFrame, invert: visual.matte.invert, channel: visual.matte.channel ?? "alpha", decontaminate: !!visual.matte.decontaminate };
  }

  const box = fitBox(width, height, compW, compH, fit);
  const matrix = layerMatrix(width, height, box.width, box.height, visual);
  let crop = cropRect(width, height, visual);
  // Designs paint shadows, tags and blur past their text box.
  if (bleed > 0 && crop.width === width && crop.height === height) crop = { x: -bleed, y: -bleed, width: width + bleed * 2, height: height + bleed * 2 };
  return {
    clipId: clip.id,
    trackId: clip.trackId,
    kind: c.kind,
    content,
    width,
    height,
    box,
    matrix,
    crop,
    opacity: visual.opacity,
    blendMode: visual.blendMode,
    matte,
    bounds: transformedBounds(matrix, crop),
    visual,
    effects: (clip.effects ?? []).filter((e) => e.enabled).map((e) => ({ id: e.id, type: e.type, params: e.params })),
    masks: (clip.masks ?? []).filter((m) => m.enabled),
  };
}
