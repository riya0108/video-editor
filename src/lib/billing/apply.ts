import type { SubscriptionRow } from "../cloud/db";
import { getPlan } from "./catalog";
import type { BillingAction } from "./razorpay";

type SubscriptionAction = Extract<BillingAction, { kind: "subscription" }>;

/** What applying a subscription event needs; passed in so the rules can be tested without a database or Razorpay. */
export interface ApplyDeps {
  getSubscription(userId: string): Promise<SubscriptionRow | null>;
  upsertSubscription(o: Omit<SubscriptionRow, "cancelAtPeriodEnd"> & { startedAt: string | null; cancelAtPeriodEnd: boolean | null }): Promise<void>;
  recordPayment(o: { provider: string; ref: string; userId: string; kind: "subscription"; item: string; amountMinor: number; currency: string }): Promise<unknown>;
  /** Stops a subscription at once; must succeed if it has already ended. */
  endSubscription(subId: string): Promise<void>;
}

const isLive = (s: SubscriptionRow | null) => !!s && (s.status === "active" || s.status === "past_due");

/**
 * Applies a verified subscription event. Every step is idempotent, so a failed webhook can simply be redelivered.
 *  - "pending" (authorised, not charged yet) gives no plan, so it never touches the stored one.
 *  - Only an active subscription may take over from a different one; leftovers from an old one change nothing.
 *  - An upgrade is a new subscription naming the one it replaces, which is ended only after the new one is stored.
 */
export async function applySubscription(a: SubscriptionAction, d: ApplyDeps): Promise<void> {
  if (a.status === "pending") return;
  const cur = await d.getSubscription(a.userId);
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
  if (a.payment) {
    const name = `${getPlan(a.plan)?.name ?? a.plan} (${a.interval === "month" ? "monthly" : "yearly"})`;
    await d.recordPayment({ provider: "razorpay", ref: a.payment.ref, userId: a.userId, kind: "subscription", item: name, amountMinor: a.payment.amountMinor, currency: a.payment.currency });
  }
  if (a.replaces && a.status === "active") await d.endSubscription(a.replaces);
}
