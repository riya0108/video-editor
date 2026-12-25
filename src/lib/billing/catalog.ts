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

/**
 * How an account moves to another plan. "now": an upgrade, bought at full price and started at once (unused credits are
 * kept). "later": anything that would lose time already paid for (a lower plan, or leaving a yearly plan), so the
 * current plan has to end first.
 */
export function planChange(from: { plan: string; interval: BillingInterval }, to: { plan: PlanId; interval: BillingInterval }): "same" | "now" | "later" {
  if (from.plan === to.plan && from.interval === to.interval) return "same";
  if (from.interval === "year") return "later";
  const rank = (id: string) => PLANS.findIndex((p) => p.id === id);
  return rank(to.plan) > rank(from.plan) || (to.plan === from.plan && to.interval === "year") ? "now" : "later";
}
