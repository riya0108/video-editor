import { detectSilences } from "../ai/features/silence";
import { isFillerWord } from "../transcript/transcript";
import type { CaptionWord } from "./types";

export type RemovableKind = "filler" | "silence";

export interface RemovableSegment {
  id: string;
  kind: RemovableKind;
  start: number;
  end: number;
  /** The filler word's text, or "Silence" for a gap. */
  label: string;
  included: boolean;
}

let nextSegmentId = 1;

export function detectFillerWords(words: CaptionWord[]): RemovableSegment[] {
  const segments: RemovableSegment[] = [];
  for (const word of words) {
    if (isFillerWord(word.text)) {
      segments.push({
        id: `seg-${nextSegmentId++}`,
        kind: "filler",
        start: word.start,
        end: word.end,
        label: word.text.trim(),
        included: true,
      });
    }
  }
  return segments;
}

/** Pauses of at least `minGapSeconds`, measured from the sound itself (16 kHz mono): the transcript's timing is too coarse to show them. */
export function silenceSegments(audio: Float32Array, minGapSeconds: number): RemovableSegment[] {
  return detectSilences(audio, 16000, { minDuration: minGapSeconds }).ranges.map(({ start, end }) => ({
    id: `seg-${nextSegmentId++}`,
    kind: "silence",
    start,
    end,
    label: "Silence",
    included: true,
  }));
}

/**
 * Turns the (possibly overlapping) set of segments the user has chosen to
 * remove into the complementary list of intervals to *keep* — what actually
 * gets fed to the trim+concat filter graph. A small padding is kept around
 * each cut so words right next to it don't get clipped.
 */
export function buildKeepIntervals(
  videoDuration: number,
  segments: RemovableSegment[],
  padding = 0.06,
): { start: number; end: number }[] {
  const cuts = segments
    .filter((s) => s.included)
    .map((s) => ({ start: Math.max(0, s.start + padding), end: Math.min(videoDuration, s.end - padding) }))
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start);

  const merged: { start: number; end: number }[] = [];
  for (const cut of cuts) {
    const last = merged.at(-1);
    if (last && cut.start <= last.end) {
      last.end = Math.max(last.end, cut.end);
    } else {
      merged.push({ ...cut });
    }
  }

  const keep: { start: number; end: number }[] = [];
  let cursor = 0;
  for (const cut of merged) {
    if (cut.start > cursor) keep.push({ start: cursor, end: cut.start });
    cursor = Math.max(cursor, cut.end);
  }
  if (cursor < videoDuration) keep.push({ start: cursor, end: videoDuration });

  // Guard against pathologically tiny slivers (e.g. two cuts a few ms apart)
  // that would otherwise turn into near-zero-length segments in the export.
  return keep.filter((k) => k.end - k.start > 0.03);
}
