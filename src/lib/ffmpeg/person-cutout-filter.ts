import type { CutoutFrame } from "../captions/person-cutout";

export interface CutoutOverlayPlan {
  /** Mask pictures to stage into ffmpeg's file system: one numbered sequence, so a single input however long the clip. */
  inputs: { name: string; data: Blob }[];
  inputArgs: string[];
  /** Appends the filters that cut the subject out of `sourceLabel` (the untouched video) to `filters`; returns the label of the cut-out. */
  cutOut: (filters: string[], maskInputIndex: number, sourceLabel: string, newLabel: (prefix: "v") => string) => string;
}

/** For each output mask, which cutout frame is on screen: the last one that started by then. */
export function maskSequence(times: number[], windowEnd: number): { fps: number; indexes: number[] } {
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  // Frames the model failed on are missing, so the smallest gap is the real sampling step.
  const step = gaps.length > 0 ? Math.max(1 / 60, Math.min(...gaps)) : Math.max(1 / 60, windowEnd);
  const count = Math.max(1, Math.ceil(windowEnd / step - 1e-6));
  const indexes: number[] = [];
  let k = 0;
  for (let i = 0; i < count; i++) {
    while (k + 1 < times.length && times[k + 1] <= i * step + step / 100) k++;
    indexes.push(k);
  }
  return { fps: 1 / step, indexes };
}

/** Per-pixel middle value of three frames' masks: a hole or speck the model gets wrong on one frame disappears, edges stay sharp. */
export function medianMask(a: Uint8ClampedArray, b: Uint8ClampedArray, c: Uint8ClampedArray): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(b.length);
  for (let i = 0; i < b.length; i++) out[i] = Math.max(Math.min(a[i], b[i]), Math.min(Math.max(a[i], b[i]), c[i]));
  return out;
}

/** Below this many masks a second, neighbouring frames differ too much for the median to be about the same moment. */
const MEDIAN_MIN_FPS = 12;

async function readAlpha(blob: Blob): Promise<{ data: Uint8ClampedArray; w: number; h: number }> {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const data = new Uint8ClampedArray(rgba.length / 4);
  for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4 + 3];
  return { data, w: canvas.width, h: canvas.height };
}

function maskToPng(mask: Uint8ClampedArray, w: number, h: number): Promise<Blob> {
  const image = new ImageData(w, h);
  for (let i = 0; i < mask.length; i++) {
    image.data[i * 4] = image.data[i * 4 + 1] = image.data[i * 4 + 2] = mask[i];
    image.data[i * 4 + 3] = 255;
  }
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.putImageData(image, 0, 0);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't prepare the cutout."))), "image/png"));
}

/**
 * Cuts the subject out of the video itself, using only the *shape* of the sampled cutout frames: they are small (at most
 * 640 px wide), so pasting them in would blur the subject, while a mask scaled up over the original keeps full detail.
 *
 * `timeOffset` is the trim start when the video was opened with `-ss` before `-i` (its clock then starts at the trim point),
 * 0 without a trim. `windowEnd` is the length of the clip on that same clock.
 */
export async function planCutoutOverlay({
  frames,
  timeOffset,
  windowEnd,
  targetWidth,
  targetHeight,
}: {
  frames: CutoutFrame[];
  timeOffset: number;
  windowEnd: number;
  targetWidth: number;
  targetHeight: number;
}): Promise<CutoutOverlayPlan | null> {
  const relevant = frames.filter((f) => f.time - timeOffset < windowEnd).sort((a, b) => a.time - b.time);
  if (relevant.length === 0) return null;
  const { fps, indexes } = maskSequence(
    relevant.map((f) => f.time - timeOffset),
    windowEnd,
  );

  const masks: Blob[] = [];
  let previous = await readAlpha(relevant[0].blob);
  let current = previous;
  for (let i = 0; i < relevant.length; i++) {
    const next = i + 1 < relevant.length ? await readAlpha(relevant[i + 1].blob) : current;
    masks.push(await maskToPng(fps >= MEDIAN_MIN_FPS ? medianMask(previous.data, current.data, next.data) : current.data, current.w, current.h));
    previous = current;
    current = next;
  }

  return {
    inputs: indexes.map((k, i) => ({ name: `mask_${String(i).padStart(5, "0")}.png`, data: masks[k] })),
    inputArgs: ["-framerate", fps.toFixed(4), "-i", "mask_%05d.png"],
    cutOut: (filters, maskInputIndex, sourceLabel, newLabel) => {
      const mask = newLabel("v");
      filters.push(`[${maskInputIndex}:v]scale=${targetWidth}:${targetHeight}:flags=bicubic,format=gray[${mask}]`);
      const out = newLabel("v");
      filters.push(`[${sourceLabel}][${mask}]alphamerge[${out}]`);
      return out;
    },
  };
}
