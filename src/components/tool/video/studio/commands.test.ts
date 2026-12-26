import { describe, expect, it } from "vitest";
import { flattenMenus, matchesKeys, searchCommands, type Menu } from "./commands";

const press = (key: string, o: Partial<KeyboardEvent> = {}) => ({ key, code: "", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...o });

describe("matchesKeys", () => {
  it("tells modifiers apart", () => {
    expect(matchesKeys(press("z", { metaKey: true }), "mod+z")).toBe(true);
    expect(matchesKeys(press("z", { ctrlKey: true }), "mod+z")).toBe(true);
    expect(matchesKeys(press("Z", { metaKey: true, shiftKey: true }), "mod+z")).toBe(false);
    expect(matchesKeys(press("Z", { metaKey: true, shiftKey: true }), "mod+shift+z")).toBe(true);
    expect(matchesKeys(press("v", { metaKey: true }), "v")).toBe(false);
  });
  it("reads the physical key when Alt changes the character", () => {
    expect(matchesKeys(press("¡", { altKey: true, code: "Digit1" }), "alt+1")).toBe(true);
    expect(matchesKeys(press("ArrowLeft", { altKey: true, code: "ArrowLeft" }), "alt+arrowleft")).toBe(true);
  });
  it("accepts symbols and either delete key", () => {
    expect(matchesKeys(press("?", { shiftKey: true }), "?")).toBe(true);
    expect(matchesKeys(press("Backspace"), "delete")).toBe(true);
    expect(matchesKeys(press("Backspace", { shiftKey: true }), "delete")).toBe(false);
    expect(matchesKeys(press("Delete", { shiftKey: true }), "shift+delete")).toBe(true);
    expect(matchesKeys(press(" "), " ")).toBe(true);
  });
});

describe("search", () => {
  const menus: Menu[] = [
    { id: "clip", label: "Clip", items: [{ id: "split", label: "Split at playhead", also: "cut razor" }, "-", { id: "x", label: "Effects", items: [{ id: "blur", label: "Blur" }] }] },
    { id: "seq", label: "Sequence", items: [{ id: "splitall", label: "Split all tracks" }] },
  ];
  const all = flattenMenus(menus);
  it("finds nested commands with their path", () => expect(all.find((c) => c.command.id === "blur")?.path).toBe("Clip › Effects"));
  it("matches keywords, and every word must match", () => {
    expect(searchCommands(all, "razor").map((c) => c.command.id)).toEqual(["split"]);
    expect(searchCommands(all, "split tracks").map((c) => c.command.id)).toEqual(["splitall"]);
    expect(searchCommands(all, "nothing here")).toEqual([]);
  });
});
