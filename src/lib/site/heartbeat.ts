import { beat } from "../cloud/db";

/**
 * OUTAGE ALERTS (server-only): while the live server runs and its Cloudflare Tunnel is connected, it says so in the
 * database every minute. .github/workflows/uptime.yml raises the alarm when the reports stop. Only the live server has
 * TUNNEL_STATUS_URL (deploy/oracle/compose.yml), so a copy on someone's computer can't hide an outage.
 */
export async function reportAlive(statusUrl: string, save: () => Promise<void> = beat, get: typeof fetch = fetch): Promise<boolean> {
  try {
    const res = await get(statusUrl, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`the tunnel isn't connected (${res.status})`);
    await save();
    return true;
  } catch (e) {
    console.error("[heartbeat] not sent:", (e as Error).message);
    return false;
  }
}

let started = false;
export function ensureHeartbeat(): void {
  const url = process.env.TUNNEL_STATUS_URL;
  if (started || !url) return;
  started = true;
  // The app starts before the tunnel, so the first report waits for it.
  setTimeout(() => void reportAlive(url), 15_000).unref();
  setInterval(() => void reportAlive(url), 60_000).unref();
}
