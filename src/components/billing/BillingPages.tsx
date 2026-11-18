import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Check, CheckCircle2, Loader2, LogOut, Zap } from "lucide-react";
import { cancelPlan, changePlan, checkout, fetchAccount, waitForPurchase, type AccountInfo } from "../../lib/billing/client";
import { FREE_PERKS, formatInr, PACKS, PLANS, SIGNUP_CREDITS, type BillingInterval, type PlanId } from "../../lib/billing/catalog";
import { auth, signOut } from "../../lib/cloud/client";
import { SignInForm } from "../tool/video/studio/CloudAccount";

/**
 * /pricing and /account (PHASE4_PLAN.md §2). These pages are served without cross-origin isolation so Razorpay's
 * checkout window can open (server.mjs). Buying only starts a checkout: the plan or pack appears once the payment
 * webhook has been verified on the server, which the page waits for.
 */

const PLAN_NAME: Record<string, string> = { creator: "Creator", pro: "Pro" };
const longDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) : "—");

function useAccount() {
  const [info, setInfo] = useState<AccountInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      setInfo(await fetchAccount());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    void reload();
    const sub = auth()?.auth.onAuthStateChange(() => void reload());
    return () => sub?.data.subscription.unsubscribe();
  }, [reload]);
  return { info, error, reload };
}

type Status = { kind: "busy" | "ok" | "error"; text: string } | null;

function StatusLine({ status }: { status: Status }) {
  if (!status) return null;
  return (
    <p role={status.kind === "error" ? "alert" : "status"} className={`flex items-center justify-center gap-2 text-body-sm ${status.kind === "error" ? "text-danger-600" : status.kind === "ok" ? "text-success-600" : "text-(--color-text-muted)"}`}>
      {status.kind === "busy" && <Loader2 className="h-4 w-4 animate-spin" />}
      {status.kind === "ok" && <CheckCircle2 className="h-4 w-4" />}
      {status.text}
    </p>
  );
}

function TestModeBanner({ info }: { info: AccountInfo | null }) {
  if (!info?.billing.testMode) return null;
  return <p className="rounded-xl border border-warning-500/40 bg-warning-500/10 px-4 py-2 text-center text-body-sm">Test mode: payments use Razorpay's test cards and UPI, and no money moves.</p>;
}

// ---------------------------------------------------------------------------
// /pricing
// ---------------------------------------------------------------------------

export function PricingPage() {
  const { info, reload } = useAccount();
  const [interval, setBillingInterval] = useState<BillingInterval>("month");
  const [status, setStatus] = useState<Status>(null);
  const acct = info?.account;
  const signedIn = !!info?.signedIn;
  const canBuy = signedIn && !!info?.billing.configured;

  const buy = async (item: string, done: (a: AccountInfo) => boolean, label: string) => {
    setStatus({ kind: "busy", text: "Opening the payment window…" });
    try {
      const r = await checkout(item);
      if (r === "dismissed") return setStatus(null);
      setStatus({ kind: "busy", text: "Payment received — activating…" });
      const ok = await waitForPurchase(done);
      await reload();
      setStatus(ok ? { kind: "ok", text: `${label} is ready. Head back to the editor to use your credits.` } : { kind: "busy", text: "Payment received. It can take a minute to show up — refresh this page shortly." });
    } catch (e) {
      setStatus({ kind: "error", text: (e as Error).message });
    }
  };

  const switchTo = async (plan: PlanId) => {
    setStatus({ kind: "busy", text: "Changing your plan…" });
    try {
      const r = await changePlan(plan, interval);
      await reload();
      setStatus({ kind: "ok", text: r.appliesAt === "now" ? `You're on ${PLAN_NAME[plan]} now — your credits have been topped up.` : `You'll move to ${PLAN_NAME[plan]} on ${longDate(r.appliesAt)}.` });
    } catch (e) {
      setStatus({ kind: "error", text: (e as Error).message });
    }
  };

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-10 px-4 py-12 sm:px-6">
      <header className="text-center">
        <h1 className="text-h1 font-semibold tracking-tight sm:text-display">The editor is free. Cloud AI is cheap.</h1>
        <p className="mx-auto mt-4 max-w-2xl text-subheading text-(--color-text-muted)">
          Editing, captions, export and on-device AI run in your browser — free, no watermark. Plans add cloud AI credits for translation, scripts, voice, dubbing and more.
        </p>
      </header>
      <TestModeBanner info={info} />

      <div className="mx-auto inline-flex rounded-full border border-(--color-border) p-1" role="radiogroup" aria-label="Billing period">
        {(["month", "year"] as const).map((i) => (
          <button key={i} type="button" role="radio" aria-checked={interval === i} onClick={() => setBillingInterval(i)} className={`rounded-full px-4 py-1.5 text-body-sm font-semibold ${interval === i ? "bg-primary-500 text-white" : "text-(--color-text-muted)"}`}>
            {i === "month" ? "Monthly" : "Yearly · 2 months free"}
          </button>
        ))}
      </div>

      <StatusLine status={status} />

      <div className="grid gap-4 md:grid-cols-3">
        <PlanCard name="Free" price="₹0" note="forever" perks={FREE_PERKS}>
          {!signedIn ? <a href="#sign-in" className="block rounded-lg border border-(--color-border) px-4 py-2 text-center font-semibold">Sign up free</a> : <p className="text-center text-body-sm text-(--color-text-muted)">{acct?.plan ? "Included in every plan" : "Your current plan"}</p>}
        </PlanCard>
        {PLANS.map((p) => {
          const current = acct?.plan === p.id;
          const price = interval === "month" ? `${formatInr(p.inr.month)}` : `${formatInr(p.inr.year)}`;
          return (
            <PlanCard key={p.id} name={p.name} price={price} note={interval === "month" ? "per month" : `per year (${formatInr(Math.round(p.inr.year / 12))}/month)`} perks={p.perks} highlight={p.id === "creator"}>
              {current ? (
                <a href="/account" className="block rounded-lg border border-(--color-border) px-4 py-2 text-center font-semibold">Current plan · manage</a>
              ) : acct?.plan ? (
                <button type="button" disabled={!canBuy || status?.kind === "busy"} onClick={() => void switchTo(p.id)} className="w-full rounded-lg bg-primary-500 px-4 py-2 font-semibold text-white disabled:opacity-50">
                  Switch to {p.name}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!canBuy || status?.kind === "busy"}
                  onClick={() => void buy(`${p.id}:${interval}`, (a) => a.account?.plan === p.id, `Your ${p.name} plan`)}
                  className="w-full rounded-lg bg-primary-500 px-4 py-2 font-semibold text-white disabled:opacity-50"
                  data-testid={`buy-${p.id}`}
                >
                  {!signedIn ? "Sign in to subscribe" : !info?.billing.configured ? "Coming soon" : `Get ${p.name}`}
                </button>
              )}
            </PlanCard>
          );
        })}
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-h3 font-semibold">Need a few more credits?</h2>
        <p className="text-body-sm text-(--color-text-muted)">Credit packs work on any account, including Free, and never expire.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {PACKS.map((k) => (
            <div key={k.id} className="flex items-center justify-between gap-3 rounded-2xl border border-(--color-border) p-4">
              <span className="flex items-center gap-2 text-body font-semibold">
                <Zap className="h-4 w-4 text-accent-500" fill="currentColor" /> {k.credits} credits
                <span className="font-normal text-(--color-text-muted)">· {formatInr(k.inr)}</span>
              </span>
              <button
                type="button"
                disabled={!canBuy || status?.kind === "busy"}
                onClick={() => {
                  const before = acct?.bySource.pack?.available ?? 0;
                  void buy(k.id, (a) => (a.account?.bySource.pack?.available ?? 0) >= before + k.credits, `${k.credits} credits`);
                }}
                className="rounded-lg border border-(--color-border) px-3 py-1.5 font-semibold disabled:opacity-50"
              >
                {signedIn ? "Buy" : "Sign in to buy"}
              </button>
            </div>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-h3 font-semibold">What a credit buys</h2>
        <div className="overflow-x-auto rounded-2xl border border-(--color-border)">
          <table className="w-full text-left text-body-sm">
            <tbody className="[&_td]:px-4 [&_td]:py-2.5 [&_tr]:border-b [&_tr]:border-(--color-border) [&_tr:last-child]:border-0">
              <tr><td>Translate captions</td><td className="tabular-nums">1 credit per 200 captions</td></tr>
              <tr><td>AI script, hooks, titles, description or hashtags</td><td className="tabular-nums">1 credit</td></tr>
              <tr><td className="text-(--color-text-muted)">AI images · coming soon</td><td className="tabular-nums text-(--color-text-muted)">1 credit</td></tr>
              <tr><td className="text-(--color-text-muted)">Voice cloning · coming soon</td><td className="tabular-nums text-(--color-text-muted)">1 credit per minute</td></tr>
              <tr><td className="text-(--color-text-muted)">Dubbing · coming soon</td><td className="tabular-nums text-(--color-text-muted)">2 credits per minute per language</td></tr>
              <tr><td className="text-(--color-text-muted)">Lip sync (Pro) · coming soon</td><td className="tabular-nums text-(--color-text-muted)">~45 credits per minute</td></tr>
            </tbody>
          </table>
        </div>
        <p className="text-caption text-(--color-text-muted)">
          Prices include 18% GST. Plans renew automatically until you cancel, and you keep the plan until the end of the period you paid for. Unused plan credits don't roll over; pack credits never expire. International pricing in US dollars is coming soon. Details in the{" "}
          <a href="/terms" className="underline">terms</a>.
        </p>
      </section>

      {!signedIn && info && (
        <section id="sign-in" className="mx-auto w-full max-w-lg rounded-2xl border border-(--color-border) p-5 text-body-sm">
          <SignInForm lead={<b>Sign up free and get {SIGNUP_CREDITS} cloud AI credits.</b>} />
        </section>
      )}
    </div>
  );
}

function PlanCard({ name, price, note, perks, highlight, children }: { name: string; price: string; note: string; perks: readonly string[]; highlight?: boolean; children: ReactNode }) {
  return (
    <div className={`flex flex-col gap-4 rounded-2xl border p-5 ${highlight ? "border-primary-500 shadow-[0_10px_40px_-20px_var(--color-primary-500)]" : "border-(--color-border)"}`}>
      <div>
        <h2 className="text-h3 font-semibold">{name}</h2>
        <p className="mt-2">
          <span className="text-h2 font-semibold tabular-nums">{price}</span> <span className="text-body-sm text-(--color-text-muted)">{note}</span>
        </p>
      </div>
      <ul className="flex flex-1 flex-col gap-2 text-body-sm">
        {perks.map((x) => (
          <li key={x} className="flex gap-2">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-success-500" /> {x}
          </li>
        ))}
      </ul>
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------
// /account
// ---------------------------------------------------------------------------

export function AccountPage() {
  const { info, error, reload } = useAccount();
  const [status, setStatus] = useState<Status>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  if (!info) return <p className="py-20 text-center text-(--color-text-muted)">{error ?? "Loading…"}</p>;
  if (!info.signedIn || !info.account) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-body-sm">
        <h1 className="mb-4 text-h2 font-semibold">Your account</h1>
        <SignInForm lead={<b>Sign in to see your plan and credits.</b>} />
      </div>
    );
  }
  const a = info.account;
  const sub = a.subscription;
  const active = sub && (sub.status === "active" || sub.status === "past_due");
  const rows = (
    [
      ["plan", a.plan ? `${PLAN_NAME[a.plan]} plan (this month)` : "Plan"],
      ["signup", "Sign-up credits"],
      ["pack", "Credit packs (never expire)"],
      ["admin", "Bonus credits"],
    ] as const
  ).filter(([k]) => a.bySource[k]);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-12 sm:px-6 text-body-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-h2 font-semibold">Your account</h1>
        <span className="flex items-center gap-3 text-(--color-text-muted)">
          {info.email}
          <button type="button" onClick={() => void signOut().then(reload)} className="flex items-center gap-1.5 rounded-lg border border-(--color-border) px-3 py-1.5 font-medium text-(--color-text)">
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </button>
        </span>
      </div>
      <TestModeBanner info={info} />
      <StatusLine status={status} />

      <section className="rounded-2xl border border-(--color-border) p-5">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-h3 font-semibold">{a.plan ? `${PLAN_NAME[a.plan]} plan` : "Free plan"}</h2>
          <a href="/pricing" className="font-semibold text-primary-500 underline">{a.plan ? "Change plan" : "See plans"}</a>
        </div>
        {sub && active ? (
          <div className="mt-2 flex flex-col gap-2 text-(--color-text-muted)">
            <p>
              {sub.interval === "month" ? "Billed monthly" : "Billed yearly"} ·{" "}
              {sub.cancelAtPeriodEnd ? <>ends on <b className="text-(--color-text)">{longDate(sub.currentPeriodEnd)}</b></> : <>renews on <b className="text-(--color-text)">{longDate(sub.currentPeriodEnd)}</b></>}
              {sub.status === "past_due" && <span className="text-warning-600"> · your last payment failed — Razorpay will retry it</span>}
            </p>
            {!sub.cancelAtPeriodEnd &&
              (confirmCancel ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span>Cancel? You keep {PLAN_NAME[sub.plan]} until {longDate(sub.currentPeriodEnd)}, then move to Free.</span>
                  <button
                    type="button"
                    className="rounded-lg border border-danger-500/50 px-3 py-1.5 font-semibold text-danger-600"
                    onClick={async () => {
                      setStatus({ kind: "busy", text: "Cancelling…" });
                      try {
                        const r = await cancelPlan();
                        await reload();
                        setStatus({ kind: "ok", text: `Cancelled. Your plan stays active until ${longDate(r.endsAt)}.` });
                      } catch (e) {
                        setStatus({ kind: "error", text: (e as Error).message });
                      }
                      setConfirmCancel(false);
                    }}
                  >
                    Yes, cancel
                  </button>
                  <button type="button" className="rounded-lg border border-(--color-border) px-3 py-1.5" onClick={() => setConfirmCancel(false)}>
                    Keep my plan
                  </button>
                </div>
              ) : (
                <button type="button" className="self-start text-(--color-text-muted) underline" onClick={() => setConfirmCancel(true)}>
                  Cancel plan
                </button>
              ))}
          </div>
        ) : (
          <p className="mt-2 text-(--color-text-muted)">The editor is free forever. Add a plan for monthly cloud AI credits.</p>
        )}
      </section>

      <section className="rounded-2xl border border-(--color-border) p-5">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-h3 font-semibold">
            <span className="tabular-nums">{a.available}</span> <span className="text-body font-normal text-(--color-text-muted)">cloud AI credits</span>
          </h2>
          <a href="/pricing" className="font-semibold text-primary-500 underline">Buy credits</a>
        </div>
        {rows.length > 0 && (
          <ul className="mt-3 divide-y divide-(--color-border)">
            {rows.map(([k, label]) => (
              <li key={k} className="flex justify-between py-2">
                <span>{label}</span>
                <span className="tabular-nums">
                  {a.bySource[k]!.available}
                  {a.bySource[k]!.expiresAt && <span className="text-(--color-text-muted)"> · until {longDate(a.bySource[k]!.expiresAt)}</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
        {a.reserved > 0 && <p className="mt-2 text-caption text-(--color-text-muted)">{a.reserved} more are held by jobs that are running.</p>}
      </section>

      <section className="rounded-2xl border border-(--color-border) p-5">
        <h2 className="text-h3 font-semibold">Payments</h2>
        {a.payments.length === 0 ? (
          <p className="mt-2 text-(--color-text-muted)">No payments yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-(--color-border)">
            {a.payments.map((p, i) => (
              <li key={i} className="flex justify-between gap-3 py-2">
                <span>
                  {p.item} <span className="text-(--color-text-muted)">· {longDate(p.at)}</span>
                </span>
                <span className="tabular-nums">{p.currency === "INR" ? formatInr(p.amountMinor) : `${(p.amountMinor / 100).toFixed(2)} ${p.currency}`}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-caption text-(--color-text-muted)">Razorpay emails you a receipt for each payment. For a GST invoice or a refund, write to the address in the terms.</p>
      </section>
    </div>
  );
}
