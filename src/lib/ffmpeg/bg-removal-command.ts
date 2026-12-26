import { guessVideoExtension, guessImageExtension } from "./format";
import { toFfmpegTimestamp } from "../time";
import { parseHexColor } from "../color";
import { planCutoutOverlay } from "./person-cutout-filter";
import type { CutoutFrame } from "../captions/person-cutout";
import type { BgReplaceMode, BgGradientDirection, ChromaSettings } from "../media/bg-removal-canvas";
import { AAC_ARGS, H264_ARGS } from "./encode-args";

/** Mirrors BgReplaceSettings but with export-time File references instead of live DOM elements. */
export interface BgReplaceExportSettings {
  mode: BgReplaceMode;
  color: string;
  gradientFrom: string;
  gradientTo: string;
  gradientDirection: BgGradientDirection;
  imageFile: File | null;
  videoFile: File | null;
}

export interface BgRemovalCommandInput {
  file: File;
  width: number;
  height: number;
  trimStart: number;
  trimEnd: number;
  replace: BgReplaceExportSettings;
}

export interface BgRemovalCommandResult {
  inputs: { name: string; data: File | Blob | string }[];
  args: string[];
  outputName: string;
  outputMimeType: string;
}

function isTransparentMode(mode: BgReplaceMode): boolean {
  return mode === "transparent";
}

/**
 * ffmpeg's `despill` filter only understands "green" or "blue" as a spill
 * color — map the user's arbitrary chroma hex onto whichever of those two
 * it's closer to (by hue), or null to skip despill entirely for screens far
 * from either (white/black/custom backdrops, where there's no color spill to
 * suppress). Removes the green/blue fringing that bleeds onto hair and
 * semi-transparent edges even after a clean colorkey pull.
 */
export function despillTypeFor(colorHex: string): "green" | "blue" | null {
  const c = parseHexColor(colorHex);
  const max = Math.max(c.r, c.g, c.b);
  if (max < 40) return null; // too dark to have a meaningful dominant hue
  if (c.g >= c.r && c.g >= c.b && c.g - Math.max(c.r, c.b) > 20) return "green";
  if (c.b >= c.r && c.b >= c.g && c.b - Math.max(c.r, c.g) > 20) return "blue";
  return null;
}

function buildCommandShell(input: BgRemovalCommandInput) {
  const inputs: { name: string; data: File | Blob | string }[] = [];
  const inputArgs: string[] = [];
  let inputCount = 0;
  let labelCount = 0;

  const newLabel = (prefix: "v") => {
    labelCount += 1;
    return `${prefix}${labelCount}`;
  };
  const addFileInput = (name: string, data: File | Blob, preArgs: string[] = []): number => {
    // Decoder thread count, not just the encoder's: this build's core-mt wasm
    // can only reliably spin up its *initial* pthread pool — any later
    // on-demand worker request (e.g. from an auto-multithreaded h264 decode)
    // hangs forever in this sandbox with no error. Pinning decode to 1 thread
    // per input keeps total pthread demand inside the initial pool (mirrors
    // the same fix in build-editor-command.ts).
    inputArgs.push("-threads", "1", ...preArgs, "-i", name);
    inputs.push({ name, data });
    const idx = inputCount;
    inputCount += 1;
    return idx;
  };
  const addLavfiInput = (source: string, preArgs: string[] = []): number => {
    inputArgs.push(...preArgs, "-f", "lavfi", "-i", source);
    const idx = inputCount;
    inputCount += 1;
    return idx;
  };

  const filters: string[] = [];
  const { width: W, height: H } = input;
  const trimmedDuration = Math.max(0, input.trimEnd - input.trimStart);
  const mainExt = guessVideoExtension(input.file);
  const mainIndex = addFileInput(`input.${mainExt}`, input.file, [
    "-ss",
    toFfmpegTimestamp(input.trimStart),
    "-t",
    toFfmpegTimestamp(trimmedDuration),
  ]);

  /**
   * The chosen replacement as a full-size layer. It is always painted over `baseLabel`, a copy of the source video, so the
   * result keeps the source's own frame rate and length (a generated colour or a looped picture runs at 25 fps and would
   * impose that on everything). Not for "transparent", which has no background.
   */
  const buildBackgroundLayer = (baseLabel: string): string => {
    const out = newLabel("v");
    const over = (label: string) => {
      filters.push(`[${baseLabel}][${label}]overlay=0:0[${out}]`);
      return out;
    };
    if (input.replace.mode === "color") {
      filters.push(`[${baseLabel}]drawbox=x=0:y=0:w=iw:h=ih:color=${input.replace.color.replace("#", "0x")}:t=fill[${out}]`);
      return out;
    }
    if (input.replace.mode === "gradient") {
      const from = parseHexColor(input.replace.gradientFrom);
      const to = parseHexColor(input.replace.gradientTo);
      const t =
        input.replace.gradientDirection === "horizontal"
          ? "(X/W)"
          : input.replace.gradientDirection === "diagonal"
            ? "((X+Y)/(W+H))"
            : "(Y/H)";
      const expr = (c1: number, c2: number) => `${c1}+(${c2}-${c1})*${t}`;
      // One frame is enough: overlay repeats the last frame it got.
      const idx = addLavfiInput(`color=c=black:s=${W}x${H}:r=25:d=0.04`);
      const gradient = newLabel("v");
      filters.push(`[${idx}:v]geq=r='${expr(from.r, to.r)}':g='${expr(from.g, to.g)}':b='${expr(from.b, to.b)}'[${gradient}]`);
      return over(gradient);
    }
    const cover = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1`;
    if (input.replace.mode === "image" && input.replace.imageFile) {
      const idx = addFileInput(`bg.${guessImageExtension(input.replace.imageFile)}`, input.replace.imageFile);
      const picture = newLabel("v");
      filters.push(`[${idx}:v]${cover}[${picture}]`);
      return over(picture);
    }
    if (input.replace.mode === "video" && input.replace.videoFile) {
      // Looped without end, so it needs an explicit length or the export never finishes.
      const idx = addFileInput(`bg.${guessVideoExtension(input.replace.videoFile)}`, input.replace.videoFile, ["-stream_loop", "-1", "-t", trimmedDuration.toFixed(3)]);
      const clip = newLabel("v");
      filters.push(`[${idx}:v]${cover}[${clip}]`);
      return over(clip);
    }
    filters.push(`[${baseLabel}]avgblur=sizeX=40:sizeY=40[${out}]`);
    return out;
  };

  /** Copies of the source video: a stream can only be used once. */
  const splitSource = (): [string, string] => {
    const a = newLabel("v");
    const b = newLabel("v");
    filters.push(`[${mainIndex}:v]split=2[${a}][${b}]`);
    return [a, b];
  };

  return { inputs, inputArgs, filters, newLabel, buildBackgroundLayer, splitSource, mainIndex, W, H, trimmedDuration, nextInputIndex: () => inputCount };
}

function finalizeArgs(
  inputArgs: string[],
  filters: string[],
  mainIndex: number,
  finalV: string,
  alpha: boolean,
  duration: number,
): { args: string[]; outputName: string; outputMimeType: string } {
  const args = [...inputArgs];
  if (filters.length > 0) args.push("-filter_complex", filters.join(";"));
  args.push("-map", `[${finalV}]`);
  args.push("-map", `${mainIndex}:a?`, "-t", duration.toFixed(3));
  // Mirrors the full Video Editor's export: this build's multithreaded
  // filter execution has a severe contention bug with colorkey (and related
  // per-pixel filters) that otherwise never completes.
  args.push("-filter_threads", "1", "-filter_complex_threads", "1");
  if (alpha) {
    // ProRes 4444 in a .mov container — this build's only alpha encoder that
    // both carries real alpha end to end *and* actually plays back
    // natively. Tried in order: libvpx-vp9 hangs/crashes on any input in
    // this wasm build; libvpx (VP8) encodes and plays back fine but never
    // actually writes the alpha bitstream (decodes back fully opaque
    // despite the container correctly claiming alpha_mode=1); qtrle
    // (QuickTime Animation) does carry real alpha correctly, but two fatal
    // problems surfaced on a real (non-synthetic) clip: its RLE compression
    // produced a 515MB file for a 10-second 1080p screen recording, and —
    // worse — modern macOS's own AVFoundation stack couldn't decode it at
    // all (QuickLook hung indefinitely; confirmed directly). ProRes is
    // Apple's own professional codec, natively supported by
    // Premiere/DaVinci/Final Cut/iMovie *and* macOS itself (QuickLook
    // decoded a ProRes 4444 test file in under 2 seconds), and its DCT-based
    // compression is far more reasonable for real footage than qtrle's raw
    // RLE. No browser can preview a .mov inline either way (`canPlayType`
    // is empty for video/quicktime) — that's expected, matching how
    // reference tools like cutout.pro handle this same alpha-video gap.
    args.push("-pix_fmt", "yuva444p10le", "-c:v", "prores_ks", "-profile:v", "4444", "-threads", "1", ...AAC_ARGS);
    args.push("output.mov");
    return { args, outputName: "output.mov", outputMimeType: "video/quicktime" };
  }
  args.push(...H264_ARGS, ...AAC_ARGS);
  args.push("output.mp4");
  return { args, outputName: "output.mp4", outputMimeType: "video/mp4" };
}

/** Green-screen mode: ffmpeg's `colorkey` cuts the subject out, then it's composited over the chosen background (or, in "transparent" mode, exported as-is with real alpha). */
export function buildChromaRemovalCommand(input: BgRemovalCommandInput & { chroma: ChromaSettings }): BgRemovalCommandResult {
  const { inputs, inputArgs, filters, newLabel, buildBackgroundLayer, splitSource, mainIndex, trimmedDuration } = buildCommandShell(input);
  const alpha = isTransparentMode(input.replace.mode);
  let keySource = `${mainIndex}:v`;
  let bgLabel: string | null = null;
  if (!alpha) {
    const [base, subject] = splitSource();
    bgLabel = buildBackgroundLayer(base);
    keySource = subject;
  }

  // Pull the key first, *then* despill — despill on a saturated, pure key
  // color (the common case) desaturates it toward black, which moves it far
  // enough from the key color in colorkey's own distance metric that
  // colorkey would then fail to recognize it as background at all (verified
  // empirically: despill-before-colorkey left the background fully opaque
  // and black instead of keyed out). Despilling the *keyed* result instead
  // only touches residual green/blue fringing on the now-separated
  // subject's edges, which is what it's actually for.
  const color = input.chroma.colorHex.replace("#", "0x");
  const keyedRaw = newLabel("v");
  filters.push(`[${keySource}]colorkey=${color}:${input.chroma.similarity}:${input.chroma.blend}[${keyedRaw}]`);

  const despillType = despillTypeFor(input.chroma.colorHex);
  let keyedColor = keyedRaw;
  if (despillType) {
    const despilled = newLabel("v");
    filters.push(`[${keyedRaw}]despill=type=${despillType}[${despilled}]`);
    keyedColor = despilled;
  }

  const keyed = newLabel("v");
  filters.push(`[${keyedColor}]format=yuva420p[${keyed}]`);

  const finalLabel = alpha
    ? keyed
    : (() => {
        const composited = newLabel("v");
        filters.push(`[${bgLabel}][${keyed}]overlay=0:0[${composited}]`);
        return composited;
      })();

  return { inputs, ...finalizeArgs(inputArgs, filters, mainIndex, finalLabel, alpha, trimmedDuration) };
}

/** AI ("no green screen") mode: the subject is cut out of the original video with per-frame masks and laid over the chosen background. */
export async function buildAiCutoutRemovalCommand(input: BgRemovalCommandInput & { cutoutFrames: CutoutFrame[] }): Promise<BgRemovalCommandResult> {
  const { inputs, inputArgs, filters, newLabel, buildBackgroundLayer, splitSource, mainIndex, W, H, trimmedDuration, nextInputIndex } = buildCommandShell(input);
  const alpha = isTransparentMode(input.replace.mode);

  const plan = await planCutoutOverlay({ frames: input.cutoutFrames, timeOffset: input.trimStart, windowEnd: trimmedDuration, targetWidth: W, targetHeight: H });
  if (!plan) throw new Error("NO_SUBJECT");

  let source = `${mainIndex}:v`;
  let bgLabel: string | null = null;
  if (!alpha) {
    const [base, subject] = splitSource();
    bgLabel = buildBackgroundLayer(base);
    source = subject;
  }
  const maskIndex = nextInputIndex();
  inputArgs.push("-threads", "1", ...plan.inputArgs);
  inputs.push(...plan.inputs);
  const cutout = plan.cutOut(filters, maskIndex, source, newLabel);
  if (!bgLabel) return { inputs, ...finalizeArgs(inputArgs, filters, mainIndex, cutout, true, trimmedDuration) };
  const out = newLabel("v");
  filters.push(`[${bgLabel}][${cutout}]overlay=0:0[${out}]`);
  return { inputs, ...finalizeArgs(inputArgs, filters, mainIndex, out, false, trimmedDuration) };
}
