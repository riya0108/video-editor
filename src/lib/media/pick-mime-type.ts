/** Returns the first MediaRecorder-supported mime type from the candidate list. */
export function pickSupportedMimeType(candidates: string[]): string {
  for (const candidate of candidates) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(candidate)) {
      return candidate;
    }
  }
  return candidates[candidates.length - 1];
}

export const VIDEO_RECORDER_MIME_CANDIDATES = [
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
  "video/mp4",
];

/** For a camera: MP4 where the browser can write it, since it opens everywhere. Not for screens: a shared window can change size mid-recording, which H.264 in MP4 can't follow. */
export const CAMERA_RECORDER_MIME_CANDIDATES = ["video/mp4;codecs=avc1.640028,mp4a.40.2", ...VIDEO_RECORDER_MIME_CANDIDATES];

export const AUDIO_RECORDER_MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];

export function extensionForMimeType(mimeType: string): string {
  if (mimeType.includes("mp4")) return "mp4";
  return "webm";
}
