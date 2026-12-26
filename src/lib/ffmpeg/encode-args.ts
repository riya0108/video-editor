/**
 * Output settings shared by every tool that re-encodes video, measured against the source in this project's ffmpeg.wasm
 * build (720p talking-head clip, 2026-12): "veryfast" CRF 18 on four threads takes about as long as the single-threaded
 * "ultrafast" CRF 23 used before, makes files of the same size, and looks closer to the source (SSIM 0.9924 vs 0.9907).
 * Fast start puts the index first, so an upload or web page can begin playing before the whole file has arrived.
 */
export const H264_ARGS = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-threads", "4", "-pix_fmt", "yuv420p", "-movflags", "+faststart"];

/** ffmpeg's own default (128 kbit/s) is audible on music. */
export const AAC_ARGS = ["-c:a", "aac", "-b:a", "192k"];

/**
 * Caps the threads ffmpeg starts for reading and filtering. The wasm build has a fixed pool of them, and left to itself
 * ffmpeg asks for one per CPU core for every input and filter graph: with two inputs on an 8-core computer the pool runs
 * out and the command waits forever at 0 %.
 */
export function boundThreads(args: string[]): string[] {
  const out: string[] = args.includes("-filter_threads") ? [] : ["-filter_threads", "2", "-filter_complex_threads", "2"];
  let groupStart = 0;
  args.forEach((arg, i) => {
    if (arg === "-i") {
      if (!args.slice(groupStart, i).includes("-threads")) out.push("-threads", "2");
      groupStart = i + 2;
    }
    out.push(arg);
  });
  return out;
}

/**
 * Sound for an MP4 made from a file of type `ext`: MP4 sources keep their original track untouched, anything else (Opus from
 * WebM, uncompressed PCM from MOV) becomes AAC, because phones and QuickTime don't play those inside an MP4.
 */
export function mp4AudioArgs(ext: string): string[] {
  return ext === "mp4" || ext === "m4v" ? ["-c:a", "copy"] : AAC_ARGS;
}

/** Sound re-encoded into the same kind of file it came from, at a quality that doesn't audibly lose anything. */
export function audioArgsFor(ext: string): string[] {
  if (ext === "wav" || ext === "flac") return [];
  // Vorbis, not Opus: the Opus encoder crashes in this wasm build ("memory access out of bounds").
  if (ext === "webm" || ext === "weba") return ["-c:a", "libvorbis", "-q:a", "6"];
  if (ext === "ogg") return ["-c:a", "libvorbis", "-q:a", "6"];
  if (ext === "mp3") return ["-c:a", "libmp3lame", "-b:a", "256k"];
  return AAC_ARGS;
}

/** Louder than the source needs a limiter, or peaks that no longer fit are cut off flat and crackle. */
export function volumeFilter(factor: number): string {
  return `volume=${factor.toFixed(2)}${factor > 1 ? ",alimiter=limit=0.95:level=0" : ""}`;
}
