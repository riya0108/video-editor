// Billing: the signed-in account's plan, credits by source and payment history (for /account).
export const prerender = false;

import type { APIRoute } from "astro";
import { razorpayConfigured, testMode } from "../../../lib/billing/razorpay";
import { cloudConfig } from "../../../lib/cloud/config";
import { ensureSignupGrant, getAccount, getBillingState } from "../../../lib/cloud/db";
import { apiError, fromError, json } from "../../../lib/cloud/http";
import { identify } from "../../../lib/cloud/identity";
import { LIMITS, rateLimit, tooManyRequests } from "../../../lib/net/rate-limit";

export const GET: APIRoute = async ({ request, clientAddress }) => {
  const id = await identify(request, clientAddress);
  const wait = rateLimit("cloud-read", id.ip, LIMITS.cloudRead);
  if (wait) return tooManyRequests(wait);
  const c = cloudConfig();
  if (!c.databaseUrl) return apiError("not_configured");
  if (!id.userId) return json({ signedIn: false, billing: { configured: razorpayConfigured(), testMode: testMode() } });
  try {
    await ensureSignupGrant(id.userId, c.signupCredits);
    const [account, { next, firstOffer, upgradeOffer }] = await Promise.all([getAccount(id.userId), getBillingState(id.userId)]);
    return json({ signedIn: true, email: id.email, account: { ...account, next: next && { plan: next.plan, interval: next.interval, startsAt: next.startsAt }, firstOffer, upgradeOffer }, billing: { configured: razorpayConfigured(), testMode: testMode() } });
  } catch (e) {
    return fromError(e);
  }
};
