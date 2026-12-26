import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { formatInr, PACKS, PLANS } from "./catalog";
import { parseRazorpayEvent, verifyWebhookSignature } from "./razorpay";
import { CREDIT_USD, PRICE_MULTIPLIER, creditsFor } from "../cloud/features";

const PLAN_IDS = { "creator:month": "plan_CM", "creator:year": "plan_CY", "pro:month": "plan_PM", "pro:year": "plan_PY" } as const;
const sub = (o: Record<string, unknown> = {}) => ({ id: "sub_1", plan_id: "plan_CM", status: "active", current_start: 1_763_000_000, current_end: 1_765_592_000, notes: { user_id: "u-1" }, ...o });

describe("webhook signature", () => {
  it("accepts Razorpay's HMAC-SHA256 of the raw body and nothing else", () => {
    const body = '{"event":"order.paid"}';
    const sig = createHmac("sha256", "whsec").update(body).digest("hex");
    expect(verifyWebhookSignature(body, sig, "whsec")).toBe(true);
    expect(verifyWebhookSignature(body + " ", sig, "whsec")).toBe(false); // body changed
    expect(verifyWebhookSignature(body, sig, "other")).toBe(false); // wrong secret
    expect(verifyWebhookSignature(body, "abc", "whsec")).toBe(false);
    expect(verifyWebhookSignature(body, null, "whsec")).toBe(false);
    expect(verifyWebhookSignature(body, sig, undefined)).toBe(false); // no secret configured: reject everything
  });
});

describe("webhook events", () => {
  it("maps a subscription charge to the plan, period and payment", () => {
    const a = parseRazorpayEvent({ event: "subscription.charged", payload: { subscription: { entity: sub() }, payment: { entity: { id: "pay_1", amount: 29_900, currency: "INR" } } } }, PLAN_IDS);
    expect(a).toEqual({
      kind: "subscription",
      userId: "u-1",
      plan: "creator",
      interval: "month",
      status: "active",
      providerSubId: "sub_1",
      startedAt: new Date(1_763_000_000_000).toISOString(),
      currentPeriodEnd: new Date(1_765_592_000_000).toISOString(),
      payment: { ref: "pay_1", amountMinor: 29_900, currency: "INR" },
      replaces: null,
      startsAt: null,
      offer: null,
    });
  });

  it("maps Razorpay statuses: failed renewal → past_due, halted → expired", () => {
    const status = (s: string) => {
      const a = parseRazorpayEvent({ event: "subscription.updated", payload: { subscription: { entity: sub({ status: s, plan_id: "plan_PY" }) } } }, PLAN_IDS);
      return a.kind === "subscription" ? `${a.plan}:${a.interval}:${a.status}` : a.kind;
    };
    expect(status("authenticated")).toBe("pro:year:pending");
    expect(status("pending")).toBe("pro:year:past_due");
    expect(status("halted")).toBe("pro:year:expired");
    expect(status("cancelled")).toBe("pro:year:cancelled");
    expect(status("weird")).toBe("ignore");
  });

  it("a paid reduced first month is an active plan; a later start is only scheduled", () => {
    const parse = (o: Record<string, unknown>) => parseRazorpayEvent({ event: "subscription.authenticated", payload: { subscription: { entity: sub({ status: "authenticated", current_start: null, current_end: null, start_at: 1_765_592_000, paid_count: 0, ...o }) } } }, PLAN_IDS);
    const end = new Date(1_765_592_000_000).toISOString();
    expect(parse({ notes: { user_id: "u-1", first_month: "10000", offer: "first", started: "2025-11-13T00:00:00Z" } })).toMatchObject({ status: "active", currentPeriodEnd: end, offer: "first", payment: { ref: "sub_1:first", amountMinor: 10_000 } });
    expect(parse({ notes: { user_id: "u-1", starts_later: "1", replaces: "sub_0" } })).toMatchObject({ status: "pending", startsAt: end, replaces: "sub_0", payment: null });
    expect(parse({ status: "active", notes: { user_id: "u-1" } })).toMatchObject({ status: "pending", startsAt: null }); // started, not charged yet
  });

  it("ignores subscriptions it didn't create or plans it doesn't know", () => {
    expect(parseRazorpayEvent({ event: "subscription.activated", payload: { subscription: { entity: sub({ notes: [] }) } } }, PLAN_IDS).kind).toBe("ignore");
    expect(parseRazorpayEvent({ event: "subscription.activated", payload: { subscription: { entity: sub({ plan_id: "plan_other" }) } } }, PLAN_IDS).kind).toBe("ignore");
  });

  it("grants a pack only when the paid order matches its price", () => {
    const order = (o: Record<string, unknown>) => parseRazorpayEvent({ event: "order.paid", payload: { order: { entity: { id: "order_1", amount: 9_900, amount_paid: 9_900, currency: "INR", notes: { user_id: "u-1", pack: "pack100" }, ...o } } } }, PLAN_IDS);
    expect(order({})).toEqual({ kind: "pack", userId: "u-1", pack: "pack100", credits: 100, orderId: "order_1", amountMinor: 9_900, currency: "INR" });
    expect(order({ amount_paid: 100 }).kind).toBe("ignore"); // underpaid
    expect(order({ currency: "USD" }).kind).toBe("ignore");
    expect(order({ notes: { user_id: "u-1", pack: "pack999" } }).kind).toBe("ignore");
    expect(order({ notes: {} }).kind).toBe("ignore");
  });

  it("ignores events it doesn't use", () => {
    expect(parseRazorpayEvent({ event: "payment.captured" }, PLAN_IDS).kind).toBe("ignore");
  });
});

describe("pricing (PHASE4_PLAN.md §2)", () => {
  // Worst case: every credit spent on the most expensive features, each priced at exactly 3× cost.
  const worstCostInrPerCredit = (CREDIT_USD / PRICE_MULTIPLIER) * 84;
  const netInr = (paiseInclGst: number) => (paiseInclGst / 100 / 1.18) * (1 - 0.02 * 1.18); // after GST and Razorpay's fee (+GST on it)

  it("every plan and pack is profitable even if every credit is used", () => {
    for (const p of PLANS) {
      const net = netInr(p.inr.month);
      const worst = p.monthlyCredits * worstCostInrPerCredit;
      expect(net, p.id).toBeGreaterThan(worst * 1.5);
      expect(netInr(p.inr.year) / 12, `${p.id} yearly`).toBeGreaterThan(worst * 1.5);
    }
    for (const k of PACKS) expect(netInr(k.inr), k.id).toBeGreaterThan(k.credits * worstCostInrPerCredit * 1.5);
  });

  it("annual plans are 10 months' price, and the credit formula is 3× cost", () => {
    for (const p of PLANS) expect(p.inr.year).toBe(p.inr.month * 10);
    expect(creditsFor(0.0001)).toBe(1); // minimum 1
    expect(creditsFor(0.01)).toBe(3);
    expect(creditsFor(0.15)).toBe(45); // ~a minute of lip sync
  });

  it("the Razorpay setup script charges what the catalog says", () => {
    const script = readFileSync("scripts/razorpay-setup.mjs", "utf8");
    for (const p of PLANS) {
      for (const i of ["month", "year"] as const) {
        const m = script.match(new RegExp(`RAZORPAY_PLAN_${p.id.toUpperCase()}_${i.toUpperCase()}".*?amount: ([\\d_]+)`));
        expect(Number(m?.[1].replaceAll("_", "")), `${p.id}:${i}`).toBe(p.inr[i]);
      }
    }
    expect(formatInr(29_900)).toBe("₹299");
  });
});
