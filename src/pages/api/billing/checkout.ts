// Billing: starts a Razorpay checkout for a plan ("creator:month", "pro:year", ...) or a credit pack ("pack100").
// Returns what the checkout window needs; nothing is granted here — only the payment webhook grants credits.
export const prerender = false;

import type { APIRoute } from "astro";
import { getPack, getPlan, type BillingInterval, type PackId, type PlanId } from "../../../lib/billing/catalog";
import { BillingError, createOrder, createSubscription, razorpayConfig, razorpayConfigured } from "../../../lib/billing/razorpay";
import { cloudConfig } from "../../../lib/cloud/config";
import { getSubscription } from "../../../lib/cloud/db";
import { apiError, fromError, json } from "../../../lib/cloud/http";
import { identify } from "../../../lib/cloud/identity";
import { LIMITS, rateLimit, tooManyRequests } from "../../../lib/net/rate-limit";

export const POST: APIRoute = async ({ request, clientAddress }) => {
  const id = await identify(request, clientAddress);
  const wait = rateLimit("billing", id.ip, LIMITS.billing);
  if (wait) return tooManyRequests(wait);
  if (!cloudConfig().databaseUrl || !razorpayConfigured()) return json({ error: { code: "billing_not_configured", message: "Payments aren't set up on this server yet." } }, 503);
  if (!id.userId) return apiError("sign_in_required");

  const body = (await request.json().catch(() => ({}))) as { item?: unknown };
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
    if (current && (current.status === "active" || current.status === "past_due")) {
      return json({ error: { code: "already_subscribed", message: "You already have a plan — change it from your account page." } }, 409);
    }
    const sub = await createSubscription(id.userId, plan.id, interval);
    return json({ provider: "razorpay", keyId, kind: "subscription", subscriptionId: sub.id, email: id.email, description: `Clipbench ${plan.name}, billed ${interval === "month" ? "monthly" : "yearly"}` });
  } catch (e) {
    if (e instanceof BillingError) return json({ error: { code: "billing_error", message: e.message } }, e.status);
    return fromError(e);
  }
};
