import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SubscriptionRow } from "../cloud/db";
import { applySubscription, type ApplyDeps } from "./apply";
import { planChange } from "./catalog";

type Action = Parameters<typeof applySubscription>[0];
const action = (o: Partial<Action> = {}): Action => ({ kind: "subscription", userId: "u", plan: "creator", interval: "month", status: "active", providerSubId: "sub_A", startedAt: "2026-12-25T00:00:00Z", currentPeriodEnd: "2027-01-25T00:00:00Z", payment: null, replaces: null, ...o });

let row: SubscriptionRow | null;
let ended: string[];
let deps: ApplyDeps;
beforeEach(() => {
  row = null;
  ended = [];
  deps = {
    getSubscription: async () => row,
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

describe("planChange", () => {
  const c = (a: string, b: string) => {
    const [p, i] = a.split(":"), [q, j] = b.split(":");
    return planChange({ plan: p, interval: i as "month" }, { plan: q as "pro", interval: j as "month" });
  };
  it("only allows changes now when no paid-for time is lost", () => {
    expect(c("creator:month", "creator:month")).toBe("same");
    expect(c("creator:month", "pro:month")).toBe("now");
    expect(c("creator:month", "creator:year")).toBe("now");
    expect(c("pro:month", "creator:month")).toBe("later");
    expect(c("pro:month", "creator:year")).toBe("later");
    expect(c("creator:year", "pro:month")).toBe("later");
    expect(c("creator:year", "creator:month")).toBe("later");
  });
});
