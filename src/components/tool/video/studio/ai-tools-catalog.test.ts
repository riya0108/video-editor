import { describe, expect, it } from "vitest";
import { AI_TOOLS, searchAiTools } from "./ai-tools-catalog";

const ids = (q: string) => searchAiTools(q).map((t) => t.id);

describe("AI tools catalog", () => {
  it("finds tools by the words people use", () => {
    expect(ids("green screen")).toEqual(expect.arrayContaining(["green-screen", "add-green"]));
    expect(ids("background")).toContain("remove-bg");
    expect(ids("chroma key")).toContain("green-screen");
    expect(ids("noise")).toContain("clean-voice");
    expect(ids("watermark")).toContain("remove-object");
    expect(ids("zzz")).toEqual([]);
  });
  it("gives every tool either steps of its own or a panel to open", () => {
    expect(new Set(AI_TOOLS.map((t) => t.id)).size).toBe(AI_TOOLS.length);
    for (const t of AI_TOOLS) expect(!!t.panel || !!t.steps || t.id === "script", t.id).toBe(true);
  });
});
