import { createId } from "./id";
import { clipDurationFrames, clipKind, clipTimelineEnd, isTrimmableContent, type Clip } from "./clip";
import { TimelineEditError } from "./errors";
import type { TimelineModel } from "./model";
import { rangesOverlap } from "./model";
import { addTrack, deleteClips, moveClip, reorderTrack, splitClip } from "./operations";
import { withTrack } from "./track";

/**
 * EDIT TOOLS — the desktop-editor commands built from the pure operations in operations.ts: paste at the playhead,
 * paste attributes, ripple delete, close gaps, split every track. Each returns a new timeline, so a caller runs it
 * through engine.transact() as one undo step.
 */

const free = (tl: TimelineModel, trackId: string, start: number, end: number) =>
  tl.tracks[trackId].clipIds.every((id) => !rangesOverlap(start, end, tl.clips[id].timelineStart, clipTimelineEnd(tl.clips[id])));

/** The bottom-most video track — the main sequence. */
export function mainTrackId(tl: TimelineModel): string | null {
  return [...tl.trackIds].reverse().find((t) => tl.tracks[t].kind === "video") ?? null;
}

/**
 * Pastes copied clips so the earliest one starts at `atFrame`, keeping their relative timing. A clip goes back to its
 * own track when there is room, else to another unlocked track of its kind, else to a new track in front.
 */
export function pasteClips(timeline: TimelineModel, clips: readonly Clip[], atFrame: number): { timeline: TimelineModel; clipIds: string[] } {
  if (clips.length === 0) return { timeline, clipIds: [] };
  const origin = Math.min(...clips.map((c) => c.timelineStart));
  let tl = timeline;
  const clipIds: string[] = [];
  for (const c of [...clips].sort((a, b) => a.timelineStart - b.timelineStart)) {
    const start = Math.max(0, Math.round(atFrame + c.timelineStart - origin));
    const end = start + clipDurationFrames(c);
    const kind = clipKind(c);
    const fits = (id: string) => tl.tracks[id]?.kind === kind && !tl.tracks[id].locked && free(tl, id, start, end);
    let trackId = fits(c.trackId) ? c.trackId : tl.trackIds.find(fits);
    if (!trackId) {
      const t = addTrack(tl, kind, tl.tracks[c.trackId]?.name ?? kind[0].toUpperCase() + kind.slice(1));
      tl = kind === "audio" ? t.timeline : reorderTrack(t.timeline, t.track.id, 0);
      trackId = t.track.id;
    }
    const copy: Clip = { ...c, id: createId("clip"), trackId, timelineStart: start };
    const all = { ...tl.clips, [copy.id]: copy };
    const track = tl.tracks[trackId];
    tl = {
      ...tl,
      clips: all,
      tracks: { ...tl.tracks, [trackId]: withTrack(track, { clipIds: [...track.clipIds, copy.id].sort((a, b) => all[a].timelineStart - all[b].timelineStart) }) },
    };
    clipIds.push(copy.id);
  }
  return { timeline: tl, clipIds };
}

/** Gives `clipIds` the look of `from`: placement, opacity, blend, effects (and audio levels where both carry sound). Content and timing stay. */
export function pasteAttributes(timeline: TimelineModel, from: Clip, clipIds: readonly string[]): TimelineModel {
  const clips = { ...timeline.clips };
  for (const id of clipIds) {
    const c = clips[id];
    if (!c) continue;
    if (timeline.tracks[c.trackId]?.locked) throw new TimelineEditError("track-locked", `"${timeline.tracks[c.trackId].name}" is locked.`);
    const next: Clip = { ...c };
    if (clipKind(c) !== "audio" && clipKind(from) !== "audio") {
      // A cut-out belongs to one source's frames, so it's never carried over to another clip.
      if (from.visual) next.visual = { ...from.visual, matte: c.visual?.matte };
      next.effects = from.effects;
    }
    const sound = (x: Clip) => clipKind(x) === "audio" || clipKind(x) === "video";
    if (from.audio && sound(c) && sound(from)) next.audio = { ...from.audio, role: c.audio?.role ?? from.audio.role };
    clips[id] = next;
  }
  return { ...timeline, clips };
}

/**
 * Removes clips and closes the space they leave on their own track. When a clip on the main video track goes, later
 * clips on the other unlocked tracks move left with the picture (as far as they can without colliding), so titles and
 * captions stay on their shot.
 */
export function rippleDeleteClips(timeline: TimelineModel, clipIds: readonly string[]): TimelineModel {
  const main = mainTrackId(timeline);
  let tl = timeline;
  const doomed = clipIds.map((id) => tl.clips[id]).filter(Boolean).sort((a, b) => b.timelineStart - a.timelineStart); // from the end, so earlier spans stay valid
  for (const c of doomed) {
    const end = clipTimelineEnd(c);
    const len = clipDurationFrames(c);
    tl = deleteClips(tl, [c.id]);
    for (const trackId of c.trackId === main ? tl.trackIds : [c.trackId]) {
      const track = tl.tracks[trackId];
      if (track.locked) continue;
      const ordered = track.clipIds.map((id) => tl.clips[id]);
      const later = ordered.filter((x) => x.timelineStart >= end && !doomed.some((d) => d.id === x.id));
      if (later.length === 0) continue;
      const before = ordered.filter((x) => x.timelineStart < end);
      const gapStart = before.length ? Math.max(...before.map(clipTimelineEnd)) : 0;
      const shift = Math.min(len, later[0].timelineStart - gapStart);
      for (const x of shift > 0 ? later : []) tl = moveClip(tl, x.id, x.timelineStart - shift);
    }
  }
  return tl;
}

/** Slides every clip on a track left until none are apart (the first one moves to the start). */
export function closeGaps(timeline: TimelineModel, trackId: string): TimelineModel {
  let tl = timeline;
  let at = 0;
  for (const id of timeline.tracks[trackId]?.clipIds ?? []) {
    if (tl.clips[id].timelineStart !== at) tl = moveClip(tl, id, at);
    at = clipTimelineEnd(tl.clips[id]);
  }
  return tl;
}

/** Splits every unlocked clip under `frame`. Throws when there is nothing there to split. */
export function splitAllAt(timeline: TimelineModel, frame: number): TimelineModel {
  let tl = timeline;
  let n = 0;
  for (const c of Object.values(timeline.clips)) {
    if (timeline.tracks[c.trackId].locked || frame <= c.timelineStart || frame >= clipTimelineEnd(c)) continue;
    tl = splitClip(tl, c.id, frame).timeline;
    n++;
  }
  if (n === 0) throw new TimelineEditError("out-of-range", "There's no clip under the playhead to split.");
  return tl;
}

/** Every clip edge, in order — where "go to next / previous edit" stops. */
export function editPoints(timeline: TimelineModel): number[] {
  return [...new Set([0, ...Object.values(timeline.clips).flatMap((c) => [c.timelineStart, clipTimelineEnd(c)])])].sort((a, b) => a - b);
}

/** Moves several clips by the same amount, stopping at the start of the timeline. Clips that travel together never block each other. */
export function moveClipsBy(timeline: TimelineModel, clipIds: readonly string[], delta: number): TimelineModel {
  const clips = clipIds.map((id) => timeline.clips[id]).filter(Boolean);
  if (clips.length === 0) return timeline;
  const d = Math.max(Math.round(delta), -Math.min(...clips.map((c) => c.timelineStart)));
  if (d === 0) return timeline;
  // The one in front moves first, so the next never bumps into it.
  const order = [...clips].sort((a, b) => (d > 0 ? b.timelineStart - a.timelineStart : a.timelineStart - b.timelineStart));
  return order.reduce((tl, c) => moveClip(tl, c.id, c.timelineStart + d), timeline);
}

/** Slip: shows an earlier or later part of the source without moving the clip or changing its length. Clamped to the footage there is. */
export function slipClip(timeline: TimelineModel, clipId: string, delta: number): TimelineModel {
  const c = timeline.clips[clipId];
  if (!c || !isTrimmableContent(c.content)) throw new TimelineEditError("out-of-range", "Only video and audio clips can be slipped.");
  if (timeline.tracks[c.trackId].locked) throw new TimelineEditError("track-locked", `"${timeline.tracks[c.trackId].name}" is locked.`);
  const { sourceInFrame: a, sourceOutFrame: b, source } = c.content;
  const d = Math.max(-a, Math.min(Math.round(delta), (source.sourceDurationFrames ?? Infinity) - b));
  if (d === 0) return timeline;
  return { ...timeline, clips: { ...timeline.clips, [clipId]: { ...c, content: { ...c.content, sourceInFrame: a + d, sourceOutFrame: b + d } } } };
}
