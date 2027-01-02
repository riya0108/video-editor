import { describe, expect, it } from "vitest";
import type { CloudJob } from "./client";
import { recentScripts, scriptText, scriptWriterStore, speakingTime, setAccount } from "./text-tools-state";

const job = (o: Partial<CloudJob>): CloudJob => ({ id: "1", feature: "script-writer", status: "succeeded", estCredits: 1, chargedCredits: 1, result: null, error: null, createdAt: "2026-12-26T14:07:05Z", finishedAt: null, ...o });
const items = [{ label: "Hook", text: "First. " }, { label: "End", text: "Last." }];

describe("script writer state", () => {
  it("finds finished scripts and skips everything else", () => {
    const list = recentScripts([job({ id: "a", result: { kind: "script", items } }), job({ id: "b", status: "failed" }), job({ id: "c", feature: "echo", result: { text: "x" } }), job({ id: "d", result: null }), job({ id: "e", result: { kind: "hooks", items: [{ label: 1 }] } })]);
    expect(list.map((s) => s.id)).toEqual(["a"]);
  });
  it("copies only the words, scripts with blank lines between sections", () => {
    expect(scriptText({ kind: "script", items })).toBe("First.\n\nLast.");
    expect(scriptText({ kind: "titles", items })).toBe("First.\nLast.");
    expect(speakingTime(" one two\nthree four five ")).toEqual({ words: 5, seconds: 2 });
    expect(speakingTime("")).toEqual({ words: 0, seconds: 0 });
  });
  it("keeps the result for the same account and clears it for another one", () => {
    setAccount(scriptWriterStore, "a");
    scriptWriterStore.set({ result: { kind: "script", items } });
    setAccount(scriptWriterStore, "a");
    expect(scriptWriterStore.get().result).not.toBeNull();
    setAccount(scriptWriterStore, null);
    expect(scriptWriterStore.get().result).toBeNull();
  });
});
