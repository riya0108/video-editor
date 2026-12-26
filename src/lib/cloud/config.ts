import { SIGNUP_CREDITS } from "../billing/catalog";
import { serverEnv } from "../server-env";

/**
 * CLOUD CONFIG (server-only) — PHASE4_PLAN.md §2, §7. Credits come from paid plans, packs and a one-time sign-up grant
 * (approved 2026-11-18; the 50/10 daily allowances are gone). The $25/day global cap is stored in the database so the
 * admin page can change it live; at most 2 jobs in flight per user.
 */
export { CREDIT_USD } from "./features";

export interface CloudConfig {
  databaseUrl?: string;
  supabaseUrl?: string;
  publishableKey?: string;
  /** Supabase secret (service) key — only for Storage (uploads). */
  secretKey?: string;
  turnstileSecret?: string;
  adminToken?: string;
  anonSalt: string;
  /** One-time credits for a new account (plan: 25). */
  signupCredits: number;
  maxActiveJobs: number;
  devFeatures: boolean;
  /** "inline" (default): the server process also runs the job worker. "off": a separate worker process does. */
  worker: "inline" | "off";
}

const int = (v: string | undefined, d: number) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : d;
};

export function cloudConfig(): CloudConfig {
  return {
    databaseUrl: serverEnv("CLOUD_DATABASE_URL"),
    supabaseUrl: serverEnv("PUBLIC_SUPABASE_URL"),
    publishableKey: serverEnv("PUBLIC_SUPABASE_PUBLISHABLE_KEY"),
    secretKey: serverEnv("SUPABASE_SECRET_KEY"),
    turnstileSecret: serverEnv("TURNSTILE_SECRET_KEY"),
    adminToken: serverEnv("CLOUD_ADMIN_TOKEN"),
    anonSalt: serverEnv("ANON_KEY_SALT") ?? "clipbench-anon-dev-salt",
    signupCredits: int(serverEnv("CLOUD_SIGNUP_CREDITS"), SIGNUP_CREDITS),
    maxActiveJobs: int(serverEnv("CLOUD_MAX_ACTIVE_JOBS"), 2),
    devFeatures: serverEnv("PUBLIC_CLOUD_DEV_FEATURES") === "true",
    worker: workerMode(serverEnv("CLOUD_WORKER"), process.env.NODE_ENV),
  };
}

/**
 * Only the deployed server (NODE_ENV=production, set in the Dockerfile) runs jobs unless told otherwise: a copy of the
 * site on a developer's computer shares the live queue and would take customers' jobs.
 */
export function workerMode(setting: string | undefined, nodeEnv: string | undefined): "inline" | "off" {
  if (setting === "off") return "off";
  return setting === "on" || nodeEnv === "production" ? "inline" : "off";
}

/** What's missing for the cloud features to work at all (shown on the admin page and in /api/cloud/me). */
export function cloudConfigProblems(c = cloudConfig()): string[] {
  const p: string[] = [];
  if (!c.databaseUrl) p.push("CLOUD_DATABASE_URL is not set");
  if (!c.supabaseUrl || !c.publishableKey) p.push("PUBLIC_SUPABASE_URL / PUBLIC_SUPABASE_PUBLISHABLE_KEY are not set (sign-in won't work)");
  if (!c.turnstileSecret) p.push("TURNSTILE_SECRET_KEY is not set (bot protection is off)");
  if (!c.adminToken) p.push("CLOUD_ADMIN_TOKEN is not set (the admin page is locked)");
  if (!c.secretKey) p.push("SUPABASE_SECRET_KEY is not set (features that upload media are unavailable)");
  if (!serverEnv("ANTHROPIC_API_KEY")) p.push("ANTHROPIC_API_KEY is not set (caption translation and the script writer are unavailable)");
  if (!serverEnv("ANON_KEY_SALT")) p.push("ANON_KEY_SALT is not set (a built-in development salt is used)");
  return p;
}
