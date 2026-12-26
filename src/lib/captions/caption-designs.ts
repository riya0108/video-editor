import { DEFAULT_TEXT_STYLE, type TextStyle } from "../timeline/text-style";
import type { TextMeasurer } from "../composition/text-layout";
import { spreadWords, type CaptionStyleSettings, type CaptionWordTiming } from "./caption-model";

/**
 * CAPTION DESIGNS — caption styles that lay out every WORD on its own: mixed sizes, a box per word, a key word that
 * is singled out, letters that sharpen one by one, and big words that can stand behind the person.
 *
 * Pure, like the rest of scene resolution: (style, words, time, canvas size) -> positioned runs for this frame. The
 * resolver asks for them (lib/composition/resolve.ts) and the one draw core paints them (draw.ts), so the preview and
 * the export are the same picture. Nothing is stored per frame.
 *
 *   headline  small typed text + ONE huge word on a coloured box that stretches open; sides and colours alternate
 *   tags      every word on its own slanted tag, key words on a bigger bright one
 *   stack     one lowercase word per line, the key word heavier
 *   behind    a giant word at the top (behind the person when there's a cutout) + small centred text
 *   list      bold captions with a highlighted key word + a giant number for "one… two… three…"
 *   focus     one line whose letters come into focus as they're spoken
 *
 * Long captions are shown a few words at a time (`pageWords`), so any caption track works with any design.
 */
export type CaptionDesignId = "headline" | "tags" | "stack" | "behind" | "list" | "focus";

export interface CaptionDesign {
  id: CaptionDesignId;
  /** Most words on screen at once. */
  pageWords: number;
  /** always: one key word per page. strong: only numbers and long words. none: the design has no key word. */
  keyWord: "always" | "strong" | "none";
  /** Has a big layer that goes behind the person. */
  backdrop?: "word" | "number";
  /** Which colour controls mean something for it. */
  colors: { background?: string; highlight?: string; highlight2?: string };
}

export const CAPTION_DESIGNS: Readonly<Record<CaptionDesignId, CaptionDesign>> = {
  headline: { id: "headline", pageWords: 7, keyWord: "always", colors: { highlight: "Box color", highlight2: "Second box color" } },
  tags: { id: "tags", pageWords: 4, keyWord: "strong", colors: { background: "Tag color", highlight: "Key word tag" } },
  stack: { id: "stack", pageWords: 5, keyWord: "always", colors: { highlight: "Key word color" } },
  behind: { id: "behind", pageWords: 7, keyWord: "always", backdrop: "word", colors: { highlight: "Big word color" } },
  list: { id: "list", pageWords: 4, keyWord: "strong", backdrop: "number", colors: { highlight: "Key word box", highlight2: "Number color" } },
  focus: { id: "focus", pageWords: 3, keyWord: "none", colors: {} },
};

export function getCaptionDesign(id: string | undefined): CaptionDesign | undefined {
  return id && Object.hasOwn(CAPTION_DESIGNS, id) ? CAPTION_DESIGNS[id as CaptionDesignId] : undefined;
}

/** Centre of the big word / number when it hasn't been moved (portrait), as a fraction of the height. */
export const DEFAULT_BACKDROP_Y = 0.18;

/** One piece of text, placed. Lengths in the layer's own pixels; `y` is the baseline. */
export interface TextRun {
  text: string;
  style: TextStyle;
  x: number;
  y: number;
  color: string;
  opacity: number;
  /** Horizontal stretch around `originX` (the box opening). */
  scaleX?: number;
  originX?: number;
  dy?: number;
  /** Blur radius. */
  blur?: number;
  box?: { x: number; y: number; width: number; height: number; color: string; shadow: number };
  stroke?: { color: string; width: number };
  shadow?: { dx: number; dy: number; blur: number; color: string };
}

export interface RunBlock {
  runs: TextRun[];
  width: number;
  height: number;
  /** How far runs may paint outside width x height (shadows, blur, tags). */
  bleed: number;
}

export interface CaptionDesignFrame extends RunBlock {
  /** The big layer: its centre in composition px. Drawn behind the person when a cutout is available. */
  backdrop?: RunBlock & { cx: number; cy: number; blendMode: "normal" | "difference" };
}

export interface CaptionDesignInput {
  design: CaptionDesign;
  style: CaptionStyleSettings;
  text: string;
  words?: readonly CaptionWordTiming[];
  /** Key word chosen by hand: index into the caption's words; -1 = none; undefined = automatic. */
  emphasis?: number;
  localSec: number;
  durationSec: number;
  comp: { width: number; height: number };
  measurer: TextMeasurer;
  /** Which caption of the track this is — drives the alternating colours. */
  index?: number;
  align?: "left" | "center" | "right";
  list?: ListEntry;
}

// ---------------------------------------------------------------------------
// WORDS: pages and key words
// ---------------------------------------------------------------------------

const bare = (w: string) => w.toLowerCase().replace(/^[^\p{L}\p{N}#]+|[^\p{L}\p{N}%]+$/gu, "");
const SENTENCE_END = /[.!?…]["'”’)\]]*$/;
const NUMBER_WORDS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
const BIG_NUMBERS = new Set([...NUMBER_WORDS.slice(1), "hundred", "thousand", "million", "billion", "zero", "double", "half", "twice"]);
const COMMON = new Set(
  "a about after again all also am an and any are around as at be because been before being but by can cannot could did do does doing down each even ever every for from get getting go going got had has have having he her here him his how i if in into is isn't it it's its just know let like make makes many me more most much my never no not now of off on one only or other our out over people really right said same say says she should so some something still such than that that's the their them then there these they thing things think this those through to too under until up us very want was way we were what when where which while who why will with without would you your doesn't don't didn't can't won't i'm we're you're they're i've".split(
    " ",
  ),
);

/** The word worth singling out of `words`, or -1. Numbers win, then the longest word that carries meaning. */
export function pickKeyWord(words: readonly string[], mode: CaptionDesign["keyWord"]): number {
  if (mode === "none" || words.length === 0) return -1;
  const clean = words.map(bare);
  const number = clean.findIndex((w) => /\d/.test(w) || BIG_NUMBERS.has(w));
  if (number >= 0) return number;
  let best = -1;
  clean.forEach((w, i) => {
    if (w && !COMMON.has(w) && (best < 0 || w.length > clean[best].length)) best = i;
  });
  if (mode === "strong") return best >= 0 && clean[best].length >= 5 ? best : -1;
  if (best >= 0) return best;
  // Only small words: the last one lands hardest ("this is it").
  for (let i = clean.length - 1; i >= 0; i--) if (clean[i]) return i;
  return -1;
}

/** Splits words into screens of at most `max`: at sentence ends first, then evenly (no lonely last word). Returns [from, to) ranges. */
export function pageRanges(words: readonly string[], max: number): [number, number][] {
  const out: [number, number][] = [];
  let from = 0;
  for (let i = 0; i < words.length; i++) {
    if (i < words.length - 1 && !SENTENCE_END.test(words[i])) continue;
    const n = i + 1 - from;
    const pages = Math.ceil(n / max);
    for (let p = 0; p < pages; p++) out.push([from + Math.round((n * p) / pages), from + Math.round((n * (p + 1)) / pages)]);
    from = i + 1;
  }
  return out;
}

export interface ListEntry {
  number: number;
  /** Leading words of the caption that ARE the number ("Two." / "Number two") — shown as the big number, not as text. */
  skip: number;
}

function listMarker(tokens: readonly string[]): { value: number; skip: number } | null {
  const read = (t: string | undefined): number | null => {
    if (!t) return null;
    const digits = /^#?(\d{1,2})[.):,]?$/.exec(t);
    if (digits) return Number(digits[1]);
    const w = bare(t);
    const i = NUMBER_WORDS.indexOf(w) >= 0 ? NUMBER_WORDS.indexOf(w) : ORDINALS.indexOf(w);
    return i >= 0 ? i + 1 : null;
  };
  const first = read(tokens[0]);
  if (first !== null) return { value: first, skip: 1 };
  if (/^(number|step|tip|reason|rule|way|no|point|mistake|lesson)$/.test(bare(tokens[0] ?? ""))) {
    const second = read(tokens[1]);
    if (second !== null) return { value: second, skip: 2 };
  }
  return null;
}

/**
 * Spoken lists: "One. Mirrors opposite windows. Two. Curtains…" -> the number each caption belongs to. Only a run that
 * really counts (1, then 2, …) is a list, so "three ways to…" or a stray "one big mirror" never shows a number. A
 * number stays up until its sentence ends.
 */
export function listNumbers(captions: readonly string[]): (ListEntry | undefined)[] {
  const tokens = captions.map((c) => c.split(/\s+/).filter(Boolean));
  const starts = new Map<number, { value: number; skip: number }>();
  let count = 0;
  tokens.forEach((t, i) => {
    const m = listMarker(t);
    if (m && m.value === count + 1) {
      count++;
      starts.set(i, m);
    }
  });
  const out: (ListEntry | undefined)[] = captions.map(() => undefined);
  if (count < 2) return out;
  let current: number | null = null;
  tokens.forEach((t, i) => {
    const s = starts.get(i);
    if (s) current = s.value;
    if (current === null) return;
    out[i] = { number: current, skip: s?.skip ?? 0 };
    const onlyMarker = !!s && t.length === s.skip;
    if (!onlyMarker && t.length > 0 && SENTENCE_END.test(t[t.length - 1])) current = null;
  });
  return out;
}

// ---------------------------------------------------------------------------
// LAYOUT
// ---------------------------------------------------------------------------

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const INK = "#0b0b0c";
/** Capital-letter height of the fonts the boxes are fitted to, in em. */
const CAP: Record<string, number> = { anton: 0.86, "archivo-black": 0.686, poppins: 0.7, geist: 0.71 };
const capOf = (family: string) => CAP[family] ?? 0.71;

/** Black or white, whichever reads on `hex`. */
export function readableOn(hex: string): string {
  const h = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join("") : hex.slice(1, 7);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 70 ? INK : "#ffffff";
}

interface Word {
  text: string;
  /** When it's said, seconds from the caption's start. */
  at: number;
  end: number;
  key: boolean;
}

export function layoutCaptionDesign(input: CaptionDesignInput): CaptionDesignFrame {
  const { design, style: s, comp, measurer, localSec: t, list } = input;
  // Sizes are authored for a 1080-px short side and follow the canvas, so a design looks the same in 4K.
  const F = (s.fontSize * Math.min(comp.width, comp.height)) / 1080;
  const maxW = s.maxWidth * comp.width;
  const align = input.align ?? s.textAlign;

  const timed = input.words?.filter((w) => w.text.trim());
  const source = timed?.length ? timed : spreadWords(input.text.split(/\s+/).filter(Boolean), 0, input.durationSec * 0.8);
  const skip = design.backdrop === "number" ? (list?.skip ?? 0) : 0;
  const all = source.slice(skip);
  const pages = pageRanges(all.map((w) => w.text), design.pageWords);
  let page = 0;
  while (page + 1 < pages.length && all[pages[page + 1][0]].start <= t) page++;
  const [from, to] = pages[page] ?? [0, 0];
  const shown = all.slice(from, to);
  const picked = input.emphasis === undefined ? undefined : input.emphasis - skip - from;
  const key = input.emphasis === -1 ? -1 : picked !== undefined && picked >= 0 && picked < shown.length ? picked : pickKeyWord(shown.map((w) => w.text), design.keyWord);
  const cased = (w: string) => (design.id === "stack" ? w.toLocaleLowerCase() : s.uppercase ? w.toLocaleUpperCase() : w);
  const words: Word[] = shown.map((w, i) => ({ text: cased(w.text.trim()), at: w.start, end: w.end, key: i === key }));

  const font = (size: number, patch: Partial<TextStyle> = {}): TextStyle => ({
    ...DEFAULT_TEXT_STYLE,
    fontFamily: s.fontFamily,
    fontWeight: s.fontWeight,
    fontStyle: s.italic ? "italic" : "normal",
    letterSpacing: (s.letterSpacing * size) / 100,
    ...patch,
    fontSize: size,
  });
  const width = (text: string, st: TextStyle) => measurer.measureWidth(text, st);
  /** 0 before a word is said, 1 once it has arrived. */
  const arrive = (w: Word, sec: number) => clamp01((t - w.at + 1e-6) / sec);
  const seq = (input.index ?? 0) + page;
  const highlight = s.highlightColor ?? "#ffffff";
  const highlight2 = s.highlightColor2 ?? highlight;

  /** Breaks words into lines no wider than maxW; `own` words always get a line of their own. */
  const wrap = <T extends { w: number; own?: boolean }>(items: T[], gap: number, limit = maxW): T[][] => {
    const lines: T[][] = [];
    let cur: T[] = [];
    let used = 0;
    for (const it of items) {
      if (cur.length && (it.own || cur[0].own || used + gap + it.w > limit)) {
        lines.push(cur);
        cur = [];
        used = 0;
      }
      used += (cur.length ? gap : 0) + it.w;
      cur.push(it);
    }
    if (cur.length) lines.push(cur);
    return lines;
  };
  /** Same number of lines as `wrap`, but evenly filled — no single word left over on the last one. */
  const wrapEven = <T extends { w: number }>(items: T[], gap: number): T[][] => {
    const lines = wrap(items, gap);
    if (lines.length < 2) return lines;
    let lo = Math.max(...items.map((i) => i.w));
    let hi = maxW;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      if (wrap(items, gap, mid).length <= lines.length) hi = mid;
      else lo = mid;
    }
    return wrap(items, gap, hi);
  };
  const startX = (lineW: number, blockW: number) => (align === "left" ? 0 : align === "right" ? blockW - lineW : (blockW - lineW) / 2);
  const lineWidth = (l: { w: number }[], gap: number) => l.reduce((n, i) => n + i.w, 0) + gap * Math.max(0, l.length - 1);
  const empty: CaptionDesignFrame = { runs: [], width: Math.max(1, F), height: Math.max(1, F), bleed: 0 };

  switch (design.id) {
    // -------------------------------------------------------------------------------------------------------------
    case "headline": {
      if (!words.length) return empty;
      const small = font(F);
      const gap = width(" ", small) + small.letterSpacing * 2;
      const keyAt = words.findIndex((w) => w.key);
      const measured = words.map((w) => ({ word: w, w: width(w.text, small) }));
      const before = wrapEven(keyAt < 0 ? measured : measured.slice(0, keyAt), gap);
      const after = keyAt < 0 ? [] : wrapEven(measured.slice(keyAt + 1), gap);
      const pitch = F * 1.45;

      let boxW = 0;
      let boxH = 0;
      let big: TextStyle | null = null;
      const padX = F * 0.95;
      const key = words[keyAt];
      const keyText = key?.text.replace(/[.,;:]+$/, "");
      if (key) {
        // As tall as the design allows; a long word gets smaller instead of leaving the frame.
        const cap = capOf("anton");
        const probe = font(100, { fontFamily: "anton", fontWeight: 400, fontStyle: "normal", letterSpacing: 0 });
        const size = Math.min((F * 5.1) / cap, ((maxW - padX * 2) / width(keyText, probe)) * 100);
        big = { ...probe, fontSize: size };
        boxW = width(keyText, big) + padX * 2;
        boxH = size * cap + F * 0.95;
      }
      const blockW = Math.max(boxW, ...before.map((l) => lineWidth(l, gap)), ...after.map((l) => lineWidth(l, gap)), 1);
      const runs: TextRun[] = [];
      const smallLines = (lines: typeof before, top: number) =>
        lines.forEach((line, i) => {
          let x = startX(lineWidth(line, gap), blockW);
          for (const it of line) {
            const e = easeOut(arrive(it.word, 0.18));
            runs.push({ text: it.word.text, style: small, x, y: top + i * pitch + F, color: s.color, opacity: e, dy: F * 0.35 * (1 - e), shadow: { dx: 0, dy: F * 0.05, blur: F * 0.18, color: "rgba(0,0,0,0.65)" } });
            x += it.w + gap;
          }
        });
      const topH = before.length ? before.length * pitch + F * 0.25 : 0;
      smallLines(before, 0);
      if (key && big) {
        const e = arrive(key, 0.24);
        const x = startX(boxW, blockW);
        runs.push({
          text: keyText,
          style: big,
          x: x + padX,
          y: topH + (boxH + big.fontSize * capOf("anton")) / 2,
          color: readableOn(seq % 2 === 1 ? highlight2 : highlight),
          opacity: e > 0 ? 1 : 0,
          scaleX: 0.35 + 0.65 * (1 - (1 - e) ** 5),
          originX: align === "right" ? x + boxW : align === "left" ? x : x + boxW / 2,
          box: { x, y: topH, width: boxW, height: boxH, color: seq % 2 === 1 ? highlight2 : highlight, shadow: 0 },
        });
      }
      const afterTop = topH + (key ? boxH + F * 0.35 : 0);
      smallLines(after, afterTop);
      return { runs, width: blockW, height: Math.max(1, afterTop + after.length * pitch), bleed: F };
    }

    // -------------------------------------------------------------------------------------------------------------
    case "tags":
    case "list": {
      const tags = design.id === "tags";
      const cap = capOf(s.fontFamily);
      const shadow = F * (tags ? 0.1 : 0.06);
      const items = words.map((w) => {
        const huge = tags && w.key && /\d/.test(w.text);
        const size = tags && w.key ? F * (huge ? 2.5 : 1.3) : F;
        const st = font(size);
        const boxed = tags || w.key;
        const pad = boxed ? size * (tags ? 0.27 : 0.24) : 0;
        return { word: w, st, size, boxed, pad, w: Math.min(width(w.text, st) + pad * 2, maxW), h: size * (tags ? 1.24 : 1.3), own: huge };
      });
      const gap = F * (tags ? 0.13 : 0.24);
      const lines = wrap(items, gap);
      const blockW = Math.max(1, ...lines.map((l) => lineWidth(l, gap)));
      const runs: TextRun[] = [];
      let y = 0;
      for (const line of lines) {
        const h = Math.max(...line.map((i) => i.h));
        let x = startX(lineWidth(line, gap), blockW);
        for (const it of line) {
          const e = easeOut(arrive(it.word, 0.15));
          const top = y + h - it.h;
          const fill = it.word.key ? highlight : s.backgroundColor;
          runs.push({
            text: it.word.text,
            style: it.st,
            x: x + it.pad,
            y: top + (it.h + it.size * cap) / 2,
            color: it.word.key ? readableOn(highlight) : s.color,
            opacity: e,
            dy: F * (tags ? 0.1 : 0.2) * (1 - e),
            ...(it.boxed ? { box: { x, y: top, width: it.w, height: it.h, color: fill, shadow } } : { shadow: { dx: shadow, dy: shadow, blur: 0, color: "#111111" } }),
          });
          x += it.w + gap;
        }
        y += h + F * (tags ? 0.2 : 0.12);
      }
      const frame: CaptionDesignFrame = { runs, width: blockW, height: Math.max(1, y - F * (tags ? 0.2 : 0.12)), bleed: F * 0.6 };
      if (!tags && list) {
        const short = Math.min(comp.width, comp.height);
        const st = font((short * 0.27) / cap, { letterSpacing: 0 });
        const text = String(list.number);
        const w = width(text, st);
        // It arrives with its own word and then stays while the point is being made.
        const e = list.skip > 0 ? easeOut(clamp01((t - (source[0]?.start ?? 0) + 1e-6) / 0.25)) : 1;
        frame.backdrop = {
          runs: [{ text, style: st, x: 0, y: short * 0.27, color: highlight2, opacity: e, shadow: { dx: 0, dy: short * 0.006, blur: short * 0.02, color: "rgba(0,0,0,0.35)" } }],
          width: Math.max(1, w),
          height: short * 0.27,
          bleed: short * 0.05,
          cx: comp.width * 0.93 - w / 2,
          cy: comp.height * (s.backdropY ?? (comp.height > comp.width ? 0.19 : 0.27)),
          blendMode: "normal",
        };
      }
      return words.length ? frame : { ...frame, ...empty };
    }

    // -------------------------------------------------------------------------------------------------------------
    case "stack": {
      const runs: TextRun[] = [];
      let y = 0;
      let blockW = 1;
      const rows = words.map((w) => {
        const text = w.text.replace(/[.,;:]+$/, "");
        const size = w.key ? F * 1.17 : F;
        let st = font(size, w.key ? { fontWeight: 900 } : {});
        const natural = width(text, st);
        if (natural > maxW) st = font((size * maxW) / natural, { fontWeight: st.fontWeight });
        const w2 = Math.min(natural, maxW);
        blockW = Math.max(blockW, w2);
        return { w, text, st, width: w2 };
      });
      for (const r of rows) {
        y += r.st.fontSize * s.lineHeight;
        runs.push({
          text: r.text,
          style: r.st,
          x: r.width,
          y: y - r.st.fontSize * 0.08,
          color: r.w.key ? highlight : s.color,
          opacity: arrive(r.w, 0.05) > 0 ? 1 : 0,
          stroke: { color: s.strokeColor, width: F * 0.026 },
          shadow: { dx: 0, dy: F * 0.02, blur: F * 0.09, color: "rgba(0,0,0,0.55)" },
        });
      }
      runs.forEach((r) => (r.x = startX(r.x, blockW)));
      return { runs, width: blockW, height: Math.max(1, y + F * 0.14), bleed: F * 0.4 };
    }

    // -------------------------------------------------------------------------------------------------------------
    case "behind": {
      const small = font(F);
      const gap = width(" ", small) + small.letterSpacing;
      const key = words.find((w) => w.key);
      const lines = wrapEven(words.filter((w) => !w.key).map((word) => ({ word, w: width(word.text, small) })), gap);
      const blockW = Math.max(1, ...lines.map((l) => lineWidth(l, gap)));
      const pitch = F * s.lineHeight;
      const runs: TextRun[] = [];
      lines.forEach((line, i) => {
        let x = startX(lineWidth(line, gap), blockW);
        for (const it of line) {
          runs.push({ text: it.word.text, style: small, x, y: i * pitch + F * 0.86, color: s.color, opacity: easeOut(arrive(it.word, 0.16)), shadow: { dx: 0, dy: F * 0.03, blur: F * 0.2, color: "rgba(0,0,0,0.4)" } });
          x += it.w + gap;
        }
      });
      const frame: CaptionDesignFrame = lines.length ? { runs, width: blockW, height: lines.length * pitch + F * 0.1, bleed: F * 0.5 } : { ...empty };
      if (key) {
        const text = key.text.replace(/[.,;:!?]+$/, "");
        const probe = font(100);
        const size = Math.min(((comp.width * 0.78) / width(text, probe)) * 100, comp.height * 0.24);
        const st = font(size);
        const m = measurer.fontMetrics?.(st) ?? { ascent: size * 0.88, descent: size * 0.22 };
        frame.backdrop = {
          runs: [{ text, style: st, x: 0, y: m.ascent, color: highlight, opacity: easeOut(arrive(key, 0.2)) }],
          width: width(text, st),
          height: m.ascent + m.descent,
          bleed: size * 0.05,
          cx: comp.width / 2,
          cy: comp.height * (s.backdropY ?? DEFAULT_BACKDROP_Y),
          // White "difference" = the picture's own colours, inverted inside the letters.
          blendMode: s.backdropSolid ? "normal" : "difference",
        };
      }
      return frame;
    }

    // -------------------------------------------------------------------------------------------------------------
    case "focus": {
      if (!words.length) return empty;
      const line = words.map((w) => w.text).join(" ");
      let st = font(F);
      const natural = width(line, st);
      if (natural > maxW) st = font((F * maxW) / natural);
      const size = st.fontSize;
      const total = width(line, st);
      const runs: TextRun[] = [];
      let offset = 0;
      let seen = 0;
      for (const w of words) {
        const letters = Array.from(w.text);
        const span = Math.min(0.45, Math.max(0.12, (w.end - w.at) * 0.8));
        let done = "";
        const left = width(line.slice(0, offset) + w.text, st) - width(w.text, st);
        letters.forEach((ch, i) => {
          const p = clamp01((t - (w.at + (span * i) / letters.length) + 0.06) / 0.26);
          // Letter positions come from the whole word, so kerning is kept.
          const x = left + (done ? width(done + ch, st) - width(ch, st) : 0);
          done += ch;
          if (p > 0) runs.push({ text: ch, style: st, x, y: size * 0.98, color: s.color, opacity: Math.min(1, p * 1.25), blur: size * 0.17 * (1 - easeOut(p)) });
          seen = Math.max(seen, (x + width(ch, st)) * easeOut(Math.min(1, p * 1.6)));
        });
        offset += w.text.length + 1;
      }
      // The line stays centred on what can be read so far.
      const shift = align === "center" ? (total - Math.min(total, seen)) / 2 : align === "right" ? total - Math.min(total, seen) : 0;
      if (shift > 0) runs.forEach((r) => (r.x += shift));
      return { runs, width: Math.max(1, total), height: size * 1.25, bleed: size * 0.8 };
    }
  }
}
