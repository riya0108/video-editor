import { AI_TOOLS } from "../../components/tool/video/studio/ai-tools-catalog";
import { campaignName } from "./campaign";
import { cleanPath, PUBLIC_PAGES, SITE } from "./public-pages";

/**
 * ANONYMOUS VISITOR STATISTICS (server-only). A browser reports "this page was opened"; we add one to that page's total
 * for the day and keep nothing about who it was: no address, no id, no cookie (see the privacy page — keep it in sync).
 * Totals are gathered here and written to the database a few times a minute, so a busy day costs few writes.
 */
export type CountKind = "visit" | "page" | "source" | "device" | "tool" | "export" | "campaign" | "signup" | "paid";
export interface VisitCount {
  kind: CountKind;
  name: string;
  n: number;
}

const PAGES = new Set(PUBLIC_PAGES);
const TOOLS = new Set<string>(AI_TOOLS.map((t) => t.id));
const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|monitor|facebookexternalhit|whatsapp|curl|wget|python|axios|node-fetch/i;

export const isBot = (userAgent: string | null) => !userAgent || BOT.test(userAgent);

/** What a report adds up to; empty when it isn't one of ours (the address is public, so anything can arrive). */
export function countsFor(body: unknown): [CountKind, string][] {
  const b = (body ?? {}) as Record<string, unknown>;
  if (b.event === "export") return [["export", "video"]];
  if (b.event === "tool") return typeof b.name === "string" && TOOLS.has(b.name) ? [["tool", b.name]] : [];
  // "computer/reel-1": the device and the campaign link that brought them ("none" without one).
  const campaign = `${b.phone === true ? "phone" : "computer"}/${campaignName(b.campaign) ?? "none"}`;
  if (b.event === "signup" || b.event === "paid") return [[b.event, campaign]];
  if (b.event !== "page" || typeof b.path !== "string") return [];
  const path = cleanPath(b.path);
  if (!PAGES.has(path)) return [];
  const out: [CountKind, string][] = [["page", path]];
  if (b.visit === true) out.push(["visit", "all"], ["source", sourceOf(b.from)], ["device", b.phone === true ? "phone" : "computer"], ["campaign", campaign]);
  return out;
}

/** The site a visitor came from, as a bare name ("google.com"); never the full address of the page. */
function sourceOf(from: unknown): string {
  if (typeof from !== "string" || !from) return "direct";
  const host = from.toLowerCase().replace(/^www\./, "");
  if (host === new URL(SITE).host) return "direct";
  return /^(?=.{3,80}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : "other";
}

const MAX_WAITING = 2000;

export class VisitBuffer {
  private waiting = new Map<string, VisitCount>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private save: (counts: VisitCount[]) => Promise<void>,
    private everyMs = 15_000,
  ) {}

  add(kind: CountKind, name: string, n = 1): void {
    const key = `${kind}\n${name}`;
    const have = this.waiting.get(key);
    if (have) have.n += n;
    else if (this.waiting.size < MAX_WAITING) this.waiting.set(key, { kind, name, n });
    if (!this.timer) {
      this.timer = setTimeout(() => void this.flush(), this.everyMs);
      this.timer.unref?.();
    }
  }

  async flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const batch = [...this.waiting.values()];
    if (!batch.length) return;
    this.waiting = new Map();
    try {
      await this.save(batch);
    } catch (e) {
      console.error("[visits] not saved, will retry:", (e as Error).message);
      for (const c of batch) this.add(c.kind, c.name, c.n);
    }
  }
}
