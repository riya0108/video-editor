import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { countSignup } from "../site/count";

/**
 * CLOUD AI — BROWSER SIDE. Sign-in (Supabase Auth: email magic link), the account's plan and credits, and submitting /
 * following cloud jobs through this site's /api/cloud routes. The browser never talks to the database: it only holds
 * its Supabase session, whose access token the server verifies on every request.
 */

const SUPABASE_URL = import.meta.env.PUBLIC_SUPABASE_URL as string | undefined;
const SUPABASE_KEY = import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY as string | undefined;
const TURNSTILE_SITE_KEY = import.meta.env.PUBLIC_TURNSTILE_SITE_KEY as string | undefined;

export const cloudAuthAvailable = !!(SUPABASE_URL && SUPABASE_KEY);

let supabase: SupabaseClient | null = null;
export function auth(): SupabaseClient | null {
  if (!cloudAuthAvailable || typeof window === "undefined") return null;
  if (!supabase) {
    supabase = createClient(SUPABASE_URL!, SUPABASE_KEY!, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" } });
    // Tells the site header's account button (AccountButton.astro).
    supabase.auth.onAuthStateChange((event, session) => {
      window.dispatchEvent(new Event("clipbench:auth"));
      if (event === "SIGNED_IN" && session) countSignup(session.user);
    });
  }
  return supabase;
}

export async function currentSession(): Promise<Session | null> {
  const a = auth();
  if (!a) return null;
  const { data } = await a.auth.getSession();
  return data.session;
}

/** Sends a sign-in link to `email`; the link brings the user back to this page, signed in. */
export async function sendMagicLink(email: string): Promise<{ ok: boolean; error?: string }> {
  const a = auth();
  if (!a) return { ok: false, error: "Sign-in isn't set up on this site." };
  const { error } = await a.auth.signInWithOtp({ email, options: { emailRedirectTo: `${location.origin}${location.pathname}`, shouldCreateUser: true } });
  return error ? { ok: false, error: error.status === 429 ? "Too many sign-in emails — try again in a little while." : error.message } : { ok: true };
}

/** Signs out of this browser, or of every device the account is signed in on. */
export async function signOut(scope: "local" | "global" = "local"): Promise<void> {
  const r = await auth()?.auth.signOut({ scope });
  if (r?.error) throw new Error(r.error.message);
}

/** The signed-in user's profile, from their sign-in account. */
export async function fetchProfile(): Promise<{ name: string; email: string | null; createdAt: string | null } | null> {
  const user = (await currentSession())?.user;
  if (!user) return null;
  const name: unknown = user.user_metadata?.full_name;
  return { name: typeof name === "string" ? name : "", email: user.email ?? null, createdAt: user.created_at ?? null };
}

export const MAX_NAME = 60;

/** Saves the optional display name (kept with the sign-in account; empty clears it). */
export async function saveName(name: string): Promise<void> {
  const a = auth();
  if (!a) throw new Error("Sign-in isn't set up on this site.");
  const { error } = await a.auth.updateUser({ data: { full_name: name.trim().slice(0, MAX_NAME) } });
  if (error) throw new Error(error.message);
}

export class CloudApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "CloudApiError";
  }
}

/** fetch() against /api/cloud with the signed-in user's access token (if any). */
export async function cloudFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  return apiFetch<T>(`/api/cloud${path}`, init);
}

/** fetch() against one of this site's API routes with the signed-in user's access token (if any). */
export async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const session = await currentSession();
  const headers = new Headers(init.headers);
  if (session) headers.set("Authorization", `Bearer ${session.access_token}`);
  if (init.body) headers.set("Content-Type", "application/json");
  const r = await fetch(url, { ...init, headers });
  const data = (await r.json().catch(() => ({}))) as { error?: { code: string; message: string } };
  if (!r.ok) throw new CloudApiError(data.error?.code ?? "server_error", data.error?.message ?? (r.status === 429 ? "Too many requests — slow down a little." : "Something went wrong."), r.status);
  return data as T;
}

export interface CloudMe {
  configured: boolean;
  signedIn: boolean;
  email?: string | null;
  credits?: {
    available: number;
    reserved: number;
    plan: "creator" | "pro" | null;
    pro: boolean;
    bySource: Partial<Record<"plan" | "signup" | "pack" | "admin", { available: number; expiresAt: string | null }>>;
    subscription: { plan: string; interval: "month" | "year"; status: string; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean } | null;
  };
  /** `reason` says why a feature can't be used: "sign_in", "plan" (Pro-only) or "setup" (not configured on this server). */
  features?: { id: string; label: string; requiresSignIn: boolean; uploadsMedia: boolean; minPlan: "pro" | null; available: boolean; reason: "sign_in" | "plan" | "setup" | null }[];
}

export interface CloudJob {
  id: string;
  feature: string;
  status: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  estCredits: number;
  chargedCredits: number;
  result: unknown;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export const fetchMe = () => cloudFetch<CloudMe>("/me");

// ---------------------------------------------------------------------------
// Turnstile: one invisible challenge per job submission (script loaded on first use only)
// ---------------------------------------------------------------------------

type TurnstileApi = { render(el: HTMLElement, o: Record<string, unknown>): string; remove(id: string): void };
let turnstileScript: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  turnstileScript ??= new Promise((resolve, reject) => {
    const w = window as unknown as { turnstile?: TurnstileApi };
    if (w.turnstile) return resolve(w.turnstile);
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.onload = () => (w.turnstile ? resolve(w.turnstile) : reject(new Error("Turnstile didn't load.")));
    s.onerror = () => reject(new Error("The human check couldn't load. Check your connection or ad blocker."));
    document.head.appendChild(s);
  });
  turnstileScript.catch(() => (turnstileScript = null));
  return turnstileScript;
}

/** Runs a Turnstile challenge and resolves with its token (or undefined when the site has no Turnstile key). */
export async function humanToken(): Promise<string | undefined> {
  if (!TURNSTILE_SITE_KEY) return undefined;
  const ts = await loadTurnstile();
  // Usually the check passes invisibly. When Cloudflare does need a click, the widget is shown centred over a backdrop
  // with a line of explanation — a lone checkbox in a corner is easy to miss, and the job would just seem stuck.
  const overlay = document.createElement("div");
  overlay.style.cssText = "position:fixed;inset:0;z-index:70;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.55);backdrop-filter:blur(2px)";
  const card = document.createElement("div");
  card.style.cssText = "display:flex;flex-direction:column;gap:12px;align-items:center;padding:20px 24px;border-radius:16px;background:var(--color-surface,#111);color:var(--color-text,#fff);font:14px/1.4 system-ui,sans-serif;box-shadow:0 12px 32px rgba(0,0,0,.35)";
  const text = document.createElement("p");
  text.textContent = "Quick check before using free cloud credits — please confirm you're human.";
  text.style.cssText = "margin:0;max-width:300px;text-align:center";
  const host = document.createElement("div");
  card.append(text, host);
  overlay.appendChild(card);
  document.body.appendChild(overlay);
  try {
    return await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("The human check timed out — please try again.")), 120_000);
      ts.render(host, {
        sitekey: TURNSTILE_SITE_KEY,
        appearance: "interaction-only",
        "before-interactive-callback": () => {
          overlay.style.display = "flex";
        },
        "after-interactive-callback": () => {
          overlay.style.display = "none";
        },
        callback: (t: string) => {
          clearTimeout(timer);
          resolve(t);
        },
        "error-callback": () => {
          clearTimeout(timer);
          reject(new Error("The human check failed — please try again."));
        },
      });
    });
  } finally {
    overlay.remove();
  }
}

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------

export async function submitJob(feature: string, params: unknown, opts: { consent?: boolean; uploads?: string[] } = {}): Promise<CloudJob> {
  const turnstileToken = await humanToken();
  const { job } = await cloudFetch<{ job: CloudJob }>("/jobs", { method: "POST", body: JSON.stringify({ feature, params, consent: opts.consent ?? false, uploads: opts.uploads ?? [], turnstileToken }) });
  return job;
}

/** Polls a job until it finishes (succeeded / failed / cancelled). */
export async function waitForJob(id: string, onUpdate?: (j: CloudJob) => void, signal?: AbortSignal): Promise<CloudJob> {
  let delay = 800;
  for (;;) {
    if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
    const { job } = await cloudFetch<{ job: CloudJob }>(`/jobs/${id}`);
    onUpdate?.(job);
    if (job.status === "succeeded" || job.status === "failed" || job.status === "cancelled") return job;
    await new Promise((r) => setTimeout(r, delay));
    delay = Math.min(5000, delay * 1.4);
  }
}

export const cancelCloudJob = (id: string) => cloudFetch<{ cancelled: boolean }>(`/jobs/${id}`, { method: "DELETE" });
export const listCloudJobs = () => cloudFetch<{ jobs: CloudJob[] }>("/jobs");

// ---------------------------------------------------------------------------
// First-use consent, per feature (remembered in this browser)
// ---------------------------------------------------------------------------

const CONSENT_KEY = "clipbench.cloudConsent.v1";

export function hasConsent(feature: string): boolean {
  try {
    return (JSON.parse(localStorage.getItem(CONSENT_KEY) ?? "[]") as string[]).includes(feature);
  } catch {
    return false;
  }
}

/** Features this browser has agreed to use, and withdrawing that: each asks again before its next use. */
export function consentCount(): number {
  try {
    return (JSON.parse(localStorage.getItem(CONSENT_KEY) ?? "[]") as string[]).length;
  } catch {
    return 0;
  }
}

export function withdrawConsent(): void {
  try {
    localStorage.removeItem(CONSENT_KEY);
  } catch {
    /* nothing stored */
  }
}

export function rememberConsent(feature: string): void {
  try {
    const list = JSON.parse(localStorage.getItem(CONSENT_KEY) ?? "[]") as string[];
    if (!list.includes(feature)) localStorage.setItem(CONSENT_KEY, JSON.stringify([...list, feature]));
  } catch {
    /* without storage the notice simply shows again next time */
  }
}
