import { describe, expect, it } from "vitest";
import { interpolateWordTimestamps } from "./auto-caption";

describe("interpolateWordTimestamps", () => {
  const times = (w: { start: number; end: number }[]) => w.map((x) => [+x.start.toFixed(2), +x.end.toFixed(2)]);
  it("shares the time by word length", () => {
    expect(times(interpolateWordTimestamps("aa bb", 0, 4))).toEqual([[0, 2], [2, 4]]);
  });
  it("puts no word inside a pause", () => {
    expect(times(interpolateWordTimestamps("aa bb", 0, 4, [{ start: 1, end: 3 }]))).toEqual([[0, 1], [3, 4]]);
  });
});
