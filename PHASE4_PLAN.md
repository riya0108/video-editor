# Phase 4 plan: AI cloud features on paid plans

Status:
- **M0** (accounts, credit ledger, jobs, uploads, Turnstile, legal pages) is built and in PR #2.
- **M1** (caption translation, script writer) is built but not yet committed. It's waiting for a real-API cost check.
- **Pricing: subscription plans approved 2026-11-18**, replacing the free daily credits approved on 2026-10-27 (§2, §7).

Provider prices come from 2026 sources (listed at the end) and must be re-checked against each provider's own pricing page before launch.

## 1. Goal and principles

Add the AI features that can't run in a browser: dubbing, voice cloning, script-to-video, AI images, lip sync and caption translation.

**Business model:**
- **The editor stays free.** Everything that runs in the browser (editing, captions, export, the Phase 3 on-device AI tools) is free with no watermark. It costs us almost nothing per user and is the main reason to choose Clipbench over VEED or Kapwing.
- **Cloud AI is paid.** It costs us money per job, so it's sold through **subscriptions and credit packs** at the lowest prices that still make every credit profitable (§2).

1. **Every credit sold must be profitable, even in the worst case.** Each feature's credit price is set at **at least 3× our provider cost**, so a subscriber who spends every credit on the most expensive features still leaves a margin. Limits apply per user, per feature and globally, and each provider dashboard gets a hard spending cap as the last line of defense.
2. **Clear about what leaves the device.** Everything up to Phase 3 runs locally. Phase 4 features upload only what the user sends to that feature. The user confirms this the first time, and uploads are deleted within 24 hours.
3. **Prefer self-hosted open models with commercial licenses.** They cost 10–50× less than turnkey APIs. Each license is verified (code *and* weights) before integration and added to `MODEL_LICENSES.md` and `/licenses`.
4. **Results land on the timeline as ordinary clips.** Cloud output becomes normal clips, tracks and generated assets that can be undone, edited and saved, exactly like Phase 3.
5. **Ship cheapest-first.** Each feature launches behind a flag. We measure its real cost per job, then re-check that its credit price is still at least 3× that cost.

## 2. Plans and credits (approved 2026-11-18)

Cloud AI is paid in **credits**. A plan gives a monthly allowance, and packs top it up. Indian prices are the full amount charged (the site makes no GST claim; the margins below allow for 18% GST); international prices exclude local sales tax or VAT. Figures assume ₹84 = $1.

| Plan | Price | Cloud credits | Also includes |
|---|---|---|---|
| **Free** | ₹0 | **25 once**, at sign-up | The whole browser editor, no watermark |
| **Creator** | **₹299/month** · **$4.99/month** · annual ₹2,990 (2 months free) | **300 a month** | All cloud features except lip sync |
| **Pro** | **₹799/month** · **$11.99/month** · annual ₹7,990 | **1,000 a month** | Priority queue, lip sync, longer dubbing and lip-sync limits |
| **Credit packs** | ₹99 = 100 · ₹449 = 500 (international: $1.49 = 100 · $5.99 = 500) | Never expire | For any account, including Free |

**Rules:**
- **Pricing rule:** every feature costs at least **3× our provider cost** in credits (`credits = ceil(cost × 3 / $0.01)`, minimum 1; was 1.5×). So the worst-case provider cost per credit is **$0.0033 (~₹0.28)**, against a sale price of ₹0.8–1 per credit.
- **Spending order:** a job uses the month's plan credits first, then sign-up credits, then pack credits.
- **No rollover:** unused plan credits don't roll over. Pack credits never expire.
- **No anonymous credits.** The 10 credits a day without an account (M0) are removed. Cloud AI needs an account, which also closes the biggest abuse route.
- **Plan changes:** an upgrade from a monthly plan takes effect at once as a new subscription, and unused credits are kept (changed 2026-12-25: Razorpay can't change the plan of a UPI subscription, so prorating isn't possible). A lower plan, leaving a yearly plan, or restarting after cancelling is approved now and first charged when the paid time ends.
- **Offers** (2026-12-26; monthly plans, once per account): the first plan ever costs ₹199 less on Creator (₹100) or ₹399 less on Pro (₹400) for the first month; the first Creator → Pro upgrade costs ₹299 less (₹500). At worst-case AI cost, Creator's ₹100 month keeps about ₹14.
- **Cancelling** keeps the plan until the end of the paid period.
- **Failed renewal:** after a grace period (3 days), the account drops to Free. Pack credits stay.

**Margins per subscriber per month (India):**

| | Creator ₹299 | Pro ₹799 |
|---|---|---|
| After GST (÷1.18) and Razorpay fees (~2% + GST on the fee) | ~₹246 | ~₹658 |
| Worst case: every credit used, at the 3× floor | ₹84 cost → **₹162 margin (66%)** | ₹280 cost → **₹378 margin (57%)** |
| Typical: ~40% of credits used, mostly cheap features | ~₹34 cost → **~₹210 (~85%)** | ~₹112 cost → **~₹545 (~80%)** |

International plans go through a merchant of record at about 5% + $0.50 per payment:
- **Creator $4.99:** ~$4.24 net, ~$1.00 worst-case cost.
- **Pro $11.99:** ~$10.89 net, ~$3.30 worst-case cost.

**Fixed costs and break-even:**
- Running costs come to about **₹5,000/month** once there are real users: hosting ₹1–2k, Supabase Pro ~₹2.1k once over the free tier, email, domain.
- At ~₹200 typical margin per subscriber, that's covered by about **25 Creator or 10 Pro subscribers**.
- **Free tier cost:** 25 credits per sign-up is at most ~₹7 per account (typically ~₹2), paid once.

**Competitors:** VEED, Kapwing and InVideo charge roughly $12–28/month for paid plans (confirm on their current pricing pages before launch). Our Creator and Pro plans are 50–80% cheaper, and our editor itself is free.

**How a job is charged** (unchanged from M0):
1. When a job is submitted, the server **reserves** the estimated credits, refusing if the balance is too low.
2. When the job finishes, the reservation **settles** at the actual credits (never above the estimate).
3. If the job fails on our side, the credits are **refunded**.

All of this is recorded in an append-only ledger, which also records the real provider cost.

**Safety limits stay in place:**
- the global cap `GLOBAL_DAILY_BUDGET_USD` (start at $25/day, raised as paid revenue grows)
- the kill switch
- per-feature caps (e.g. lip sync ≤ 10 min/day on Pro; video generation off at first)
- at most 2 jobs in flight per user

These protect against bugs and abuse, not against paying users: a paid credit always covers its cost.

## 3. Feature pipelines

Credit numbers below follow the 3× rule (§2) using initial cost estimates. Each milestone re-measures the real cost and re-prices if the 3× floor isn't met.

| # | Feature | How it works | Model / provider (license) | Est. cost | Credits |
|---|---|---|---|---|---|
| 1 | **Caption translation** (brings back the feature gated in Phase 3) | Captions are sent as structured cues, and the model returns the same cue IDs translated, so timing is kept | Claude **Haiku 5.5** via the Anthropic API ($0.10 in / $0.50 out per million tokens) | ~$0.001–0.003 per 200 cues | 1 per 200 cues (raised to 2 if M1's measured cost exceeds $0.0033 per 200 cues) |
| 2 | **AI script writer**: hooks, scripts, titles, descriptions, hashtags | A prompt or the existing transcript goes to the LLM, which returns structured output inserted as text, notes or captions | Claude Haiku 5.5 | ~$0.001–0.003 | 1 |
| 3 | **Script-to-video** (InVideo's core feature) | The LLM writes a scene plan. For each scene: footage from the **existing stock library**, a voiceover from **Kokoro in the browser (free)**, and captions from the voiceover timing. Music comes from Openverse. Everything is assembled on the timeline with existing operations, with optional AI images for scenes with no stock match | Haiku 5.5, plus #4 when needed | $0.001–0.03 | 2 + 1 per AI image |
| 4 | **AI images**: B-roll, backgrounds, thumbnails | Text → image, added as an image layer or used as a background | **FLUX.1 [schnell]** (Apache-2.0) on fal.ai (~$0.003 per megapixel) | ~$0.003 | 1 |
| 5 | **Voice cloning TTS** (brings back cloning commercially) | A 10–30 s voice sample plus text produces speech in that voice. The user must confirm they have the right to use the voice | **Chatterbox** (MIT, built-in watermark) or **CosyVoice2** (Apache-2.0), self-hosted on serverless **L4** GPUs (~$0.80/h) | ~$0.003/min of speech | 1 per min |
| 6 | **AI dubbing** | The transcript (local Whisper, free) is translated (#1), re-voiced segment by segment in the speaker's cloned voice (#5), and each segment's timing is fitted (time-stretched up to ±15%, done locally). Music and effects are kept through the **existing stem separation** (local). The result is a new voice track; the original is muted, not deleted | #1 + #5 | ~$0.005/min per language (ElevenLabs is ~$0.33–0.50/min; kept as a quality fallback) | 2 per min per language |
| 7 | **Lip sync**: mouth movement matches the new audio | Video + audio → lip-synced video, added as a generated clip | **LatentSync** (Apache-2.0 per its mirror; weights to be verified) or **MuseTalk** (MIT code; weights license conflicts — verify), on serverless **A10/L40S** GPUs | est. $0.05–0.15/min (to be measured) | ~45 per min; **Pro only**; ≤ 10 min/day |
| 8 | **Text/image-to-video generation** | Prompt → 5 s clip | **Wan 2.2** (Apache-2.0) via a hosted API (~$0.40 per clip) | ~$0.40/clip | ~120; **off until M5** |
| — | AI avatars | Not planned: high cost, licensing and misuse risk. Revisit after M5 | — | — | — |

**Licenses still to verify** (weights, not just code) before each feature ships: Chatterbox, CosyVoice2, LatentSync, MuseTalk and Wan 2.2. Whisper (MIT), Kokoro (Apache-2.0) and FLUX.1 [schnell] (Apache-2.0) are already known to be fine.

## 4. Architecture

```text
Browser (Studio) ── sign in (Supabase Auth) ──┐
   │  POST /api/jobs {feature, params, upload refs}
   ▼                                          ▼
Node server (server.mjs + Astro API routes) ── Postgres (Supabase):
   │  verify user · Turnstile · reserve credits    users, credit_ledger, jobs, provider_costs
   │  enqueue job                              Object storage (Supabase Storage or R2):
   ▼                                              uploads + results, 24 h auto-delete
Job worker (same repo, separate process)
   ├─ Anthropic API (Haiku 5.5)          LLM: translation, scripts, scene plans
   ├─ fal.ai                             FLUX schnell images; hosted Wan 2.2 later
   └─ Modal (serverless GPU)             self-hosted Chatterbox/CosyVoice2, LatentSync/MuseTalk
   │  settle credits with the real cost · write result · notify
   ▼
Browser polls GET /api/jobs/:id → downloads result → adds it to the timeline as a generated asset

Billing (M1.5):
Browser ── checkout ──► Razorpay (India) / Paddle or Lemon Squeezy (elsewhere)
Payment provider ── signed webhook ──► POST /api/billing/webhook ──► Postgres:
   subscriptions, credit grants (plan / sign-up / pack), invoices
```

- **Accounts:** Supabase Auth with email magic link and Google. Supabase is already connected to this workspace, and its free tier covers launch. The server verifies its sign-in tokens.
- **Abuse prevention:**
  - Cloudflare **Turnstile** on job creation and sign-up.
  - The existing per-IP rate limits, plus a per-user limit of 2 jobs at a time.
  - A disposable-email blocklist, and a cap on how many devices one account can use per day.
- **Jobs:** a Postgres table used as a queue (`FOR UPDATE SKIP LOCKED`), so no new infrastructure is needed. Jobs move from `queued` → `running` → `succeeded` / `failed` / `cancelled`. They can be retried, and cancelling refunds credits.
- **Cost tracking:** every provider call records its real cost (tokens, GPU seconds, per-image price) in the ledger. That record drives both the global cap and the admin view.
- **Final safety net:** hard spending limits set in the Anthropic, fal.ai and Modal dashboards, slightly above the global cap.
- **Billing:**
  - **Payment providers:**
    - India: **Razorpay Subscriptions** (UPI Autopay and cards, ~2%).
    - Elsewhere: a **merchant of record**, Paddle or Lemon Squeezy, which collects and pays overseas VAT and sales tax.
  - **Card details never touch our server.** Checkout runs on the payment provider's page or widget.
  - **The webhook is the source of truth.** A subscription or pack is granted only from a signature-verified webhook, never from a browser redirect. Webhooks are idempotent: each provider event ID is processed once.
  - **Credit grants** are rows in the ledger: a monthly plan grant that expires at period end, a one-time sign-up grant, and pack grants that never expire. A job draws from them in the order in §2.
  - **Account page:** current plan, renewal date, credits left by source, invoices, and cancel/upgrade (the provider's customer portal where available).

## 5. Privacy, consent and policy (must ship with M0)

- **First-use consent per feature:** "This feature runs on Clipbench's servers. The audio/video you send is uploaded, processed and deleted within 24 hours. It isn't used for training."
- **Update the site's wording.** The "nothing is ever uploaded" claims on the homepage, Studio start screen and footer become: "Editing runs on your device. AI cloud features upload only what you send them."
- **New pages:** a privacy policy and terms of use. They need to cover processors (Anthropic, fal.ai, Modal, Supabase), retention, voice-cloning consent, and prohibited uses (impersonation, non-consensual likeness, deceptive political content, sexual content).
- **Voice cloning and lip sync:** a "this is my voice, or I have permission" confirmation, kept with the job. Output is watermarked where the model supports it (Chatterbox does). An abuse report link.
- **Image prompts:** provider safety filters stay on, plus a cheap moderation check of the prompt before generation.
- **AI labelling (required by India's IT Rules amendment, in force since 2026-02-20):** every output of a generative cloud feature (cloned voice, dub, lip sync, AI image, generated video) gets a **visible label** and **embedded provenance metadata** (C2PA where feasible, plus an audio watermark for speech, which Chatterbox includes). This is a ship blocker for M2–M5; the exact wording and standard are for counsel ([LEGAL_REVIEW.md](LEGAL_REVIEW.md) §3).
- **Age:** accounts and cloud features are 18+ (DPDP Rules treat under-18s as children needing verifiable parental consent).
- **Billing terms (ship with M1.5):**
  - **Pricing page** showing plan prices, what a credit buys and taxes.
  - **Terms of sale:** auto-renewal and how to cancel; refunds (unused packs within 14 days, prorated subscription refunds only where the law requires); what happens on failed payment.
  - **Privacy policy:** names the payment processors.
  - **Indian e-mandate rules for recurring payments** (pre-debit notice, handled by Razorpay).
  - **GST registration and invoicing** to confirm with a CA before charging; added to [LEGAL_REVIEW.md](LEGAL_REVIEW.md).

## 6. Milestones

Each milestone ships behind a flag, gets tested end to end, and is watched for a week of real cost data before the next one starts.

| Milestone | Scope | Exit criteria |
|---|---|---|
| **M0 Foundations** | Accounts, credit ledger (reserve/settle/refund, daily reset, global cap, kill switch), jobs API + worker, uploads with 24 h deletion, Turnstile, consent dialogs, privacy/terms pages, wording updates, admin spend view | A fake job runs end to end; credits can't go negative under concurrent submissions (tested); the global cap pauses jobs; provider dashboard caps set |
| **M1 Text AI** | #1 caption translation, #2 script writer | Translation keeps cue count and timing exactly (tested); cost per call measured and within the 3× rule |
| **M1.5 Plans & billing** (before any public launch of cloud AI) | Plans and credit packs (§2); grants in the ledger replacing the daily allowance; anonymous credits removed; 3× pricing rule; Razorpay + merchant-of-record checkout and webhooks; pricing, account and billing pages; Pro-only features and priority queue; billing terms | Test-mode purchases grant the right credits exactly once (webhooks replayed and tested); upgrade, downgrade, cancel and failed renewal behave as §2 says; job charging still can't go negative under concurrent submissions |
| **M2 Images & script-to-video** | #4 AI images, #3 script-to-video | A 60 s video is built from one prompt using stock + Kokoro + captions; one undo removes it |
| **M3 Voice** | #5 voice cloning TTS, #6 dubbing | A 2 min clip dubbed into 2 languages: timing within ±150 ms per segment, music kept, cost ≤ estimate |
| **M4 Lip sync** | #7 | Lip-synced dub of a talking-head clip; GPU seconds per minute measured; daily cap enforced |
| **M5 (optional)** | #8 video generation | Only if the M1–M4 cost data shows it can be priced under the 3× rule at a price people will pay |

## 7. Decisions

**Approved 2026-10-27:**
- Supabase Auth
- Modal as the GPU host
- sign-in required for voice, dubbing and lip sync
- a $25/day global cap to start
- support@bullorbear.in as the contact address

**Approved 2026-11-18:** paid plans replace the free daily credits.
- Free: 25 credits at sign-up
- Creator: ₹299 / $4.99 for 300 credits a month
- Pro: ₹799 / $11.99 for 1,000 credits a month
- Packs: ₹99 = 100, ₹449 = 500
- the 3× pricing rule
- no anonymous credits

The 50/10 daily allowances approved earlier are withdrawn.

**Still open:**
1. **International payments:** Paddle or Lemon Squeezy. Both are merchants of record; compare fees and India payout support at sign-up.
2. **GST:** registration and invoice format, to confirm with a CA before the first charge.
3. **Launch offer** (optional): e.g. the first month of Creator at ₹99.

## Sources

Checked 2026-10-27. Several are third-party trackers; confirm on each provider's own page.

- ElevenLabs dubbing API pricing: [Puter breakdown](https://developer.puter.com/tutorials/elevenlabs-api-pricing/), [Seedance](https://www.seedance.tv/blog/elevenlabs-dubbing-cost-per-minute), [UsagePricing change log](https://www.usagepricing.com/blueprint/activity/elevenlabs-2026-09-28-v3-conversational-dubbing-v2), [Perso.ai comparison](https://perso.ai/blog/ai-dubbing-pricing-2026-cost-breakdown-for-every-major-tool)
- fal.ai pricing and FLUX schnell: [fal.ai docs](https://fal.ai/docs/documentation/model-apis/pricing), [Price Per Token](https://pricepertoken.com/image/model/black-forest-labs-flux-schnell), [Gurubase](https://gurubase.io/g/fal-ai/price-of-flux1-on-fal-ai)
- Open voice cloning models (Chatterbox, CosyVoice2, Kokoro): [tts.ai guide](https://tts.ai/blog/open-source-text-to-speech-guide-2026/?lang=ru)
- Modal GPU pricing: [Morph](https://www.morphllm.com/modal-pricing), [Spheron](https://www.spheron.network/blog/modal-gpu-pricing-2026-per-second-billing/), [Blaxel](https://blaxel.ai/blog/modal-pricing-alternatives-guide)
- Lip sync licenses: [LatentSync mirror](https://sourceforge.net/mirror/latentsync/), [MuseTalk on GitHub](https://github.com/TMElyralab/MuseTalk), [MuseTalk model card](https://huggingface.co/TMElyralab/MuseTalk/blob/main/README.md)
- Claude Haiku 5.5 pricing: [eesel](https://www.eesel.ai/blog/claude-haiku-5-5-pricing), [Let's Data Science](https://letsdatascience.com/news/anthropic-releases-claude-haiku-55-with-lower-prices-and-eff-f698c663)
- Wan 2.2: [anotherwrapper](https://anotherwrapper.com/tools/llm-pricing/video-models/wan-22-a14b), [Spheron](https://www.spheron.network/blog/kling-ai-alternative-self-host-wan-and-ltx-video-2026/), [Atlas Cloud](https://www.atlascloud.ai/blog/guides/self-host-wan-vs-api)
