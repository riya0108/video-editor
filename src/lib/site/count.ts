import { campaignIn, rememberCampaign, rememberedCampaign } from "./campaign";

/**
 * Reports to the site's own anonymous daily totals (lib/site/visits.ts). Sends no id. The browser keeps only the name of
 * the campaign link someone arrived by (campaign.ts) and that their sign-up was counted. People who ask sites not to
 * track them (Global Privacy Control, Do Not Track) aren't counted at all, and nothing is kept for them.
 */
function allowed(): boolean {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  return !(nav.globalPrivacyControl || nav.doNotTrack === "1" || nav.webdriver || import.meta.env.DEV);
}

function send(body: Record<string, unknown>): void {
  if (!allowed()) return;
  void fetch("/api/count", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive: true }).catch(() => {});
}

const onPhone = () => matchMedia("(pointer: coarse) and (max-width: 900px)").matches;

/** The campaign link this browser last arrived by, if any. */
export function currentCampaign(): string | null {
  try {
    return rememberedCampaign(localStorage);
  } catch {
    return null; // storage is blocked
  }
}

export const countTool = (name: string) => send({ event: "tool", name });
export const countExport = () => send({ event: "export" });
/** A plan or credit pack was paid for. */
export const countPaid = () => send({ event: "paid", campaign: currentCampaign(), phone: onPhone() });

interface NewUser {
  email_confirmed_at?: string;
  last_sign_in_at?: string;
}

/** The first sign-in of an account, just now: the email address is confirmed by that same sign-in. */
export function isFirstSignIn(user: NewUser, now = Date.now()): boolean {
  const confirmed = Date.parse(user.email_confirmed_at ?? "");
  const signedIn = Date.parse(user.last_sign_in_at ?? "");
  return Math.abs(signedIn - confirmed) < 10_000 && Math.abs(now - confirmed) < 10 * 60_000;
}

const COUNTED = "clipbench.signupCounted";

/** Counts a new account once; call it on every sign-in event. */
export function countSignup(user: NewUser): void {
  if (!allowed() || !isFirstSignIn(user)) return;
  try {
    if (localStorage.getItem(COUNTED) === user.email_confirmed_at) return;
    localStorage.setItem(COUNTED, user.email_confirmed_at!);
  } catch {
    return; // storage is blocked, so a repeat couldn't be told apart
  }
  send({ event: "signup", campaign: currentCampaign(), phone: onPhone() });
}

/** One page opened. It starts a visit when the visitor came from somewhere else; refreshing counts nothing. */
export function countPage(): void {
  const campaign = campaignIn(location.search);
  if (campaign && allowed()) {
    try {
      rememberCampaign(campaign, localStorage);
    } catch {
      /* storage is blocked: this visit still counts */
    }
  }
  const how = (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type;
  if (how === "reload") return;
  let from = "";
  try {
    from = document.referrer ? new URL(document.referrer).hostname : "";
  } catch {
    /* an unusual referrer counts as direct */
  }
  send({ event: "page", path: location.pathname, visit: how !== "back_forward" && from !== location.hostname, from, campaign, phone: onPhone() });
}
