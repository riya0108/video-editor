// On-demand route: stock media search (lib/stock/providers.ts) for the editor's Stock drawer. API keys stay on
// the server; results come back normalized, with every file and thumbnail URL rewritten to a SIGNED same-origin
// proxy link (/api/stock-file), so the browser never talks to the providers directly and cross-origin isolation
// (COEP) never blocks a preview.
export const prerender = false;

import type { APIRoute } from "astro";
import { searchFootage } from "../../lib/stock/footage-library";
import { buildRequest, normalizeResponse, PER_PAGE, PROVIDER_TYPES, type StockItem, type StockProvider, type StockType } from "../../lib/stock/providers";
import { signedProxyPath } from "../../lib/stock/signing";
import { clientKey, LIMITS, rateLimit, tooManyRequests } from "../../lib/net/rate-limit";

const TIMEOUT_MS = 12_000;
/** With this many clips of our own there's no need to ask Commons. */
const ENOUGH = 8;

const sign = (it: StockItem) => ({ ...it, thumb: it.thumb ? signedProxyPath(it.thumb) : "", url: signedProxyPath(it.url) });

/**
 * Search results are cached for a few minutes (keyed by the upstream request, so never across providers or API
 * keys): typing back and forth, paging, and many users searching "nature" don't each hit the provider's quota —
 * and a flaky provider (Openverse's anonymous API stalls now and then) fails less often. File links are signed per
 * response, so the cache never hands out expired ones.
 */
const CACHE_MS = 5 * 60_000;
const COMMONS_CACHE_MS = 6 * 60 * 60_000;
const CACHE_MAX = 500;
const cache = new Map<string, { at: number; items: ReturnType<typeof normalizeResponse>["items"]; hasMore: boolean }>();

function json(body: unknown, status = 200, cache = false): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": cache ? "public, max-age=300" : "no-store" } });
}

const keys = () => ({ pexels: process.env.PEXELS_API_KEY || undefined, pixabay: process.env.PIXABAY_API_KEY || undefined, coverr: process.env.COVERR_API_KEY || undefined });

/** Which providers this deployment can search (the drawer hides the rest and explains how to enable them). */
function available(): Record<StockProvider, boolean> {
  const k = keys();
  return { pexels: !!k.pexels, pixabay: !!k.pixabay, coverr: !!k.coverr, commons: true, stocksnap: true, openverse: true };
}

export const GET: APIRoute = async ({ url, request, clientAddress }) => {
  const wait = rateLimit("stock", clientKey(request, clientAddress), LIMITS.stockSearch);
  if (wait) return tooManyRequests(wait);
  const provider = url.searchParams.get("provider") as StockProvider | null;
  const type = url.searchParams.get("type") as StockType | null;
  if (!provider) return json({ providers: available(), types: PROVIDER_TYPES });
  if (!(provider in PROVIDER_TYPES) || !type || !PROVIDER_TYPES[provider].includes(type)) return json({ error: "Unknown provider or media type." }, 400);
  const query = (url.searchParams.get("q") ?? "").slice(0, 100);
  const page = Number(url.searchParams.get("page") ?? "1");
  const req = buildRequest(provider, type, query, page, keys());
  if (!req) return json({ error: `${provider} isn't configured on this server.`, providers: available() }, 503);

  // Free footage comes from the library shipped with the site; Commons itself is asked only when that has little to show.
  let own: StockItem[] | null = null;
  if (provider === "commons") {
    const { items, total } = searchFootage(query, page);
    if (total >= ENOUGH) return json({ items: items.map(sign), hasMore: page * PER_PAGE < total, page }, 200, true);
    if (page === 1 && items.length) own = items;
  }

  try {
    let hit = cache.get(req.url);
    if (!hit || Date.now() - hit.at > (provider === "commons" ? COMMONS_CACHE_MS : CACHE_MS)) {
      const res = await fetch(req.url, { headers: { ...req.headers, Accept: "application/json", "User-Agent": "Clipbench/1.0 (stock search)" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      const raw = res.ok ? await res.json() : null;
      // Commons says "too busy" with a 200.
      if (provider === "commons" && (raw?.error || res.status === 429)) return json({ error: own ? undefined : "Nothing found for that right now. Try a simpler word, like ocean, city or food.", items: own?.map(sign) ?? [], hasMore: false, page }, own ? 200 : 503);
      if (res.status === 429) return json({ error: "The stock provider is rate-limiting searches right now — try again in a minute." }, 429);
      if (!res.ok) return json({ error: `The stock provider answered ${res.status}.` }, 502);
      hit = { at: Date.now(), ...normalizeResponse(provider, type, raw, page) };
      cache.set(req.url, hit);
      if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
    }
    const { items, hasMore } = hit;
    const all = own ? [...own, ...items.filter((i) => !own.some((o) => o.id === i.id))] : items;
    return json({ items: all.map(sign), hasMore, page }, 200, true);
  } catch (e) {
    if (own) return json({ items: own.map(sign), hasMore: false, page });
    const timedOut = (e as { name?: string })?.name === "TimeoutError";
    return json({ error: timedOut ? "The stock provider didn't answer in time." : "Couldn't reach the stock provider." }, 502);
  }
};
