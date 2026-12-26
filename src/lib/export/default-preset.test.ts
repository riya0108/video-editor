import { expect, it } from "vitest";
import type { TimelineModel } from "../timeline/model";
import { defaultPresetId } from "./presets";

const project = (width: number, height: number) => ({ composition: { width, height }, frameRate: 30 }) as unknown as TimelineModel;

it("a project exports in its own shape by default", () => {
  expect(defaultPresetId(project(1920, 1080))).toBe("youtube");
  expect(defaultPresetId(project(720, 1280))).toBe("youtube-shorts");
  expect(defaultPresetId(project(1080, 1080))).toBe("square");
  expect(defaultPresetId(project(1080, 1350))).toBe("custom");
});

it("4K is not shrunk", () => {
  expect(defaultPresetId(project(3840, 2160))).toBe("custom");
});
