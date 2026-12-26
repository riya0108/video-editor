// PRODUCTION SERVER — `npm start` (and `npm run preview`, so preview mirrors production exactly).
//
// Wraps Astro's Node handler (static files + the on-demand API routes) and adds the headers every response needs:
//   - Cross-origin isolation (COOP/COEP/CORP): required for SharedArrayBuffer, i.e. multithreaded ffmpeg.wasm and
//     multithreaded AI models. Without it they fall back to one thread (background removal ~3x slower).
//   - Defense-in-depth security headers (CSP, nosniff, referrer and permissions policy, HSTS behind HTTPS).
// The Node adapter's own standalone server serves static files without middleware, which is why this wrapper exists.
// Static hosts (Netlify/Cloudflare `public/_headers`, `vercel.json`) carry the same headers — keep them in sync.
//
// Env: PORT (default 4321), HOST (default 0.0.0.0 in production, localhost otherwise).
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

process.env.ASTRO_NODE_AUTOSTART = "disabled";
const { handler } = await import(new URL("./dist/server/entry.mjs", import.meta.url).href);

/**
 * The inline scripts in our own built pages (theme, menu, Astro's hydration snippets), by hash. Only these may run
 * inline: a script an attacker manages to inject is refused by the browser, so it can't read a visitor's sign-in.
 */
function inlineScriptHashes() {
  const dir = fileURLToPath(new URL("./dist/client/", import.meta.url));
  const hashes = new Set();
  for (const f of readdirSync(dir, { recursive: true })) {
    if (!f.endsWith(".html") || basename(f).startsWith("._")) continue;
    for (const [, attrs, code] of readFileSync(join(dir, f), "utf8").matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
      if (!/\ssrc=/.test(attrs)) hashes.add(`'sha256-${createHash("sha256").update(code).digest("base64")}'`);
    }
  }
  return [...hashes].join(" ");
}

/**
 * Content-Security-Policy. Scripts: our own bundles and inline snippets (above), WebAssembly, blob: workers/modules (the
 * ONNX runtime glue, ffmpeg threads), jsDelivr (MediaPipe and Transformers.js load their WASM loaders from it), and Cloudflare Turnstile (the bot check on cloud AI jobs). Network: our origin, sign-in and uploads
 * (Supabase), and model downloads (Hugging Face and its CDNs, jsDelivr) — so page data can't be sent anywhere else. No
 * plugins, no framing, no form posts elsewhere.
 */
const HASHES = inlineScriptHashes();
const CSP = [
  "default-src 'self'",
  `script-src 'self' ${HASHES} 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net https://challenges.cloudflare.com`,
  "frame-src https://challenges.cloudflare.com",
  "worker-src 'self' blob:",
  "connect-src 'self' blob: data: https://*.supabase.co https://huggingface.co https://*.huggingface.co https://*.hf.co https://cdn.jsdelivr.net",
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob:",
  "font-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

export const SECURITY_HEADERS = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Content-Security-Policy": CSP,
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  // Camera / microphone / screen capture are used by the recorder tools on this origin only.
  "Permissions-Policy": "camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=(), usb=()",
};

/**
 * The billing pages (/pricing, /account) host Razorpay's checkout, which opens a cross-origin frame and payment popups
 * (UPI, netbanking, 3-D Secure). Cross-origin isolation would block both, and these pages don't need
 * SharedArrayBuffer, so they get no COEP and popup-friendly COOP. Their CSP is the strictest: our own scripts, Razorpay
 * and Cloudflare's bot check, and connections only to us, Supabase (sign-in) and Razorpay.
 */
const BILLING_PATH = /^\/(pricing|account)\/?(\?.*)?$/;
const BILLING_CSP = [
  "default-src 'self'",
  `script-src 'self' ${HASHES} https://checkout.razorpay.com https://challenges.cloudflare.com`,
  "frame-src https://challenges.cloudflare.com https://api.razorpay.com https://checkout.razorpay.com",
  "connect-src 'self' https://*.supabase.co https://*.razorpay.com",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://api.razorpay.com",
  "frame-ancestors 'none'",
].join("; ");
export const BILLING_HEADERS = {
  ...SECURITY_HEADERS,
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
  "Cross-Origin-Embedder-Policy": "unsafe-none",
  "Content-Security-Policy": BILLING_CSP,
  "Permissions-Policy": 'camera=(), microphone=(), display-capture=(), geolocation=(), payment=(self "https://api.razorpay.com"), usb=()',
};

const server = createServer((req, res) => {
  const headers = BILLING_PATH.test(req.url ?? "") ? BILLING_HEADERS : SECURITY_HEADERS;
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  if (req.headers["x-forwarded-proto"] === "https" || req.socket.encrypted) res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  handler(req, res);
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 4321;
  const host = process.env.HOST || (process.env.NODE_ENV === "production" ? "0.0.0.0" : "localhost");
  server.listen(port, host, () => console.log(`Clipbench running at http://${host}:${port} (cross-origin isolated, security headers on)`));
}
