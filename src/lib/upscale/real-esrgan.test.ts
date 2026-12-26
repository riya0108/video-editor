import { describe, expect, it, vi } from "vitest";

vi.mock("onnxruntime-web", () => ({}));
vi.mock("../ml/onnx-runtime", () => ({}));

describe("shuffleToImageData", () => {
  it("puts each feature channel at its own spot in the 4x picture", async () => {
    const { shuffleToImageData } = await import("./real-esrgan");
    const [w, h] = [2, 3];
    const src = new Float32Array(48 * w * h);
    const at = (c: number, x: number, y: number) => (c * w * h + y * w + x) / 1000;
    for (let c = 0; c < 48; c++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) src[c * w * h + y * w + x] = at(c, x, y);
    const out = shuffleToImageData(src, w, h);
    expect(out.length).toBe(8 * 12 * 4);
    for (let y = 0; y < 12; y++)
      for (let x = 0; x < 8; x++)
        for (let k = 0; k < 4; k++) {
          const want = k === 3 ? 255 : Math.round(at(k * 16 + (y % 4) * 4 + (x % 4), x >> 2, y >> 2) * 255);
          expect(Math.abs(out[(y * 8 + x) * 4 + k] - want)).toBeLessThanOrEqual(1);
        }
  });
});
