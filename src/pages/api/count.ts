// On-demand route: adds one to an anonymous daily total (lib/site/visits.ts). Always answers 204, whatever was sent.
export const prerender = false;

import type { APIRoute } from "astro";
import { cloudConfig } from "../../lib/cloud/config";
import { saveVisits } from "../../lib/cloud/db";
import { clientKey, LIMITS, rateLimit } from "../../lib/net/rate-limit";
import { countsFor, isBot, VisitBuffer } from "../../lib/site/visits";

const buffer = new VisitBuffer((counts) => saveVisits(counts));

export const POST: APIRoute = async ({ request, clientAddress }) => {
  const done = new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  if (!cloudConfig().databaseUrl || isBot(request.headers.get("user-agent"))) return done;
  // The address is only used here, in memory, to stop one visitor inflating the numbers.
  if (rateLimit("count", clientKey(request, clientAddress), LIMITS.count)) return done;
  const text = await request.text().catch(() => "");
  if (text.length > 1000) return done;
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return done;
  }
  for (const [kind, name] of countsFor(body)) buffer.add(kind, name);
  return done;
};
