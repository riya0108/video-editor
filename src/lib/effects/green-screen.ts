import type { TimelineModel } from "../timeline/model";
import { addEffect, removeEffect, updateEffectParams } from "../timeline/operations";

/**
 * GREEN SCREEN KEY. Works on colour direction, not distance to one exact green, so shadows, creases and uneven light on
 * the screen still go. In the CbCr plane a pixel is split into how far it points TOWARDS the screen's colour (along) and
 * how far it points away sideways (across): `along - |across|` is large on the screen, and zero or less on skin, hair
 * and clothes. The same measure removes the coloured light the screen throws on the subject's edges ("spill").
 */

export const GREEN_HUE = 120;
export const BLUE_HUE = 240;

const cb = (r: number, g: number, b: number) => -0.168736 * r - 0.331264 * g + 0.5 * b;
const cr = (r: number, g: number, b: number) => 0.5 * r - 0.418688 * g - 0.081312 * b;

function hueRgb(hue: number): [number, number, number] {
  const f = (n: number) => {
    const k = (n + (((hue % 360) + 360) % 360) / 60) % 6;
    return 1 - Math.max(0, Math.min(k, 4 - k, 1));
  };
  return [f(5), f(3), f(1)];
}

/** Keys an unpremultiplied 0..1 RGBA buffer in place. */
export function keyGreenScreen(buf: Float32Array, p: Readonly<Record<string, number>>): Float32Array {
  const [kr, kg, kb] = hueRgb(p.hue);
  const len = Math.hypot(cb(kr, kg, kb), cr(kr, kg, kb)) || 1;
  const ux = cb(kr, kg, kb) / len;
  const uy = cr(kr, kg, kb) / len;
  const low = 0.3 * (1 - p.strength);
  const soft = 0.01 + 0.3 * p.softness;
  // The screen's own channel (green or blue) and the other two.
  const k = kb > kg ? 2 : 1;
  const o = 3 - k;
  /** Hair and soft edges mix with the screen into yellow-green, outside the key: hold them at the strongest other channel. */
  const limit = (i: number) => {
    const over = buf[i + k] - Math.max(buf[i], buf[i + o]);
    if (over > 0) buf[i + k] -= over * p.spill;
  };
  for (let i = 0; i < buf.length; i += 4) {
    if (buf[i + 3] <= 0) continue;
    const r = buf[i];
    const g = buf[i + 1];
    const b = buf[i + 2];
    const x = cb(r, g, b);
    const y = cr(r, g, b);
    const along = x * ux + y * uy;
    if (along <= 0) {
      limit(i);
      continue;
    }
    const d = along - Math.abs(y * ux - x * uy);
    if (d <= 0) {
      limit(i);
      continue;
    }
    // Relative to the pixel's brightness, so a shadow on the screen counts as much as a lit part of it.
    const depth = d / Math.max(r, g, b, 0.15);
    if (depth > low) buf[i + 3] *= Math.max(0, 1 - (depth - low) / soft);
    // Take the screen's colour out, keeping the pixel's brightness.
    const x2 = x - d * p.spill * ux;
    const y2 = y - d * p.spill * uy;
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    buf[i] = Math.min(1, Math.max(0, luma + 1.402 * y2));
    buf[i + 1] = Math.min(1, Math.max(0, luma - 0.344136 * x2 - 0.714136 * y2));
    buf[i + 2] = Math.min(1, Math.max(0, luma + 1.772 * x2));
    limit(i);
  }
  return buf;
}

/**
 * The colour of the screen behind the subject, from the picture's top and side edges (RGBA bytes); null when they
 * aren't mostly one green or blue.
 */
export function detectScreenHue(data: Uint8ClampedArray, width: number, height: number): number | null {
  const bins = new Float64Array(36);
  let seen = 0;
  const edge = Math.max(1, Math.round(Math.min(width, height) * 0.06));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (y >= edge && x >= edge && x < width - edge) continue;
      if (y > height * 0.7) continue; // shoulders, desk, floor
      const o = (y * width + x) * 4;
      seen++;
      const [r, g, b] = [data[o], data[o + 1], data[o + 2]];
      const max = Math.max(r, g, b);
      const c = max - Math.min(r, g, b);
      if (max < 40 || c / max < 0.25) continue;
      const h = max === r ? ((g - b) / c + 6) % 6 : max === g ? (b - r) / c + 2 : (r - g) / c + 4;
      bins[Math.floor(h * 6) % 36]++;
    }
  }
  let best = -1;
  let share = 0;
  // Greens (80..170) and blues (190..260): a warm wall is never a screen.
  for (let i = 0; i < 36; i++) {
    const hue = i * 10 + 5;
    if (!((hue > 80 && hue < 170) || (hue > 190 && hue < 260))) continue;
    const n = bins[i - 1] + bins[i] + bins[i + 1];
    if (n > share) [best, share] = [i, n];
  }
  if (best < 0 || share / seen < 0.4) return null;
  const [a, m, z] = [bins[best - 1], bins[best], bins[best + 1]];
  return Math.round(best * 10 + 5 + (10 * (z - a)) / (a + m + z));
}

export const greenScreenOf = (tl: TimelineModel, clipId: string) => tl.clips[clipId]?.effects?.find((e) => e.type === "greenscreen");

/** Adds the key (or changes it). It always runs first, so colour changes made afterwards can't upset it. */
export function setGreenScreen(tl: TimelineModel, clipId: string, params: Record<string, number>): TimelineModel {
  const own = greenScreenOf(tl, clipId);
  return own ? updateEffectParams(tl, clipId, own.id, params) : addEffect(tl, clipId, "greenscreen", params, 0).timeline;
}

export function clearGreenScreen(tl: TimelineModel, clipId: string): TimelineModel {
  const own = greenScreenOf(tl, clipId);
  return own ? removeEffect(tl, clipId, own.id) : tl;
}
