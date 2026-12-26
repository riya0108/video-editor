import * as ort from "onnxruntime-web";
import { createInferenceSession, detectRuntimeDevice } from "../ml/onnx-runtime";
import { downloadModelFileFromUrl } from "../ml/model-cache";

// Real-ESRGAN's "general x4v3" weights (SRVGGNetCompact, the variant upstream recommends for video: roughly an order of
// magnitude less compute per pixel than x4plus). Self-hosted, and changed from the upstream export: the graph stops just
// before its final 4x pixel shuffle and hands back 48 channels, which `shuffleToImageData` turns into the picture. The
// output is identical (compared numerically), and it avoids an onnxruntime-web WebGPU bug that gives that last step the
// wrong output shape, so the model runs on the graphics chip in about half the CPU time.
const MODEL_URL = "/models/realesr-general-x4v3-features.onnx";
const CPU = { provider: "wasm", useFp16: false } as const;

/** Fixed scale factor of the bundled Real-ESRGAN weights — every inference call quadruples width and height. */
export const SR_SCALE = 4;

// Matches the tile/overlap size the model's own reference implementation
// uses (see SceneWorks/real-esrgan-onnx's README): big enough that overlap
// stitching overhead stays small, small enough to bound peak memory/compute
// for a single inference call on CPU wasm.
const TILE = 256;
const OVERLAP = 16;

export interface UpscaleProgress {
  phase: "downloading" | "upscaling";
  fraction: number;
}

let cachedSession: Promise<ort.InferenceSession> | null = null;
let useGpu = true;

function loadSession(onProgress?: (p: UpscaleProgress) => void): Promise<ort.InferenceSession> {
  if (cachedSession) return cachedSession;
  const promise = (async () => {
    const bytes = await downloadModelFileFromUrl(MODEL_URL, (f) => onProgress?.({ phase: "downloading", fraction: f }));
    const device = useGpu ? await detectRuntimeDevice() : CPU;
    if (device.provider !== "webgpu") {
      useGpu = false;
      return createInferenceSession(bytes, CPU);
    }
    return createInferenceSession(bytes, { provider: "webgpu", useFp16: false }).catch((err) => {
      console.warn("The upscaling model didn't start on the graphics chip; using the processor:", err);
      useGpu = false;
      return createInferenceSession(bytes, CPU);
    });
  })();
  promise.catch(() => {
    if (cachedSession === promise) cachedSession = null;
  });
  cachedSession = promise;
  return promise;
}

/** Pre-warms and caches the SR model so a later upscale call doesn't pay the download cost mid-progress-bar. */
export function preloadSuperResolutionModel(onProgress?: (p: UpscaleProgress) => void): Promise<void> {
  return loadSession(onProgress).then(() => undefined);
}

function imageDataToTensor(data: Uint8ClampedArray, w: number, h: number): ort.Tensor {
  const plane = w * h;
  const floatData = new Float32Array(3 * plane);
  for (let p = 0; p < plane; p++) {
    const o = p * 4;
    floatData[p] = data[o] / 255;
    floatData[plane + p] = data[o + 1] / 255;
    floatData[2 * plane + p] = data[o + 2] / 255;
  }
  return new ort.Tensor("float32", floatData, [1, 3, h, w]);
}

/** The model's last step: 48 feature channels (16 per colour) become one picture four times as wide and high. */
export function shuffleToImageData(src: Float32Array, w: number, h: number): Uint8ClampedArray<ArrayBuffer> {
  const plane = w * h;
  const outW = w * SR_SCALE;
  const out = new Uint8ClampedArray(plane * SR_SCALE * SR_SCALE * 4).fill(255);
  for (let c = 0; c < 48; c++) {
    const colour = c >> 4;
    const dx = c & 3;
    const dy = (c >> 2) & 3;
    let p = c * plane;
    for (let y = 0; y < h; y++) {
      let o = ((y * SR_SCALE + dy) * outW + dx) * 4 + colour;
      for (let x = 0; x < w; x++, p++, o += SR_SCALE * 4) out[o] = src[p] * 255;
    }
  }
  return out;
}

/** Runs the model once. A graphics chip that gives up part-way (driver reset, out of memory) is replaced by the processor. */
async function runModel(input: ort.Tensor): Promise<Float32Array> {
  const session = await loadSession();
  try {
    return (await session.run({ [session.inputNames[0]]: input }))[session.outputNames[0]].data as Float32Array;
  } catch (err) {
    if (!useGpu) throw err;
    console.warn("Upscaling failed on the graphics chip; continuing on the processor:", err);
    useGpu = false;
    cachedSession = null;
    return runModel(input);
  }
}

/**
 * Builds a `w+2*pad` x `h+2*pad` canvas holding `source` in the center with
 * its edge pixels replicated into the border — so tiles cut near an image
 * edge still get real (if repeated) context on all sides instead of a hard
 * transparent/black edge, which would otherwise show up as a seam or a dark
 * fringe once the model's receptive field crosses it.
 */
function buildPaddedCanvas(source: CanvasImageSource, w: number, h: number, pad: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = w + 2 * pad;
  canvas.height = h + 2 * pad;
  const ctx = canvas.getContext("2d")!;

  ctx.drawImage(source, 0, 0, w, h, pad, pad, w, h);
  if (pad > 0) {
    ctx.drawImage(source, 0, 0, w, 1, pad, 0, w, pad); // top
    ctx.drawImage(source, 0, h - 1, w, 1, pad, h + pad, w, pad); // bottom
    ctx.drawImage(source, 0, 0, 1, h, 0, pad, pad, h); // left
    ctx.drawImage(source, w - 1, 0, 1, h, w + pad, pad, pad, h); // right
    ctx.drawImage(source, 0, 0, 1, 1, 0, 0, pad, pad); // top-left
    ctx.drawImage(source, w - 1, 0, 1, 1, w + pad, 0, pad, pad); // top-right
    ctx.drawImage(source, 0, h - 1, 1, 1, 0, h + pad, pad, pad); // bottom-left
    ctx.drawImage(source, w - 1, h - 1, 1, 1, w + pad, h + pad, pad, pad); // bottom-right
  }
  return canvas;
}

/**
 * Runs real (neural-network) 4x super-resolution on a single image, tiled so
 * peak memory/compute per inference call stays bounded regardless of source
 * size. Unlike lanczos+unsharp resizing, the model was trained to hallucinate
 * plausible high-frequency detail, so it can produce genuinely sharper output
 * rather than just a smoothly-interpolated, contrast-boosted enlargement.
 *
 * Tried batching multiple same-size tiles into one inference call here (to
 * amortize the WASM proxy worker's per-call marshaling cost) — measured
 * directly in-browser (16 tiles, batches of 4 vs. one at a time, same image)
 * and it was *not* faster (23s batched vs. 19s unbatched): this model is
 * compute-bound, not per-call-overhead-bound, so grouping tiles doesn't
 * reduce work, and larger tensors cost about as much extra to marshal as
 * batching saves. Reverted rather than keep the added complexity for no
 * measured benefit — don't re-attempt without new evidence it actually helps.
 */
export async function upscaleImageSource(
  source: CanvasImageSource,
  width: number,
  height: number,
  onProgress?: (p: UpscaleProgress) => void,
): Promise<HTMLCanvasElement> {
  await loadSession(onProgress);
  const padded = buildPaddedCanvas(source, width, height, OVERLAP);

  const result = document.createElement("canvas");
  result.width = width * SR_SCALE;
  result.height = height * SR_SCALE;
  const resultCtx = result.getContext("2d")!;

  const tilesX = Math.ceil(width / TILE);
  const tilesY = Math.ceil(height / TILE);
  const totalTiles = tilesX * tilesY;
  let done = 0;

  for (let ty = 0; ty < tilesY; ty++) {
    for (let tx = 0; tx < tilesX; tx++) {
      const x0 = tx * TILE;
      const y0 = ty * TILE;
      const tw = Math.min(TILE, width - x0);
      const th = Math.min(TILE, height - y0);
      const paddedW = tw + 2 * OVERLAP;
      const paddedH = th + 2 * OVERLAP;

      const tileCanvas = document.createElement("canvas");
      tileCanvas.width = paddedW;
      tileCanvas.height = paddedH;
      const tileCtx = tileCanvas.getContext("2d", { willReadFrequently: true })!;
      tileCtx.drawImage(padded, x0, y0, paddedW, paddedH, 0, 0, paddedW, paddedH);

      const { data } = tileCtx.getImageData(0, 0, paddedW, paddedH);
      const inputTensor = imageDataToTensor(data, paddedW, paddedH);
      const outImageData = new ImageData(shuffleToImageData(await runModel(inputTensor), paddedW, paddedH), paddedW * SR_SCALE, paddedH * SR_SCALE);

      const outCanvas = document.createElement("canvas");
      outCanvas.width = outImageData.width;
      outCanvas.height = outImageData.height;
      outCanvas.getContext("2d")!.putImageData(outImageData, 0, 0);

      resultCtx.drawImage(
        outCanvas,
        OVERLAP * SR_SCALE,
        OVERLAP * SR_SCALE,
        tw * SR_SCALE,
        th * SR_SCALE,
        x0 * SR_SCALE,
        y0 * SR_SCALE,
        tw * SR_SCALE,
        th * SR_SCALE,
      );

      done++;
      onProgress?.({ phase: "upscaling", fraction: done / totalTiles });
    }
  }

  return result;
}
