// ONE-TIME RAZORPAY SETUP: creates the four subscription plans (Creator / Pro × monthly / yearly) in the Razorpay
// account whose keys are in .env, and prints the RAZORPAY_PLAN_* lines to add to .env. Run it once for test keys
// (rzp_test_...) and once more when switching to live keys — plans don't carry over between modes.
//
//   node scripts/razorpay-setup.mjs
//
// Prices come from src/lib/billing/catalog.ts (paise, the full amount charged). Changing a price later means creating a new plan;
// existing subscribers stay on the old one.
import { existsSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env");
const { RAZORPAY_KEY_ID: id, RAZORPAY_KEY_SECRET: secret } = process.env;
if (!id || !secret) {
  console.error("Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in .env first.");
  process.exit(1);
}

// Keep in sync with PLANS in src/lib/billing/catalog.ts.
const PLANS = [
  { env: "RAZORPAY_PLAN_CREATOR_MONTH", name: "Clipbench Creator (monthly)", period: "monthly", amount: 29_900, description: "300 cloud AI credits a month" },
  { env: "RAZORPAY_PLAN_CREATOR_YEAR", name: "Clipbench Creator (yearly)", period: "yearly", amount: 299_000, description: "300 cloud AI credits a month, billed yearly" },
  { env: "RAZORPAY_PLAN_PRO_MONTH", name: "Clipbench Pro (monthly)", period: "monthly", amount: 79_900, description: "1,000 cloud AI credits a month, lip sync, priority queue" },
  { env: "RAZORPAY_PLAN_PRO_YEAR", name: "Clipbench Pro (yearly)", period: "yearly", amount: 799_000, description: "1,000 cloud AI credits a month, billed yearly" },
];

const auth = `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`;
console.log(`Creating plans in Razorpay ${id.startsWith("rzp_test_") ? "TEST" : "LIVE"} mode…\n`);
const lines = [];
for (const p of PLANS) {
  const r = await fetch("https://api.razorpay.com/v1/plans", {
    method: "POST",
    headers: { Authorization: auth, "Content-Type": "application/json" },
    body: JSON.stringify({ period: p.period, interval: 1, item: { name: p.name, amount: p.amount, currency: "INR", description: p.description } }),
  });
  const data = await r.json();
  if (!r.ok) {
    console.error(`${p.name}: failed — ${data.error?.description ?? r.status}`);
    process.exit(1);
  }
  lines.push(`${p.env}=${data.id}`);
}
console.log("Add these lines to .env:\n");
console.log(lines.join("\n"));
