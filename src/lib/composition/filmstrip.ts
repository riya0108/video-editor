import type { MediaFrameProvider } from "./media-frame-provider";

/**
 * FILMSTRIPS — the small pictures along video clips on the timeline. Each source gets its own hidden <video> that
 * seeks through a fixed grid of times, only for tiles that are actually on screen, and never while the project is
 * playing (a second decoder would steal time from the picture). Purely decorative: nothing here reaches an export.
 */

const TILE_H = 96;
const MAX_TILES = 160;
const SEEK_TIMEOUT_MS = 4000;

interface Strip {
  url: string;
  step: number;
  count: number;
  aspect: number | null;
  tiles: Map<number, HTMLCanvasElement>;
  wanted: Set<number>;
  busy: boolean;
  failed: boolean;
}

/** Seconds between tiles: every half second for short clips, spread out so a long video still needs at most MAX_TILES. */
export function tileStep(durationSec: number): number {
  return Math.max(0.5, durationSec / MAX_TILES);
}

export class FilmstripStore {
  private readonly strips = new Map<string, Strip>();
  private readonly listeners = new Set<() => void>();
  private paused = false;
  private disposed = false;

  constructor(private readonly provider: Pick<MediaFrameProvider, "thumbnailSource">) {}

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (!paused) for (const s of this.strips.values()) void this.work(s);
  }

  dispose(): void {
    this.disposed = true;
    this.strips.clear();
    this.listeners.clear();
  }

  /** The picture nearest `sec`, asking for the exact tile when it isn't there yet. Width/height give the tile's shape. */
  tile(sourceId: string, sec: number): (CanvasImageSource & { width: number; height: number }) | null {
    const src = this.provider.thumbnailSource(sourceId);
    if (!src) return null;
    if (src.kind === "still") return src.image;
    let s = this.strips.get(sourceId);
    if (!s || s.url !== src.url) {
      const step = tileStep(src.durationSec);
      s = { url: src.url, step, count: Math.max(1, Math.ceil(src.durationSec / step)), aspect: null, tiles: new Map(), wanted: new Set(), busy: false, failed: false };
      this.strips.set(sourceId, s);
    }
    const i = Math.max(0, Math.min(s.count - 1, Math.floor(sec / s.step)));
    const exact = s.tiles.get(i);
    if (exact) return exact;
    if (!s.failed && !s.wanted.has(i)) {
      s.wanted.add(i);
      void this.work(s);
    }
    let best: HTMLCanvasElement | null = null;
    let dist = Infinity;
    for (const [k, c] of s.tiles)
      if (Math.abs(k - i) < dist) {
        dist = Math.abs(k - i);
        best = c;
      }
    return best;
  }

  private async work(s: Strip): Promise<void> {
    if (s.busy || s.failed || s.wanted.size === 0 || this.paused || this.disposed) return;
    s.busy = true;
    const v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    v.src = s.url;
    try {
      await once(v, "loadeddata");
      s.aspect = v.videoWidth / v.videoHeight;
      while (s.wanted.size > 0 && !this.paused && !this.disposed) {
        const i = [...s.wanted].sort((a, b) => a - b)[0];
        s.wanted.delete(i);
        const at = Math.min(Math.max(0, v.duration - 0.05), i * s.step + 0.02);
        if (Math.abs(v.currentTime - at) > 0.001) {
          const seeked = once(v, "seeked");
          v.currentTime = at;
          await seeked;
        }
        const c = document.createElement("canvas");
        c.height = TILE_H;
        c.width = Math.max(1, Math.round(TILE_H * s.aspect));
        c.getContext("2d")?.drawImage(v, 0, 0, c.width, c.height);
        s.tiles.set(i, c);
        for (const l of this.listeners) l();
      }
    } catch {
      s.failed = true; // the clip keeps its plain colour
    } finally {
      v.removeAttribute("src");
      v.load();
      s.busy = false;
      if (s.wanted.size > 0) void this.work(s);
    }
  }
}

function once(v: HTMLVideoElement, event: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = (fn: () => void) => () => {
      clearTimeout(t);
      v.removeEventListener(event, ok);
      v.removeEventListener("error", bad);
      fn();
    };
    const ok = done(resolve);
    const bad = done(() => reject(new Error("thumbnail source failed")));
    const t = setTimeout(bad, SEEK_TIMEOUT_MS);
    v.addEventListener(event, ok);
    v.addEventListener("error", bad);
  });
}
