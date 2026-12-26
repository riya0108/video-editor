import type { LucideIcon } from "lucide-react";

/**
 * COMMANDS — every action of the editor, described once. The menu bar, the command search, the right-click menus, the
 * keyboard and the shortcut sheet all read the same list, so none of them can offer something the others don't know.
 */
export interface Command {
  id: string;
  label: string;
  /** "mod+shift+z", "b", "alt+1", "?" — `mod` is ⌘ on a Mac and Ctrl elsewhere. */
  keys?: string;
  /** Another key for the same command (not shown). */
  altKeys?: string;
  run?: () => void;
  disabled?: boolean;
  /** Shown with a tick: a toggle that's on, or the current choice. */
  checked?: boolean;
  items?: MenuEntry[];
  icon?: LucideIcon;
  /** Extra words the command search should find it by. */
  also?: string;
  href?: string;
}
export type MenuEntry = Command | "-";
export interface Menu {
  id: string;
  label: string;
  items: MenuEntry[];
}

const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

const NAMES: Record<string, [mac: string, other: string]> = {
  mod: ["⌘", "Ctrl"],
  shift: ["⇧", "Shift"],
  alt: ["⌥", "Alt"],
  arrowleft: ["←", "←"],
  arrowright: ["→", "→"],
  arrowup: ["↑", "↑"],
  arrowdown: ["↓", "↓"],
  delete: ["⌫", "Del"],
  escape: ["esc", "Esc"],
  " ": ["Space", "Space"],
};

/** "mod+shift+z" as this computer writes it: ⇧⌘Z, or Ctrl+Shift+Z. */
export function keyLabel(keys: string): string {
  const mac = isMac();
  const parts = keys.split("+").filter((p, i, a) => p !== "" || a[i - 1] === "");
  const named = parts.map((p) => NAMES[p]?.[mac ? 0 : 1] ?? p.toUpperCase());
  if (!mac) return named.join("+");
  const order = ["⌥", "⇧", "⌘"];
  return [...named].sort((a, b) => (order.indexOf(a) + 1 || 9) - (order.indexOf(b) + 1 || 9)).join("");
}

/** Does this key press mean `keys`? */
export function matchesKeys(e: Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">, keys: string): boolean {
  const parts = keys.toLowerCase().split("+");
  const want = parts[parts.length - 1];
  const mods = new Set(parts.slice(0, -1));
  if ((e.metaKey || e.ctrlKey) !== mods.has("mod") || e.altKey !== mods.has("alt")) return false;
  // Option rewrites the character on a Mac (⌥1 types "¡"), so with Alt held the physical key decides.
  const key = e.altKey ? e.code.replace(/^(Key|Digit)/, "").toLowerCase() : e.key.toLowerCase();
  // A symbol such as "?" already says whether Shift was needed.
  if (e.shiftKey !== mods.has("shift") && /^([a-z0-9 ]|[a-z]{2,})$/.test(want)) return false;
  return key === want || (want === "delete" && key === "backspace");
}

/** Every runnable command in the menus, with the path it's found under. */
export function flattenMenus(menus: Menu[]): { command: Command; path: string }[] {
  const out: { command: Command; path: string }[] = [];
  const walk = (items: MenuEntry[], path: string) => {
    for (const it of items) {
      if (it === "-") continue;
      if (it.items) walk(it.items, `${path} › ${it.label}`);
      else out.push({ command: it, path });
    }
  };
  for (const m of menus) walk(m.items, m.label);
  return out;
}

/** Ranks commands for a search: a word start beats the middle of a word, the name beats its menu and keywords. */
export function searchCommands<T extends { command: Command; path: string }>(all: T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return all;
  const scored: { x: T; score: number }[] = [];
  for (const x of all) {
    const label = x.command.label.toLowerCase();
    const rest = `${x.path} ${x.command.also ?? ""}`.toLowerCase();
    let score = 0;
    for (const w of words) {
      const s = label.startsWith(w) ? 8 : label.includes(` ${w}`) ? 6 : label.includes(w) ? 4 : rest.includes(w) ? 2 : 0;
      if (s === 0) {
        score = 0;
        break;
      }
      score += s;
    }
    if (score > 0) scored.push({ x, score: score - label.length / 200 - (x.command.disabled ? 1 : 0) });
  }
  return scored.sort((a, b) => b.score - a.score).map((s) => s.x);
}
