// Billing: cancel the signed-in account's plan. POST { action: "cancel" } → stays active until the end of the paid period.
// Upgrades go through checkout.ts (a new subscription that replaces this one).
export const prerender = false;

import type { APIRoute } from "astro";
import { BillingError, cancelSubscription, razorpayConfigured } from "../../../lib/billing/razorpay";
import { getSubscription, upsertSubscription } from "../../../lib/cloud/db";
import { apiError, fromError, json } from "../../../lib/cloud/http";
import { identify } from "../../../lib/cloud/identity";
import { LIMITS, rateLimit, tooManyRequests } from "../../../lib/net/rate-limit";

export const POST: APIRoute = async ({ request, clientAddress }) => {
  const id = await identify(request, clientAddress);
  const wait = rateLimit("billing", id.ip, LIMITS.billing);
  if (wait) return tooManyRequests(wait);
  if (!razorpayConfigured()) return json({ error: { code: "billing_not_configured", message: "Payments aren't set up on this server yet." } }, 503);
  if (!id.userId) return apiError("sign_in_required");
  const body = (await request.json().catch(() => ({}))) as { action?: unknown };
  try {
    const sub = await getSubscription(id.userId);
    if (!sub || sub.provider !== "razorpay" || (sub.status !== "active" && sub.status !== "past_due")) return apiError("not_found", "You don't have an active plan.");

    if (body.action === "cancel") {
      const r = await cancelSubscription(sub.providerSubId);
      await upsertSubscription({ ...sub, status: r.status === "cancelled" ? "cancelled" : sub.status, startedAt: null, cancelAtPeriodEnd: true });
      return json({ ok: true, endsAt: sub.currentPeriodEnd });
    }
    return apiError("invalid_params");
  } catch (e) {
    if (e instanceof BillingError) return json({ error: { code: "billing_error", message: e.message } }, e.status);
    return fromError(e);
  }
};
