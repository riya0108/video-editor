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
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

process.env.ASTRO_NODE_AUTOSTART = "disabled";
const { handler } = await import(new URL("./dist/server/entry.mjs", import.meta.url).href);

/**
 * Content-Security-Policy. Scripts: our own bundles, Astro's inline hydration/theme snippets ('unsafe-inline' — Astro
 * emits them without nonces), WebAssembly, blob: workers/modules (the ONNX runtime glue, ffmpeg threads) and the
 * jsDelivr CDN that MediaPipe and Transformers.js load their WASM loaders from, and Cloudflare Turnstile (the bot check on
 * cloud AI jobs — its script and challenge frame). Network: our origin plus HTTPS for
 * model downloads (Hugging Face and its CDNs) — nothing over plain HTTP. No plugins, no framing, no form posts
 * elsewhere.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net https://challenges.cloudflare.com",
  "frame-src https://challenges.cloudflare.com",
  "worker-src 'self' blob:",
  "connect-src 'self' https: blob: data:",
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
 * SharedArrayBuffer, so they get no COEP, popup-friendly COOP, and a CSP that allows Razorpay — and nothing else extra.
 */
const BILLING_PATH = /^\/(pricing|account)\/?(\?.*)?$/;
const BILLING_CSP = CSP.replace("script-src 'self'", "script-src 'self' https://checkout.razorpay.com")
  .replace("frame-src https://challenges.cloudflare.com", "frame-src https://challenges.cloudflare.com https://api.razorpay.com https://checkout.razorpay.com")
  .replace("img-src 'self' data: blob:", "img-src 'self' data: blob: https:")
  .replace("form-action 'self'", "form-action 'self' https://api.razorpay.com");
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
