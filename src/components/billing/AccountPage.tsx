import { useEffect, useState, type ReactNode } from "react";
import { CreditCard, Loader2, LogOut, SlidersHorizontal, User, Zap } from "lucide-react";
import { type AccountInfo } from "../../lib/billing/client";
import { formatInr } from "../../lib/billing/catalog";
import { consentCount, fetchProfile, MAX_NAME, saveName, signOut, withdrawConsent } from "../../lib/cloud/client";
import { initialOf } from "../../lib/cloud/session-hint";
import { SignInForm } from "../tool/video/studio/CloudAccount";
import { BUTTON, DANGER, longDate, PLAN_NAME, PlanStatus, planState, PRIMARY, StatusLine, TestModeBanner, useAccount, type Account, type Status } from "./BillingPages";

/**
 * /account: Profile, Plan & billing, Credits and Settings. The open section is the address's #hash, so the header's
 * account menu (AccountButton.astro) and other pages link straight to one. Served without cross-origin isolation
 * (server.mjs), like /pricing.
 */

const SECTIONS = [
  { id: "profile", label: "Profile", icon: User },
  { id: "billing", label: "Plan & billing", icon: CreditCard },
  { id: "credits", label: "Credits", icon: Zap },
  { id: "settings", label: "Settings", icon: SlidersHorizontal },
] as const;
type SectionId = (typeof SECTIONS)[number]["id"];

const CONTACT = import.meta.env.PUBLIC_CONTACT_EMAIL as string | undefined;
const sectionFromHash = (): SectionId => SECTIONS.find((s) => `#${s.id}` === location.hash)?.id ?? "profile";

function useSection(): SectionId {
  const [section, setSection] = useState<SectionId>(sectionFromHash);
  useEffect(() => {
    const on = () => setSection(sectionFromHash());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return section;
}

function Card({ title, action, children }: { title: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-(--color-border) bg-(--color-surface) p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-subheading font-semibold">{title}</h2>
        {action}
      </div>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function AccountPage() {
  const { info, error, reload } = useAccount();
  const [status, setStatus] = useState<Status>(null);
  const section = useSection();
  useEffect(() => setStatus(null), [section]);

  if (!info) return <p className="py-20 text-center text-(--color-text-muted)">{error ?? "Loading…"}</p>;
  if (!info.signedIn || !info.account) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-body-sm">
        <h1 className="mb-4 text-h2 font-semibold">Your account</h1>
        <SignInForm lead={<b>Sign in to see your profile, plan and credits.</b>} />
      </div>
    );
  }
  const a = info.account;

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 text-body-sm sm:px-6">
      <h1 className="text-h2 font-semibold tracking-tight">Your account</h1>
      <div className="mt-6 grid gap-6 md:grid-cols-[13rem_minmax(0,1fr)]">
        <nav aria-label="Account sections" className="grid grid-cols-2 gap-1 self-start rounded-2xl border border-(--color-border) bg-(--color-surface) p-2 sm:grid-cols-4 md:sticky md:top-24 md:grid-cols-1">
          {SECTIONS.map(({ id, label, icon: Icon }) => (
            <a
              key={id}
              href={`#${id}`}
              aria-current={section === id ? "page" : undefined}
              className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 font-medium transition-colors ${section === id ? "bg-primary-500/15 text-(--color-text)" : "text-(--color-text-muted) hover:bg-(--color-bg-subtle) hover:text-(--color-text)"}`}
            >
              <Icon className="h-4 w-4" /> {label}
            </a>
          ))}
        </nav>
        {/* No element carries the section's id: the page would jump under the sticky header on every switch. */}
        <div className="flex min-w-0 flex-col gap-4" data-testid={`account-${section}`}>
          <StatusLine status={status} />
          {section === "profile" && <Profile account={a} setStatus={setStatus} />}
          {section === "billing" && <Billing info={info} account={a} reload={reload} setStatus={setStatus} />}
          {section === "credits" && <Credits account={a} />}
          {section === "settings" && <Settings email={info.email ?? null} renews={!!a.subscription && !a.subscription.cancelAtPeriodEnd && (a.subscription.status === "active" || a.subscription.status === "past_due")} setStatus={setStatus} />}
        </div>
      </div>
    </div>
  );
}

type SetStatus = (s: Status) => void;

/** Runs an action with the page's status line showing how it went. */
async function withStatus(setStatus: SetStatus, busy: string, run: () => Promise<string | null>) {
  setStatus({ kind: "busy", text: busy });
  try {
    const text = await run();
    setStatus(text ? { kind: "ok", text } : null);
  } catch (e) {
    setStatus({ kind: "error", text: (e as Error).message });
  }
}

function Profile({ account, setStatus }: { account: Account; setStatus: SetStatus }) {
  const [profile, setProfile] = useState<Awaited<ReturnType<typeof fetchProfile>>>(null);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    void fetchProfile().then((p) => {
      setProfile(p);
      setName(p?.name ?? "");
    });
  }, []);
  if (!profile) return <Loader2 className="h-5 w-5 animate-spin text-(--color-text-muted)" aria-label="Loading" />;
  const changed = name.trim() !== profile.name;

  return (
    <>
      <section className="flex flex-wrap items-center gap-4 rounded-2xl border border-(--color-border) bg-(--color-surface) p-5">
        <span className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-primary-600 text-h3 font-bold text-white" aria-hidden="true">
          {initialOf(profile)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-subheading font-semibold">{profile.name || profile.email}</p>
          {profile.name && <p className="truncate text-(--color-text-muted)">{profile.email}</p>}
          <p className="text-(--color-text-muted)">Member since {longDate(profile.createdAt)}</p>
        </div>
        <button type="button" className={BUTTON} onClick={() => void signOut().catch((e: Error) => setStatus({ kind: "error", text: e.message }))}>
          <LogOut className="h-3.5 w-3.5" /> Sign out
        </button>
      </section>

      <div className="grid gap-4 sm:grid-cols-2">
        <a href="#billing" className="rounded-2xl border border-(--color-border) bg-(--color-surface) p-5 hover:border-primary-500">
          <span className="text-(--color-text-muted)">Plan</span>
          <b className="mt-1 block text-h3">{account.plan ? PLAN_NAME[account.plan] : "Free"}</b>
        </a>
        <a href="#credits" className="rounded-2xl border border-(--color-border) bg-(--color-surface) p-5 hover:border-primary-500">
          <span className="text-(--color-text-muted)">Cloud AI credits</span>
          <b className="mt-1 block text-h3 tabular-nums">{account.available}</b>
        </a>
      </div>

      <Card title="Your details">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setSaving(true);
            void withStatus(setStatus, "Saving…", async () => {
              await saveName(name);
              setProfile({ ...profile, name: name.trim() });
              setName(name.trim());
              return "Saved.";
            }).finally(() => setSaving(false));
          }}
        >
          <label className="flex flex-col gap-1.5 font-medium">
            Display name (optional)
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={MAX_NAME} autoComplete="name" className="w-full max-w-md rounded-lg border border-(--color-border-strong) bg-(--color-bg) px-3 py-2 font-normal" />
          </label>
          <div>
            <p className="font-medium">Email</p>
            <p className="mt-1 break-all">{profile.email}</p>
            <p className="text-caption text-(--color-text-muted)">Your sign-in links go here.</p>
          </div>
          <button type="submit" disabled={!changed || saving} className={`${PRIMARY} self-start`}>Save</button>
        </form>
      </Card>
    </>
  );
}

function Billing({ info, account: a, reload, setStatus }: { info: AccountInfo; account: Account; reload: () => Promise<void>; setStatus: SetStatus }) {
  return (
    <>
      <TestModeBanner info={info} />
      <Card title={a.plan ? `${PLAN_NAME[a.plan]} plan` : "Free plan"} action={<a href="/pricing" className={PRIMARY}>{a.plan ? "Change plan" : "See plans"}</a>}>
        {planState(a) ? (
          <PlanStatus account={a} reload={reload} setStatus={setStatus} />
        ) : (
          <p className="text-(--color-text-muted)">The editor is free forever. Add a plan for monthly cloud AI credits.</p>
        )}
      </Card>

      <Card title="Payments">
        {a.payments.length === 0 ? (
          <p className="text-(--color-text-muted)">No payments yet.</p>
        ) : (
          <ul className="divide-y divide-(--color-border)">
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
        <p className="mt-3 text-caption text-(--color-text-muted)">Razorpay emails you a receipt for each payment. For a refund or a billing question, see <a href="/refunds" className="underline">Refunds</a> or <a href="/contact" className="underline">Contact us</a>.</p>
      </Card>
    </>
  );
}

function Credits({ account: a }: { account: Account }) {
  const rows = (
    [
      ["plan", a.plan ? `${PLAN_NAME[a.plan]} plan (this month)` : "Plan"],
      ["signup", "Sign-up credits"],
      ["pack", "Credit packs (never expire)"],
      ["admin", "Bonus credits"],
    ] as const
  ).filter(([k]) => a.bySource[k]);
  return (
    <Card title={<><span className="text-h2 tabular-nums">{a.available}</span> <span className="font-normal text-(--color-text-muted)">cloud AI credits</span></>} action={<a href="/pricing" className={PRIMARY}>Buy credits</a>}>
      {rows.length > 0 && (
        <ul className="divide-y divide-(--color-border)">
          {rows.map(([k, label]) => (
            <li key={k} className="flex justify-between gap-3 py-2">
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
      <p className="mt-3 text-caption text-(--color-text-muted)">Only cloud AI features use credits. Editing, captions and export are free and unlimited.</p>
    </Card>
  );
}

type Theme = "system" | "light" | "dark";
const readTheme = (): Theme => {
  try {
    const t = localStorage.getItem("theme");
    return t === "light" || t === "dark" ? t : "system";
  } catch {
    return "system";
  }
};

function Settings({ email, renews, setStatus }: { email: string | null; renews: boolean; setStatus: SetStatus }) {
  const [theme, setTheme] = useState<Theme>(readTheme);
  const [consents, setConsents] = useState(consentCount);
  const [busy, setBusy] = useState(false);

  // The header's sun/moon button changes the same setting.
  useEffect(() => {
    const seen = new MutationObserver(() => setTheme(readTheme()));
    seen.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => seen.disconnect();
  }, []);

  const applyTheme = (t: Theme) => {
    try {
      if (t === "system") localStorage.removeItem("theme");
      else localStorage.setItem("theme", t);
    } catch {
      /* applies to this page only */
    }
    const dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.classList.toggle("light", !dark);
    setTheme(t);
  };

  const deletion = CONTACT && `mailto:${CONTACT}?subject=${encodeURIComponent("Delete my Clipbench account")}&body=${encodeURIComponent(`Please delete my Clipbench account and the personal data you hold about me.\n\nAccount email: ${email ?? ""}\n`)}`;

  return (
    <>
      <Card title="Appearance">
        <div role="group" aria-label="Theme" className="inline-flex rounded-full border border-(--color-border) p-1">
          {(["system", "light", "dark"] as const).map((t) => (
            <button key={t} type="button" aria-pressed={theme === t} onClick={() => applyTheme(t)} className={`rounded-full px-4 py-1.5 font-semibold capitalize ${theme === t ? "bg-primary-600 text-white" : "text-(--color-text-muted)"}`}>
              {t}
            </button>
          ))}
        </div>
      </Card>

      <Card title="Cloud AI permissions">
        <p className="text-(--color-text-muted)">
          {consents > 0
            ? `You've agreed to send data to ${consents} cloud AI feature${consents === 1 ? "" : "s"} in this browser. If you withdraw, each one asks again before its next use.`
            : "Each cloud AI feature asks before it sends anything for the first time. You haven't agreed to any in this browser."}
        </p>
        {consents > 0 && (
          <button
            type="button"
            className={`${BUTTON} mt-3`}
            onClick={() => {
              withdrawConsent();
              setConsents(0);
              setStatus({ kind: "ok", text: "Withdrawn. Cloud AI features will ask you again." });
            }}
          >
            Withdraw permission
          </button>
        )}
      </Card>

      <Card title="Security">
        <p className="text-(--color-text-muted)">Lost a device, or signed in on a shared computer? Sign out everywhere, including here.</p>
        <button
          type="button"
          disabled={busy}
          className={`${BUTTON} mt-3`}
          onClick={() => {
            setBusy(true);
            void withStatus(setStatus, "Signing out…", async () => (await signOut("global"), null)).finally(() => setBusy(false));
          }}
        >
          <LogOut className="h-3.5 w-3.5" /> Sign out on all devices
        </button>
      </Card>

      {deletion && (
        <Card title="Delete account">
          <p className="text-(--color-text-muted)">
            We'll delete your account, remaining credits and personal data. We keep payment records where tax law requires it.
            {renews && <> <b className="text-(--color-text)">Cancel your plan first</b>, under Plan &amp; billing.</>}
          </p>
          <a href={deletion} className={`${DANGER} mt-3 inline-block`}>Email a deletion request</a>
          <p className="mt-2 text-caption text-(--color-text-muted)">Opens an email to {CONTACT}. We resolve requests within 30 days.</p>
        </Card>
      )}
    </>
  );
}
