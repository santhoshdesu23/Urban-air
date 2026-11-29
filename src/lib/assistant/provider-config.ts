import type { LanguageModel } from 'ai';
import { boundedAIProviderFetch } from './bounded-fetch';

export type InstantiatedLanguageModel = Exclude<LanguageModel, string>;

/**
 * Verified OpenAI-compatible Vercel AI Gateway base URL.
 * Official reference: https://vercel.com/docs/ai-gateway/sdks-and-apis
 */
export const VERCEL_AI_GATEWAY_BASE_URL = 'https://ai-gateway.vercel.sh/v1';

export type AIProviderType = 'vercel-gateway' | 'google' | 'openai';

export interface ProviderCandidate {
  provider: AIProviderType;
  providerLabel: string;
  apiKey: string;
  model: string;
  baseURL?: string;
}

/**
 * Sanitizes error messages, stack traces, and telemetry strings to redact secret API keys
 * and credentials while preserving diagnostic text.
 *
 * Supported redactions:
 * - Vercel AI Gateway keys: `vck_[a-zA-Z0-9_-]{8,}` -> `vck_***`
 * - Legacy / edge Vercel keys: `vcl_[a-zA-Z0-9_-]{8,}` -> `vcl_***`
 * - OpenAI API keys: `sk-[a-zA-Z0-9_-]{8,}` -> `sk-***`
 * - Google Generative AI keys: `AIzaSy[a-zA-Z0-9_-]{8,}` -> `AIzaSy***`
 * - Generic Authorization Bearer tokens: `Bearer <token>` -> `Bearer ***`
 */
export function sanitizeErrorMessage(message: string): string {
  if (!message || typeof message !== 'string') {
    return 'Unknown provider error';
  }

  return message
    .replaceAll(/Bearer\s+[a-z0-9_.-]{8,}/gi, 'Bearer ***')
    .replaceAll(/(vck_[a-zA-Z0-9_-]{8,})/g, 'vck_***')
    .replaceAll(/(vcl_[a-zA-Z0-9_-]{8,})/g, 'vcl_***')
    .replaceAll(/(sk-[a-zA-Z0-9_-]{8,})/g, 'sk-***')
    .replaceAll(/(AIzaSy[a-zA-Z0-9_-]{8,})/g, 'AIzaSy***');
}

function nonEmptyValue(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Deduplicates candidate list while preserving strict priority order.
 */
function deduplicateCandidates(list: ProviderCandidate[]): ProviderCandidate[] {
  const seen = new Set<string>();
  const result: ProviderCandidate[] = [];
  for (const c of list) {
    const key = `${c.provider}:${c.apiKey}:${c.model}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(c);
    }
  }
  return result;
}

/**
 * Builds the prioritized list of AI provider candidates with deterministic precedence:
 *
 * When AI_PROVIDER is explicitly configured:
 * - AI_PROVIDER=gateway: Vercel AI Gateway is first, then remaining configured (Google, then OpenAI).
 * - AI_PROVIDER=google: Direct Gemini is first, then remaining configured (Gateway, then OpenAI).
 * - AI_PROVIDER=openai: Direct OpenAI is first, then remaining configured (Gateway, then Google).
 *
 * When AI_PROVIDER is not configured:
 * - If AI_GATEWAY_API_KEY is configured, use Gateway first -> then Google -> then OpenAI.
 * - Otherwise, use default direct-provider order: Google -> then OpenAI.
 */
export function getProviderCandidates(): ProviderCandidate[] {
  // 1. Vercel AI Gateway candidate
  const gatewayKey = nonEmptyValue(process.env.AI_GATEWAY_API_KEY);
  const gatewayModel = nonEmptyValue(process.env.AI_GATEWAY_MODEL) ?? 'openai/gpt-4o-mini';

  const gatewayCandidates: ProviderCandidate[] = gatewayKey
    ? [
        {
          provider: 'vercel-gateway',
          providerLabel: 'Vercel AI Gateway',
          apiKey: gatewayKey,
          model: gatewayModel,
          baseURL: VERCEL_AI_GATEWAY_BASE_URL,
        },
      ]
    : [];

  // 2. Direct OpenAI candidates (primary, _1, _2)
  const rawOpenai = [
    process.env.OPENAI_API_KEY,
    process.env.OPENAI_API_KEY_1,
    process.env.OPENAI_API_KEY_2,
  ]
    .map(nonEmptyValue)
    .filter((key): key is string => key !== undefined);
  const openaiKeys = Array.from(new Set(rawOpenai));

  // 3. Direct Google Gemini candidates (primary, _1, _2)
  const rawGoogle = [
    process.env.GOOGLE_GENERATIVE_AI_API_KEY,
    process.env.GOOGLE_GENERATIVE_AI_API_KEY_1,
    process.env.GOOGLE_GENERATIVE_AI_API_KEY_2,
  ]
    .map(nonEmptyValue)
    .filter((key): key is string => key !== undefined);
  const googleKeys = Array.from(new Set(rawGoogle));

  // Model selection
  const generalModel = nonEmptyValue(process.env.AI_MODEL);
  const openaiModel =
    nonEmptyValue(process.env.OPENAI_MODEL) ??
    (generalModel?.includes('gpt') ? generalModel : 'gpt-4o-mini');
  const googleModel =
    nonEmptyValue(process.env.GOOGLE_MODEL) ??
    (generalModel?.includes('gemini') ? generalModel : 'gemini-3.1-flash-lite');

  const openaiCandidates: ProviderCandidate[] = openaiKeys.map((key, idx) => ({
    provider: 'openai',
    providerLabel: `OpenAI (Key ${idx + 1})`,
    apiKey: key,
    model: openaiModel,
  }));

  const googleCandidates: ProviderCandidate[] = googleKeys.map((key, idx) => ({
    provider: 'google',
    providerLabel: `Google Gemini (Key ${idx + 1})`,
    apiKey: key,
    model: googleModel,
  }));

  const preferredProvider = (nonEmptyValue(process.env.AI_PROVIDER) ?? '').toLowerCase();

  // Explicit priority contract
  if (preferredProvider === 'gateway' || preferredProvider === 'vercel-gateway') {
    return deduplicateCandidates([...gatewayCandidates, ...googleCandidates, ...openaiCandidates]);
  }
  if (preferredProvider === 'google') {
    return deduplicateCandidates([...googleCandidates, ...gatewayCandidates, ...openaiCandidates]);
  }
  if (preferredProvider === 'openai') {
    return deduplicateCandidates([...openaiCandidates, ...gatewayCandidates, ...googleCandidates]);
  }

  // Default contract when AI_PROVIDER is unset
  if (gatewayCandidates.length > 0) {
    return deduplicateCandidates([...gatewayCandidates, ...googleCandidates, ...openaiCandidates]);
  }
  return deduplicateCandidates([...googleCandidates, ...openaiCandidates]);
}

/**
 * Creates the appropriate AI SDK v6 LanguageModel instance for a provider candidate.
 * Explicitly selects Chat Completions (`.chat()`) for OpenAI and Vercel AI Gateway
 * so v6 does not switch requests to the OpenAI Responses API.
 * Guarantees that VERCEL_AI_GATEWAY_BASE_URL is passed only to Vercel AI Gateway instances
 * and does not mutate or leak to direct OpenAI or Google Gemini instances.
 */
export async function createModelInstance(
  candidate: ProviderCandidate,
  options?: { customFetch?: typeof globalThis.fetch }
): Promise<InstantiatedLanguageModel> {
  const fetchImpl = options?.customFetch ?? boundedAIProviderFetch;

  if (candidate.provider === 'google') {
    const { createGoogleGenerativeAI } = await import('@ai-sdk/google');
    const google = createGoogleGenerativeAI({
      apiKey: candidate.apiKey,
      fetch: fetchImpl,
    });
    return google(candidate.model);
  }

  if (candidate.provider === 'vercel-gateway') {
    const { createOpenAI } = await import('@ai-sdk/openai');
    const gateway = createOpenAI({
      apiKey: candidate.apiKey,
      baseURL: candidate.baseURL ?? VERCEL_AI_GATEWAY_BASE_URL,
      fetch: fetchImpl,
    });
    return gateway.chat(candidate.model);
  }

  // Direct OpenAI: clean baseURL, Chat Completions API preserved, never mutated by gateway
  const { createOpenAI } = await import('@ai-sdk/openai');
  const openai = createOpenAI({
    apiKey: candidate.apiKey,
    baseURL: nonEmptyValue(process.env.OPENAI_BASE_URL),
    fetch: fetchImpl,
  });
  return openai.chat(candidate.model);
}
