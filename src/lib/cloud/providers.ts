import { anthropicConfigured } from "./anthropic";
import type { CloudFeature } from "./features";

/** Whether the server holds the key for a feature's AI provider (server-only). Features without one always are. */
export function providerConfigured(provider: CloudFeature["provider"]): boolean {
  return provider === "anthropic" ? anthropicConfigured() : true;
}
