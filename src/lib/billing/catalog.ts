/**
 * WHAT WE SELL (shared by the server, the pricing page and the account page) — PHASE4_PLAN.md §2, approved 2026-11-18.
 * Indian prices are the full amount charged, in paise, through Razorpay. No page may say a price
 * includes GST unless the seller is registered for it; if that changes, update /pricing, /account and /terms. International (USD) prices are listed for
 * the plan but not sold yet: they need a merchant of record (Paddle or Lemon Squeezy — an open decision).
 */

export type PlanId = "creator" | "pro";
export type BillingInterval = "month" | "year";
export type PackId = "pack100" | "pack500";

export interface PlanInfo {
  id: PlanId;
  name: string;
  monthlyCredits: number;
  /** Full price in paise. */
  inr: Record<BillingInterval, number>;
  usd: Record<BillingInterval, number>;
  perks: string[];
}

export const SIGNUP_CREDITS = 25;

export const PLANS: readonly PlanInfo[] = [
  {
    id: "creator",
    name: "Creator",
    monthlyCredits: 300,
    inr: { month: 29_900, year: 299_000 },
    usd: { month: 4.99, year: 49.9 },
    perks: ["300 cloud AI credits every month", "Caption translation and AI scripts; AI images, voice and dubbing as they launch", "Everything in Free"],
  },
  {
    id: "pro",
    name: "Pro",
    monthlyCredits: 1000,
    inr: { month: 79_900, year: 799_000 },
    usd: { month: 11.99, year: 119.9 },
    perks: ["1,000 cloud AI credits every month", "Lip sync and longer dubbing (as they launch)", "Priority queue: your jobs run first", "Everything in Creator"],
  },
];

export interface PackInfo {
  id: PackId;
  credits: number;
  inr: number;
  usd: number;
}

export const PACKS: readonly PackInfo[] = [
  { id: "pack100", credits: 100, inr: 9_900, usd: 1.49 },
  { id: "pack500", credits: 500, inr: 44_900, usd: 5.99 },
];

export const FREE_PERKS = [
  "The full editor in your browser, no watermark",
  "On-device AI: auto captions, background removal, Clean Audio, stem separation",
  `${SIGNUP_CREDITS} cloud AI credits when you sign up`,
];

export const getPlan = (id: string) => PLANS.find((p) => p.id === id);
export const getPack = (id: string) => PACKS.find((p) => p.id === id);

/** "₹299" / "₹2,990" from paise. */
export const formatInr = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** One-time offers in paise, on monthly plans only and once per account: the first plan ever, and Creator → Pro. */
export const FIRST_MONTH_OFF: Record<PlanId, number> = { creator: 19_900, pro: 39_900 };
export const UPGRADE_OFF = 29_900;

export interface BillingView {
  subscription: { plan: string; interval: BillingInterval; status: string; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean } | null;
  next: { plan: string; interval: BillingInterval; startsAt: string } | null;
  firstOffer: boolean;
  upgradeOffer: boolean;
}

/**
 * What choosing a plan would do for this account. The pages show it and the server charges by it, so both always agree.
 *  - buy: starts now. `offer` set → `payNow` buys the first month and the full price follows a month later.
 *  - later: nothing is due; the plan starts, and is first charged, when the time already paid for ends.
 *  - none: nothing to do (it's the current or the next plan), or not possible right now.
 */
export type Quote =
  | { kind: "buy"; payNow: number; full: number; offer: "first" | "upgrade" | null; replaces: boolean }
  | { kind: "later"; full: number; startsAt: string }
  | { kind: "none"; why: "current" | "scheduled" | "renewing" };

export function quote(v: BillingView, to: { plan: PlanId; interval: BillingInterval }, now = Date.now()): Quote {
  const full = getPlan(to.plan)!.inr[to.interval];
  const sub = v.subscription;
  const live = sub?.status === "active" || sub?.status === "past_due";
  const paidUntil = sub?.currentPeriodEnd && (live || sub.status === "cancelled") ? new Date(sub.currentPeriodEnd).getTime() : 0;
  // A start time minutes away could pass before the customer has approved it.
  const hasPaidTime = paidUntil > now + 30 * 60_000;

  // The same 3 days the database keeps a plan while its renewal is retried; after that it can be bought afresh.
  if (v.next && !hasPaidTime && new Date(v.next.startsAt).getTime() + 3 * 86_400_000 > now) return { kind: "none", why: "renewing" };
  if (live && !hasPaidTime && paidUntil + 3 * 86_400_000 > now) return { kind: "none", why: "renewing" };
  if (!sub || !hasPaidTime) {
    const off = v.firstOffer && to.interval === "month" ? FIRST_MONTH_OFF[to.plan] : 0;
    return { kind: "buy", payNow: full - off, full, offer: off ? "first" : null, replaces: !!live };
  }
  const same = sub.plan === to.plan && sub.interval === to.interval;
  if (same && live && !sub.cancelAtPeriodEnd) return { kind: "none", why: "current" };
  if (v.next?.plan === to.plan && v.next.interval === to.interval) return { kind: "none", why: "scheduled" };

  // An upgrade starts at once, unless that would throw away months already paid for on a yearly plan.
  const rank = (id: string) => PLANS.findIndex((p) => p.id === id);
  const up = rank(to.plan) > rank(sub.plan) || (sub.plan === to.plan && sub.interval === "month" && to.interval === "year");
  if (up && sub.interval === "month") {
    const off = v.upgradeOffer && sub.plan === "creator" && to.plan === "pro" && to.interval === "month" ? UPGRADE_OFF : 0;
    return { kind: "buy", payNow: full - off, full, offer: off ? "upgrade" : null, replaces: live };
  }
  return { kind: "later", full, startsAt: sub.currentPeriodEnd! };
}

/** One calendar month later, as the database counts plan months (31 January → 28 February). */
export function addMonth(t: Date): Date {
  const d = new Date(t);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d;
}
