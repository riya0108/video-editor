// Billing webhook (Razorpay → us). The ONLY place plans and packs turn into credits: the signature over the raw body
// is verified, each event is applied once, and every step is idempotent (grants are unique per payment), so a
// redelivered or replayed event changes nothing. Errors return 500 so Razorpay retries.
export const prerender = false;

import { createHash } from "node:crypto";
import type { APIRoute } from "astro";
import { getPlan, getPack } from "../../../lib/billing/catalog";
import { parseRazorpayEvent, razorpayConfig, verifyWebhookSignature } from "../../../lib/billing/razorpay";
import { eventProcessed, grantCredits, markEventProcessed, recordPayment, upsertSubscription } from "../../../lib/cloud/db";
import { json } from "../../../lib/cloud/http";
import { clientKey, LIMITS, rateLimit, tooManyRequests } from "../../../lib/net/rate-limit";

export const POST: APIRoute = async ({ request, clientAddress }) => {
  const wait = rateLimit("billing-webhook", clientKey(request, clientAddress), LIMITS.billingWebhook);
  if (wait) return tooManyRequests(wait);
  const raw = await request.text();
  if (!verifyWebhookSignature(raw, request.headers.get("x-razorpay-signature"), razorpayConfig().webhookSecret)) {
    return json({ error: "invalid signature" }, 400);
  }
  let event: Parameters<typeof parseRazorpayEvent>[0];
  try {
    event = JSON.parse(raw);
  } catch {
    return json({ error: "invalid body" }, 400);
  }
  const eventId = request.headers.get("x-razorpay-event-id") ?? createHash("sha256").update(raw).digest("hex");
  try {
    if (await eventProcessed("razorpay", eventId)) return json({ ok: true, duplicate: true });
    const action = parseRazorpayEvent(event);
    if (action.kind === "subscription") {
      await upsertSubscription({ userId: action.userId, plan: action.plan, interval: action.interval, status: action.status, provider: "razorpay", providerSubId: action.providerSubId, startedAt: action.startedAt, currentPeriodEnd: action.currentPeriodEnd, cancelAtPeriodEnd: null });
      if (action.payment) {
        const name = `${getPlan(action.plan)?.name ?? action.plan} (${action.interval === "month" ? "monthly" : "yearly"})`;
        await recordPayment({ provider: "razorpay", ref: action.payment.ref, userId: action.userId, kind: "subscription", item: name, amountMinor: action.payment.amountMinor, currency: action.payment.currency });
      }
    } else if (action.kind === "pack") {
      await grantCredits({ userId: action.userId, source: "pack", ref: `razorpay:${action.orderId}`, credits: action.credits });
      await recordPayment({ provider: "razorpay", ref: action.orderId, userId: action.userId, kind: "pack", item: `${getPack(action.pack)?.credits ?? action.credits} credits`, amountMinor: action.amountMinor, currency: action.currency });
    } else {
      console.info(`[billing] webhook ${event.event ?? "?"} ignored: ${action.reason}`);
    }
    await markEventProcessed("razorpay", eventId, event.event ?? "unknown");
    return json({ ok: true });
  } catch (e) {
    console.error("[billing] webhook failed:", e);
    return json({ error: "processing failed" }, 500);
  }
};
