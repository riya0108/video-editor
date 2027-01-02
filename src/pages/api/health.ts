// Health check for the host: the server process is up and answering. Deliberately doesn't wait for the database, so a
// database hiccup doesn't make the host restart a healthy web server. It also starts the cloud AI worker, so after a
// reboot the housekeeping (upload deletion, monthly plan credits) runs without waiting for the first visitor.
//
// ?database=1 also checks the database, for the outage alerts (.github/workflows/uptime.yml), not for the host.
export const prerender = false;

import type { APIRoute } from "astro";
import { cloudConfig } from "../../lib/cloud/config";
import { pingCloudDb } from "../../lib/cloud/db";
import { ensureWorker } from "../../lib/cloud/worker";

const answer = (body: string, status = 200) => new Response(body, { status, headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });

// Shared by everyone asking within 20 seconds, so this address can't be used to load the database.
let last: { at: number; ok: Promise<boolean> } | null = null;
function databaseOk(): Promise<boolean> {
  if (!last || Date.now() - last.at > 20_000) last = { at: Date.now(), ok: pingCloudDb().then(() => true, (e) => (console.error("[health] database:", (e as Error).message), false)) };
  return last.ok;
}

export const GET: APIRoute = async ({ url }) => {
  ensureWorker();
  if (url.searchParams.has("database") && cloudConfig().databaseUrl && !(await databaseOk())) return answer("database unreachable", 503);
  return answer("ok");
};
