import { describe, expect, it } from "vitest";
import { boundThreads } from "./encode-args";

describe("boundThreads", () => {
  it("caps every input that doesn't say, and the filters", () => {
    expect(boundThreads(["-i", "a.mp4", "-ss", "1", "-i", "b.jpg", "out.mp4"])).toEqual(["-filter_threads", "2", "-filter_complex_threads", "2", "-threads", "2", "-i", "a.mp4", "-ss", "1", "-threads", "2", "-i", "b.jpg", "out.mp4"]);
  });
  it("keeps limits a command already sets", () => {
    const args = ["-threads", "1", "-i", "a.mp4", "-filter_threads", "1", "-threads", "4", "out.mp4"];
    expect(boundThreads(args)).toEqual(args);
  });
});
