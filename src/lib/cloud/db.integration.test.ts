import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { adminSpend, cancelJob, claimJob, CloudError, ensureSignupGrant, failJob, getAccount, getJob, grantCredits, requeueStale, reserveJob, setSetting, settleJob, upsertSubscription, type Job } from "./db";

/**
 * CREDIT/JOB INVARIANTS against a REAL Postgres with the cloud migrations applied, as the least-privilege server role.
 * Each test uses a fresh random account that starts with 10 credits (an admin grant).
 * Skipped unless CLOUD_TEST_DATABASE_URL is set. Use a DEVELOPMENT project only: it briefly changes the global cap and
 * the kill switch (restoring them), and must not run while a worker is consuming the same queue.
 *
 *   CLOUD_TEST_DATABASE_URL="$(grep ^CLOUD_DATABASE_URL .env | cut -d= -f2-)" npx vitest run src/lib/cloud/db.integration.test.ts
 */
const url = process.env.CLOUD_TEST_DATABASE_URL;
const run = `t${Date.now().toString(36)}`;
let db: pg.Pool;

interface TestUser {
  id: string;
  key: string;
}
/** A fresh account holding `credits` (as an admin grant). */
async function newUser(credits = 10): Promise<TestUser> {
  const id = randomUUID();
  if (credits) await grantCredits({ userId: id, source: "admin", ref: `test:${run}:${id}`, credits }, db);
  return { id, key: `u:${id}` };
}
const reserve = (u: TestUser, credits: number, o: Partial<{ usd: number; maxActive: number }> = {}) =>
  reserveJob({ userKey: u.key, userId: u.id, feature: "echo", params: { text: "x" }, credits, usd: o.usd ?? 0, maxActive: o.maxActive ?? 100, consent: false, uploadPaths: [] }, db);
const available = async (u: TestUser) => (await getAccount(u.id, db)).available;
const cancelAll = async (u: TestUser) => {
  const jobs = await db.query("select * from cloud.list_jobs($1, 100)", [u.key]);
  for (const j of jobs.rows) await cancelJob(j.id, u.key, db);
};

/** Claims until it gets this test's job (other runs' leftovers may sit in the queue). */
async function claimMine(id: string): Promise<Job> {
  for (let i = 0; i < 50; i++) {
    const j = await claimJob(`test-${run}`, db);
    if (!j) break;
    if (j.id === id) return j;
    await failJob(j.id, "claimed by test cleanup", 0, false, db); // not ours: fail it so it leaves the queue
  }
  throw new Error("couldn't claim the test job");
}

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof CloudError ? e.code : (e as Error).message;
  }
};

describe.skipIf(!url)("cloud database (real Postgres)", () => {
  beforeAll(() => {
    db = new pg.Pool({ connectionString: url, max: 20, ssl: { ca: readFileSync(join(process.cwd(), "supabase", "prod-ca-2021.crt"), "utf8"), rejectUnauthorized: true } });
  });
  afterAll(async () => {
    await setSetting("ai_enabled", true, db).catch(() => {});
    await setSetting("global_daily_budget_usd", 25, db).catch(() => {});
    await db.end();
  });

  it("concurrent submissions can never overdraw: 25 at once against 10 credits -> exactly 10 succeed", async () => {
    const user = await newUser(10);
    const results = await Promise.all(Array.from({ length: 25 }, () => code(reserve(user, 1))));
    expect(results.filter((r) => r === "ok")).toHaveLength(10);
    expect(results.filter((r) => r === "insufficient_credits")).toHaveLength(15);
    expect(await getAccount(user.id, db)).toMatchObject({ available: 0, reserved: 10 });
    await cancelAll(user); // leave the queue clean for the next tests
    expect(await available(user)).toBe(10);
  }, 60_000);

  it("limits jobs in flight per user", async () => {
    const user = await newUser();
    expect(await code(reserve(user, 1, { maxActive: 2 }))).toBe("ok");
    expect(await code(reserve(user, 1, { maxActive: 2 }))).toBe("ok");
    expect(await code(reserve(user, 1, { maxActive: 2 }))).toBe("too_many_active_jobs");
    await cancelAll(user);
  });

  it("success charges the actual credits, never more than reserved", async () => {
    const user = await newUser();
    const j = await reserve(user, 5);
    await claimMine(j.id);
    const done = await settleJob(j.id, 9, 0.002, { text: "done" }, db);
    expect(done).toMatchObject({ status: "succeeded", chargedCredits: 5, result: { text: "done" } });
    expect(await getAccount(user.id, db)).toMatchObject({ available: 5, reserved: 0 });
    expect(await code(settleJob(j.id, 1, 0, null, db))).toBe("job_not_running");
  });

  it("failure retries keep the reservation; the final failure refunds in full", async () => {
    const user = await newUser();
    const j = await reserve(user, 4);
    await claimMine(j.id);
    const retried = await failJob(j.id, "provider 503", 0.001, true, db);
    expect(retried.status).toBe("queued");
    expect((await getAccount(user.id, db)).reserved).toBe(4);
    await claimMine(j.id);
    const failed = await failJob(j.id, "provider 503", 0.001, false, db);
    expect(failed).toMatchObject({ status: "failed", costUsd: 0.002 });
    expect(await getAccount(user.id, db)).toMatchObject({ reserved: 0, available: 10 });
  });

  it("cancelling refunds a queued job, but not one already running; users can't see others' jobs", async () => {
    const user = await newUser();
    const a = await reserve(user, 2);
    expect(await cancelJob(a.id, `u:${randomUUID()}`, db)).toBe(false);
    expect(await getJob(a.id, `u:${randomUUID()}`, db)).toBeNull();
    expect(await cancelJob(a.id, user.key, db)).toBe(true);
    expect(await available(user)).toBe(10);
    const b = await reserve(user, 2);
    await claimMine(b.id);
    expect(await cancelJob(b.id, user.key, db)).toBe(false);
    await settleJob(b.id, 2, 0, null, db);
  });

  it("a worker that dies mid-job: the job goes back to the queue", async () => {
    const user = await newUser();
    const j = await reserve(user, 1);
    await claimMine(j.id);
    expect(await requeueStale(0, db)).toBeGreaterThanOrEqual(1);
    expect((await getJob(j.id, user.key, db))?.status).toBe("queued");
    await cancelJob(j.id, user.key, db);
  });

  it("the global daily cap and the kill switch stop new jobs", async () => {
    const user = await newUser();
    const s = await adminSpend(1, db);
    const today = s.days.find((d) => d.day === s.today);
    const committed = today ? Number(today.reserved_usd) + Number(today.spent_usd) : 0;
    await setSetting("global_daily_budget_usd", committed + 0.05, db);
    try {
      const ok = await reserve(user, 1, { usd: 0.04 });
      expect(await code(reserve(user, 1, { usd: 0.04 }))).toBe("daily_budget_reached");
      await cancelJob(ok.id, user.key, db);
      expect(await code(reserve(user, 1, { usd: 0.04 }))).toBe("ok"); // the cancel released its budget
      await setSetting("ai_enabled", false, db);
      expect(await code(reserve(user, 1))).toBe("cloud_paused");
    } finally {
      await setSetting("ai_enabled", true, db);
      await setSetting("global_daily_budget_usd", 25, db);
      await cancelAll(user);
    }
  });

  it("anonymous visitors get nothing; sign-up credits are granted once", async () => {
    expect(await code(reserveJob({ userKey: `a:${run}`, userId: null, feature: "echo", params: {}, credits: 1, usd: 0, maxActive: 5, consent: false, uploadPaths: [] }, db))).toBe("sign_in_required");
    const user = await newUser(0);
    await ensureSignupGrant(user.id, 25, db);
    await ensureSignupGrant(user.id, 25, db);
    expect(await available(user)).toBe(25);
  });

  it("plans: the month's credits are spent first, a pack webhook delivered twice grants once, an upgrade tops up", async () => {
    const user = await newUser(10); // 10 admin credits
    const sub = `sub_test_${run}_${user.id.slice(0, 8)}`;
    const subscribe = (plan: "creator" | "pro") =>
      upsertSubscription({ userId: user.id, plan, interval: "month", status: "active", provider: "test", providerSubId: sub, startedAt: new Date(Date.now() - 86_400_000).toISOString(), currentPeriodEnd: new Date(Date.now() + 29 * 86_400_000).toISOString(), cancelAtPeriodEnd: null }, db);
    await subscribe("creator");
    let a = await getAccount(user.id, db);
    expect(a).toMatchObject({ plan: "creator", pro: false, available: 310 });
    const j = await reserve(user, 20);
    a = await getAccount(user.id, db);
    expect(a.bySource.plan?.available).toBe(280);
    expect(a.bySource.admin?.available).toBe(10);
    expect(j.estCredits).toBe(20);
    await cancelJob(j.id, user.key, db);

    await grantCredits({ userId: user.id, source: "pack", ref: `test:${run}:order:${user.id}`, credits: 100 }, db);
    await grantCredits({ userId: user.id, source: "pack", ref: `test:${run}:order:${user.id}`, credits: 100 }, db);
    expect(await available(user)).toBe(410);

    await subscribe("pro");
    a = await getAccount(user.id, db);
    expect(a).toMatchObject({ plan: "pro", pro: true });
    expect(a.bySource.plan?.available).toBe(1000);
    const p = await reserve(user, 1);
    expect((await db.query("select cloud.get_job($1, $2) as j", [p.id, user.key])).rows[0]).toBeTruthy();
    await cancelJob(p.id, user.key, db);
  });

  it("the server role can't touch the tables directly", async () => {
    expect(await code(db.query("select * from cloud.jobs limit 1"))).toMatch(/permission denied/);
    expect(await code(db.query("update cloud.credit_days set used = 0"))).toMatch(/permission denied/);
    expect(await code(db.query("update cloud.credit_grants set used = 0"))).toMatch(/permission denied/);
    expect(await code(db.query("select * from cloud.subscriptions"))).toMatch(/permission denied/);
  });
});
