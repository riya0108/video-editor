// Health check for the host: the server process is up and answering. Deliberately doesn't wait for the database, so a
// database hiccup doesn't make the host restart a healthy web server. It also starts the cloud AI worker, so after a
// reboot the housekeeping (upload deletion, monthly plan credits) runs without waiting for the first visitor.
// The same goes for the outage alerts' heartbeat.
export const prerender = false;

import type { APIRoute } from "astro";
import { ensureWorker } from "../../lib/cloud/worker";
import { ensureHeartbeat } from "../../lib/site/heartbeat";

export const GET: APIRoute = () => {
  ensureWorker();
  ensureHeartbeat();
  return new Response("ok", { headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
};
