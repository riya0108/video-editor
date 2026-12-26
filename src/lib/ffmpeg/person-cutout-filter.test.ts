import { describe, expect, it } from "vitest";
import { maskSequence, medianMask } from "./person-cutout-filter";

describe("maskSequence", () => {
  it("shows every frame once at the sampling rate", () => {
    const { fps, indexes } = maskSequence([0, 0.1, 0.2, 0.3], 0.4);
    expect(fps).toBeCloseTo(10);
    expect(indexes).toEqual([0, 1, 2, 3]);
  });
  it("holds the last good frame where the model failed, and to the end", () => {
    expect(maskSequence([0, 0.1, 0.4], 0.6).indexes).toEqual([0, 1, 1, 1, 2, 2]);
  });
  it("copes with one frame", () => {
    expect(maskSequence([0], 3).indexes).toEqual([0]);
  });
});

it("medianMask drops a one-frame hole", () => {
  const m = (...v: number[]) => new Uint8ClampedArray(v);
  expect([...medianMask(m(255, 0, 10), m(0, 0, 20), m(255, 255, 30))]).toEqual([255, 0, 20]);
});
