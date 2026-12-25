import { createHmac, timingSafeEqual } from "node:crypto";
import { serverEnv } from "../server-env";
import type { SubscriptionStatus } from "../cloud/db";
import { getPack, PLANS, type BillingInterval, type PackId, type PlanId } from "./catalog";

/**
 * RAZORPAY (server-only) — Indian plans and credit packs (PHASE4_PLAN.md §4). Card and UPI details never reach our
 * server: checkout runs in Razorpay's own window on /pricing. Credits are granted ONLY from signature-verified
 * webhooks, never from what the browser reports after paying.
 *
 * Env: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET, and the four plan ids created by
 * `node scripts/razorpay-setup.mjs`: RAZORPAY_PLAN_CREATOR_MONTH, RAZORPAY_PLAN_CREATOR_YEAR, RAZORPAY_PLAN_PRO_MONTH,
 * RAZORPAY_PLAN_PRO_YEAR. Test-mode keys (rzp_test_...) work the same way and move no money.
 */

const API = "https://api.razorpay.com/v1";

export class BillingError extends Error {
  constructor(
    message: string,
    readonly status = 502,
  ) {
    super(message);
    this.name = "BillingError";
  }
}

const PLAN_ENV = (plan: PlanId, interval: BillingInterval) => `RAZORPAY_PLAN_${plan.toUpperCase()}_${interval.toUpperCase()}`;

export function razorpayConfig() {
  const planIds: Partial<Record<`${PlanId}:${BillingInterval}`, string>> = {};
  for (const p of PLANS) for (const i of ["month", "year"] as const) {
    const v = serverEnv(PLAN_ENV(p.id, i));
    if (v) planIds[`${p.id}:${i}`] = v;
  }
  return { keyId: serverEnv("RAZORPAY_KEY_ID"), keySecret: serverEnv("RAZORPAY_KEY_SECRET"), webhookSecret: serverEnv("RAZORPAY_WEBHOOK_SECRET"), planIds };
}

export const razorpayConfigured = (c = razorpayConfig()) => !!(c.keyId && c.keySecret && c.webhookSecret);
export const testMode = (c = razorpayConfig()) => !!c.keyId?.startsWith("rzp_test_");

async function api<T>(method: "GET" | "POST" | "PATCH", path: string, body?: unknown): Promise<T> {
  const c = razorpayConfig();
  if (!c.keyId || !c.keySecret) throw new BillingError("Payments aren't set up on this server yet.", 503);
  const r = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Basic ${Buffer.from(`${c.keyId}:${c.keySecret}`).toString("base64")}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await r.json().catch(() => ({}))) as T & { error?: { description?: string } };
  if (!r.ok) {
    console.error(`[billing] Razorpay ${method} ${path} -> ${r.status}:`, data.error?.description ?? "");
    throw new BillingError(data.error?.description ?? "The payment provider couldn't process that request.", r.status >= 500 ? 502 : 400);
  }
  return data;
}

export interface RazorpaySubscription {
  id: string;
  plan_id: string;
  status: string;
  current_start: number | null;
  current_end: number | null;
  start_at?: number | null;
  notes?: Record<string, string> | [];
}

/** Starts a subscription for the checkout window. Plans renew until cancelled (up to 10 years of cycles). */
export async function createSubscription(userId: string, plan: PlanId, interval: BillingInterval, replaces?: string): Promise<RazorpaySubscription> {
  const planId = razorpayConfig().planIds[`${plan}:${interval}`];
  if (!planId) throw new BillingError("That plan isn't set up on this server yet.", 503);
  return api<RazorpaySubscription>("POST", "/subscriptions", { plan_id: planId, total_count: interval === "month" ? 120 : 10, quantity: 1, customer_notify: 1, notes: { user_id: userId, plan, interval, ...(replaces ? { replaces } : {}) } });
}

export async function createOrder(userId: string, pack: PackId): Promise<{ id: string; amount: number; currency: string }> {
  const p = getPack(pack);
  if (!p) throw new BillingError("Unknown credit pack.", 400);
  return api("POST", "/orders", { amount: p.inr, currency: "INR", receipt: `${pack}-${Date.now()}`, notes: { user_id: userId, pack } });
}

export async function cancelSubscription(subId: string): Promise<RazorpaySubscription> {
  return api("POST", `/subscriptions/${encodeURIComponent(subId)}/cancel`, { cancel_at_cycle_end: 1 });
}

export const fetchSubscription = (subId: string) => api<RazorpaySubscription>("GET", `/subscriptions/${encodeURIComponent(subId)}`);

/**
 * Ends a subscription at once, for an upgrade. Razorpay can't change the plan of a UPI or e-mandate subscription, so
 * an upgrade is always a new subscription that replaces the old one. Fine if the old one has already ended.
 */
export async function endSubscription(subId: string): Promise<void> {
  const s = await fetchSubscription(subId);
  if (["cancelled", "completed", "expired"].includes(s.status)) return;
  await api("POST", `/subscriptions/${encodeURIComponent(subId)}/cancel`, { cancel_at_cycle_end: 0 });
}

// ---------------------------------------------------------------------------
// Webhooks
// ---------------------------------------------------------------------------

/** Razorpay signs the raw request body with the webhook secret (HMAC-SHA256, hex) in X-Razorpay-Signature. */
export function verifyWebhookSignature(rawBody: string, signature: string | null, secret: string | undefined): boolean {
  if (!signature || !secret) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

const STATUS: Record<string, SubscriptionStatus> = {
  created: "pending",
  authenticated: "pending",
  active: "active",
  pending: "past_due",
  paused: "past_due",
  halted: "expired",
  cancelled: "cancelled",
  completed: "expired",
  expired: "expired",
};

export type BillingAction =
  | {
      kind: "subscription";
      userId: string;
      plan: PlanId;
      interval: BillingInterval;
      status: SubscriptionStatus;
      providerSubId: string;
      startedAt: string | null;
      currentPeriodEnd: string | null;
      payment: { ref: string; amountMinor: number; currency: string } | null;
      /** The subscription an upgrade takes over from. */
      replaces: string | null;
    }
  | { kind: "pack"; userId: string; pack: PackId; credits: number; orderId: string; amountMinor: number; currency: string }
  | { kind: "ignore"; reason: string };

const isoFromUnix = (t: number | null | undefined) => (typeof t === "number" && t > 0 ? new Date(t * 1000).toISOString() : null);
const notesOf = (n: unknown): Record<string, string> => (n && typeof n === "object" && !Array.isArray(n) ? (n as Record<string, string>) : {});

interface RazorpayEvent {
  event?: string;
  payload?: {
    subscription?: { entity?: RazorpaySubscription };
    payment?: { entity?: { id: string; amount: number; currency: string; status?: string } };
    order?: { entity?: { id: string; amount: number; amount_paid?: number; currency: string; status?: string; notes?: unknown } };
  };
}

/** Turns a verified webhook into what to do. Pure (tested without Razorpay); plan ids map back through the env. */
export function parseRazorpayEvent(e: RazorpayEvent, planIds = razorpayConfig().planIds): BillingAction {
  const name = e.event ?? "";
  if (name.startsWith("subscription.")) {
    const s = e.payload?.subscription?.entity;
    if (!s?.id) return { kind: "ignore", reason: "no subscription entity" };
    const notes = notesOf(s.notes);
    if (!notes.user_id) return { kind: "ignore", reason: "subscription not created by Clipbench" };
    const match = (Object.entries(planIds) as [string, string][]).find(([, id]) => id === s.plan_id);
    if (!match) return { kind: "ignore", reason: `unknown plan ${s.plan_id}` };
    const [plan, interval] = match[0].split(":") as [PlanId, BillingInterval];
    const status = STATUS[s.status];
    if (!status) return { kind: "ignore", reason: `unknown status ${s.status}` };
    const p = e.payload?.payment?.entity;
    return {
      kind: "subscription",
      userId: notes.user_id,
      plan,
      interval,
      status,
      providerSubId: s.id,
      // The first billing period's start anchors the plan months; later events keep the stored anchor.
      startedAt: isoFromUnix(s.current_start ?? s.start_at),
      currentPeriodEnd: isoFromUnix(s.current_end),
      payment: name === "subscription.charged" && p?.id ? { ref: p.id, amountMinor: p.amount, currency: p.currency } : null,
      replaces: notes.replaces || null,
    };
  }
  if (name === "order.paid") {
    const o = e.payload?.order?.entity;
    if (!o?.id) return { kind: "ignore", reason: "no order entity" };
    const notes = notesOf(o.notes);
    const pack = getPack(notes.pack ?? "");
    if (!notes.user_id || !pack) return { kind: "ignore", reason: "order not created by Clipbench" };
    const paid = o.amount_paid ?? o.amount;
    if (o.currency !== "INR" || paid < pack.inr) return { kind: "ignore", reason: `order ${o.id} paid ${paid} ${o.currency}, expected ${pack.inr} INR` };
    return { kind: "pack", userId: notes.user_id, pack: pack.id, credits: pack.credits, orderId: o.id, amountMinor: paid, currency: o.currency };
  }
  return { kind: "ignore", reason: `event ${name} not used` };
}
