import type { LanguageModel } from 'ai';
import { boundedAIProviderFetch } from './bounded-fetch';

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
    .replace(/Bearer\s+[a-zA-Z0-9_.-]{8,}/gi, 'Bearer ***')
    .replace(/(vck_[a-zA-Z0-9_-]{8,})/g, 'vck_***')
    .replace(/(vcl_[a-zA-Z0-9_-]{8,})/g, 'vcl_***')
    .replace(/(sk-[a-zA-Z0-9_-]{8,})/g, 'sk-***')
    .replace(/(AIzaSy[a-zA-Z0-9_-]{8,})/g, 'AIzaSy***');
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
  const gatewayKey = process.env.AI_GATEWAY_API_KEY?.trim();
  const gatewayModel = process.env.AI_GATEWAY_MODEL?.trim() || 'openai/gpt-4o-mini';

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
  ].filter(Boolean) as string[];
  const openaiKeys = Array.from(new Set(rawOpenai));

  // 3. Direct Google Gemini candidates (primary, _1, _2)
  const rawGoogle = [
    process.env.GOOGLE_GENERATIVE_AI_API_KEY,
    process.env.GOOGLE_GENERATIVE_AI_API_KEY_1,
    process.env.GOOGLE_GENERATIVE_AI_API_KEY_2,
  ].filter(Boolean) as string[];
  const googleKeys = Array.from(new Set(rawGoogle));

  // Model selection
  const generalModel = process.env.AI_MODEL;
  const openaiModel =
    process.env.OPENAI_MODEL ||
    (generalModel && generalModel.includes('gpt') ? generalModel : 'gpt-4o-mini');
  const googleModel =
    process.env.GOOGLE_MODEL ||
    (generalModel && generalModel.includes('gemini') ? generalModel : 'gemini-3.1-flash-lite');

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

  const preferredProvider = (process.env.AI_PROVIDER || '').trim().toLowerCase();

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
 * Creates the appropriate AI SDK v4 LanguageModel instance for a provider candidate.
 * Guarantees that VERCEL_AI_GATEWAY_BASE_URL is passed only to Vercel AI Gateway instances
 * and does not mutate or leak to direct OpenAI or Google Gemini instances.
 */
export async function createModelInstance(
  candidate: ProviderCandidate,
  options?: { customFetch?: typeof globalThis.fetch }
): Promise<LanguageModel> {
  const fetchImpl = options?.customFetch || boundedAIProviderFetch;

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
      baseURL: candidate.baseURL || VERCEL_AI_GATEWAY_BASE_URL,
      fetch: fetchImpl,
    });
    return gateway(candidate.model);
  }

  // Direct OpenAI: clean baseURL, never mutated by gateway configuration
  const { createOpenAI } = await import('@ai-sdk/openai');
  const openai = createOpenAI({
    apiKey: candidate.apiKey,
    baseURL: process.env.OPENAI_BASE_URL || undefined,
    fetch: fetchImpl,
  });
  return openai(candidate.model);
}
