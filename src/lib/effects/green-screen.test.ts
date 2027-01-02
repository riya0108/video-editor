import { describe, expect, it } from "vitest";
import { detectScreenHue, keyGreenScreen } from "./green-screen";

const P = { hue: 120, strength: 0.6, softness: 0.3, spill: 1 };
const key = (rgb: number[], p = P) => [...keyGreenScreen(new Float32Array([...rgb.map((v) => v / 255), 1]), p)];

describe("green screen", () => {
  it("removes bright, studio and shadowed green", () => {
    for (const c of [[0, 255, 0], [0, 177, 64], [40, 160, 70], [20, 95, 40]]) expect(key(c)[3], String(c)).toBeLessThan(0.05);
  });
  it("keeps skin, hair, white, grey, black, red and blue untouched", () => {
    for (const c of [[224, 172, 140], [120, 75, 50], [40, 28, 22], [250, 250, 250], [128, 128, 128], [0, 0, 0], [200, 30, 30], [30, 60, 200]]) {
      const out = key(c);
      expect(out[3], String(c)).toBe(1);
      c.forEach((v, i) => expect(out[i], String(c)).toBeCloseTo(v / 255, 2));
    }
  });
  it("takes the green glow out of an edge pixel", () => {
    const [r, g, b] = key([150, 170, 130]);
    expect(g).toBeLessThanOrEqual(Math.max(r, b) + 0.04);
  });
  it("takes the yellow-green out of hair mixed with the screen", () => {
    for (const c of [[130, 150, 70], [90, 120, 60], [160, 165, 90]]) {
      const [r, g, b] = key(c);
      expect(g, String(c)).toBeLessThanOrEqual(Math.max(r, b) + 0.005);
    }
  });
  it("keys a blue screen with its own hue", () => {
    expect(key([20, 60, 210], { ...P, hue: 228 })[3]).toBeLessThan(0.05);
    expect(key([224, 172, 140], { ...P, hue: 228 })[3]).toBe(1);
  });
  it("finds the screen's color, and says when there is none", () => {
    const pic = (edge: number[], mid: number[]) => {
      const d = new Uint8ClampedArray(40 * 40 * 4);
      for (let i = 0; i < 1600; i++) d.set([...((i % 40) > 10 && (i % 40) < 30 && i > 400 ? mid : edge), 255], i * 4);
      return d;
    };
    expect(detectScreenHue(pic([0, 177, 64], [200, 150, 120]), 40, 40)).toBeGreaterThan(130);
    expect(detectScreenHue(pic([0, 177, 64], [200, 150, 120]), 40, 40)).toBeLessThan(150);
    expect(detectScreenHue(pic([20, 60, 210], [200, 150, 120]), 40, 40)).toBeGreaterThan(215);
    expect(detectScreenHue(pic([190, 180, 170], [0, 200, 0]), 40, 40)).toBeNull();
    expect(detectScreenHue(pic([210, 120, 40], [0, 200, 0]), 40, 40)).toBeNull();
  });
});
