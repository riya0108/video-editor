import Anthropic from "@anthropic-ai/sdk";
import { jsonSchemaOutputFormat } from "@anthropic-ai/sdk/helpers/json-schema";
import { serverEnv } from "../server-env";
import { TEXT_MODEL_PRICE } from "./features";
import { RunnerError } from "./runner-error";

/**
 * CLAUDE FOR THE TEXT FEATURES (server-only). One structured-output call: the model's answer is constrained to a JSON
 * schema and parsed, and the call's real cost (from its token usage) comes back with it for the credit ledger.
 * Provider failures become RunnerErrors: transient ones (rate limit, overload, network) are retried by the worker,
 * the rest fail the job and refund its credits.
 */

export const TEXT_MODEL = "claude-haiku-5-5";

export const anthropicConfigured = () => !!serverEnv("ANTHROPIC_API_KEY");

let client: Anthropic | null = null;
function anthropic(): Anthropic {
  const apiKey = serverEnv("ANTHROPIC_API_KEY");
  if (!apiKey) throw new RunnerError("This AI feature isn't set up on this server yet.");
  client ??= new Anthropic({ apiKey, maxRetries: 2, timeout: 120_000 });
  return client;
}

/** Real cost of a call. Prompts over 100K tokens are billed at Haiku 5.5's higher long-context rate (5x). */
export function usageCostUsd(u: Pick<Anthropic.Usage, "input_tokens" | "output_tokens" | "cache_creation_input_tokens" | "cache_read_input_tokens">): number {
  const input = u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
  const rate = input > 100_000 ? 5 : 1;
  return input * TEXT_MODEL_PRICE.input * rate + u.output_tokens * TEXT_MODEL_PRICE.output * rate;
}

export const UNAVAILABLE = "This AI tool is temporarily unavailable. No credits were used — please try again later.";

/** Our account with the provider is the problem (out of credit, bad key), not what the user sent. */
export function isAccountProblem(status: number | undefined, message: string): boolean {
  return status === 401 || status === 402 || status === 403 || (status === 400 && /credit balance/i.test(message));
}

type ObjectSchema = Parameters<typeof jsonSchemaOutputFormat>[0];

export async function generateJson<T>(o: { system: string; user: string; schema: ObjectSchema; maxTokens: number; effort?: "low" | "medium" }): Promise<{ data: T; costUsd: number }> {
  let msg;
  try {
    msg = await anthropic().messages.parse({
      model: TEXT_MODEL,
      max_tokens: o.maxTokens,
      system: o.system,
      messages: [{ role: "user", content: o.user }],
      output_config: { effort: o.effort ?? "low", format: jsonSchemaOutputFormat(o.schema) },
    });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError || e instanceof Anthropic.InternalServerError || e instanceof Anthropic.APIConnectionError) {
      throw new RunnerError("The AI service is busy — retrying.", 0, true);
    }
    if (e instanceof Anthropic.APIError) {
      console.error(`[cloud] Anthropic API error ${e.status}:`, e.message);
      if (isAccountProblem(e.status, e.message)) throw new RunnerError(UNAVAILABLE);
      throw new RunnerError("The AI service rejected this request.");
    }
    throw e;
  }
  const costUsd = usageCostUsd(msg.usage);
  if (msg.stop_reason === "refusal") throw new RunnerError("The AI declined this request.", costUsd);
  if (msg.stop_reason === "max_tokens") throw new RunnerError("The request was too long to finish — try a smaller part.", costUsd);
  if (msg.parsed_output == null) throw new RunnerError("The AI returned an unreadable answer — retrying.", costUsd, true);
  return { data: msg.parsed_output as T, costUsd };
}
