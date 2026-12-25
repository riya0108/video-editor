import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Check, CheckCircle2, Loader2, Zap } from "lucide-react";
import { cancelPlan, checkout, fetchAccount, waitForPurchase, type AccountInfo } from "../../lib/billing/client";
import { FREE_PERKS, formatInr, PACKS, planChange, PLANS, SIGNUP_CREDITS, type BillingInterval, type PlanInfo } from "../../lib/billing/catalog";
import { auth } from "../../lib/cloud/client";
import { SignInForm } from "../tool/video/studio/CloudAccount";

/**
 * /pricing, and what it shares with /account (AccountPage.tsx) — PHASE4_PLAN.md §2. Both pages are served without cross-origin isolation so Razorpay's
 * checkout window can open (server.mjs). Buying only starts a checkout: the plan or pack appears once the payment
 * webhook has been verified on the server, which the page waits for.
 */

export const PLAN_NAME: Record<string, string> = { creator: "Creator", pro: "Pro" };
export const longDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) : "—");

export function useAccount() {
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

export type Status = { kind: "busy" | "ok" | "error"; text: string } | null;

export function StatusLine({ status }: { status: Status }) {
  if (!status) return null;
  return (
    <p role={status.kind === "error" ? "alert" : "status"} className={`flex items-center justify-center gap-2 text-body-sm ${status.kind === "error" ? "text-danger-600" : status.kind === "ok" ? "text-success-600" : "text-(--color-text-muted)"}`}>
      {status.kind === "busy" && <Loader2 className="h-4 w-4 animate-spin" />}
      {status.kind === "ok" && <CheckCircle2 className="h-4 w-4" />}
      {status.text}
    </p>
  );
}

export function TestModeBanner({ info }: { info: AccountInfo | null }) {
  if (!info?.billing.testMode) return null;
  return <p className="rounded-xl border border-warning-500/40 bg-warning-500/10 px-4 py-2 text-center text-body-sm">Test mode: payments use Razorpay's test cards and UPI, and no money moves.</p>;
}

export const BUTTON = "flex items-center justify-center gap-1.5 rounded-lg border border-(--color-border-strong) px-3 py-1.5 font-medium hover:bg-(--color-bg-subtle) disabled:opacity-50";
export const PRIMARY = "flex items-center justify-center gap-1.5 rounded-lg bg-primary-500 px-4 py-2 font-semibold text-white hover:bg-primary-600 disabled:opacity-50";
export const DANGER = "rounded-lg border border-danger-500/50 px-3 py-1.5 font-semibold text-danger-600 hover:bg-danger-500/10 dark:text-danger-500 disabled:opacity-50";

export type Account = NonNullable<AccountInfo["account"]>;

/** The account's plan as the pages show it: "live" can be cancelled or upgraded; "ending" won't renew but still counts. */
export function planState(a: Account | undefined) {
  const sub = a?.subscription;
  if (!a?.plan || !sub) return null;
  if (sub.status === "active" || sub.status === "past_due") return { sub, live: true, ending: sub.cancelAtPeriodEnd };
  // Cancelled at once, e.g. in the customer's UPI app: the paid period still counts.
  if (sub.status === "cancelled" && sub.currentPeriodEnd && new Date(sub.currentPeriodEnd) > new Date()) return { sub, live: false, ending: true };
  return null;
}

/** Renewal date and the cancel button, on /pricing and /account. */
export function PlanStatus({ account, reload, setStatus, children }: { account: Account; reload: () => Promise<void>; setStatus: (s: Status) => void; children?: ReactNode }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const state = planState(account);
  if (!state) return null;
  const { sub, ending } = state;
  const name = PLAN_NAME[sub.plan];
  const date = longDate(sub.currentPeriodEnd);
  const cancel = async () => {
    setBusy(true);
    setStatus({ kind: "busy", text: "Cancelling…" });
    try {
      const r = await cancelPlan();
      await reload();
      setStatus({ kind: "ok", text: `Cancelled. You keep ${name} until ${longDate(r.endsAt)}.` });
    } catch (e) {
      setStatus({ kind: "error", text: (e as Error).message });
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };
  return (
    <div className="flex flex-col gap-3 text-(--color-text-muted)">
      {ending ? (
        <p>
          Cancelled · you keep {name} until <b className="text-(--color-text)">{date}</b>, then move to Free. You won't be charged again.
        </p>
      ) : (
        <p>
          {sub.interval === "month" ? "Billed monthly" : "Billed yearly"} · renews on <b className="text-(--color-text)">{date}</b>
          {sub.status === "past_due" && <span className="text-warning-600"> · your last payment failed — Razorpay will retry it</span>}
        </p>
      )}
      {confirming && !ending ? (
        <div className="flex flex-wrap items-center gap-2">
          <span>Cancel? You keep {name} until {date}, then move to Free.</span>
          <button type="button" disabled={busy} className={DANGER} onClick={() => void cancel()}>Yes, cancel</button>
          <button type="button" disabled={busy} className={BUTTON} onClick={() => setConfirming(false)}>Keep my plan</button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 empty:hidden">
          {children}
          {!ending && <button type="button" className={BUTTON} onClick={() => setConfirming(true)}>Cancel plan</button>}
        </div>
      )}
    </div>
  );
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
  const busy = status?.kind === "busy";
  const state = planState(acct);
  // The plan card whose change is being explained, before anything is charged.
  const [changing, setChanging] = useState<string | null>(null);
  useEffect(() => setChanging(null), [interval, info]);
  const currentInterval = state?.sub.interval;
  useEffect(() => {
    if (currentInterval) setBillingInterval(currentInterval);
  }, [currentInterval]);

  const buy = async (item: string, done: (a: AccountInfo) => boolean, label: string, replace = false) => {
    setStatus({ kind: "busy", text: "Opening the payment window…" });
    try {
      const r = await checkout(item, replace);
      if (r === "dismissed") return setStatus(null);
      setStatus({ kind: "busy", text: "Payment received — activating…" });
      const ok = await waitForPurchase(done);
      await reload();
      setStatus(ok ? { kind: "ok", text: `${label} is ready. Head back to the editor to use your credits.` } : { kind: "busy", text: "Payment received. It can take a minute to show up — refresh this page shortly." });
    } catch (e) {
      setStatus({ kind: "error", text: (e as Error).message });
    }
  };

  const buyPlan = (p: PlanInfo, replace = false) =>
    void buy(
      `${p.id}:${interval}`,
      ({ account: a }) => a?.plan === p.id && a.subscription?.status === "active" && a.subscription.interval === interval && !a.subscription.cancelAtPeriodEnd,
      `Your ${p.name} plan`,
      replace,
    );

  const planAction = (p: PlanInfo, price: string) => {
    const buyButton = (label: string) => (
      <button type="button" disabled={!canBuy || busy} onClick={() => buyPlan(p)} className={`w-full ${PRIMARY}`} data-testid={`buy-${p.id}`}>
        {label}
      </button>
    );
    if (!state) return buyButton(!signedIn ? "Sign in to subscribe" : !info?.billing.configured ? "Coming soon" : `Get ${p.name}`);

    const { sub, live, ending } = state;
    const change = planChange(sub, { plan: p.id, interval });
    if (change === "same" && live) return <p className="rounded-lg border border-(--color-border) px-4 py-2 text-center font-semibold">Your current plan</p>;
    // The old subscription is already over, so there is nothing to replace.
    if (!live && change !== "later") return buyButton(change === "same" ? `Restart ${p.name}` : `Upgrade to ${p.name}`);

    const label = p.id === sub.plan ? `Switch to ${interval === "year" ? "yearly" : "monthly"}` : change === "now" ? `Upgrade to ${p.name}` : `Switch to ${p.name}`;
    if (changing !== p.id) {
      return (
        <button type="button" disabled={!canBuy || busy} onClick={() => setChanging(p.id)} className={change === "now" ? `w-full ${PRIMARY}` : `w-full ${BUTTON} py-2`} data-testid={`change-${p.id}`}>
          {label}
        </button>
      );
    }
    const target = p.id === sub.plan ? `${interval === "year" ? "yearly" : "monthly"} billing` : p.name;
    return (
      <div className="flex flex-col gap-2 text-body-sm">
        {change === "now" ? (
          <p>
            You pay <b>{price}</b> today and a new {interval} starts at once. Your unused {PLAN_NAME[sub.plan]} credits stay usable until they expire, and your current plan stops renewing.
          </p>
        ) : (
          <p>
            Your {PLAN_NAME[sub.plan]} plan is paid until <b>{longDate(sub.currentPeriodEnd)}</b>. {ending ? `You can choose ${target} when it ends.` : `To move to ${target}, cancel your plan above, then choose it when this one ends. You keep everything until then.`}
          </p>
        )}
        {change === "now" && <button type="button" disabled={busy} onClick={() => buyPlan(p, true)} className={`w-full ${PRIMARY}`} data-testid={`confirm-${p.id}`}>Pay {price} and switch</button>}
        <button type="button" disabled={busy} onClick={() => setChanging(null)} className={`w-full ${BUTTON}`}>{change === "now" ? "Not now" : "OK"}</button>
      </div>
    );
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

      {acct && state && (
        <section className="mx-auto w-full max-w-2xl rounded-2xl border border-(--color-border) bg-(--color-surface) p-5 text-body-sm" aria-label="Your plan" data-testid="your-plan">
          <h2 className="mb-2 text-subheading font-semibold">Your plan: {PLAN_NAME[state.sub.plan]}</h2>
          <PlanStatus account={acct} reload={reload} setStatus={setStatus}>
            <a href="#plans" className={BUTTON}>Change plan</a>
          </PlanStatus>
        </section>
      )}

      <div id="plans" className="mx-auto inline-flex scroll-mt-24 rounded-full border border-(--color-border) p-1" role="radiogroup" aria-label="Billing period">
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
          const price = interval === "month" ? `${formatInr(p.inr.month)}` : `${formatInr(p.inr.year)}`;
          return (
            <PlanCard key={p.id} name={p.name} price={price} note={interval === "month" ? "per month" : `per year (${formatInr(Math.round(p.inr.year / 12))}/month)`} perks={p.perks} highlight={p.id === "creator"}>
              {planAction(p, price)}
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
          The price shown is the full amount you pay; nothing is added at checkout. Plans renew automatically until you cancel, and you keep the plan until the end of the period you paid for. Unused plan credits don't roll over; pack credits never expire. International pricing in US dollars is coming soon. Details in the{" "}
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
