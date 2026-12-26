import { describe, expect, it } from "vitest";
import { CAPTION_DESIGNS, layoutCaptionDesign, listNumbers, pageRanges, pickKeyWord, type CaptionDesignId } from "./caption-designs";
import { CAPTION_PRESETS, normalizeCaptionTrackSettings } from "./caption-model";
import { cutoutFor, cutoutMedia } from "./timeline-bridge";
import { createTimeline } from "../timeline/model";
import * as ops from "../timeline/operations";
import { resolveFrame, clipLayers, type ResolveContext } from "../composition/resolve";
import { hitTest } from "../composition/viewport";
import { crossCheckFrame } from "../render/graph";
import { assetUsage } from "../project/assets";
import { deserializeTimeline, serializeTimeline } from "../timeline/serialize";
import type { TextMeasurer } from "../composition/text-layout";

const measurer: TextMeasurer = { measureWidth: (t, s) => Math.max(0, t.length * s.fontSize * 0.6 + Math.max(0, t.length - 1) * s.letterSpacing) };
const preset = (d: CaptionDesignId) => CAPTION_PRESETS.find((p) => p.style.design === d)!;
const timed = (s: string) => s.split(" ").map((text, i) => ({ text, start: i * 0.5, end: i * 0.5 + 0.4 }));
const at = (d: CaptionDesignId, text: string, localSec: number, comp = { width: 1080, height: 1920 }) =>
  layoutCaptionDesign({ design: CAPTION_DESIGNS[d], style: preset(d).style, text, words: timed(text), localSec, durationSec: 10, comp, measurer });

describe("key words, pages and lists", () => {
  it("prefers numbers, then the longest meaningful word", () => {
    expect(pickKeyWord(["They", "were", "40%", "of", "revenue"], "strong")).toBe(2);
    expect(pickKeyWord(["I", "have", "watched", "five", "waves"], "always")).toBe(3);
    expect(pickKeyWord(["and", "it", "always", "was."], "always")).toBe(2);
    expect(pickKeyWord(["we", "ever", "made"], "strong")).toBe(-1);
    expect(pickKeyWord(["this", "is", "it"], "always")).toBe(2);
    expect(pickKeyWord(["anything"], "none")).toBe(-1);
  });
  it("pages end at sentences and stay balanced, losing no word", () => {
    expect(pageRanges("a b c d e".split(" "), 4)).toEqual([[0, 3], [3, 5]]);
    expect(pageRanges("one two. three four".split(" "), 4)).toEqual([[0, 2], [2, 4]]);
    expect(pageRanges([], 4)).toEqual([]);
  });
  it("numbers a spoken list and clears the number when the point is made", () => {
    const n = listNumbers(["Three ways to win.", "One.", "Mirrors opposite", "windows.", "Two, curtains up high.", "Three.", "One big mirror.", "Clutter shrinks a room."]);
    expect(n.map((x) => x?.number)).toEqual([undefined, 1, 1, 1, 2, 3, 3, undefined]);
    expect(n[1]!.skip).toBe(1);
    expect(n[2]!.skip).toBe(0);
    expect(listNumbers(["One big mirror.", "That is it."])).toEqual([undefined, undefined]);
    expect(listNumbers(["Number one: start.", "Number two: go."]).map((x) => x?.skip)).toEqual([2, 2]);
  });
});

describe("layout", () => {
  it("every design gives finite geometry inside its width limit, on every canvas and at every time", () => {
    const text = "Extraordinarily long words like internationalization and 100% of everything. Then more";
    for (const id of Object.keys(CAPTION_DESIGNS) as CaptionDesignId[])
      for (const comp of [{ width: 1080, height: 1920 }, { width: 1920, height: 1080 }, { width: 1080, height: 1080 }])
        for (let t = 0; t < 7; t += 0.35) {
          const f = at(id, text, t, comp);
          expect(f.width).toBeLessThanOrEqual(comp.width);
          expect(f.height).toBeGreaterThan(0);
          for (const r of f.runs) {
            for (const v of [r.x, r.y, r.opacity, r.style.fontSize]) expect(Number.isFinite(v)).toBe(true);
            expect(r.opacity).toBeLessThanOrEqual(1);
          }
        }
  });
  it("shows nothing of a word before it is said", () => {
    for (const id of ["headline", "tags", "stack", "list"] as const) {
      const f = at(id, "make fewer things", 0.6);
      expect(f.runs.filter((r) => r.opacity > 0)).toHaveLength(2);
    }
  });
  it("works without word timings and with empty text", () => {
    for (const id of Object.keys(CAPTION_DESIGNS) as CaptionDesignId[]) {
      const base = { design: CAPTION_DESIGNS[id], style: preset(id).style, durationSec: 2, comp: { width: 1080, height: 1920 }, measurer };
      expect(layoutCaptionDesign({ ...base, text: "hello wonderful world", localSec: 1.9 }).runs.length).toBeGreaterThan(0);
      expect(layoutCaptionDesign({ ...base, text: " ", localSec: 1 }).runs).toEqual([]);
    }
  });
  it("a hand-picked key word wins; -1 means none", () => {
    const base = { design: CAPTION_DESIGNS.behind, style: preset("behind").style, text: "", words: timed("make them matter"), localSec: 3, durationSec: 4, comp: { width: 1080, height: 1920 }, measurer };
    expect(layoutCaptionDesign(base).backdrop!.runs[0].text).toBe("matter");
    expect(layoutCaptionDesign({ ...base, emphasis: 0 }).backdrop!.runs[0].text).toBe("make");
    expect(layoutCaptionDesign({ ...base, emphasis: -1 }).backdrop).toBeUndefined();
  });
  it("letters come into focus left to right", () => {
    const mid = at("focus", "sounds like", 0.2).runs;
    expect(mid[0].blur!).toBeLessThan(mid[mid.length - 1].blur!);
    expect(at("focus", "sounds like", 5).runs.every((r) => r.blur === 0 && r.opacity === 1)).toBe(true);
  });
});

describe("in the scene", () => {
  const ctx = (known: string[]): ResolveContext => ({ measurer, getSourceInfo: (id) => (known.includes(id) ? { width: 1080, height: 1920 } : undefined) });
  function scene(design = "behind-you") {
    const tl = createTimeline(30, { width: 1080, height: 1920 });
    const v = ops.addTrack(tl, "video", "Video");
    const clip = ops.insertClip(v.timeline, v.track.id, { kind: "video", source: { sourceId: "vid" }, sourceInFrame: 0, sourceOutFrame: 90 } as never, 0);
    const c = ops.importCaptionCues(clip.timeline, [{ start: 0, end: 3, text: "motivation comes after", words: timed("motivation comes after") }]);
    return { tl: ops.applyCaptionPreset(c.timeline, c.trackId, design), trackId: c.trackId, videoId: clip.clip.id, capId: c.clips[0].id };
  }
  it("the big word sits in front of the picture, then behind the person once there's a cutout", () => {
    const { tl, trackId, videoId, capId } = scene();
    expect(resolveFrame(tl, 60, ctx(["vid"])).layers.map((l) => l.clipId)).toEqual([videoId, `${capId}~backdrop`, capId]);
    const cut = "bgmatte:vid:0-90";
    const withCut = ops.setCaptionTrackSettings(tl, trackId, { cutouts: [cut] });
    const frame = resolveFrame(withCut, 60, ctx(["vid", cut]));
    expect(frame.layers.map((l) => l.clipId)).toEqual([videoId, `${capId}~backdrop`, `${videoId}~person`, capId]);
    expect(frame.layers[2].matte).toMatchObject({ sourceId: cut, sourceFrame: 60 });
    expect(frame.layers[1].blendMode).toBe("difference");
    // The extra layers are paint only: not clips, not clickable, and the export's cross-check accepts them.
    expect(clipLayers(frame).map((l) => l.clipId)).toEqual([videoId, capId]);
    expect(hitTest(frame, { x: 540, y: 345 })!.clipId).toBe(videoId);
    expect(crossCheckFrame(withCut, 60, frame, ctx(["vid", cut]))).toEqual([]);
    // A cutout that isn't loaded is reported (the export refuses) rather than silently drawn in front.
    expect(resolveFrame(withCut, 60, ctx(["vid"])).missingSources).toEqual([cut]);
  });
  it("goes under a clip whose own background was removed", () => {
    const { tl, videoId, capId } = scene();
    const t = ops.setClipVisual(tl, videoId, { matte: { sourceId: "m", invert: false } });
    expect(resolveFrame(t, 60, ctx(["vid", "m"])).layers.map((l) => l.clipId)).toEqual([`${capId}~backdrop`, videoId, capId]);
  });
  it("cutouts and key words are saved, kept as used media, and tied to their source frames", () => {
    const { tl, trackId, capId } = scene();
    const cut = "bgmatte:vid:0-90";
    const t = ops.setCaptionEmphasis(ops.setCaptionTrackSettings(tl, trackId, { cutouts: [cut] }), capId, 2);
    const back = deserializeTimeline(serializeTimeline(t));
    expect(back.tracks[trackId].caption!.cutouts).toEqual([cut]);
    expect((back.clips[capId].content as { emphasis?: number }).emphasis).toBe(2);
    expect(assetUsage(t).has(cut)).toBe(true);
    expect(cutoutMedia("bgmatte:a:b:3-9")).toEqual({ sourceId: "a:b", from: 3, to: 9 });
    expect(cutoutFor([cut], "vid", 89)).toBe(cut);
    expect(cutoutFor([cut], "vid", 90)).toBeUndefined();
    expect(cutoutFor([cut], "other", 5)).toBeUndefined();
    expect(normalizeCaptionTrackSettings({ cutouts: [1, "", "x", "x"] }).cutouts).toEqual(["x"]);
  });
  it("a key word survives a typo fix but not added words, and out-of-range picks are refused", () => {
    const { tl, capId } = scene();
    const t = ops.setCaptionEmphasis(tl, capId, 1);
    const e = (x: typeof t) => (x.clips[capId].content as { emphasis?: number }).emphasis;
    expect(e(ops.updateCaptionText(t, capId, "motivation came after"))).toBe(1);
    expect(e(ops.updateCaptionText(t, capId, "motivation only came after"))).toBeUndefined();
    expect(() => ops.setCaptionEmphasis(tl, capId, 3)).toThrow();
  });
});
