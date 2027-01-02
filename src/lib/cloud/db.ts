import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { cloudConfig } from "./config";
import { serverEnv } from "../server-env";

/**
 * CLOUD DATABASE ACCESS (server-only). Connects as the least-privilege `clipbench_server` role through Supabase's
 * transaction pooler; that role can only EXECUTE the `cloud.*` functions (supabase/migrations/*_cloud_m0.sql), so every
 * credit and budget rule is enforced inside the database, atomically. TLS is verified against Supabase's root CA
 * (bundled at supabase/prod-ca-2021.crt; override with CLOUD_DATABASE_CA_FILE).
 */

export type JobStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";

export interface Job {
  id: string;
  userKey: string;
  userId: string | null;
  feature: string;
  status: JobStatus;
  params: unknown;
  consent: boolean;
  uploadPaths: string[];
  creditDay: string;
  estCredits: number;
  estUsd: number;
  chargedCredits: number;
  costUsd: number;
  result: unknown;
  error: string | null;
  attempts: number;
  maxAttempts: number;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

/** An account's credits and plan (cloud.get_account): credits are grants — monthly plan, sign-up, packs, admin. */
export interface Account {
  available: number;
  reserved: number;
  plan: "creator" | "pro" | null;
  pro: boolean;
  bySource: Partial<Record<"plan" | "signup" | "pack" | "admin", { available: number; expiresAt: string | null }>>;
  subscription: { plan: string; interval: "month" | "year"; status: SubscriptionStatus; provider: string; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean } | null;
  payments: { item: string; kind: "subscription" | "pack"; amountMinor: number; currency: string; at: string }[];
}

export type SubscriptionStatus = "pending" | "active" | "past_due" | "cancelled" | "expired";

export interface SubscriptionRow {
  userId: string;
  plan: string;
  interval: "month" | "year";
  status: SubscriptionStatus;
  provider: string;
  providerSubId: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
}

/** Codes the database raises; anything else is an unexpected server error. */
export type CloudErrorCode = "sign_in_required" | "cloud_paused" | "invalid_estimate" | "too_many_active_jobs" | "insufficient_credits" | "daily_budget_reached" | "job_not_running" | "unknown_setting" | "grant_owner_mismatch" | "not_configured";

export class CloudError extends Error {
  constructor(
    readonly code: CloudErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = "CloudError";
  }
}

const KNOWN: CloudErrorCode[] = ["sign_in_required", "cloud_paused", "invalid_estimate", "too_many_active_jobs", "insufficient_credits", "daily_budget_reached", "job_not_running", "unknown_setting", "grant_owner_mismatch"];

// DATE columns as the literal 'YYYY-MM-DD' the database holds. node-postgres's default turns them into a Date at LOCAL
// midnight, which reads as the previous day anywhere east of UTC (credit days are UTC days).
pg.types.setTypeParser(1082, (v: string) => v);

let pool: pg.Pool | null = null;

function caCert(): string | undefined {
  const file = serverEnv("CLOUD_DATABASE_CA_FILE") ?? join(process.cwd(), "supabase", "prod-ca-2021.crt");
  return existsSync(file) ? readFileSync(file, "utf8") : undefined;
}

export function cloudDb(url = cloudConfig().databaseUrl): pg.Pool {
  if (!url) throw new CloudError("not_configured", "Cloud features aren't configured on this server.");
  if (!pool) {
    const ca = caCert();
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
    pool = new pg.Pool({
      connectionString: url,
      max: 5,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
      // The worker polls often enough that a connection is never idle, so without these one could live for days and
      // fail (ECONNRESET / ETIMEDOUT) the first time it's used after the pooler or network silently dropped it.
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
      maxLifetimeSeconds: 300,
      ssl: local ? undefined : ca ? { ca, rejectUnauthorized: true } : { rejectUnauthorized: true },
    });
    pool.on("error", (e) => console.error("[cloud] database pool error:", e.message));
  }
  return pool;
}

/** True for errors that mean "the database connection broke", as opposed to a query that failed. */
export function isConnectionError(e: unknown): boolean {
  const code = (e as { code?: string })?.code;
  if (code && ["ECONNRESET", "ETIMEDOUT", "ECONNREFUSED", "EPIPE", "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH", "57P01"].includes(code)) return true;
  // "tenant/user ... not found" is what Supabase's pooler answers while the project is paused.
  return /Connection terminated|connection timeout|timeout exceeded when trying to connect|tenant\/user .* not found/i.test((e as Error)?.message ?? "");
}

/** Test-only: close and forget the pool. */
export async function closeCloudDb(): Promise<void> {
  const p = pool;
  pool = null;
  await p?.end();
}

async function call<T>(sql: string, args: unknown[], db = cloudDb()): Promise<T[]> {
  try {
    const r = await db.query(sql, args);
    return r.rows as T[];
  } catch (e) {
    const msg = (e as Error).message;
    const code = KNOWN.find((k) => msg === k || msg.startsWith(`${k}`));
    if (code) throw new CloudError(code);
    throw e;
  }
}

type Row = Record<string, unknown>;
const num = (v: unknown) => (typeof v === "string" ? Number(v) : (v as number));
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v == null ? null : String(v));
const day = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v));

export function toJob(r: Row): Job {
  return {
    id: r.id as string,
    userKey: r.user_key as string,
    userId: (r.user_id as string) ?? null,
    feature: r.feature as string,
    status: r.status as JobStatus,
    params: r.params,
    consent: !!r.consent,
    uploadPaths: (r.upload_paths as string[]) ?? [],
    creditDay: day(r.credit_day),
    estCredits: num(r.est_credits),
    estUsd: num(r.est_usd),
    chargedCredits: num(r.charged_credits),
    costUsd: num(r.cost_usd),
    result: r.result ?? null,
    error: (r.error as string) ?? null,
    attempts: num(r.attempts),
    maxAttempts: num(r.max_attempts),
    createdAt: iso(r.created_at)!,
    startedAt: iso(r.started_at),
    finishedAt: iso(r.finished_at),
  };
}

export async function reserveJob(o: { userKey: string; userId: string | null; feature: string; params: unknown; credits: number; usd: number; maxActive: number; consent: boolean; uploadPaths: string[] }, db?: pg.Pool): Promise<Job> {
  const rows = await call<Row>("select * from cloud.reserve_job($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9)", [o.userKey, o.userId, o.feature, JSON.stringify(o.params ?? {}), o.credits, o.usd, o.maxActive, o.consent, o.uploadPaths], db);
  return toJob(rows[0]);
}

export async function claimJob(worker: string, db?: pg.Pool): Promise<Job | null> {
  const rows = await call<Row>("select * from cloud.claim_job($1)", [worker], db);
  return rows[0]?.id ? toJob(rows[0]) : null;
}

export async function settleJob(id: string, credits: number, costUsd: number, result: unknown, db?: pg.Pool): Promise<Job> {
  const rows = await call<Row>("select * from cloud.settle_job($1, $2, $3, $4::jsonb)", [id, credits, costUsd, JSON.stringify(result ?? null)], db);
  return toJob(rows[0]);
}

export async function failJob(id: string, error: string, costUsd: number, retry: boolean, db?: pg.Pool): Promise<Job> {
  const rows = await call<Row>("select * from cloud.fail_job($1, $2, $3, $4)", [id, error.slice(0, 500), costUsd, retry], db);
  return toJob(rows[0]);
}

export async function cancelJob(id: string, userKey: string, db?: pg.Pool): Promise<boolean> {
  const rows = await call<{ cancel_job: boolean }>("select cloud.cancel_job($1, $2)", [id, userKey], db);
  return !!rows[0]?.cancel_job;
}

export async function requeueStale(olderThanSec: number, db?: pg.Pool): Promise<number> {
  const rows = await call<{ requeue_stale: number }>("select cloud.requeue_stale(make_interval(secs => $1))", [olderThanSec], db);
  return num(rows[0]?.requeue_stale ?? 0);
}

/** Credits and plan; also issues the current plan month's grant if it's due. Anonymous (null) has nothing. */
export async function getAccount(userId: string | null, db?: pg.Pool): Promise<Account> {
  const [r] = await call<{ get_account: Account }>("select cloud.get_account($1)", [userId], db);
  const a = r.get_account;
  return { ...a, available: num(a.available), reserved: num(a.reserved ?? 0), plan: a.plan ?? null, pro: !!a.pro, subscription: a.subscription ?? null, payments: a.payments ?? [] };
}

/** The one-time sign-up credits; safe to call on every request (granted once per account). */
export async function ensureSignupGrant(userId: string, credits: number, db?: pg.Pool): Promise<void> {
  await call("select cloud.ensure_signup_grant($1, $2)", [userId, credits], db);
}

/** Grants credits (idempotent per source + ref: a webhook delivered twice grants once). */
export async function grantCredits(o: { userId: string; source: "pack" | "admin"; ref: string; credits: number }, db?: pg.Pool): Promise<void> {
  await call("select cloud.grant_credits($1, $2, $3, $4, null, null)", [o.userId, o.source, o.ref, o.credits], db);
}

export async function upsertSubscription(o: { userId: string; plan: string; interval: "month" | "year"; status: SubscriptionStatus; provider: string; providerSubId: string; startedAt: string | null; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean | null }, db?: pg.Pool): Promise<void> {
  await call("select cloud.upsert_subscription($1, $2, $3, $4, $5, $6, $7, $8, $9)", [o.userId, o.plan, o.interval, o.status, o.provider, o.providerSubId, o.startedAt, o.currentPeriodEnd, o.cancelAtPeriodEnd], db);
}

export async function getSubscription(userId: string, db?: pg.Pool): Promise<SubscriptionRow | null> {
  const [r] = await call<Row>("select * from cloud.get_subscription($1)", [userId], db);
  if (!r) return null;
  return { userId: r.user_id as string, plan: r.plan as string, interval: r.billing_interval as "month" | "year", status: r.status as SubscriptionStatus, provider: r.provider as string, providerSubId: r.provider_sub_id as string, currentPeriodEnd: iso(r.current_period_end), cancelAtPeriodEnd: !!r.cancel_at_period_end };
}

/** A plan approved to start when the current one ends, and which one-time offers the account can still have. */
export interface BillingState {
  next: { plan: string; interval: "month" | "year"; providerSubId: string; startsAt: string } | null;
  firstOffer: boolean;
  upgradeOffer: boolean;
}

export async function getBillingState(userId: string, db?: pg.Pool): Promise<BillingState> {
  const [r] = await call<{ get_billing_state: BillingState }>("select cloud.get_billing_state($1)", [userId], db);
  return r.get_billing_state;
}

export async function setNextPlan(o: { userId: string; plan: string; interval: "month" | "year"; providerSubId: string; startsAt: string }, db?: pg.Pool): Promise<void> {
  await call("select cloud.set_next_plan($1, $2, $3, $4, $5)", [o.userId, o.plan, o.interval, o.providerSubId, o.startsAt], db);
}

export async function clearNextPlan(userId: string, providerSubId: string, db?: pg.Pool): Promise<void> {
  await call("select cloud.clear_next_plan($1, $2)", [userId, providerSubId], db);
}

export async function markOfferUsed(userId: string, offer: "first" | "upgrade", db?: pg.Pool): Promise<void> {
  await call("select cloud.mark_offer_used($1, $2)", [userId, offer], db);
}

/** Records a payment for the account's history. False when it was already recorded. */
export async function recordPayment(o: { provider: string; ref: string; userId: string; kind: "subscription" | "pack"; item: string; amountMinor: number; currency: string }, db?: pg.Pool): Promise<boolean> {
  const [r] = await call<{ record_payment: boolean }>("select cloud.record_payment($1, $2, $3, $4, $5, $6, $7)", [o.provider, o.ref, o.userId, o.kind, o.item, o.amountMinor, o.currency], db);
  return !!r?.record_payment;
}

export async function eventProcessed(provider: string, eventId: string, db?: pg.Pool): Promise<boolean> {
  const [r] = await call<{ event_processed: boolean }>("select cloud.event_processed($1, $2)", [provider, eventId], db);
  return !!r?.event_processed;
}

export async function markEventProcessed(provider: string, eventId: string, kind: string, db?: pg.Pool): Promise<void> {
  await call("select cloud.mark_event_processed($1, $2, $3)", [provider, eventId, kind], db);
}

/** Issues due monthly grants (annual plans get a fresh allowance each month). */
export async function syncAllPlanGrants(db?: pg.Pool): Promise<number> {
  const [r] = await call<{ sync_all_plan_grants: number }>("select cloud.sync_all_plan_grants()", [], db);
  return num(r?.sync_all_plan_grants ?? 0);
}

export async function getJob(id: string, userKey: string, db?: pg.Pool): Promise<Job | null> {
  const rows = await call<Row>("select * from cloud.get_job($1, $2)", [id, userKey], db);
  return rows[0] ? toJob(rows[0]) : null;
}

export async function listJobs(userKey: string, limit = 20, db?: pg.Pool): Promise<Job[]> {
  return (await call<Row>("select * from cloud.list_jobs($1, $2)", [userKey, limit], db)).map(toJob);
}

export async function expiredUploads(olderThanSec: number, db?: pg.Pool): Promise<{ jobId: string; path: string }[]> {
  return (await call<{ job_id: string; path: string }>("select * from cloud.expired_uploads(make_interval(secs => $1))", [olderThanSec], db)).map((r) => ({ jobId: r.job_id, path: r.path }));
}

export async function markUploadsCleared(jobIds: string[], db?: pg.Pool): Promise<number> {
  const rows = await call<{ mark_uploads_cleared: number }>("select cloud.mark_uploads_cleared($1::uuid[])", [jobIds], db);
  return num(rows[0]?.mark_uploads_cleared ?? 0);
}

export async function redactOldJobs(olderThanSec: number, db?: pg.Pool): Promise<number> {
  const rows = await call<{ redact_old_jobs: number }>("select cloud.redact_old_jobs(make_interval(secs => $1))", [olderThanSec], db);
  return num(rows[0]?.redact_old_jobs ?? 0);
}

export async function setSetting(key: "ai_enabled" | "global_daily_budget_usd", value: boolean | number, db?: pg.Pool): Promise<void> {
  await call("select cloud.set_setting($1, $2::jsonb)", [key, JSON.stringify(value)], db);
}

export async function adminSpend(days = 14, db?: pg.Pool): Promise<AdminSpend> {
  const [r] = await call<{ admin_spend: AdminSpend }>("select cloud.admin_spend($1)", [days], db);
  return r.admin_spend;
}

export interface AdminSpend {
  settings: { ai_enabled?: boolean; global_daily_budget_usd?: number };
  today: string;
  days: { day: string; cap_usd: number; reserved_usd: number; spent_usd: number }[];
  by_feature: { day: string; feature: string; jobs: number; succeeded: number; failed: number; credits: number; cost_usd: number }[];
  by_hour_today: { hour: number; cost_usd: number; jobs: number }[];
  queue: { queued: number; running: number };
}

/** Anonymous visitor statistics: daily totals (lib/site/visits.ts). */
export async function saveVisits(counts: { kind: string; name: string; n: number }[], db?: pg.Pool): Promise<void> {
  await call("select cloud.count_visits($1::jsonb)", [JSON.stringify(counts)], db);
}

export interface VisitStats {
  today: string;
  days: { day: string; visits: number; pages: number; exports: number }[];
  totals: { kind: "page" | "source" | "device" | "tool" | "export" | "campaign" | "signup" | "paid"; name: string; n: number }[];
}

export async function visitStats(days: number, db?: pg.Pool): Promise<VisitStats> {
  const [r] = await call<{ visit_stats: VisitStats }>("select cloud.visit_stats($1)", [days], db);
  return r.visit_stats;
}

/** "The site is running", for the outage alerts (lib/site/heartbeat.ts). */
export async function beat(): Promise<void> {
  await call("select cloud.beat()", []);
}
