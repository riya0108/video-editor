// Cloud AI: who you are, your plan and credits, and which cloud features this server offers (and why one isn't usable).
export const prerender = false;

import type { APIRoute } from "astro";
import { cloudConfig, cloudConfigProblems } from "../../../lib/cloud/config";
import { ensureSignupGrant, getAccount } from "../../../lib/cloud/db";
import { CLOUD_FEATURES } from "../../../lib/cloud/features";
import { identify } from "../../../lib/cloud/identity";
import { fromError, json } from "../../../lib/cloud/http";
import { providerConfigured } from "../../../lib/cloud/providers";
import { storageConfigured } from "../../../lib/cloud/storage";
import { ensureWorker } from "../../../lib/cloud/worker";
import { LIMITS, rateLimit, tooManyRequests } from "../../../lib/net/rate-limit";

export const GET: APIRoute = async ({ request, clientAddress }) => {
  const id = await identify(request, clientAddress);
  const wait = rateLimit("cloud-read", id.ip, LIMITS.cloudRead);
  if (wait) return tooManyRequests(wait);
  const c = cloudConfig();
  if (!c.databaseUrl) return json({ configured: false, signedIn: id.signedIn, problems: cloudConfigProblems(c) });
  ensureWorker();
  try {
    if (id.userId) await ensureSignupGrant(id.userId, c.signupCredits);
    const a = await getAccount(id.userId);
    return json({
      configured: true,
      signedIn: id.signedIn,
      email: id.email,
      credits: { available: a.available, reserved: a.reserved, plan: a.plan, pro: a.pro, bySource: a.bySource, subscription: a.subscription },
      features: CLOUD_FEATURES.filter((f) => !f.devOnly || c.devFeatures).map((f) => {
        const reason =
          !providerConfigured(f.provider) || (f.uploadsMedia && !storageConfigured()) ? "setup" : f.requiresSignIn && !id.signedIn ? "sign_in" : f.minPlan === "pro" && !a.pro ? "plan" : null;
        return { id: f.id, label: f.label, requiresSignIn: f.requiresSignIn, uploadsMedia: f.uploadsMedia, minPlan: f.minPlan ?? null, available: reason === null, reason };
      }),
    });
  } catch (e) {
    return fromError(e);
  }
};
