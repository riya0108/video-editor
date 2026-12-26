import type { BillingState, SubscriptionRow } from "../cloud/db";
import { getPlan } from "./catalog";
import type { BillingAction } from "./razorpay";

type SubscriptionAction = Extract<BillingAction, { kind: "subscription" }>;

/** What applying a subscription event needs; passed in so the rules can be tested without a database or Razorpay. */
export interface ApplyDeps {
  getSubscription(userId: string): Promise<SubscriptionRow | null>;
  getBillingState(userId: string): Promise<BillingState>;
  upsertSubscription(o: Omit<SubscriptionRow, "cancelAtPeriodEnd"> & { startedAt: string | null; cancelAtPeriodEnd: boolean | null }): Promise<void>;
  setNextPlan(o: { userId: string; plan: string; interval: "month" | "year"; providerSubId: string; startsAt: string }): Promise<void>;
  clearNextPlan(userId: string, providerSubId: string): Promise<void>;
  markOfferUsed(userId: string, offer: "first" | "upgrade"): Promise<void>;
  recordPayment(o: { provider: string; ref: string; userId: string; kind: "subscription"; item: string; amountMinor: number; currency: string }): Promise<unknown>;
  /** Stops a subscription at once; must succeed if it has already ended. */
  endSubscription(subId: string): Promise<void>;
  /** Stops renewal at the end of the paid period; must succeed if it has already ended. */
  cancelSubscription(subId: string): Promise<{ status: string }>;
}

const isLive = (s: SubscriptionRow | null): s is SubscriptionRow => !!s && (s.status === "active" || s.status === "past_due");

/**
 * Applies a verified subscription event. Every step is idempotent, so a failed webhook can simply be redelivered.
 *  - A plan that starts later is stored as the "next" plan, and the current one stops renewing.
 *  - Otherwise "pending" (approved, not charged yet) gives no plan, so it never touches the stored one.
 *  - Only an active subscription may take over from a different one; leftovers from an old one change nothing.
 *  - The subscription it replaces is ended only after the new one is stored, so a failure in between loses nothing.
 */
export async function applySubscription(a: SubscriptionAction, d: ApplyDeps): Promise<void> {
  if (a.status === "pending") {
    if (a.startsAt) await scheduleNext(a, a.startsAt, d);
    return;
  }
  const cur = await d.getSubscription(a.userId);
  // Never paid for: an abandoned checkout that lapsed has nothing to store.
  if (!cur && a.status !== "active") return;
  const { next } = await d.getBillingState(a.userId);
  const other = !!cur && cur.providerSubId !== a.providerSubId;
  const takesOver = other && a.status === "active";
  if (takesOver && isLive(cur)) {
    if (a.replaces === cur.providerSubId) await d.upsertSubscription({ ...cur, status: "cancelled", startedAt: null });
    else console.error(`[billing] ${a.providerSubId} is active while ${cur.providerSubId} is too — the account may be paying twice`);
  }
  if (!other || takesOver) {
    // A new subscription renews; for the stored one, null keeps "cancel at period end", which events don't carry.
    await d.upsertSubscription({ userId: a.userId, plan: a.plan, interval: a.interval, status: a.status, provider: "razorpay", providerSubId: a.providerSubId, startedAt: a.startedAt, currentPeriodEnd: a.currentPeriodEnd, cancelAtPeriodEnd: other || !cur ? false : null });
  }
  if (a.offer) await d.markOfferUsed(a.userId, a.offer);
  if (a.payment) {
    const name = `${getPlan(a.plan)?.name ?? a.plan} (${a.interval === "month" ? "monthly" : "yearly"}${a.offer ? ", first month" : ""})`;
    await d.recordPayment({ provider: "razorpay", ref: a.payment.ref, userId: a.userId, kind: "subscription", item: name, amountMinor: a.payment.amountMinor, currency: a.payment.currency });
  }
  if (a.status === "active" && a.replaces) await d.endSubscription(a.replaces);
  if (!next) return;
  if (next.providerSubId === a.providerSubId) {
    if (a.status === "past_due") return; // its first charge is being retried
    await d.clearNextPlan(a.userId, next.providerSubId); // it has started, or was cancelled before it did
  } else if (takesOver) {
    // Upgrading replaces whatever was due to start later.
    await d.endSubscription(next.providerSubId);
    await d.clearNextPlan(a.userId, next.providerSubId);
  }
}

async function scheduleNext(a: SubscriptionAction, startsAt: string, d: ApplyDeps): Promise<void> {
  const cur = await d.getSubscription(a.userId);
  if (cur?.providerSubId === a.providerSubId) return;
  // Approved against a plan that has been replaced since: its start date no longer makes sense.
  if (!cur || cur.providerSubId !== a.replaces) return d.endSubscription(a.providerSubId);
  const { next } = await d.getBillingState(a.userId);
  await d.setNextPlan({ userId: a.userId, plan: a.plan, interval: a.interval, providerSubId: a.providerSubId, startsAt });
  if (isLive(cur) && !cur.cancelAtPeriodEnd) {
    const r = await d.cancelSubscription(cur.providerSubId);
    await d.upsertSubscription({ ...cur, status: r.status === "cancelled" ? "cancelled" : cur.status, startedAt: null, cancelAtPeriodEnd: true });
  }
  if (next && next.providerSubId !== a.providerSubId) await d.endSubscription(next.providerSubId);
}
