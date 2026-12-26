import { describe, expect, it } from "vitest";
import { TimelineEngine } from "./engine";
import { closeGaps, editPoints, pasteAttributes, moveClipsBy, pasteClips, rippleDeleteClips, slipClip, splitAllAt } from "./edit-tools";
import { activeLook, applyLook, LOOKS } from "../effects/looks";
import type { ClipContent } from "./clip";

const video = (n: number, id = "s"): ClipContent => ({ kind: "video", source: { sourceId: id }, sourceInFrame: 0, sourceOutFrame: n });
const text = (n: number): ClipContent => ({ kind: "text", text: "Hi", durationFrames: n });

function setup() {
  const e = new TimelineEngine(30);
  const t = e.addTrack("text", "Title");
  const v = e.addTrack("video", "Main");
  if (!t.ok || !v.ok) throw new Error("setup");
  const add = (track: string, c: ClipContent, at: number) => {
    const r = e.insertClip(track, c, at);
    if (!r.ok) throw r.error;
    return r.clip.id;
  };
  const a = add(v.track.id, video(30), 0);
  const b = add(v.track.id, video(30), 30);
  const c = add(v.track.id, video(30), 60);
  const title = add(t.track.id, text(10), 65);
  return { e, a, b, c, title, main: v.track.id, titles: t.track.id };
}
const at = (e: TimelineEngine, id: string) => e.timeline.clips[id].timelineStart;

describe("ripple delete", () => {
  it("closes the gap and keeps titles on their shot", () => {
    const { e, b, c, title } = setup();
    expect(e.transact((tl) => rippleDeleteClips(tl, [b])).ok).toBe(true);
    expect([at(e, c), at(e, title)]).toEqual([30, 35]);
  });
  it("only touches its own track when the clip isn't on the main track", () => {
    const { e, c, title } = setup();
    e.transact((tl) => rippleDeleteClips(tl, [title]));
    expect(at(e, c)).toBe(60);
  });
  it("handles several clips at once", () => {
    const { e, a, b, c, title } = setup();
    e.transact((tl) => rippleDeleteClips(tl, [a, b]));
    expect([at(e, c), at(e, title)]).toEqual([0, 5]);
  });
  it("leaves locked tracks where they are", () => {
    const { e, a, title, titles } = setup();
    e.setTrackLocked(titles, true);
    e.transact((tl) => rippleDeleteClips(tl, [a]));
    expect(at(e, title)).toBe(65);
  });
  it("never moves a clip into the one before it", () => {
    const { e, a, title, titles } = setup();
    const r = e.insertClip(titles, text(60), 0);
    if (!r.ok) throw r.error;
    e.transact((tl) => rippleDeleteClips(tl, [a]));
    expect(at(e, title)).toBe(60);
  });
});

describe("paste", () => {
  it("returns a clip to its own track when there is room", () => {
    const { e, a, main } = setup();
    const { timeline, clipIds } = pasteClips(e.timeline, [e.timeline.clips[a]], 90);
    expect(timeline.clips[clipIds[0]]).toMatchObject({ trackId: main, timelineStart: 90 });
  });
  it("makes a new track in front when the spot is taken, keeping relative timing", () => {
    const { e, a, b } = setup();
    const { timeline, clipIds } = pasteClips(e.timeline, [e.timeline.clips[a], e.timeline.clips[b]], 10);
    expect(clipIds.map((id) => timeline.clips[id].timelineStart)).toEqual([10, 40]);
    expect(timeline.clips[clipIds[0]].trackId).toBe(timeline.trackIds[0]);
    expect(timeline.trackIds).toHaveLength(3);
  });
  it("copies the look but not the content", () => {
    const { e, a, b } = setup();
    e.addEffect(a, "contrast", { amount: 0.5 });
    e.setClipVisual(a, { opacity: 0.4 });
    e.transact((tl) => pasteAttributes(tl, tl.clips[a], [b]));
    expect(e.timeline.clips[b].effects?.[0].params.amount).toBe(0.5);
    expect(e.timeline.clips[b].visual?.opacity).toBe(0.4);
    expect(e.timeline.clips[b].timelineStart).toBe(30);
  });
});

describe("other tools", () => {
  it("closes gaps on one track", () => {
    const { e, b, c, main } = setup();
    e.deleteClips([b]);
    e.transact((tl) => closeGaps(tl, main));
    expect(at(e, c)).toBe(30);
  });
  it("splits every clip under the playhead, and says so when there is none", () => {
    const { e } = setup();
    expect(Object.keys(splitAllAt(e.timeline, 70).clips)).toHaveLength(6);
    expect(e.transact((tl) => splitAllAt(tl, 500)).ok).toBe(false);
  });
  it("lists edit points once each, in order", () => {
    expect(editPoints(setup().e.timeline)).toEqual([0, 30, 60, 65, 75, 90]);
  });
});

describe("history", () => {
  it("names edits and jumps between them", () => {
    const { e, a, b } = setup();
    e.resetHistory();
    e.splitClip(a, 10);
    e.addEffect(b, "blur");
    e.setClipVisual(b, { opacity: 0.5 });
    e.deleteClips([b]);
    expect(e.historyEntries().map((h) => h.label)).toEqual(["Start", "Split clip", "Add effect", "Transform video", "Delete video"]);
    e.goToHistory(1);
    expect(e.timeline.clips[b].effects).toBeUndefined();
    expect(e.historyEntries().findIndex((h) => h.current)).toBe(1);
    e.goToHistory(4);
    expect(e.timeline.clips[b]).toBeUndefined();
  });
});

describe("looks", () => {
  it("applies, replaces and clears a grade without touching other effects", () => {
    const { e, a } = setup();
    e.addEffect(a, "blur");
    for (const l of LOOKS) {
      expect(e.transact((tl) => applyLook(tl, a, l.id)).ok).toBe(true);
      expect(activeLook(e.timeline, a)).toBe(l.id);
      expect(e.timeline.clips[a].effects).toHaveLength(l.effects.length + 1);
    }
    e.transact((tl) => applyLook(tl, a, null));
    expect(e.timeline.clips[a].effects?.map((x) => x.type)).toEqual(["blur"]);
  });
});

describe("moving and slipping", () => {
  it("moves touching clips together, both ways, and stops at zero", () => {
    const { e, a, b, c } = setup();
    e.transact((tl) => moveClipsBy(tl, [a, b, c], 12));
    expect([a, b, c].map((x) => at(e, x))).toEqual([12, 42, 72]);
    e.transact((tl) => moveClipsBy(tl, [a, b, c], -500));
    expect([a, b, c].map((x) => at(e, x))).toEqual([0, 30, 60]);
  });
  it("slips the source only as far as there is footage", () => {
    const { e, main } = setup();
    const r = e.insertClip(main, { kind: "video", source: { sourceId: "s", sourceDurationFrames: 100 }, sourceInFrame: 20, sourceOutFrame: 60 }, 200);
    if (!r.ok) throw r.error;
    e.transact((tl) => slipClip(tl, r.clip.id, 500));
    expect(e.timeline.clips[r.clip.id].content).toMatchObject({ sourceInFrame: 60, sourceOutFrame: 100 });
    e.transact((tl) => slipClip(tl, r.clip.id, -500));
    expect(e.timeline.clips[r.clip.id].content).toMatchObject({ sourceInFrame: 0, sourceOutFrame: 40 });
  });
});
