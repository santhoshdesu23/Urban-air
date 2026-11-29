import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import {
  VERCEL_AI_GATEWAY_BASE_URL,
  getProviderCandidates,
  createModelInstance,
  sanitizeErrorMessage,
} from '@/lib/assistant/provider-config';

// Top-level mock for AI SDK v6 generateText while preserving real Output and jsonSchema
const mockGenerateText = vi.fn();
vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ai')>();
  return {
    ...actual,
    generateText: (...args: unknown[]) => mockGenerateText(...args),
  };
});

import { POST as assistantRoute } from '@/app/api/assistant/route';

describe('Vercel AI Gateway Integration & Provider Priority Audit (Prompt 7.1)', () => {
  const originalEnv = { ...process.env };

  function clearAllAiEnv() {
    delete process.env.AI_PROVIDER;
    delete process.env.AI_GATEWAY_API_KEY;
    delete process.env.AI_GATEWAY_MODEL;
    delete process.env.AI_MODEL;
    delete process.env.OPENAI_MODEL;
    delete process.env.GOOGLE_MODEL;
    delete process.env.OPENAI_BASE_URL;
    delete process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY_1;
    delete process.env.OPENAI_API_KEY_2;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY_1;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY_2;
  }

  beforeEach(() => {
    vi.restoreAllMocks();
    process.env = { ...originalEnv };
    clearAllAiEnv();
    mockGenerateText.mockReset();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    mockGenerateText.mockReset();
  });

  // -------------------------------------------------------------------------
  // Test 1: Base URL is the exact plain-text string
  // -------------------------------------------------------------------------
  it('1. verifies official Vercel AI Gateway base URL is the exact plain-text string https://ai-gateway.vercel.sh/v1', () => {
    expect(VERCEL_AI_GATEWAY_BASE_URL).toBe('https://ai-gateway.vercel.sh/v1');
    expect(VERCEL_AI_GATEWAY_BASE_URL).not.toContain('[');
    expect(VERCEL_AI_GATEWAY_BASE_URL).not.toContain(']');
    expect(VERCEL_AI_GATEWAY_BASE_URL).not.toContain('(');
    expect(VERCEL_AI_GATEWAY_BASE_URL).not.toContain(')');
    expect(VERCEL_AI_GATEWAY_BASE_URL).not.toContain('cloudflare');
    expect(VERCEL_AI_GATEWAY_BASE_URL.trim()).toBe(VERCEL_AI_GATEWAY_BASE_URL);
  });

  // -------------------------------------------------------------------------
  // Test 2: AI Gateway uses AI_GATEWAY_API_KEY
  // -------------------------------------------------------------------------
  it('2. verifies AI Gateway uses AI_GATEWAY_API_KEY (with vck_ prefix format)', () => {
    process.env.AI_GATEWAY_API_KEY = 'vck_live_test_gateway_key_99999999';
    delete process.env.OPENAI_API_KEY;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;

    const candidates = getProviderCandidates();
    const gatewayCandidate = candidates.find((c) => c.provider === 'vercel-gateway');

    expect(gatewayCandidate).toBeDefined();
    expect(gatewayCandidate?.apiKey).toBe('vck_live_test_gateway_key_99999999');
    expect(gatewayCandidate?.baseURL).toBe('https://ai-gateway.vercel.sh/v1');
  });

  // -------------------------------------------------------------------------
  // Test 3: AI Gateway does not reuse direct OPENAI_API_KEY
  // -------------------------------------------------------------------------
  it('3. verifies AI Gateway credentials are isolated and do not reuse direct OPENAI_API_KEY', () => {
    process.env.AI_GATEWAY_API_KEY = 'vck_gateway_exclusive_key_11111111';
    process.env.OPENAI_API_KEY = 'sk-direct_openai_exclusive_key_22222222';

    const candidates = getProviderCandidates();
    const gatewayCandidate = candidates.find((c) => c.provider === 'vercel-gateway');
    const openaiCandidate = candidates.find((c) => c.provider === 'openai');

    expect(gatewayCandidate).toBeDefined();
    expect(openaiCandidate).toBeDefined();
    expect(gatewayCandidate?.apiKey).not.toBe(openaiCandidate?.apiKey);
    expect(gatewayCandidate?.apiKey).toBe('vck_gateway_exclusive_key_11111111');
    expect(openaiCandidate?.apiKey).toBe('sk-direct_openai_exclusive_key_22222222');
  });

  // -------------------------------------------------------------------------
  // Test 4: Direct OpenAI preserves its own key and unmutated baseURL
  // -------------------------------------------------------------------------
  it('4. verifies direct OpenAI preserves its own key and unmutated baseURL', async () => {
    process.env.AI_GATEWAY_API_KEY = 'vck_gateway_token_12345678';
    process.env.OPENAI_API_KEY = 'sk-direct_openai_key_87654321';
    delete process.env.OPENAI_BASE_URL;

    const candidates = getProviderCandidates();
    const openaiCandidate = candidates.find((c) => c.provider === 'openai');

    expect(openaiCandidate).toBeDefined();
    expect(openaiCandidate?.baseURL).toBeUndefined();
    expect(openaiCandidate?.apiKey).toBe('sk-direct_openai_key_87654321');

    // Model instance verification
    const model = await createModelInstance(openaiCandidate!);
    expect(model).toBeDefined();
    expect(model.modelId).toBe('gpt-4o-mini');
  });

  // -------------------------------------------------------------------------
  // Test 5: Explicit AI_PROVIDER=gateway selects Gateway first
  // -------------------------------------------------------------------------
  it('5. verifies explicit AI_PROVIDER=gateway selects Gateway first', () => {
    process.env.AI_PROVIDER = 'gateway';
    process.env.AI_GATEWAY_API_KEY = 'vck_gateway_key';
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'AIzaSyGoogleKey';
    process.env.OPENAI_API_KEY = 'sk-OpenAIKey';

    const candidates = getProviderCandidates();
    expect(candidates.length).toBe(3);
    expect(candidates[0]?.provider).toBe('vercel-gateway');
    expect(candidates[1]?.provider).toBe('google');
    expect(candidates[2]?.provider).toBe('openai');
  });

  // -------------------------------------------------------------------------
  // Test 6: Explicit AI_PROVIDER=google selects Gemini first (even if gateway key present)
  // -------------------------------------------------------------------------
  it('6. verifies explicit AI_PROVIDER=google selects Gemini first even when AI_GATEWAY_API_KEY is configured', () => {
    process.env.AI_PROVIDER = 'google';
    process.env.AI_GATEWAY_API_KEY = 'vck_gateway_key';
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'AIzaSyGoogleKey';
    process.env.OPENAI_API_KEY = 'sk-OpenAIKey';

    const candidates = getProviderCandidates();
    expect(candidates.length).toBe(3);
    expect(candidates[0]?.provider).toBe('google');
    expect(candidates[1]?.provider).toBe('vercel-gateway');
    expect(candidates[2]?.provider).toBe('openai');
  });

  // -------------------------------------------------------------------------
  // Test 7: Explicit AI_PROVIDER=openai selects direct OpenAI first (even if gateway key present)
  // -------------------------------------------------------------------------
  it('7. verifies explicit AI_PROVIDER=openai selects direct OpenAI first even when AI_GATEWAY_API_KEY is configured', () => {
    process.env.AI_PROVIDER = 'openai';
    process.env.AI_GATEWAY_API_KEY = 'vck_gateway_key';
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'AIzaSyGoogleKey';
    process.env.OPENAI_API_KEY = 'sk-OpenAIKey';

    const candidates = getProviderCandidates();
    expect(candidates.length).toBe(3);
    expect(candidates[0]?.provider).toBe('openai');
    expect(candidates[1]?.provider).toBe('vercel-gateway');
    expect(candidates[2]?.provider).toBe('google');
  });

  // -------------------------------------------------------------------------
  // Test 8: Missing AI_PROVIDER selects Gateway first when key exists
  // -------------------------------------------------------------------------
  it('8. verifies missing AI_PROVIDER defaults to Gateway first when AI_GATEWAY_API_KEY exists', () => {
    delete process.env.AI_PROVIDER;
    process.env.AI_GATEWAY_API_KEY = 'vck_gateway_key';
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'AIzaSyGoogleKey';
    process.env.OPENAI_API_KEY = 'sk-OpenAIKey';

    const candidates = getProviderCandidates();
    expect(candidates.length).toBe(3);
    expect(candidates[0]?.provider).toBe('vercel-gateway');
    expect(candidates[1]?.provider).toBe('google');
    expect(candidates[2]?.provider).toBe('openai');
  });

  // -------------------------------------------------------------------------
  // Test 9: Missing gateway key preserves default order (Google -> OpenAI)
  // -------------------------------------------------------------------------
  it('9. verifies missing gateway key preserves default direct order (Google -> OpenAI)', () => {
    delete process.env.AI_PROVIDER;
    delete process.env.AI_GATEWAY_API_KEY;
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'AIzaSyGoogleKey';
    process.env.OPENAI_API_KEY = 'sk-OpenAIKey';

    const candidates = getProviderCandidates();
    expect(candidates.length).toBe(2);
    expect(candidates[0]?.provider).toBe('google');
    expect(candidates[1]?.provider).toBe('openai');
    expect(candidates.some((c) => c.provider === 'vercel-gateway')).toBe(false);
  });

  // -------------------------------------------------------------------------
  // Test 10: Failed primary provider cascades to correct remaining candidates
  // -------------------------------------------------------------------------
  it('10. verifies failed primary provider cascades to correct remaining candidates', async () => {
    process.env.AI_GATEWAY_API_KEY = 'vck_failing_key';
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'AIzaSyWorkingGoogleKey';
    delete process.env.OPENAI_API_KEY;

    let callCount = 0;
    mockGenerateText.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return Promise.reject(new Error('Vercel AI Gateway upstream provider 500'));
      }
      return Promise.resolve({
        output: {
          summary: 'Direct Gemini response after gateway cascade.',
          aqiContext: 'AQI 60',
          recommendedActions: ['Walk briskly.'],
          reasons: ['Air is acceptable.'],
          personalImpact: 'Good exposure profile.',
          environmentalImpact: 'None.',
          confidence: 'High' as const,
          sources: ['CPCB'],
          safetyCaveats: ['None.'],
        },
      });
    });

    const req = new NextRequest('http://localhost:3000/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Cascade test',
        locationName: 'Delhi',
      }),
    });

    const res = await assistantRoute(req);
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(callCount).toBe(2);
    expect(body.provider).toBe('google');
    expect(body.providerNotice).toContain('after automatic fallback');
  });

  // -------------------------------------------------------------------------
  // Test 11: Candidate deduplication avoids redundant attempts
  // -------------------------------------------------------------------------
  it('11. verifies candidate deduplication avoids redundant attempts for identical keys', () => {
    // Configure identical keys across primary and secondary variables
    process.env.OPENAI_API_KEY = 'sk-identical_key_12345678';
    process.env.OPENAI_API_KEY_1 = 'sk-identical_key_12345678';
    process.env.OPENAI_API_KEY_2 = 'sk-different_key_87654321';
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    delete process.env.AI_GATEWAY_API_KEY;

    const candidates = getProviderCandidates();
    const openaiCandidates = candidates.filter((c) => c.provider === 'openai');

    // Should have exactly 2 candidates, not 3
    expect(openaiCandidates.length).toBe(2);
    expect(openaiCandidates[0]?.apiKey).toBe('sk-identical_key_12345678');
    expect(openaiCandidates[1]?.apiKey).toBe('sk-different_key_87654321');
  });

  // -------------------------------------------------------------------------
  // Test 12: vck_ keys are redacted from standalone strings and Bearer values
  // -------------------------------------------------------------------------
  it('12. verifies vck_ keys are redacted from both standalone strings and Bearer values while preserving diagnostic text', () => {
    // Standalone vck_ key
    const standalone = sanitizeErrorMessage(
      'Error: upstream gateway key vck_live_998877665544 rejected by service'
    );
    expect(standalone).toBe('Error: upstream gateway key vck_*** rejected by service');
    expect(standalone).not.toContain('vck_live_998877665544');

    // Bearer token vck_ key
    const bearer = sanitizeErrorMessage(
      'HTTP 401 Authorization: Bearer vck_secret_token_123456789'
    );
    expect(bearer).toBe('HTTP 401 Authorization: Bearer ***');
    expect(bearer).not.toContain('vck_secret_token_123456789');

    // OpenAI and Google keys
    const multiSecret = sanitizeErrorMessage(
      'Failed sk-openaiSecretKey123 and AIzaSyGoogleSecretKey456'
    );
    expect(multiSecret).toBe('Failed sk-*** and AIzaSy***');

    // Preserves non-secret diagnostic text
    const diagnostic = sanitizeErrorMessage(
      'Gateway upstream 503 Service Unavailable: connection to 10.0.0.1:443 reset by peer'
    );
    expect(diagnostic).toBe(
      'Gateway upstream 503 Service Unavailable: connection to 10.0.0.1:443 reset by peer'
    );
  });

  // -------------------------------------------------------------------------
  // Test 13: No credentials leak in HTTP response bodies or error logs
  // -------------------------------------------------------------------------
  it('13. verifies no credentials leak in HTTP response bodies or error logs', async () => {
    const secretGatewayKey = 'vck_super_secret_gateway_key_999888777';
    process.env.AI_GATEWAY_API_KEY = secretGatewayKey;
    delete process.env.OPENAI_API_KEY;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;

    const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    mockGenerateText.mockRejectedValueOnce(
      new Error(`Failed to authenticate with token ${secretGatewayKey}`)
    );

    const req = new NextRequest('http://localhost:3000/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Security leak test',
        locationName: 'Delhi',
      }),
    });

    const res = await assistantRoute(req);
    const bodyText = await res.text();

    // 1. Response body must not contain the secret
    expect(bodyText).not.toContain(secretGatewayKey);

    // 2. Error logs must scrub the key pattern
    const loggedMessages = consoleWarnSpy.mock.calls.map((call) => call.join(' ')).join(' ');
    expect(loggedMessages).not.toContain(secretGatewayKey);
    expect(loggedMessages).toContain('vck_***');
  });

  // -------------------------------------------------------------------------
  // Test 14: Timeout abort and structured output validation remain intact
  // -------------------------------------------------------------------------
  it('14. verifies timeout abort and structured output validation remain intact', async () => {
    process.env.AI_GATEWAY_API_KEY = 'vck_test_gateway_key';
    process.env.AI_ATTEMPT_TIMEOUT_MS = '60';
    delete process.env.OPENAI_API_KEY;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;

    let abortSignaled = false;
    let capturedCallArgs: Record<string, unknown> | undefined;

    // Sub-case 1: Timeout triggers abort signal
    mockGenerateText.mockImplementation((options: { abortSignal?: AbortSignal }) => {
      options.abortSignal?.addEventListener('abort', () => {
        abortSignaled = true;
      });
      return new Promise((_, reject) => {
        options.abortSignal?.addEventListener('abort', () => {
          reject(new Error('Gateway call aborted by timeout'));
        });
      });
    });

    const reqTimeout = new NextRequest('http://localhost:3000/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Timeout test',
        locationName: 'Delhi',
      }),
    });

    const resTimeout = await assistantRoute(reqTimeout);
    expect(resTimeout.status).toBe(200);
    const bodyTimeout = await resTimeout.json();
    expect(bodyTimeout.isDeterministicFallback).toBe(true);
    expect(abortSignaled).toBe(true);

    // Sub-case 2: Invalid structured output schema rejection
    mockGenerateText.mockReset();
    mockGenerateText.mockResolvedValueOnce({
      output: {
        invalidField: 'Malformed response without required Zod schema fields',
      },
    });

    const reqInvalid = new NextRequest('http://localhost:3000/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Bad schema test',
        locationName: 'Delhi',
      }),
    });

    const resInvalid = await assistantRoute(reqInvalid);
    expect(resInvalid.status).toBe(200);
    const bodyInvalid = await resInvalid.json();
    expect(bodyInvalid.isDeterministicFallback).toBe(true);

    // Sub-case 3: Valid structured output acceptance and v6 parameter verification
    mockGenerateText.mockReset();
    const mockValidStructured = {
      summary: 'Verified structured output summary.',
      aqiContext: 'Air Quality: 45 AQI (CPCB)',
      recommendedActions: ['Wear light athletic wear.'],
      reasons: ['Air quality is in Satisfactory range.'],
      personalImpact: 'Low respiratory stress.',
      environmentalImpact: 'Zero additional emissions.',
      confidence: 'High' as const,
      sources: ['CPCB Guidelines'],
      safetyCaveats: ['Check midday heat.'],
    };
    mockGenerateText.mockImplementationOnce((options: Record<string, unknown>) => {
      capturedCallArgs = options;
      return Promise.resolve({ output: mockValidStructured });
    });

    const reqValid = new NextRequest('http://localhost:3000/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Valid schema test',
        locationName: 'Delhi',
      }),
    });

    const resValid = await assistantRoute(reqValid);
    expect(resValid.status).toBe(200);
    const bodyValid = await resValid.json();
    expect(bodyValid.isDeterministicFallback).toBe(false);
    expect(bodyValid.provider).toBe('vercel-gateway');
    expect(bodyValid.structuredResponse.summary).toBe('Verified structured output summary.');
    expect(capturedCallArgs?.maxOutputTokens).toBe(800);
    expect(capturedCallArgs).not.toHaveProperty('maxTokens');
    expect(capturedCallArgs?.output).toBeDefined();
  });
});
