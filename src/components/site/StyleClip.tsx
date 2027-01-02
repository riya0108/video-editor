import { useEffect, useRef, type CSSProperties } from "react";
import ShowClip, { type Play } from "./ShowClip";
import { CAPTION_PRESETS, type CaptionPreset } from "../../lib/captions/caption-model";
import { getCaptionDesign, layoutCaptionDesign, type CaptionDesignId, type RunBlock } from "../../lib/captions/caption-designs";
import { createCanvasTextMeasurer, type TextMeasurer } from "../../lib/composition/text-layout";
import { drawTextRuns } from "../../lib/composition/draw";
import { cssFontString } from "../../lib/text/font-registry";
import { TEXT_FONTS } from "../../lib/ffmpeg/fonts";
import { CLIP_SEC, clipWords, styleClip } from "../../lib/site/showcase";

/** A CAPTION STYLE on its own clip: the words come in as the clip plays. */
export default function StyleClip({ preset, play }: { preset: CaptionPreset; play?: Play }) {
  const clip = styleClip(preset.id, CAPTION_PRESETS.indexOf(preset));
  return (
    <ShowClip show={{ clip }} play={play}>
      {preset.style.design ? <DesignText preset={preset} /> : <PlainText preset={preset} words={clipWords(clip)} />}
    </ShowClip>
  );
}

/** The simple styles: one block of text, moved by the same --t as the rest of the tile. */
function PlainText({ preset, words }: { preset: CaptionPreset; words: string[] }) {
  const s = preset.style;
  const size = Math.min(19, Math.max(10.5, (s.fontSize / 1080) * 190));
  const anim = s.animation ?? "none";
  const byWord = anim === "word-reveal" || anim === "word-single";
  const alpha = Math.round(s.backgroundOpacity * 255).toString(16).padStart(2, "0");
  const block: CSSProperties = {
    fontFamily: TEXT_FONTS.find((f) => f.id === s.fontFamily)?.cssFontFamily,
    fontWeight: s.fontWeight,
    fontStyle: s.italic ? "italic" : undefined,
    fontSize: `${size}cqw`,
    letterSpacing: s.letterSpacing ? `${s.letterSpacing / 10}cqw` : undefined,
    textTransform: s.uppercase ? "uppercase" : undefined,
    textAlign: s.textAlign,
    color: s.color,
    background: s.background ? s.backgroundColor + alpha : undefined,
    padding: s.background ? `${s.padding / 7}cqw ${s.padding / 4}cqw` : undefined,
    borderRadius: s.background ? `${s.borderRadius / 6}cqw` : undefined,
    WebkitTextStroke: s.stroke ? `${s.strokeWidth / 3.4}cqw ${s.strokeColor}` : undefined,
    textShadow: s.shadow ? "0 .6cqw 2.5cqw rgb(0 0 0 / .75)" : undefined,
    animationName: byWord || anim === "none" ? undefined : `sd-${anim}`,
  };
  const place: CSSProperties = s.anchor === "top" ? { top: "7%" } : s.y < 0.8 ? { top: `${s.y * 100}%`, translate: "0 -50%" } : { bottom: "15%" };
  return (
    <span className="sd-caption" style={{ ...place, justifyContent: s.textAlign === "left" ? "start" : "center" }}>
      <span className={byWord ? undefined : "sd-a"} style={block} data-single={anim === "word-single" || undefined}>
        {words.map((w, i) => (
          <span key={i} className={byWord ? "sd-a" : undefined} style={byWord ? { animationName: `sd-${anim === "word-single" ? "only" : "in"}${i + 1}` } : undefined}>{w} </span>
        ))}
      </span>
    </span>
  );
}

const SAMPLES: Record<CaptionDesignId, string> = {
  headline: "I tried five ways to",
  tags: "we saved 40% today",
  stack: "say it louder now",
  behind: "Focus comes before speed",
  list: "Open every window",
  focus: "words that land",
};
const W = 360;
const H = 640;
const COMP = { width: 1080, height: 1920 };
let shared: TextMeasurer | null = null;

/**
 * The word-by-word designs, drawn by the SAME layout and draw code as the editor and the export. Designs with a big word
 * behind the person play on a "cut-" clip, whose right half is the mask of the person.
 */
function DesignText({ preset }: { preset: CaptionPreset }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    const tile = el?.closest<HTMLElement>(".sd");
    if (!ctx || !tile) return;
    const design = getCaptionDesign(preset.style.design)!;
    const measurer = (shared ??= createCanvasTextMeasurer());
    const list = SAMPLES[design.id].split(" ");
    const step = 1.55 / list.length;
    const words = list.map((text, i) => ({ text, start: 0.15 + i * step, end: 0.15 + (i + 1) * step }));
    const style = { ...preset.style, fontSize: preset.style.fontSize * (design.backdrop ? 1.3 : 1.45) };
    const k = W / COMP.width;
    const person = design.backdrop ? Object.assign(document.createElement("canvas"), { width: W, height: H }).getContext("2d", { willReadFrequently: true }) : null;
    const mask = design.backdrop ? Object.assign(document.createElement("canvas"), { width: W, height: H }).getContext("2d", { willReadFrequently: true }) : null;

    const paint = (t: number): Set<string> => {
      const frame = layoutCaptionDesign({ design, style, text: "", words, localSec: t, durationSec: CLIP_SEC, comp: COMP, measurer, index: 0, ...(design.id === "list" ? { list: { number: 2, skip: 0 } } : {}) });
      const fonts = new Set<string>();
      const block = (b: RunBlock, cx: number, cy: number, scale: number) => {
        ctx.setTransform(scale, 0, 0, scale, cx - (b.width * scale) / 2, cy - (b.height * scale) / 2);
        b.runs.forEach((r) => fonts.add(cssFontString({ ...r.style, fontSize: 16 })));
        drawTextRuns(ctx, b.runs, ctx.getTransform());
        ctx.setTransform(1, 0, 0, 1, 0, 0);
      };
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, W, H);
      if (frame.backdrop && person && mask) {
        const video = tile.querySelector("video");
        const img = tile.querySelector("img");
        const src = video && video.readyState >= 2 && video.style.opacity === "1" ? video : img?.complete && img.naturalWidth ? img : null;
        if (src) {
          const sw = src instanceof HTMLVideoElement ? src.videoWidth : src.naturalWidth;
          const sh = src instanceof HTMLVideoElement ? src.videoHeight : src.naturalHeight;
          person.drawImage(src, 0, 0, sw / 2, sh, 0, 0, W, H);
          mask.drawImage(src, sw / 2, 0, sw / 2, sh, 0, 0, W, H);
          ctx.drawImage(person.canvas, 0, 0);
        }
        const b = frame.backdrop;
        ctx.globalCompositeOperation = b.blendMode === "difference" ? "difference" : "source-over";
        block(b, b.cx * k, b.cy * k, k);
        ctx.globalCompositeOperation = "source-over";
        if (src) {
          const p = person.getImageData(0, 0, W, H);
          const m = mask.getImageData(0, 0, W, H).data;
          for (let i = 0; i < m.length; i += 4) p.data[i + 3] = m[i];
          person.putImageData(p, 0, 0);
          ctx.drawImage(person.canvas, 0, 0);
        }
      }
      const fit = Math.min(k, (W * 0.9) / frame.width, (H * 0.4) / frame.height);
      const left = preset.style.textAlign === "left";
      block(frame, left ? W * 0.06 + (frame.width * fit) / 2 : W / 2, H * Math.min(preset.style.y, 0.7), fit);
      return fonts;
    };

    let raf = 0;
    let alive = true;
    let last = -1;
    const loop = () => {
      const t = Number(tile.style.getPropertyValue("--t")) * CLIP_SEC;
      if (t !== last) paint((last = t));
      raf = requestAnimationFrame(loop);
    };
    const again = () => {
      last = -1;
    };
    const img = tile.querySelector("img");
    img?.addEventListener("load", again);
    // Canvas text doesn't load web fonts by itself.
    void Promise.all([...paint(CLIP_SEC)].map((f) => document.fonts.load(f).catch(() => []))).then(() => {
      if (!alive) return;
      measurer.invalidate?.();
      loop();
    });
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      img?.removeEventListener("load", again);
    };
  }, [preset]);

  return <canvas ref={canvas} width={W} height={H} className="absolute inset-0 h-full w-full" />;
}
