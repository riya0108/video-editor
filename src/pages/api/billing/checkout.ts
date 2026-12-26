// Billing: starts a Razorpay checkout for a plan ("creator:month", "pro:year", ... with the price the page showed) or a credit pack ("pack100").
// Returns what the checkout window needs; nothing is granted here — only the payment webhook grants credits.
export const prerender = false;

import type { APIRoute } from "astro";
import { getPack, getPlan, quote, type BillingInterval, type PackId, type PlanId } from "../../../lib/billing/catalog";
import { BillingError, createOrder, createSubscription, endSubscription, fetchSubscription, razorpayConfig, razorpayConfigured } from "../../../lib/billing/razorpay";
import { cloudConfig } from "../../../lib/cloud/config";
import { getBillingState, getSubscription } from "../../../lib/cloud/db";
import { apiError, fromError, json } from "../../../lib/cloud/http";
import { identify } from "../../../lib/cloud/identity";
import { LIMITS, rateLimit, tooManyRequests } from "../../../lib/net/rate-limit";

/**
 * The plan checkout each account has open. A new one closes the last, so two tabs can't both be paid (twice the charge, or
 * twice the first-month offer). In memory: after a restart an old one simply lapses (30 minutes).
 */
const open = new Map<string, string>();

async function closeUnpaid(subId: string): Promise<void> {
  if ((await fetchSubscription(subId)).status === "created") await endSubscription(subId);
}

export const POST: APIRoute = async ({ request, clientAddress }) => {
  const id = await identify(request, clientAddress);
  const wait = rateLimit("billing", id.ip, LIMITS.billing);
  if (wait) return tooManyRequests(wait);
  if (!cloudConfig().databaseUrl || !razorpayConfigured()) return json({ error: { code: "billing_not_configured", message: "Payments aren't set up on this server yet." } }, 503);
  if (!id.userId) return apiError("sign_in_required");

  const body = (await request.json().catch(() => ({}))) as { item?: unknown; payNow?: unknown };
  const item = typeof body.item === "string" ? body.item : "";
  const keyId = razorpayConfig().keyId!;
  try {
    const pack = getPack(item);
    if (pack) {
      const order = await createOrder(id.userId, pack.id as PackId);
      return json({ provider: "razorpay", keyId, kind: "pack", orderId: order.id, amount: order.amount, currency: order.currency, email: id.email, description: `${pack.credits} cloud AI credits` });
    }
    const [planId, interval] = item.split(":") as [PlanId, BillingInterval];
    const plan = getPlan(planId);
    if (!plan || (interval !== "month" && interval !== "year")) return apiError("invalid_params", "Unknown plan.");
    const current = await getSubscription(id.userId);
    if (current && current.provider !== "razorpay" && current.status === "active") return json({ error: { code: "not_changeable", message: "This plan can't be changed here. Please contact us." } }, 409);
    const q = quote({ subscription: current, ...(await getBillingState(id.userId)) }, { plan: plan.id, interval });
    const due = q.kind === "buy" ? q.payNow : 0;
    // Charge only what the customer was shown: an open page can be out of date.
    if (q.kind === "none" || body.payNow !== due) return json({ error: { code: "price_changed", message: "Your plan or its price has changed since this page loaded. Refresh the page and try again." } }, 409);
    const replaces = current && (q.kind === "later" || q.replaces) ? current.providerSubId : undefined;
    const last = open.get(id.userId);
    if (last) await closeUnpaid(last);
    const sub = await createSubscription(id.userId, plan.id, interval, q.kind === "later" ? { startsAt: q.startsAt, replaces } : { replaces, firstMonth: q.offer ? { amount: q.payNow, offer: q.offer } : undefined });
    if (open.size > 5000) open.clear();
    open.set(id.userId, sub.id);
    return json({ provider: "razorpay", keyId, kind: "subscription", subscriptionId: sub.id, email: id.email, description: `Clipbench ${plan.name}, billed ${interval === "month" ? "monthly" : "yearly"}` });
  } catch (e) {
    if (e instanceof BillingError) return json({ error: { code: "billing_error", message: e.message } }, e.status);
    return fromError(e);
  }
};
