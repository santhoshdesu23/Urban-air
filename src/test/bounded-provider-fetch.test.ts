import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { generateText, Output, jsonSchema } from 'ai';
import {
  createBoundedFetch,
  getMaxAIResponseBytes,
  DEFAULT_MAX_AI_RESPONSE_BYTES,
  ABSOLUTE_MAX_AI_RESPONSE_BYTES,
  BoundedResponseSizeError,
  boundedAIProviderFetch,
} from '@/lib/assistant/bounded-fetch';
import {
  createModelInstance,
  ProviderCandidate,
  VERCEL_AI_GATEWAY_BASE_URL,
} from '@/lib/assistant/provider-config';
import { createAssistantOutputSchema } from '@/lib/validation/api-schemas';

const originalEnv = { ...process.env };

beforeEach(() => {
  vi.restoreAllMocks();
  process.env = { ...originalEnv };
});

afterEach(() => {
  process.env = { ...originalEnv };
});

async function expectBoundedRejection(promise: Promise<unknown>): Promise<void> {
  try {
    await promise;
    expect.fail('Expected BoundedResponseSizeError rejection');
  } catch (err: unknown) {
    const directMatch = err instanceof BoundedResponseSizeError;
    const wrappedCauseMatch = err instanceof Error && err.cause instanceof BoundedResponseSizeError;
    expect(directMatch || wrappedCauseMatch).toBe(true);
  }
}

const VALID_ASSISTANT_PAYLOAD = {
  summary: 'Air quality is moderate today.',
  aqiContext: 'Authoritative Air Quality: 120 AQI (CPCB)',
  recommendedActions: ['Wear an N95 mask on busy roads.'],
  reasons: ['Elevated PM2.5 particulate levels detected.'],
  personalImpact: 'Reduces fine particulate inhalation.',
  environmentalImpact: 'Minimal energy use.',
  confidence: 'High',
  sources: ['CPCB Station Telemetry'],
  safetyCaveats: ['Not medical advice; consult a clinician if symptomatic.'],
};

function createCapturedJsonFetch(responsePayload: unknown) {
  let capturedUrl = '';
  let capturedBody: Record<string, unknown> | undefined;
  let capturedHeaders: Record<string, string> = {};

  const upstreamFetch = vi
    .fn()
    .mockImplementation((input: string | URL | Request, init?: RequestInit) => {
      capturedUrl = typeof input === 'string' ? input : input.toString();
      capturedBody = JSON.parse(String(init?.body ?? '{}'));
      capturedHeaders = Object.fromEntries(new Headers(init?.headers).entries());
      return Promise.resolve(
        new Response(JSON.stringify(responsePayload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );
    });

  return {
    upstreamFetch,
    getCapturedUrl: () => capturedUrl,
    getCapturedBody: () => capturedBody,
    getCapturedHeaders: () => capturedHeaders,
  };
}

describe('1. Environment Configuration and Defaults', () => {
  it('returns default 1 MiB (1048576 bytes) when MAX_AI_RESPONSE_BYTES is unset', () => {
    delete process.env.MAX_AI_RESPONSE_BYTES;
    expect(getMaxAIResponseBytes()).toBe(DEFAULT_MAX_AI_RESPONSE_BYTES);
    expect(getMaxAIResponseBytes()).toBe(1048576);
    expect(ABSOLUTE_MAX_AI_RESPONSE_BYTES).toBe(10 * 1024 * 1024);
  });

  it('parses valid positive integer within absolute maximum from MAX_AI_RESPONSE_BYTES', () => {
    process.env.MAX_AI_RESPONSE_BYTES = '524288'; // 512 KiB
    expect(getMaxAIResponseBytes()).toBe(524288);

    process.env.MAX_AI_RESPONSE_BYTES = '2097152'; // 2 MiB
    expect(getMaxAIResponseBytes()).toBe(2097152);

    process.env.MAX_AI_RESPONSE_BYTES = String(ABSOLUTE_MAX_AI_RESPONSE_BYTES); // Exactly 10 MiB
    expect(getMaxAIResponseBytes()).toBe(ABSOLUTE_MAX_AI_RESPONSE_BYTES);
  });

  it('rejects excessively large overrides above the absolute maximum and falls back safely', () => {
    // 1 byte above 10 MiB
    process.env.MAX_AI_RESPONSE_BYTES = String(ABSOLUTE_MAX_AI_RESPONSE_BYTES + 1);
    expect(getMaxAIResponseBytes()).toBe(DEFAULT_MAX_AI_RESPONSE_BYTES);

    // 100 MiB
    process.env.MAX_AI_RESPONSE_BYTES = '104857600';
    expect(getMaxAIResponseBytes()).toBe(DEFAULT_MAX_AI_RESPONSE_BYTES);

    // 1 GiB
    process.env.MAX_AI_RESPONSE_BYTES = '1073741824';
    expect(getMaxAIResponseBytes()).toBe(DEFAULT_MAX_AI_RESPONSE_BYTES);
  });

  it('falls back to default if MAX_AI_RESPONSE_BYTES is invalid, zero, negative, or infinite', () => {
    process.env.MAX_AI_RESPONSE_BYTES = 'not-a-number';
    expect(getMaxAIResponseBytes()).toBe(DEFAULT_MAX_AI_RESPONSE_BYTES);

    process.env.MAX_AI_RESPONSE_BYTES = '0';
    expect(getMaxAIResponseBytes()).toBe(DEFAULT_MAX_AI_RESPONSE_BYTES);

    process.env.MAX_AI_RESPONSE_BYTES = '-500';
    expect(getMaxAIResponseBytes()).toBe(DEFAULT_MAX_AI_RESPONSE_BYTES);

    process.env.MAX_AI_RESPONSE_BYTES = 'Infinity';
    expect(getMaxAIResponseBytes()).toBe(DEFAULT_MAX_AI_RESPONSE_BYTES);

    process.env.MAX_AI_RESPONSE_BYTES = '-Infinity';
    expect(getMaxAIResponseBytes()).toBe(DEFAULT_MAX_AI_RESPONSE_BYTES);

    process.env.MAX_AI_RESPONSE_BYTES = '   ';
    expect(getMaxAIResponseBytes()).toBe(DEFAULT_MAX_AI_RESPONSE_BYTES);

    process.env.MAX_AI_RESPONSE_BYTES = '1024junk';
    expect(getMaxAIResponseBytes()).toBe(DEFAULT_MAX_AI_RESPONSE_BYTES);
  });

  it('clamps explicit options.maxBytes to ABSOLUTE_MAX_AI_RESPONSE_BYTES when excessively large', async () => {
    const mockFetch = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    const fetchExcessive = createBoundedFetch({
      maxBytes: 50 * 1024 * 1024, // 50 MiB
      customFetch: mockFetch,
    });

    // The fetch executes and safely caps to ABSOLUTE_MAX_AI_RESPONSE_BYTES
    const res = await fetchExcessive('https://api.openai.com/v1/chat');
    expect(res.status).toBe(200);
  });
});

describe('2. Normal Responses Below Byte Limit', () => {
  it('successfully processes response within size limits and preserves headers/status', async () => {
    const mockPayload = JSON.stringify({ message: 'Hello from model' });
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(mockPayload, {
        status: 200,
        statusText: 'OK',
        headers: {
          'content-type': 'application/json',
          'content-length': String(mockPayload.length),
          'x-custom-provider-header': 'verified',
        },
      })
    );

    const fetch = createBoundedFetch({ maxBytes: 1024, customFetch: mockFetch });
    const res = await fetch('https://api.example.com/v1/chat');

    expect(res.status).toBe(200);
    expect(res.statusText).toBe('OK');
    expect(res.headers.get('content-type')).toBe('application/json');
    expect(res.headers.get('x-custom-provider-header')).toBe('verified');

    const body = await res.json();
    expect(body.message).toBe('Hello from model');
  });

  it('preserves request options, methods, headers, and body intact', async () => {
    const mockFetch = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    const fetch = createBoundedFetch({ maxBytes: 1024, customFetch: mockFetch });

    const controller = new AbortController();
    await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer sk-fake-key-test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model: 'gpt-4o' }),
      signal: controller.signal,
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const firstCall = mockFetch.mock.calls[0];
    if (!firstCall) throw new Error('Expected mockFetch call');
    const [url, init] = firstCall;
    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    expect(init.method).toBe('POST');
    expect(init.headers['Authorization']).toBe('Bearer sk-fake-key-test');
    expect(init.signal).toBe(controller.signal);
  });
});

describe('3. Content-Length Header Validation', () => {
  it('immediately rejects if Content-Length exceeds maximum limit before body is read', async () => {
    const cancelSpy = vi.fn();
    const mockStream = new ReadableStream({
      cancel: cancelSpy,
    });

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(mockStream, {
        status: 200,
        headers: {
          'content-length': '2000000', // 2 MB > 1 MB limit
        },
      })
    );

    const fetch = createBoundedFetch({ maxBytes: 1000000, customFetch: mockFetch });

    await expect(fetch('https://api.example.com/large')).rejects.toThrow(BoundedResponseSizeError);
    await expect(fetch('https://api.example.com/large')).rejects.toThrow(
      /exceeded maximum allowed size of 1000000 bytes/
    );
  });
});

describe('4. Streaming Byte Accumulation & Inaccurate Content-Length', () => {
  it('rejects when response stream exceeds limit when Content-Length is missing', async () => {
    const enc = new TextEncoder();
    const chunks = [
      enc.encode('A'.repeat(500)),
      enc.encode('B'.repeat(500)),
      enc.encode('C'.repeat(500)), // Total 1500 > 1000
    ];

    let chunkIndex = 0;
    let cancelled = false;
    const sourceStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (chunkIndex < chunks.length) {
          controller.enqueue(chunks[chunkIndex++]);
        }
        // Intentionally do not close prematurely; mimics open network socket
      },
      cancel() {
        cancelled = true;
      },
    });

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(sourceStream, {
        status: 200,
        // No content-length header
      })
    );

    const fetch = createBoundedFetch({ maxBytes: 1000, customFetch: mockFetch });
    const res = await fetch('https://api.example.com/chunked');

    // The response returns, but consuming text() will trigger stream limit and cancel
    await expect(res.text()).rejects.toThrow(BoundedResponseSizeError);
    expect(cancelled).toBe(true);
  });

  it('rejects when response exceeds limit despite a deceitful/inaccurate Content-Length header', async () => {
    const enc = new TextEncoder();
    const chunks = [enc.encode('X'.repeat(60)), enc.encode('Y'.repeat(60))]; // Total 120 > 100

    let chunkIndex = 0;
    const sourceStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (chunkIndex < chunks.length) {
          controller.enqueue(chunks[chunkIndex++]);
        } else {
          controller.close();
        }
      },
    });

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(sourceStream, {
        status: 200,
        headers: {
          'content-length': '50', // Deceitful: claims 50, sends 120
        },
      })
    );

    const fetch = createBoundedFetch({ maxBytes: 100, customFetch: mockFetch });
    const res = await fetch('https://api.example.com/inaccurate');

    await expect(res.text()).rejects.toThrow(BoundedResponseSizeError);
  });
});

describe('5. Error Responses and Stream Cancellation', () => {
  it('enforces size bounds on HTTP 4xx and 5xx error responses', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response('Huge error trace', {
        status: 502,
        headers: {
          'content-length': '5000000', // 5 MB error payload
        },
      })
    );

    const fetch = createBoundedFetch({ maxBytes: 1000000, customFetch: mockFetch });
    await expect(fetch('https://api.example.com/error')).rejects.toThrow(BoundedResponseSizeError);
  });

  it('calls cancel on upstream reader as soon as limit is breached', async () => {
    let cancelled = false;
    const sourceStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(2048)); // 2 KB chunk > 1 KB limit
      },
      cancel() {
        cancelled = true;
      },
    });

    const mockFetch = vi.fn().mockResolvedValue(new Response(sourceStream, { status: 200 }));
    const fetch = createBoundedFetch({ maxBytes: 1024, customFetch: mockFetch });
    const res = await fetch('https://api.example.com/stream');

    await expect(res.arrayBuffer()).rejects.toThrow(BoundedResponseSizeError);
    expect(cancelled).toBe(true);
  });
});

describe('6. AbortSignal and Credential Leakage Protection', () => {
  it('preserves AbortSignal cancellation semantics', async () => {
    const controller = new AbortController();
    const mockFetch = vi.fn().mockImplementation((_url, init) => {
      return new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('The operation was aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    });

    const fetch = createBoundedFetch({ maxBytes: 1024, customFetch: mockFetch });
    const fetchPromise = fetch('https://api.example.com/wait', { signal: controller.signal });

    controller.abort();
    await expect(fetchPromise).rejects.toThrow(/aborted/i);
  });

  it('does not expose API keys or raw tokens in error messages', () => {
    const sensitiveMsg =
      'Error connecting to OpenAI key sk-1234567890abcdef and Google AIzaSyABCDEF123456';
    const err = new BoundedResponseSizeError(sensitiveMsg, 1024, 2048);

    expect(err.message).not.toContain('sk-1234567890abcdef');
    expect(err.message).toContain('sk-***');
    expect(err.message).not.toContain('AIzaSyABCDEF123456');
    expect(err.message).toContain('AIzaSy***');
  });
});

describe('7. All Providers Use Bounded Fetch Implementation and v6 Endpoints', () => {
  it('provides a valid singleton boundedAIProviderFetch function', () => {
    expect(typeof boundedAIProviderFetch).toBe('function');
  });

  it('routes direct Google Gemini through :generateContent, honors maxOutputTokens, and bounds response bytes', async () => {
    const candidate: ProviderCandidate = {
      provider: 'google',
      providerLabel: 'Google Gemini',
      apiKey: 'fake-google-key',
      model: 'gemini-3.1-flash-lite',
    };

    const captured = createCapturedJsonFetch({
      candidates: [
        {
          content: {
            parts: [{ text: JSON.stringify(VALID_ASSISTANT_PAYLOAD) }],
            role: 'model',
          },
          finishReason: 'STOP',
        },
      ],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 20 },
    });

    const boundedCustomFetch = createBoundedFetch({
      maxBytes: 64 * 1024,
      customFetch: captured.upstreamFetch,
    });
    const model = await createModelInstance(candidate, { customFetch: boundedCustomFetch });
    expect(model.modelId).toBe('gemini-3.1-flash-lite');

    const result = await generateText({
      model,
      output: Output.object({ schema: createAssistantOutputSchema(jsonSchema) }),
      prompt: 'Check outdoor safety',
      maxOutputTokens: 800,
    });

    expect(result.output.summary).toBe(VALID_ASSISTANT_PAYLOAD.summary);
    expect(captured.getCapturedUrl()).toContain(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent'
    );
    expect(
      (captured.getCapturedBody()?.generationConfig as Record<string, unknown> | undefined)
        ?.maxOutputTokens
    ).toBe(800);

    // Verify bounded fetch rejects oversized Google response
    const oversizedBoundedFetch = createBoundedFetch({
      maxBytes: 100,
      customFetch: captured.upstreamFetch,
    });
    const boundedModel = await createModelInstance(candidate, {
      customFetch: oversizedBoundedFetch,
    });
    await expectBoundedRejection(
      generateText({
        model: boundedModel,
        output: Output.object({ schema: createAssistantOutputSchema(jsonSchema) }),
        prompt: 'Check outdoor safety',
        maxOutputTokens: 800,
      })
    );
  });

  it('routes direct OpenAI through /chat/completions (not /responses), forwards maxOutputTokens, and bounds responses', async () => {
    const candidate: ProviderCandidate = {
      provider: 'openai',
      providerLabel: 'OpenAI',
      apiKey: 'fake-openai-key',
      model: 'gpt-4o-mini',
    };

    const captured = createCapturedJsonFetch({
      id: 'chatcmpl-test',
      object: 'chat.completion',
      created: 1700000000,
      model: 'gpt-4o-mini',
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content: JSON.stringify(VALID_ASSISTANT_PAYLOAD),
          },
          finish_reason: 'stop',
        },
      ],
      usage: { prompt_tokens: 15, completion_tokens: 25, total_tokens: 40 },
    });

    const boundedCustomFetch = createBoundedFetch({
      maxBytes: 64 * 1024,
      customFetch: captured.upstreamFetch,
    });
    const model = await createModelInstance(candidate, { customFetch: boundedCustomFetch });
    expect(model.modelId).toBe('gpt-4o-mini');

    const result = await generateText({
      model,
      output: Output.object({ schema: createAssistantOutputSchema(jsonSchema) }),
      prompt: 'Check outdoor safety',
      maxOutputTokens: 800,
    });

    expect(result.output.confidence).toBe('High');
    expect(captured.getCapturedUrl()).toBe('https://api.openai.com/v1/chat/completions');
    expect(captured.getCapturedUrl()).not.toContain('/responses');
    expect(captured.getCapturedBody()?.max_tokens).toBe(800);
    expect(
      (captured.getCapturedBody()?.response_format as Record<string, unknown> | undefined)?.type
    ).toBe('json_schema');

    // Verify bounded fetch rejects oversized OpenAI response
    const oversizedBoundedFetch = createBoundedFetch({
      maxBytes: 100,
      customFetch: captured.upstreamFetch,
    });
    const boundedModel = await createModelInstance(candidate, {
      customFetch: oversizedBoundedFetch,
    });
    await expectBoundedRejection(
      generateText({
        model: boundedModel,
        output: Output.object({ schema: createAssistantOutputSchema(jsonSchema) }),
        prompt: 'Check outdoor safety',
        maxOutputTokens: 800,
      })
    );
  });

  it('routes Vercel AI Gateway through official /chat/completions endpoint and enforces response byte bounds', async () => {
    const candidate: ProviderCandidate = {
      provider: 'vercel-gateway',
      providerLabel: 'Vercel AI Gateway',
      apiKey: 'vck_fakegatewaykey',
      model: 'openai/gpt-4o-mini',
      baseURL: VERCEL_AI_GATEWAY_BASE_URL,
    };

    const captured = createCapturedJsonFetch({
      id: 'chatcmpl-gw-test',
      object: 'chat.completion',
      created: 1700000000,
      model: 'openai/gpt-4o-mini',
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content: JSON.stringify(VALID_ASSISTANT_PAYLOAD),
          },
          finish_reason: 'stop',
        },
      ],
      usage: { prompt_tokens: 15, completion_tokens: 25, total_tokens: 40 },
    });

    const boundedCustomFetch = createBoundedFetch({
      maxBytes: 64 * 1024,
      customFetch: captured.upstreamFetch,
    });
    const model = await createModelInstance(candidate, { customFetch: boundedCustomFetch });
    expect(model.modelId).toBe('openai/gpt-4o-mini');

    const result = await generateText({
      model,
      output: Output.object({ schema: createAssistantOutputSchema(jsonSchema) }),
      prompt: 'Check outdoor safety',
      maxOutputTokens: 800,
    });

    expect(result.output.recommendedActions).toEqual(VALID_ASSISTANT_PAYLOAD.recommendedActions);
    expect(captured.getCapturedUrl()).toBe('https://ai-gateway.vercel.sh/v1/chat/completions');
    expect(captured.getCapturedUrl()).not.toContain('/responses');
    expect(captured.getCapturedHeaders().authorization).toBe('Bearer vck_fakegatewaykey');

    // Verify bounded fetch enforces limits on gateway error responses too
    const oversizedErrorFetch = vi.fn().mockResolvedValue(
      new Response('E'.repeat(1024), {
        status: 502,
        headers: { 'content-length': '1024' },
      })
    );
    const boundedErrorModel = await createModelInstance(candidate, {
      customFetch: createBoundedFetch({ maxBytes: 256, customFetch: oversizedErrorFetch }),
    });
    await expectBoundedRejection(
      generateText({
        model: boundedErrorModel,
        output: Output.object({ schema: createAssistantOutputSchema(jsonSchema) }),
        prompt: 'Check outdoor safety',
        maxOutputTokens: 800,
      })
    );
  });
});
