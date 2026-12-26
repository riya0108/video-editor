import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import type { CaptionPreset } from "../../../../lib/captions/caption-model";
import { getCaptionDesign, layoutCaptionDesign, type CaptionDesignId, type RunBlock } from "../../../../lib/captions/caption-designs";
import { createCanvasTextMeasurer, type TextMeasurer } from "../../../../lib/composition/text-layout";
import { drawTextRuns } from "../../../../lib/composition/draw";
import { cssFontString } from "../../../../lib/text/font-registry";

/**
 * A caption design in the gallery, drawn by the SAME layout and draw code as the canvas and the export, so the tile
 * is what you get. Still until hovered or focused, then it plays.
 */
const SAMPLES: Record<CaptionDesignId, string> = {
  headline: "I tried five ways to",
  tags: "we saved 40% today",
  stack: "say it louder now",
  behind: "Focus comes before speed",
  list: "Open every window",
  focus: "words that land",
};
const STEP = 0.34;
const W = 320;
const H = 196;

let shared: TextMeasurer | null = null;

export default function CaptionDesignTile({ preset, active, onPick }: { preset: CaptionPreset; active: boolean; onPick: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(false);
  const design = getCaptionDesign(preset.style.design)!;

  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const measurer = (shared ??= createCanvasTextMeasurer());
    const words = SAMPLES[design.id].split(" ").map((text, i) => ({ text, start: i * STEP, end: (i + 1) * STEP }));
    const total = words.length * STEP;
    const comp = { width: 1080, height: Math.round((1080 * H) / W) };
    // The whole frame shrinks to a tile here, so letters are enlarged to stay readable.
    const zoom = design.backdrop ? 1.75 : 1.5;
    const style = { ...preset.style, fontSize: preset.style.fontSize * zoom * (1080 / comp.height) };

    const paint = (t: number): Set<string> => {
      const frame = layoutCaptionDesign({ design, style, text: "", words, localSec: t, durationSec: total, comp, measurer, index: 0, ...(design.id === "list" ? { list: { number: 2, skip: 0 } } : {}) });
      const fonts = new Set<string>();
      const block = (b: RunBlock, cx: number, cy: number, k: number) => {
        ctx.setTransform(k, 0, 0, k, cx - (b.width * k) / 2, cy - (b.height * k) / 2);
        b.runs.forEach((r) => fonts.add(cssFontString({ ...r.style, fontSize: 16 })));
        drawTextRuns(ctx, b.runs, ctx.getTransform());
        ctx.setTransform(1, 0, 0, 1, 0, 0);
      };
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const wall = ctx.createLinearGradient(0, 0, W, H);
      wall.addColorStop(0, "#3b4252");
      wall.addColorStop(1, design.id === "behind" ? "#a5673a" : "#171a21");
      ctx.fillStyle = wall;
      ctx.fillRect(0, 0, W, H);
      const k = W / comp.width;
      if (frame.backdrop) {
        const b = frame.backdrop;
        ctx.globalCompositeOperation = b.blendMode === "difference" ? "difference" : "source-over";
        block(b, b.cx * k, design.id === "behind" ? 44 : 62, design.id === "list" ? k * 1.5 : k);
        ctx.globalCompositeOperation = "source-over";
        // A stand-in speaker, so it's clear the big word goes behind them.
        ctx.fillStyle = "#0d1016";
        ctx.beginPath();
        ctx.ellipse(W / 2, 74, 25, 31, 0, 0, Math.PI * 2);
        ctx.roundRect(W / 2 - 66, 112, 132, H, 44);
        ctx.fill();
        block(frame, design.id === "list" ? 18 + (frame.width * k) / 2 : W / 2, 148, k);
      } else {
        const fit = Math.min(k * 1.2, (W * 0.86) / frame.width, (H * 0.82) / frame.height);
        block(frame, W / 2, H / 2, fit);
      }
      return fonts;
    };

    let raf = 0;
    let alive = true;
    const still = () => paint(total + 1);
    // Canvas text doesn't load web fonts by itself.
    void Promise.all([...still()].map((f) => document.fonts.load(f).catch(() => []))).then(() => {
      if (!alive) return;
      measurer.invalidate?.();
      if (!playing || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return void still();
      const t0 = performance.now();
      const loop = () => {
        paint(((performance.now() - t0) / 1000) % (total + 1));
        raf = requestAnimationFrame(loop);
      };
      loop();
    });
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
  }, [design, preset, playing]);

  return (
    <button
      type="button"
      onClick={onPick}
      onMouseEnter={() => setPlaying(true)}
      onMouseLeave={() => setPlaying(false)}
      onFocus={() => setPlaying(true)}
      onBlur={() => setPlaying(false)}
      aria-pressed={active}
      title={`Apply the "${preset.label}" caption style`}
      className={`flex flex-col overflow-hidden rounded-xl border text-left transition-colors ${active ? "border-primary-500 ring-2 ring-primary-500/40" : "border-(--color-border) hover:border-primary-400"}`}
      data-testid={`caption-template-${preset.id}`}
    >
      <canvas ref={canvas} width={W} height={H} className="block w-full" aria-hidden="true" />
      <span className="flex w-full items-center justify-between gap-1 bg-(--color-surface) px-2 py-1.5">
        <span className="truncate text-[11px] font-medium">{preset.label}</span>
        {active && <Check className="h-3.5 w-3.5 shrink-0 text-primary-500" />}
      </span>
    </button>
  );
}
