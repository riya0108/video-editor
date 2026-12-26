import type { Clip } from "../timeline/clip";
import type { TimelineModel } from "../timeline/model";
import { defaultClipVisual, type ClipVisual } from "../timeline/visual";
import { listNumbers, type ListEntry } from "./caption-designs";
import { captionDefaultVisual, normalizeCaptionTrackSettings, type CaptionTrackSettings } from "./caption-model";

/** A caption track's settings, defaults filled in (never throws for a missing track). */
export function captionSettingsOf(timeline: TimelineModel, trackId: string): CaptionTrackSettings {
  return timeline.tracks[trackId]?.caption ?? DEFAULTS;
}
const DEFAULTS = normalizeCaptionTrackSettings({});

/**
 * The visual a clip has when it doesn't store its own: the composition default for ordinary layers, the TRACK's
 * caption placement for captions (so restyling a caption track moves every caption that wasn't individually placed).
 */
export function clipBaseVisual(timeline: TimelineModel, clip: Clip): ClipVisual {
  if (clip.visual) return clip.visual;
  if (clip.content.kind === "caption") return captionDefaultVisual(captionSettingsOf(timeline, clip.trackId).style, timeline.composition);
  return defaultClipVisual(timeline.composition.width, timeline.composition.height);
}

/** For keyframing a caption: its placement must be concrete first, so the first keyframe holds where it is on screen. */
export function withConcreteVisual(timeline: TimelineModel, clip: Clip): Clip {
  return clip.visual || clip.content.kind !== "caption" ? clip : { ...clip, visual: clipBaseVisual(timeline, clip) };
}

/** What a cutout covers, read from its id (`matteSourceIdFor`): the media it was made from and, for video, the source frames [from, to). */
export function cutoutMedia(cutoutId: string): { sourceId: string; from: number; to: number } | null {
  if (!cutoutId.startsWith("bgmatte:")) return null;
  const rest = cutoutId.slice(8);
  const m = /^(.+):(\d+)-(\d+)$/.exec(rest);
  return m ? { sourceId: m[1], from: Number(m[2]), to: Number(m[3]) } : { sourceId: rest, from: 0, to: Infinity };
}

/** The track's cutout that covers `sourceFrame` of `sourceId`, if one was made. */
export function cutoutFor(cutouts: readonly string[] | undefined, sourceId: string, sourceFrame: number): string | undefined {
  return cutouts?.find((id) => {
    const m = cutoutMedia(id);
    return m !== null && m.sourceId === sourceId && sourceFrame >= m.from && sourceFrame < m.to;
  });
}

/** Where a caption stands on its track (alternating colours, list numbers). Cached per timeline value — edits make a new one. */
const placeCache = new WeakMap<TimelineModel, Map<string, Map<string, { index: number; list?: ListEntry }>>>();
export function captionPlace(timeline: TimelineModel, clip: Clip): { index: number; list?: ListEntry } {
  let tracks = placeCache.get(timeline);
  if (!tracks) placeCache.set(timeline, (tracks = new Map()));
  let places = tracks.get(clip.trackId);
  if (!places) {
    const ids = timeline.tracks[clip.trackId]?.clipIds ?? [];
    const lists = listNumbers(ids.map((id) => (timeline.clips[id]?.content as { text?: string } | undefined)?.text ?? ""));
    places = new Map(ids.map((id, index) => [id, { index, list: lists[index] }]));
    tracks.set(clip.trackId, places);
  }
  return places.get(clip.id) ?? { index: 0 };
}
