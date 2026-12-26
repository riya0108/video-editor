import { expect, it } from "vitest";
import { buildLogoRemovalFilter, type LogoRegion } from "./logo-removal";

const region = (patch: Partial<LogoRegion>): LogoRegion => ({
  id: "a", shape: "rect", rect: { x: 0, y: 0, w: 0.2, h: 0.1 }, points: [], brushRadius: 0.05, mode: "reconstruct", strength: 60, timeRange: null, keyframes: [], ...patch,
});
const filter = (r: LogoRegion) => buildLogoRemovalFilter([r], [], 1280, 720).filterComplex;

it("keeps a pixel outside a box in the top left corner, which ffmpeg needs", () => {
  expect(filter(region({}))).toContain("delogo=x=1:y=1:");
  expect(filter(region({ shape: "brush", points: [{ x: 0, y: 0 }] }))).toContain("delogo=x='1':y='1':");
  expect(filter(region({ keyframes: [{ t: 0, x: 0, y: 0 }, { t: 1, x: 0.5, y: 0 }] }))).toMatch(/,1\),1276\)/);
});
