import { describe, expect, it } from "vitest";
import { captionMoments, needsTextPicture, wrapWords } from "./text-picture";

describe("text pictures", () => {
  it("are used exactly for text the bundled fonts can't write", () => {
    for (const t of ["Hello, world! 100% “fine” – café", "a\nb"]) expect(needsTextPicture(t)).toBe(false);
    for (const t of ["नमस्ते", "₹299 only", "வணக்கம்", "سلام", "你好", "Привет", "🎉"]) expect(needsTextPicture(t)).toBe(true);
  });
  it("wrap between words", () => {
    expect(wrapWords(["aa", "bb", "cc"], 5, (l) => l.length)).toEqual([["aa", "bb"], ["cc"]]);
  });
  it("cover the timeline without gaps, word by word", () => {
    const cue = { id: "1", start: 1, end: 3, text: "एक दो", words: [{ text: "एक", start: 1, end: 1.5 }, { text: "दो", start: 2, end: 3 }] };
    expect(captionMoments([cue], true).map((m) => [m.start, m.end, m.cue !== null, m.word])).toEqual([
      [0, 1, false, -1],
      [1, 1.5, true, 0],
      [1.5, 2, true, -1],
      [2, 3, true, 1],
    ]);
    expect(captionMoments([cue], false)).toHaveLength(2);
  });
});
