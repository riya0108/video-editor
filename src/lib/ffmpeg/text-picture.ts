import type { CaptionCue, CaptionStyle } from "../captions/types";
import { contrastTextColor } from "../captions/contrast-color";
import type { ContentBox } from "./text-position";

/**
 * Text that ffmpeg's drawtext can't write. Its bundled fonts hold Western European letters only (no Hindi, Tamil, Arabic,
 * Chinese, not even ₹) and this build can't join letters the way Indian and Arabic scripts need, so such text came out as
 * empty boxes. The browser has fonts and shaping for all of them: it draws the text into a transparent, frame-sized picture,
 * which ffmpeg lays over the video.
 */

/** Every character all the bundled fonts have in common (read from their cmap tables), plus line breaks. */
const DRAWTEXT_CAN = /^[\n\r\t\x20-\x7e\xa0-\xac\xae-\xb4\xb6-\xff\u0131\u0152\u0153\u02c6\u02da\u02dc\u2013\u2014\u2018-\u201a\u201c-\u201e\u2022\u2026\u2039\u203a\u2044\u20ac\u2212]*$/;

export function needsTextPicture(text: string): boolean {
  return !DRAWTEXT_CAN.test(text);
}

const EDGE_MARGIN = 16;
const LINE_HEIGHT = 1.35;

/** Splits text into lines no wider than `maxWidth`, breaking between words. `measure` gives a line's width. */
export function wrapWords(words: string[], maxWidth: number, measure: (line: string) => number): string[][] {
  const lines: string[][] = [];
  for (const word of words) {
    const line = lines[lines.length - 1];
    if (line && measure([...line, word].join(" ")) <= maxWidth) line.push(word);
    else lines.push([word]);
  }
  return lines;
}

export interface TextPictureStyle {
  cssFontFamily: string;
  weight: number;
  fontSize: number;
  /** One colour, or several for a left-to-right gradient. */
  colors: string[];
  background?: { color: string; opacity: number };
  outline?: { color: string; width: number };
  shadow?: { color: string };
  glow?: string;
  /** Anchor point (the middle of the text) as a percent of `box`. */
  x: number;
  y: number;
}

/** The word being spoken right now. */
interface Highlight {
  index: number;
  color: string;
  boxColor?: string;
}

export async function drawTextPicture(text: string, style: TextPictureStyle, width: number, height: number, box?: ContentBox, highlight?: Highlight): Promise<Blob> {
  const area = box ?? { x: 0, y: 0, w: width, h: height };
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  const font = (size: number) => `${style.weight} ${size}px ${style.cssFontFamily}`;
  await document.fonts.load(font(style.fontSize), text).catch(() => {});

  const words = text.trim().split(/\s+/);
  const maxWidth = area.w - 2 * EDGE_MARGIN;
  let size = style.fontSize;
  ctx.font = font(size);
  const widest = Math.max(...words.map((w) => ctx.measureText(w).width));
  if (widest > maxWidth) {
    size = Math.max(1, Math.floor((size * maxWidth) / widest));
    ctx.font = font(size);
  }
  const measure = (line: string) => ctx.measureText(line).width;
  const lines = wrapWords(words, maxWidth, measure);
  const lineHeight = size * LINE_HEIGHT;
  const blockW = Math.max(...lines.map((l) => measure(l.join(" "))));
  const blockH = lines.length * lineHeight;
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
  const left = clamp(area.x + (area.w * style.x) / 100 - blockW / 2, area.x + EDGE_MARGIN, area.x + area.w - blockW - EDGE_MARGIN);
  const top = clamp(area.y + (area.h * style.y) / 100 - blockH / 2, area.y + EDGE_MARGIN, area.y + area.h - blockH - EDGE_MARGIN);

  if (style.background) {
    ctx.globalAlpha = style.background.opacity;
    ctx.fillStyle = style.background.color;
    ctx.fillRect(left - EDGE_MARGIN, top - EDGE_MARGIN / 2, blockW + 2 * EDGE_MARGIN, blockH + EDGE_MARGIN);
    ctx.globalAlpha = 1;
  }

  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  let fill: string | CanvasGradient = style.colors[0];
  if (style.colors.length > 1) {
    const gradient = ctx.createLinearGradient(left, 0, left + blockW, 0);
    style.colors.forEach((c, i) => gradient.addColorStop(i / (style.colors.length - 1), c));
    fill = gradient;
  }

  let wordIndex = 0;
  lines.forEach((line, row) => {
    const content = line.join(" ");
    const x = left + (blockW - measure(content)) / 2;
    const y = top + (row + 0.5) * lineHeight;
    const paint = (t: string, px: number, color: string | CanvasGradient) => {
      if (style.outline) {
        ctx.strokeStyle = style.outline.color;
        ctx.lineWidth = style.outline.width * 2;
        ctx.strokeText(t, px, y);
      }
      ctx.fillStyle = color;
      ctx.fillText(t, px, y);
    };
    ctx.save();
    if (style.glow) {
      ctx.shadowColor = style.glow;
      ctx.shadowBlur = size * 0.35;
    } else if (style.shadow) {
      ctx.shadowColor = style.shadow.color;
      ctx.shadowOffsetX = 3;
      ctx.shadowOffsetY = 3;
    }
    paint(content, x, fill);
    ctx.restore();

    line.forEach((word, i) => {
      if (highlight && wordIndex === highlight.index) {
        const wx = x + measure(line.slice(0, i).join(" ") + (i > 0 ? " " : ""));
        if (highlight.boxColor) {
          ctx.fillStyle = highlight.boxColor;
          ctx.fillRect(wx - 10, y - lineHeight / 2, measure(word) + 20, lineHeight);
        }
        paint(word, wx, highlight.color);
      }
      wordIndex++;
    });
  });

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't draw the text."))), "image/png"));
}

export interface CaptionMoment {
  start: number;
  end: number;
  /** null = no caption on screen. */
  cue: CaptionCue | null;
  /** Index of the word being spoken, -1 for none. */
  word: number;
}

/** Cuts the caption timeline into stretches during which the picture doesn't change, silence included. */
export function captionMoments(cues: CaptionCue[], karaoke: boolean): CaptionMoment[] {
  const moments: CaptionMoment[] = [];
  let now = 0;
  const push = (end: number, cue: CaptionCue | null, word: number) => {
    if (end - now < 0.001) return;
    moments.push({ start: now, end, cue, word });
    now = end;
  };
  for (const cue of [...cues].sort((a, b) => a.start - b.start)) {
    push(cue.start, null, -1);
    // Only when the timed words are the words of the text: after an edit they may not be.
    const timed = karaoke && cue.words?.length === cue.text.trim().split(/\s+/).length ? cue.words : [];
    timed.forEach((w, i) => {
      push(Math.min(w.start, cue.end), cue, -1);
      push(Math.min(w.end, cue.end), cue, i);
    });
    push(cue.end, cue, -1);
  }
  return moments;
}

/**
 * All captions as one slideshow input (ffmpeg's concat list), so any number of them costs a single input. Lay its video over
 * the frame at 0:0 with CAPTION_OVERLAY.
 */
export async function captionPictures(
  cues: CaptionCue[],
  style: CaptionStyle,
  cssFontFamily: string,
  width: number,
  height: number,
  box?: ContentBox,
): Promise<{ inputs: { name: string; data: Blob }[]; listName: string }> {
  const blank = document.createElement("canvas");
  blank.width = width;
  blank.height = height;
  const blankPng = await new Promise<Blob>((resolve, reject) => blank.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't draw the captions."))), "image/png"));
  const inputs = [{ name: "caption_blank.png", data: blankPng }];
  const lines = ["ffconcat version 1.0"];
  const moments = captionMoments(cues, style.karaoke);
  for (const [i, m] of moments.entries()) {
    let name = "caption_blank.png";
    if (m.cue) {
      name = `caption_${i}.png`;
      const text = style.uppercase ? m.cue.text.toLocaleUpperCase() : m.cue.text;
      const picture = await drawTextPicture(
        text,
        {
          cssFontFamily,
          weight: 600,
          fontSize: m.cue.fontSize ?? style.fontSize,
          colors: style.gradient.length > 0 ? style.gradient : [style.color],
          background: style.background ? { color: style.backgroundColor, opacity: style.backdropBlur ? 0.35 : 0.65 } : undefined,
          outline: style.outline ? { color: style.outlineColor, width: style.strokeWidth } : undefined,
          shadow: style.shadow ? { color: "rgba(0,0,0,0.55)" } : undefined,
          glow: style.glow ? style.glowColor : undefined,
          x: style.x,
          y: style.y,
        },
        width,
        height,
        box,
        m.word >= 0
          ? { index: m.word, color: style.wordBox ? contrastTextColor(style.highlightColor) : style.highlightColor, boxColor: style.wordBox ? style.highlightColor : undefined }
          : undefined,
      );
      inputs.push({ name, data: picture });
    }
    lines.push(`file ${name}`, `duration ${(m.end - m.start).toFixed(3)}`);
  }
  lines.push("file caption_blank.png");
  inputs.push({ name: "captions.txt", data: new Blob([lines.join("\n")]) });
  return { inputs, listName: "captions.txt" };
}

export const CAPTION_LIST_ARGS = ["-f", "concat", "-safe", "0"];
