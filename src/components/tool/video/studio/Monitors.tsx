import { useEffect, useRef, useState } from "react";
import type { AudioPlaybackEngine } from "../../../../lib/audio/playback";

/** AUDIO METERS and VIDEO SCOPES. Both only look at what's already playing or drawn; neither changes it. */

const DB_MARKS = [0, -6, -12, -18, -24, -36, -48];
const pos = (db: number) => Math.max(0, Math.min(1, (db + 54) / 54));

export function AudioMeters({ player, playing }: { player: AudioPlaybackEngine | null; playing: boolean }) {
  const bars = useRef<(HTMLDivElement | null)[]>([]);
  const holds = useRef<(HTMLDivElement | null)[]>([]);
  const [clipped, setClipped] = useState(false);
  useEffect(() => {
    if (playing) setClipped(false);
    let raf = 0;
    const level = [0, 0];
    const hold = [0, 0];
    let last = performance.now();
    const draw = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const peaks = playing ? (player?.levels() ?? [0, 0]) : [0, 0];
      peaks.forEach((p, ch) => {
        const v = pos(p > 0 ? 20 * Math.log10(p) : -99);
        level[ch] = Math.max(v, level[ch] - dt * 0.9); // fast up, slow down: readable without flicker
        hold[ch] = Math.max(v, hold[ch] - dt * 0.18);
        if (p > 1) setClipped(true);
        const bar = bars.current[ch];
        const mark = holds.current[ch];
        if (bar) bar.style.clipPath = `inset(${(1 - level[ch]) * 100}% 0 0 0)`;
        if (mark) mark.style.bottom = `${hold[ch] * 100}%`;
      });
      if (playing || level[0] > 0.001 || level[1] > 0.001) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [player, playing]);
  return (
    <div className="flex h-full w-[58px] flex-col gap-1 px-2 py-2" aria-label="Audio levels" role="img" data-testid="audio-meters">
      <div className={`h-1.5 rounded-[1px] ${clipped ? "bg-danger-500" : "bg-(--color-border)"}`} title={clipped ? "The mix went above 0 dB — lower a clip's volume" : "Lights up if the mix is too loud"} />
      <div className="relative flex min-h-0 flex-1 gap-[3px] pr-5">
        {[0, 1].map((ch) => (
          <div key={ch} className="relative flex-1 overflow-hidden rounded-[1px] bg-(--studio-well)">
            <div ref={(el) => void (bars.current[ch] = el)} className="absolute inset-0 bg-[linear-gradient(to_top,oklch(62%_.15_150)_0%,oklch(70%_.16_140)_66%,oklch(82%_.17_90)_80%,oklch(63%_.22_25)_100%)]" style={{ clipPath: "inset(100% 0 0 0)" }} />
            <div ref={(el) => void (holds.current[ch] = el)} className="absolute inset-x-0 h-px bg-white/80" style={{ bottom: 0 }} />
          </div>
        ))}
        {DB_MARKS.map((db) => (
          <span key={db} className="absolute right-0 translate-y-1/2 font-mono text-[9px] leading-none text-(--color-text-faint)" style={{ bottom: `${pos(db) * 100}%` }}>
            {db}
          </span>
        ))}
      </div>
    </div>
  );
}

type ScopeKind = "parade" | "waveform" | "vector" | "histogram";
const SCOPES: { id: ScopeKind; label: string; hint: string }[] = [
  { id: "waveform", label: "Waveform", hint: "Brightness from left to right. Top is white, bottom is black." },
  { id: "parade", label: "RGB", hint: "Red, green and blue side by side. Level tops mean neutral whites." },
  { id: "vector", label: "Vector", hint: "Colour strength and direction. Skin sits near the diagonal line." },
  { id: "histogram", label: "Histogram", hint: "How many dark, middle and bright pixels there are." },
];
const W = 288;
const H = 128;
const SW = 144;
const SH = 81;

/** Draws one scope from RGBA pixels. Exported for its test. */
export function plotScope(kind: ScopeKind, px: Uint8ClampedArray, sw: number, sh: number, w: number, h: number): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(w * h * 4);
  const add = (x: number, y: number, r: number, g: number, b: number) => {
    const xi = x | 0;
    const yi = y | 0;
    if (xi < 0 || yi < 0 || xi >= w || yi >= h) return;
    const i = (yi * w + xi) * 4;
    out[i] += r;
    out[i + 1] += g;
    out[i + 2] += b;
    out[i + 3] = 255;
  };
  if (kind === "histogram") {
    const bins = [new Float32Array(256), new Float32Array(256), new Float32Array(256)];
    for (let i = 0; i < px.length; i += 4) for (let c = 0; c < 3; c++) bins[c][px[i + c]]++;
    // The very ends hold clipped pixels and would flatten everything else, so they don't set the scale.
    const max = Math.max(1, ...bins.flatMap((b) => [...b.subarray(2, 254)]));
    for (let x = 0; x < w; x++) {
      const v = Math.floor((x / w) * 256);
      for (let c = 0; c < 3; c++) {
        const top = h - Math.min(h, Math.sqrt(bins[c][v] / max) * h);
        for (let y = Math.floor(top); y < h; y++) add(x, y, c === 0 ? 190 : 20, c === 1 ? 190 : 20, c === 2 ? 210 : 20);
      }
    }
    return out;
  }
  for (let y = 0; y < sh; y++)
    for (let x = 0; x < sw; x++) {
      const i = (y * sw + x) * 4;
      const [r, g, b] = [px[i], px[i + 1], px[i + 2]];
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (kind === "waveform") add((x / sw) * w, (1 - luma / 255) * (h - 1), 26, 44, 34);
      else if (kind === "parade") {
        const lane = w / 3;
        add((x / sw) * (lane - 4), (1 - r / 255) * (h - 1), 64, 14, 14);
        add(lane + (x / sw) * (lane - 4), (1 - g / 255) * (h - 1), 14, 58, 20);
        add(2 * lane + (x / sw) * (lane - 4), (1 - b / 255) * (h - 1), 18, 30, 72);
      } else {
        const cb = (b - luma) / 1.8556;
        const cr = (r - luma) / 1.5748;
        const k = (h / 2 - 2) / 128;
        add(w / 2 + cb * k, h / 2 - cr * k, 20 + r / 5, 20 + g / 5, 20 + b / 5);
      }
    }
  return out;
}

/** `frame` returns the picture on the canvas right now; `version` changes whenever it was redrawn. */
export function Scopes({ frame, version }: { frame: () => CanvasImageSource | null; version: () => number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [kind, setKind] = useState<ScopeKind>("waveform");
  useEffect(() => {
    const small = document.createElement("canvas");
    small.width = SW;
    small.height = SH;
    const sctx = small.getContext("2d", { willReadFrequently: true });
    let seen = -1;
    const tick = () => {
      const src = frame();
      const ctx = ref.current?.getContext("2d");
      const v = version();
      if (!src || !ctx || !sctx || v === seen) return;
      seen = v;
      try {
        sctx.fillStyle = "#000";
        sctx.fillRect(0, 0, SW, SH);
        sctx.drawImage(src, 0, 0, SW, SH);
        ctx.putImageData(new ImageData(plotScope(kind, sctx.getImageData(0, 0, SW, SH).data, SW, SH, W, H), W, H), 0, 0);
      } catch {
        /* a frame that can't be read back leaves the last picture up */
      }
    };
    tick();
    const t = setInterval(tick, 120);
    return () => clearInterval(t);
  }, [kind, frame, version]);
  return (
    <div data-testid="scopes">
      <div className="mb-1.5 flex gap-0.5" role="tablist" aria-label="Scope">
        {SCOPES.map((s) => (
          <button key={s.id} type="button" role="tab" aria-selected={kind === s.id} title={s.hint} onClick={() => setKind(s.id)} className={`rounded-[4px] px-2 py-1 text-[11px] ${kind === s.id ? "bg-(--studio-hover) text-(--color-text)" : "text-(--color-text-muted) hover:text-(--color-text)"}`}>
            {s.label}
          </button>
        ))}
      </div>
      <div className="relative overflow-hidden rounded-[4px] bg-black">
        <canvas ref={ref} width={W} height={H} className="block w-full" style={{ aspectRatio: `${W}/${H}` }} aria-label={`${kind} scope`} />
        {kind === "vector" ? (
          <svg viewBox={`0 0 ${W} ${H}`} className="pointer-events-none absolute inset-0 h-full w-full text-white/25" fill="none" stroke="currentColor">
            <circle cx={W / 2} cy={H / 2} r={H / 2 - 3} />
            <circle cx={W / 2} cy={H / 2} r={H / 4} />
            <line x1={W / 2} y1={H / 2} x2={W / 2 - 34} y2={H / 2 - 52} className="text-white/50" />
          </svg>
        ) : (
          <div className="pointer-events-none absolute inset-0 flex flex-col justify-between" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} className="h-px bg-white/12" />
            ))}
          </div>
        )}
      </div>
      <p className="mt-1.5 text-[11px] text-(--color-text-faint)">{SCOPES.find((s) => s.id === kind)!.hint}</p>
    </div>
  );
}
