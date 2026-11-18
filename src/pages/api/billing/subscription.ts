// Billing: change or cancel the signed-in account's plan.
//   POST { action: "cancel" }                         → stays active until the end of the paid period
//   POST { action: "change", plan, interval }         → upgrades apply now (credits topped up), downgrades at renewal
export const prerender = false;

import type { APIRoute } from "astro";
import { getPlan, type BillingInterval, type PlanId } from "../../../lib/billing/catalog";
import { BillingError, cancelSubscription, changeSubscriptionPlan, parseRazorpayEvent, razorpayConfigured } from "../../../lib/billing/razorpay";
import { getSubscription, upsertSubscription } from "../../../lib/cloud/db";
import { apiError, fromError, json } from "../../../lib/cloud/http";
import { identify } from "../../../lib/cloud/identity";
import { LIMITS, rateLimit, tooManyRequests } from "../../../lib/net/rate-limit";

const RANK: Record<PlanId, number> = { creator: 1, pro: 2 };

export const POST: APIRoute = async ({ request, clientAddress }) => {
  const id = await identify(request, clientAddress);
  const wait = rateLimit("billing", id.ip, LIMITS.billing);
  if (wait) return tooManyRequests(wait);
  if (!razorpayConfigured()) return json({ error: { code: "billing_not_configured", message: "Payments aren't set up on this server yet." } }, 503);
  if (!id.userId) return apiError("sign_in_required");
  const body = (await request.json().catch(() => ({}))) as { action?: unknown; plan?: unknown; interval?: unknown };
  try {
    const sub = await getSubscription(id.userId);
    if (!sub || sub.provider !== "razorpay" || (sub.status !== "active" && sub.status !== "past_due")) return apiError("not_found", "You don't have an active plan.");

    if (body.action === "cancel") {
      await cancelSubscription(sub.providerSubId);
      await upsertSubscription({ ...sub, startedAt: null, cancelAtPeriodEnd: true });
      return json({ ok: true, endsAt: sub.currentPeriodEnd });
    }
    if (body.action === "change") {
      const plan = getPlan(String(body.plan));
      const interval = body.interval === "year" ? "year" : body.interval === "month" ? "month" : null;
      if (!plan || !interval) return apiError("invalid_params", "Unknown plan.");
      if (plan.id === sub.plan && interval === sub.interval) return apiError("invalid_params", "That's already your plan.");
      const upgrade = RANK[plan.id] > RANK[sub.plan as PlanId] || (plan.id === sub.plan && interval === "year");
      const updated = await changeSubscriptionPlan(sub.providerSubId, plan.id, interval as BillingInterval, upgrade);
      if (upgrade) {
        // Apply at once from Razorpay's own response (the webhook confirms it again later).
        const action = parseRazorpayEvent({ event: "subscription.updated", payload: { subscription: { entity: { ...updated, notes: { user_id: id.userId } } } } });
        if (action.kind === "subscription") await upsertSubscription({ ...action, provider: "razorpay", cancelAtPeriodEnd: false });
      }
      return json({ ok: true, appliesAt: upgrade ? "now" : sub.currentPeriodEnd });
    }
    return apiError("invalid_params");
  } catch (e) {
    if (e instanceof BillingError) return json({ error: { code: "billing_error", message: e.message } }, e.status);
    return fromError(e);
  }
};
