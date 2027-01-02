/**
 * CAMPAIGN LINKS: clipbench.bullorbear.in/start?c=reel-1 (or the usual ?utm_campaign=reel-1). The browser remembers the
 * name for 30 days, so a later sign-up or payment can be added to that campaign's anonymous daily total. Only the name
 * and the date are kept, never an id. See the privacy page — keep it in sync.
 */
const KEY = "clipbench.campaign";
const KEEP_MS = 30 * 86_400_000;

/** "Reel 1!" → "reel-1"; null when nothing usable is left. */
export function campaignName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40).replace(/^-+|-+$/g, "");
  return name && name !== "none" && name !== "other" ? name : null;
}

export function campaignIn(search: string): string | null {
  const q = new URLSearchParams(search);
  return campaignName(q.get("c")) ?? campaignName(q.get("utm_campaign"));
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function rememberCampaign(name: string, store: Store, now = Date.now()): void {
  store.setItem(KEY, JSON.stringify({ name, at: now }));
}

export function rememberedCampaign(store: Store, now = Date.now()): string | null {
  try {
    const saved = JSON.parse(store.getItem(KEY) ?? "null") as { name?: unknown; at?: unknown } | null;
    if (!saved) return null;
    if (typeof saved.at === "number" && now - saved.at < KEEP_MS) return campaignName(saved.name);
    store.removeItem(KEY);
  } catch {
    /* blocked or damaged storage: no campaign */
  }
  return null;
}
