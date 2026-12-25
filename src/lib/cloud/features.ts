/** The credit unit: a feature costs ceil(provider cost × PRICE_MULTIPLIER / CREDIT_USD) credits. Lives here so the browser can price features too. */
export const CREDIT_USD = 0.01;

/**
 * CLOUD FEATURE REGISTRY — shared by the server (estimates, validation, gating) and the browser (labels, prices).
 * Each feature declares its price as an ESTIMATE in credits, at least 3× our provider cost (PHASE4_PLAN.md §2): every
 * credit sold is profitable even when a subscriber spends them all. The server reserves the estimate, and the job is
 * charged its actual credits, never more.
 *
 * `echo` (M0, dev flag) is a free-of-provider-cost test feature that exercises the whole pipeline:
 * reserve -> queue -> worker -> settle/fail/refund. M1 adds the text features (caption translation, script writer) on
 * Claude Haiku 5.5. Further features are added by registering here and adding a runner in runners.ts.
 */

export interface Estimate {
  credits: number;
  usd: number;
}

export interface CloudFeature<P = unknown> {
  id: string;
  label: string;
  /** Since paid plans (2026-11-18) every cloud feature needs an account: credits belong to accounts. */
  requiresSignIn: boolean;
  /** Only on this plan (e.g. lip sync is Pro-only). */
  minPlan?: "pro";
  /** Sends user media to the server: the first-use consent dialog must have been accepted. */
  uploadsMedia: boolean;
  /** Development-only (PUBLIC_CLOUD_DEV_FEATURES=true). */
  devOnly?: boolean;
  /** The AI provider the runner calls: the feature is unavailable until the server has that provider's key. */
  provider?: "anthropic";
  /** Validates and normalizes request params from the browser (untrusted). Throws a message for the user. */
  parse(raw: unknown): P;
  estimate(params: P): Estimate;
}

export class FeatureParamsError extends Error {}

/** Credits are priced at 3× provider cost (PHASE4_PLAN.md §2), so a credit covers at most CREDIT_USD / 3 of real cost. */
export const PRICE_MULTIPLIER = 3;
export const creditsFor = (usd: number) => Math.max(1, Math.ceil((usd * PRICE_MULTIPLIER) / CREDIT_USD));
const credits = creditsFor;
const record = (raw: unknown) => (typeof raw === "object" && raw !== null && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);

export interface EchoParams {
  text: string;
  /** Test hooks: make the worker fail (to exercise refunds) or take a while (to exercise cancel/queue). */
  fail?: boolean;
  delayMs?: number;
}

export const echoFeature: CloudFeature<EchoParams> = {
  id: "echo",
  label: "Cloud check (test)",
  requiresSignIn: true,
  uploadsMedia: false,
  devOnly: true,
  parse(raw) {
    const r = record(raw);
    if (typeof r.text !== "string" || r.text.length === 0 || r.text.length > 200) throw new FeatureParamsError("Send 1–200 characters of text.");
    return { text: r.text, fail: r.fail === true, delayMs: typeof r.delayMs === "number" ? Math.min(10_000, Math.max(0, r.delayMs)) : 0 };
  },
  estimate: () => ({ credits: credits(0.0001), usd: 0.0001 }),
};

// ---------------------------------------------------------------------------
// M1 text features (Claude Haiku 5.5)
// ---------------------------------------------------------------------------

/** Claude Haiku 5.5 list prices per token, for prompts up to 100K tokens (PHASE4_PLAN.md §3). */
export const TEXT_MODEL_PRICE = { input: 0.1 / 1e6, output: 0.5 / 1e6 };
/** Rough tokens for a string (≈ 3.5 characters a token for Latin text; scripts like Hindi or Chinese use more). */
export const approxTokens = (chars: number) => Math.ceil(chars / 3);

/** Target languages offered for caption translation and scripts (sent to the model by name). */
export const CLOUD_LANGUAGES = [
  "English", "Hindi", "Spanish", "French", "German", "Portuguese (Brazil)", "Italian", "Dutch", "Russian", "Ukrainian", "Polish", "Turkish",
  "Arabic", "Persian", "Urdu", "Bengali", "Marathi", "Tamil", "Telugu", "Kannada", "Malayalam", "Gujarati", "Punjabi", "Nepali",
  "Indonesian", "Malay", "Filipino", "Vietnamese", "Thai", "Chinese (Simplified)", "Chinese (Traditional)", "Japanese", "Korean",
  "Swedish", "Norwegian", "Danish", "Finnish", "Greek", "Czech", "Romanian", "Hungarian", "Hebrew", "Swahili",
] as const;
export type CloudLanguage = (typeof CLOUD_LANGUAGES)[number];

export interface CueText {
  /** The caption clip's id in the editor; the result comes back keyed by it. */
  id: string;
  text: string;
}

export interface TranslateCaptionsParams {
  target: CloudLanguage;
  cues: CueText[];
}

export const TRANSLATE_MAX_CUES = 2000;
/** Cues per model call: keeps each response short and quick, and a bad chunk cheap to redo. */
export const TRANSLATE_CHUNK = 200;

export const translateCaptionsFeature: CloudFeature<TranslateCaptionsParams> = {
  id: "translate-captions",
  label: "Caption translation",
  requiresSignIn: true,
  uploadsMedia: false,
  provider: "anthropic",
  parse(raw) {
    const r = record(raw);
    if (!CLOUD_LANGUAGES.includes(r.target as CloudLanguage)) throw new FeatureParamsError("Pick a language to translate into.");
    if (!Array.isArray(r.cues) || r.cues.length === 0) throw new FeatureParamsError("There are no captions to translate.");
    if (r.cues.length > TRANSLATE_MAX_CUES) throw new FeatureParamsError(`Translate at most ${TRANSLATE_MAX_CUES} captions at a time.`);
    const seen = new Set<string>();
    const cues = r.cues.map((c) => {
      const cue = record(c);
      if (typeof cue.id !== "string" || !cue.id || cue.id.length > 64 || seen.has(cue.id)) throw new FeatureParamsError("Caption ids are invalid.");
      if (typeof cue.text !== "string" || cue.text.length > 500) throw new FeatureParamsError("A caption is longer than 500 characters — split it first.");
      seen.add(cue.id);
      return { id: cue.id, text: cue.text };
    });
    return { target: r.target as CloudLanguage, cues };
  },
  estimate(p) {
    // Output is the translation (up to ~1.5x the source in tokens) plus the model's brief reasoning, input the cues plus
    // ~600 tokens of instructions per chunk. The plan's price, 1 credit per 200 cues, sits well above that cost.
    const chars = p.cues.reduce((n, c) => n + c.text.length + 8, 0);
    const chunks = Math.ceil(p.cues.length / TRANSLATE_CHUNK);
    const usd = (approxTokens(chars) + 600 * chunks) * TEXT_MODEL_PRICE.input + (approxTokens(chars) * 2 + 1500 * chunks) * TEXT_MODEL_PRICE.output;
    return { credits: Math.max(credits(usd), chunks), usd };
  },
};

export const SCRIPT_KINDS = ["hooks", "script", "titles", "description", "hashtags"] as const;
export type ScriptKind = (typeof SCRIPT_KINDS)[number];
export const SCRIPT_PLATFORMS = ["YouTube", "YouTube Shorts", "TikTok", "Instagram Reels", "LinkedIn", "Podcast"] as const;
export const SCRIPT_TONES = ["Casual", "Professional", "Energetic", "Funny", "Inspiring", "Educational"] as const;

export interface ScriptParams {
  kind: ScriptKind;
  /** What the video is about, or what to change ("make it shorter"). */
  brief: string;
  /** Optional transcript of the current project, so suggestions match what's actually said. */
  transcript: string;
  platform: (typeof SCRIPT_PLATFORMS)[number];
  tone: (typeof SCRIPT_TONES)[number];
  /** Length of a full script, in seconds of speech. */
  durationSec: number;
  /** "auto" writes in the language of the brief / transcript. */
  language: CloudLanguage | "auto";
}

export const SCRIPT_MAX_TRANSCRIPT = 60_000;

export const scriptWriterFeature: CloudFeature<ScriptParams> = {
  id: "script-writer",
  label: "AI script writer",
  requiresSignIn: true,
  uploadsMedia: false,
  provider: "anthropic",
  parse(raw) {
    const r = record(raw);
    const brief = typeof r.brief === "string" ? r.brief.trim() : "";
    const transcript = typeof r.transcript === "string" ? r.transcript.trim() : "";
    if (!brief && !transcript) throw new FeatureParamsError("Describe the video, or use the project's transcript.");
    if (brief.length > 2000) throw new FeatureParamsError("Keep the brief under 2,000 characters.");
    if (transcript.length > SCRIPT_MAX_TRANSCRIPT) throw new FeatureParamsError("The transcript is too long — trim the project or select part of it.");
    const d = Number(r.durationSec);
    return {
      kind: oneOf(r.kind, SCRIPT_KINDS, "script"),
      brief,
      transcript,
      platform: oneOf(r.platform, SCRIPT_PLATFORMS, "YouTube"),
      tone: oneOf(r.tone, SCRIPT_TONES, "Casual"),
      durationSec: Number.isFinite(d) ? Math.min(600, Math.max(15, Math.round(d))) : 60,
      language: r.language === "auto" ? "auto" : oneOf(r.language, CLOUD_LANGUAGES, "English"),
    };
  },
  estimate(p) {
    const usd = (approxTokens(p.brief.length + p.transcript.length) + 800) * TEXT_MODEL_PRICE.input + 6000 * TEXT_MODEL_PRICE.output;
    return { credits: credits(usd), usd };
  },
};

export const CLOUD_FEATURES: readonly CloudFeature<never>[] = [echoFeature, translateCaptionsFeature, scriptWriterFeature] as unknown as CloudFeature<never>[];

export function getFeature(id: string): CloudFeature<unknown> | undefined {
  return CLOUD_FEATURES.find((f) => f.id === id) as CloudFeature<unknown> | undefined;
}
