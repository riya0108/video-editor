import { apiFetch } from "../cloud/client";
import type { CloudMe } from "../cloud/client";

/**
 * BILLING — BROWSER SIDE (the /pricing and /account pages). Checkout runs in Razorpay's own window; when it reports
 * success we only wait for the webhook to land (polling the account), because credits are granted server-side from the
 * verified webhook and never from what the browser says.
 */

export interface AccountInfo {
  signedIn: boolean;
  email?: string | null;
  account?: NonNullable<CloudMe["credits"]> & { payments: { item: string; kind: "subscription" | "pack"; amountMinor: number; currency: string; at: string }[] };
  billing: { configured: boolean; testMode: boolean };
}

export const fetchAccount = () => apiFetch<AccountInfo>("/api/billing/account");

type RazorpayCtor = new (o: Record<string, unknown>) => { open(): void; on(ev: string, fn: (r: { error?: { description?: string } }) => void): void };
let script: Promise<RazorpayCtor> | null = null;

function loadRazorpay(): Promise<RazorpayCtor> {
  script ??= new Promise((resolve, reject) => {
    const w = window as unknown as { Razorpay?: RazorpayCtor };
    if (w.Razorpay) return resolve(w.Razorpay);
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.async = true;
    s.onload = () => (w.Razorpay ? resolve(w.Razorpay) : reject(new Error("The payment window didn't load.")));
    s.onerror = () => reject(new Error("The payment window couldn't load. Check your connection or ad blocker."));
    document.head.appendChild(s);
  });
  script.catch(() => (script = null));
  return script;
}

interface CheckoutStart {
  provider: "razorpay";
  keyId: string;
  kind: "subscription" | "pack";
  subscriptionId?: string;
  orderId?: string;
  amount?: number;
  currency?: string;
  email?: string | null;
  description: string;
}

/**
 * Buys a plan ("creator:month", "pro:year"...) or a pack ("pack100"). Resolves "paid" once Razorpay reports success,
 * "dismissed" if the window was closed; throws a message for the user on errors.
 */
export async function checkout(item: string): Promise<"paid" | "dismissed"> {
  const start = await apiFetch<CheckoutStart>("/api/billing/checkout", { method: "POST", body: JSON.stringify({ item }) });
  const Razorpay = await loadRazorpay();
  return new Promise((resolve, reject) => {
    const rz = new Razorpay({
      key: start.keyId,
      ...(start.subscriptionId ? { subscription_id: start.subscriptionId } : { order_id: start.orderId, amount: start.amount, currency: start.currency }),
      name: "Clipbench",
      description: start.description,
      prefill: start.email ? { email: start.email } : undefined,
      theme: { color: "#7c3aed" },
      handler: () => resolve("paid"),
      modal: { ondismiss: () => resolve("dismissed") },
    });
    rz.on("payment.failed", (r) => reject(new Error(r.error?.description ?? "The payment didn't go through.")));
    rz.open();
  });
}

/** After paying: polls until the webhook has applied the purchase (true), or gives up after ~60 s (false). */
export async function waitForPurchase(check: (a: AccountInfo) => boolean): Promise<boolean> {
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    try {
      if (check(await fetchAccount())) return true;
    } catch {
      /* keep waiting */
    }
  }
  return false;
}

export const cancelPlan = () => apiFetch<{ ok: true; endsAt: string | null }>("/api/billing/subscription", { method: "POST", body: JSON.stringify({ action: "cancel" }) });
export const changePlan = (plan: string, interval: "month" | "year") =>
  apiFetch<{ ok: true; appliesAt: string | null }>("/api/billing/subscription", { method: "POST", body: JSON.stringify({ action: "change", plan, interval }) });
