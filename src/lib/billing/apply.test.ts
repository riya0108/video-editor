import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BillingState, SubscriptionRow } from "../cloud/db";
import { applySubscription, type ApplyDeps } from "./apply";
import { addMonth, quote, type BillingView } from "./catalog";

type Action = Parameters<typeof applySubscription>[0];
const action = (o: Partial<Action> = {}): Action => ({ kind: "subscription", userId: "u", plan: "creator", interval: "month", status: "active", providerSubId: "sub_A", startedAt: "2026-12-25T00:00:00Z", currentPeriodEnd: "2027-01-25T00:00:00Z", payment: null, replaces: null, startsAt: null, offer: null, ...o });

let row: SubscriptionRow | null;
let ended: string[];
let cancelled: string[];
let next: BillingState["next"];
let offers: string[];
let deps: ApplyDeps;
beforeEach(() => {
  row = null;
  ended = [];
  cancelled = [];
  next = null;
  offers = [];
  deps = {
    getSubscription: async () => row,
    getBillingState: async () => ({ next, firstOffer: true, upgradeOffer: true }),
    setNextPlan: async (o) => void (next = { plan: o.plan, interval: o.interval, providerSubId: o.providerSubId, startsAt: o.startsAt }),
    clearNextPlan: async (_, id) => void (next?.providerSubId === id && (next = null)),
    markOfferUsed: async (_, o) => void offers.push(o),
    cancelSubscription: async (id) => (cancelled.push(id), { status: "active" }),
    // The same rules as cloud.upsert_subscription: a live subscription is only updated by its own events.
    upsertSubscription: async (o) => {
      if (row && row.providerSubId !== o.providerSubId && (row.status === "active" || row.status === "past_due")) return;
      const { startedAt: _, cancelAtPeriodEnd, ...rest } = o;
      row = { ...rest, cancelAtPeriodEnd: cancelAtPeriodEnd ?? row?.cancelAtPeriodEnd ?? false };
    },
    recordPayment: vi.fn(async () => true),
    endSubscription: async (id) => void ended.push(id),
  };
});

describe("applySubscription", () => {
  it("a late 'authorised' event doesn't take the plan away", async () => {
    await applySubscription(action(), deps);
    await applySubscription(action({ status: "pending" }), deps);
    expect(row?.status).toBe("active");
  });

  it("an upgrade takes over and ends the old subscription, also when delivered twice", async () => {
    await applySubscription(action(), deps);
    const up = action({ plan: "pro", providerSubId: "sub_B", replaces: "sub_A" });
    await applySubscription({ ...up, status: "pending" }, deps); // not paid yet: nothing changes
    expect(row?.plan).toBe("creator");
    expect(ended).toEqual([]);
    await applySubscription(up, deps);
    await applySubscription(up, deps);
    expect(row).toMatchObject({ plan: "pro", providerSubId: "sub_B", status: "active", cancelAtPeriodEnd: false });
    expect(new Set(ended)).toEqual(new Set(["sub_A"]));
    await applySubscription(action({ status: "cancelled" }), deps); // the old one's own cancel event
    expect(row).toMatchObject({ plan: "pro", status: "active" });
  });

  it("an upgrade is stored before the old subscription is ended, so a failure there loses nothing", async () => {
    await applySubscription(action(), deps);
    deps.endSubscription = async () => {
      throw new Error("down");
    };
    await expect(applySubscription(action({ plan: "pro", providerSubId: "sub_B", replaces: "sub_A" }), deps)).rejects.toThrow("down");
    expect(row?.plan).toBe("pro");
  });

  it("subscribing again after cancelling renews, and events keep a scheduled cancellation", async () => {
    await applySubscription(action(), deps);
    row = { ...row!, cancelAtPeriodEnd: true };
    await applySubscription(action(), deps);
    expect(row?.cancelAtPeriodEnd).toBe(true);
    await applySubscription(action({ status: "cancelled" }), deps);
    await applySubscription(action({ providerSubId: "sub_C" }), deps);
    expect(row).toMatchObject({ providerSubId: "sub_C", cancelAtPeriodEnd: false });
  });

  it("a second subscription that isn't an upgrade never replaces a live one", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await applySubscription(action(), deps);
    await applySubscription(action({ plan: "pro", providerSubId: "sub_X" }), deps);
    expect(row?.plan).toBe("creator");
    expect(ended).toEqual([]);
  });
});

describe("plans that start later", () => {
  const END = "2027-01-25T00:00:00Z";
  const later = (o: Partial<Action> = {}) => action({ status: "pending", providerSubId: "sub_L", startsAt: END, replaces: "sub_A", ...o });

  it("a downgrade is stored, stops the current plan renewing, and takes over when first charged", async () => {
    await applySubscription(action({ plan: "pro" }), deps);
    await applySubscription(later(), deps);
    await applySubscription(later(), deps); // redelivered
    expect(row).toMatchObject({ plan: "pro", status: "active", cancelAtPeriodEnd: true });
    expect(cancelled).toEqual(["sub_A"]);
    expect(next).toMatchObject({ plan: "creator", providerSubId: "sub_L" });
    await applySubscription(action({ providerSubId: "sub_L", replaces: "sub_A", startedAt: END }), deps);
    expect(row).toMatchObject({ plan: "creator", providerSubId: "sub_L", cancelAtPeriodEnd: false });
    expect(next).toBeNull();
  });

  it("a restart after cancelling in the UPI app keeps the paid time and never cancels anything else", async () => {
    await applySubscription(action(), deps);
    await applySubscription(action({ status: "cancelled" }), deps);
    await applySubscription(later(), deps);
    expect(row).toMatchObject({ providerSubId: "sub_A", status: "cancelled" });
    expect(next?.providerSubId).toBe("sub_L");
    expect(cancelled).toEqual([]);
  });

  it("cancelling it before it starts removes it", async () => {
    await applySubscription(action({ plan: "pro" }), deps);
    await applySubscription(later(), deps);
    await applySubscription(later({ status: "cancelled", startsAt: null }), deps);
    expect(next).toBeNull();
    expect(row?.plan).toBe("pro");
  });

  it("stays scheduled while its first charge is retried", async () => {
    await applySubscription(action({ plan: "pro" }), deps);
    await applySubscription(later(), deps);
    await applySubscription(later({ status: "past_due", startsAt: null }), deps);
    expect(next?.providerSubId).toBe("sub_L");
    expect(row?.plan).toBe("pro");
  });

  it("a checkout that was never paid leaves no plan behind", async () => {
    await applySubscription(action({ status: "cancelled" }), deps);
    await applySubscription(action({ status: "expired" }), deps);
    expect(row).toBeNull();
  });

  it("upgrading ends a plan that was due to start later", async () => {
    await applySubscription(action(), deps);
    await applySubscription(action({ status: "cancelled" }), deps);
    await applySubscription(later(), deps);
    await applySubscription(action({ plan: "pro", providerSubId: "sub_P", offer: "upgrade" }), deps);
    expect(row).toMatchObject({ plan: "pro", providerSubId: "sub_P" });
    expect(ended).toEqual(["sub_L"]);
    expect(next).toBeNull();
    expect(offers).toEqual(["upgrade"]);
  });

  it("choosing another later plan ends the earlier choice; one made for a replaced plan is dropped", async () => {
    await applySubscription(action({ plan: "pro" }), deps);
    await applySubscription(later(), deps);
    await applySubscription(later({ plan: "pro", providerSubId: "sub_M" }), deps);
    expect(next?.providerSubId).toBe("sub_M");
    expect(ended).toEqual(["sub_L"]);
    await applySubscription(later({ providerSubId: "sub_N", replaces: "sub_OLD" }), deps);
    expect(next?.providerSubId).toBe("sub_M");
    expect(ended).toEqual(["sub_L", "sub_N"]);
  });
});

describe("quote", () => {
  const now = Date.parse("2026-12-26T00:00:00Z");
  const v = (plan?: string, o: Partial<NonNullable<BillingView["subscription"]>> = {}, x: Partial<BillingView> = {}): BillingView => ({ subscription: plan ? { plan: plan.split(":")[0], interval: plan.split(":")[1] as "month", status: "active", currentPeriodEnd: "2027-01-25T00:00:00Z", cancelAtPeriodEnd: false, ...o } : null, next: null, firstOffer: !plan, upgradeOffer: true, ...x });
  const q = (view: BillingView, to: string) => quote(view, { plan: to.split(":")[0] as "pro", interval: to.split(":")[1] as "month" }, now);

  it("new customers pay ₹100 or ₹400 for the first month, monthly plans only", () => {
    expect(q(v(), "creator:month")).toMatchObject({ kind: "buy", payNow: 10_000, full: 29_900, offer: "first" });
    expect(q(v(), "pro:month")).toMatchObject({ kind: "buy", payNow: 40_000, full: 79_900, offer: "first" });
    expect(q(v(), "creator:year")).toMatchObject({ payNow: 299_000, offer: null });
    expect(q(v(undefined, {}, { firstOffer: false }), "creator:month")).toMatchObject({ payNow: 29_900, offer: null });
  });

  it("Creator → Pro costs ₹500 once, then full price", () => {
    expect(q(v("creator:month"), "pro:month")).toMatchObject({ kind: "buy", payNow: 50_000, offer: "upgrade", replaces: true });
    expect(q(v("creator:month", {}, { upgradeOffer: false }), "pro:month")).toMatchObject({ payNow: 79_900, offer: null });
    expect(q(v("creator:month", { status: "cancelled" }), "pro:month")).toMatchObject({ payNow: 50_000, replaces: false });
  });

  it("nobody pays again for time already paid for", () => {
    const at = "2027-01-25T00:00:00Z";
    expect(q(v("pro:month"), "creator:month")).toEqual({ kind: "later", full: 29_900, startsAt: at });
    expect(q(v("creator:month", { status: "cancelled" }), "creator:month")).toEqual({ kind: "later", full: 29_900, startsAt: at });
    expect(q(v("creator:month", { cancelAtPeriodEnd: true }), "creator:month")).toMatchObject({ kind: "later" });
    expect(q(v("creator:year"), "pro:month")).toMatchObject({ kind: "later" });
  });

  it("offers nothing for the current, scheduled or renewing plan", () => {
    expect(q(v("creator:month"), "creator:month")).toEqual({ kind: "none", why: "current" });
    expect(q(v("pro:month", { cancelAtPeriodEnd: true }, { next: { plan: "creator", interval: "month", startsAt: "x" } }), "creator:month")).toEqual({ kind: "none", why: "scheduled" });
    // The scheduled plan is about to be charged: buying again would charge twice.
    const ended = { status: "cancelled", currentPeriodEnd: "2026-12-25T00:00:00Z" };
    expect(q(v("pro:month", ended, { next: { plan: "creator", interval: "month", startsAt: "2026-12-25T00:00:00Z" } }), "creator:month")).toEqual({ kind: "none", why: "renewing" });
    expect(q(v("creator:month", { status: "past_due", currentPeriodEnd: "2026-12-25T00:00:00Z" }), "pro:month")).toEqual({ kind: "none", why: "renewing" });
  });

  it("adds a calendar month like the database", () => {
    expect(addMonth(new Date("2027-01-31T10:00:00Z")).toISOString()).toBe("2027-02-28T10:00:00.000Z");
    expect(addMonth(new Date("2026-12-26T10:00:00Z")).toISOString()).toBe("2027-01-26T10:00:00.000Z");
  });
});
