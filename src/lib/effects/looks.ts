import type { TimelineModel } from "../timeline/model";
import { addEffect, removeEffect, updateEffectParams } from "../timeline/operations";
import { getEffectDefinition } from "./registry";

/**
 * LOOKS — one-click grades built only from the registry's own effects, so a look previews, exports, animates and can
 * be fine-tuned like effects added by hand. Amounts are gentle on purpose: a look is a starting point.
 */
export interface Look {
  id: string;
  label: string;
  effects: { type: string; params: Record<string, number> }[];
  /** CSS approximation for the thumbnail only — the canvas renders the real thing. */
  css: string;
}

const fx = (type: string, amount: number) => ({ type, params: { amount } });

export const LOOKS: readonly Look[] = [
  { id: "clean", label: "Clean", css: "contrast(1.06) saturate(1.06) brightness(1.03)", effects: [{ type: "exposure", params: { stops: 0.12 } }, fx("contrast", 0.06), fx("saturation", 0.06)] },
  { id: "vivid", label: "Vivid", css: "saturate(1.4) contrast(1.1)", effects: [fx("saturation", 0.35), fx("contrast", 0.1)] },
  { id: "cinema", label: "Cinema", css: "contrast(1.18) saturate(.85) sepia(.12)", effects: [fx("contrast", 0.18), fx("saturation", -0.14), fx("temperature", 0.08), fx("vignette", 0.35)] },
  { id: "golden", label: "Golden hour", css: "sepia(.3) saturate(1.3) brightness(1.05)", effects: [fx("temperature", 0.32), fx("saturation", 0.12), { type: "exposure", params: { stops: 0.15 } }] },
  { id: "cool", label: "Cool blue", css: "hue-rotate(10deg) saturate(.9) brightness(1.02)", effects: [fx("temperature", -0.28), fx("contrast", 0.08), fx("saturation", -0.06)] },
  { id: "matte", label: "Matte film", css: "contrast(.86) brightness(1.08) saturate(.85)", effects: [fx("contrast", -0.14), fx("brightness", 0.05), fx("saturation", -0.15), fx("grain", 0.18)] },
  { id: "noir", label: "Noir", css: "grayscale(1) contrast(1.3)", effects: [fx("saturation", -1), fx("contrast", 0.28), fx("vignette", 0.4)] },
  { id: "dream", label: "Dream", css: "brightness(1.1) saturate(1.1) blur(.4px)", effects: [{ type: "exposure", params: { stops: 0.18 } }, { type: "glow", params: {} }, fx("saturation", 0.06)] },
];

/** The effect types a look owns: applying one replaces these on the clip and leaves the rest (blur, sharpen, opacity) alone. */
const GRADE_TYPES = new Set(["brightness", "contrast", "saturation", "exposure", "temperature", "tint", "vignette", "grain", "glow"]);

/** Replaces the clip's grade with a look, or clears it (`null`). One edit when run through engine.transact. */
export function applyLook(timeline: TimelineModel, clipId: string, lookId: string | null): TimelineModel {
  let tl = timeline;
  for (const e of tl.clips[clipId]?.effects ?? []) if (GRADE_TYPES.has(e.type)) tl = removeEffect(tl, clipId, e.id);
  for (const e of LOOKS.find((l) => l.id === lookId)?.effects ?? []) {
    if (getEffectDefinition(e.type as never)) tl = addEffect(tl, clipId, e.type, e.params).timeline;
  }
  return tl;
}

/** The look a clip currently matches exactly, if any (highlights the tile). */
export function activeLook(timeline: TimelineModel, clipId: string): string | null {
  const own = (timeline.clips[clipId]?.effects ?? []).filter((e) => GRADE_TYPES.has(e.type));
  if (own.length === 0) return null;
  const hit = LOOKS.find((l) => l.effects.length === own.length && l.effects.every((e, i) => own[i].type === e.type && Object.entries(e.params).every(([k, v]) => Math.abs((own[i].params[k] ?? NaN) - v) < 1e-6)));
  return hit?.id ?? null;
}

/** One grade slider: changes the clip's effect of that type, or adds it (at the neutral value for its other settings). */
export function setGrade(timeline: TimelineModel, clipId: string, type: string, key: string, value: number, frame?: number): TimelineModel {
  const own = timeline.clips[clipId]?.effects?.find((e) => e.type === type);
  return own ? updateEffectParams(timeline, clipId, own.id, { [key]: value }, frame) : addEffect(timeline, clipId, type, { [key]: value }).timeline;
}
