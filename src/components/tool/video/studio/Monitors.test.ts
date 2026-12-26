import { describe, expect, it } from "vitest";
import { plotScope } from "./Monitors";

const solid = (r: number, g: number, b: number, n = 16) => new Uint8ClampedArray(Array.from({ length: n * n }, () => [r, g, b, 255]).flat());
const litRows = (img: Uint8ClampedArray, w: number, h: number) => [...Array(h).keys()].filter((y) => [...Array(w).keys()].some((x) => img[(y * w + x) * 4 + 3] > 0));

describe("scopes", () => {
  it("puts white at the top of the waveform and black at the bottom", () => {
    expect(litRows(plotScope("waveform", solid(255, 255, 255), 16, 16, 60, 40), 60, 40)).toEqual([0]);
    expect(litRows(plotScope("waveform", solid(0, 0, 0), 16, 16, 60, 40), 60, 40)).toEqual([39]);
  });
  it("puts grey in the middle of the vectorscope", () => {
    const img = plotScope("vector", solid(128, 128, 128), 16, 16, 60, 40);
    expect(img[(20 * 60 + 30) * 4 + 3]).toBe(255);
    expect(litRows(img, 60, 40)).toHaveLength(1);
  });
});
