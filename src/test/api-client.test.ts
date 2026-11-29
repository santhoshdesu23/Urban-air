import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiClientError,
  fetchAirQualityForLocation,
  fetchAssistantAdvice,
  fetchLocationSuggestions,
  isAbortError,
  requestValidatedJson,
} from '@/lib/api/client';
import { createMockAirQualityData } from '@/test/fixtures/air-quality';
import { z } from 'zod';

describe('Validated API Client (CQ-01)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('fetches and validates air quality payloads via fetchAirQualityForLocation', async () => {
    const validPayload = createMockAirQualityData();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(validPayload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const data = await fetchAirQualityForLocation({
      latitude: 28.6139,
      longitude: 77.209,
      name: 'New Delhi',
      country: 'India',
    });

    expect(data.location.name).toBe('New Delhi');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const requestUrl = String(fetchSpy.mock.calls[0]?.[0] ?? '');
    expect(requestUrl).toContain('/api/air-quality?lat=28.6139&lon=77.209');
    expect(requestUrl).toContain('name=New%20Delhi');
    expect(requestUrl).toContain('country=India');
  });

  it('fetches and validates location search suggestions via fetchLocationSuggestions', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          results: [
            {
              id: 101,
              name: 'Bengaluru',
              admin1: 'Karnataka',
              country: 'India',
              countryCode: 'IN',
              latitude: 12.9716,
              longitude: 77.5946,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const results = await fetchLocationSuggestions('  Bengaluru  ');
    expect(results).toHaveLength(1);
    expect(results[0]?.name).toBe('Bengaluru');
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain('q=%20%20Bengaluru%20%20');
  });

  it('posts validated assistant requests and parses structured responses via fetchAssistantAdvice', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          structuredResponse: {
            summary: 'Keep vigorous exercise indoors while AQI stays above 180.',
            aqiContext: 'AQI 185 (CPCB Moderate), dominant PM2.5.',
            recommendedActions: ['Use indoor workouts', 'Run HEPA air purifier'],
            reasons: ['Elevated PM2.5 irritates lower airways'],
            personalImpact: 'Reduces short-term PM2.5 inhalation during peak smog hours.',
            sources: ['CPCB NAQI Guidelines'],
            confidence: 'High',
            environmentalImpact: 'N/A',
            safetyCaveats: ['Not medical advice'],
          },
          isDeterministicFallback: false,
          provider: 'google',
          model: 'gemini-test',
          providerNotice: 'Generated live.',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const advice = await fetchAssistantAdvice({
      message: 'Is it safe to run outside?',
      locationName: 'New Delhi',
      lat: 28.6139,
      lon: 77.209,
      activeStandard: 'CPCB',
    });

    expect(advice.provider).toBe('google');
    expect(advice.structuredResponse.recommendedActions).toHaveLength(2);
    const callInit = fetchSpy.mock.calls[0]?.[1];
    expect(callInit?.method).toBe('POST');
    expect(callInit?.headers).toEqual({ 'Content-Type': 'application/json' });
  });

  it('rejects malformed response JSON and unexpected schema shapes cleanly', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('not-valid-json{{{', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    await expect(
      requestValidatedJson({
        url: '/api/air-quality',
        schema: z.object({ ok: z.boolean() }),
      })
    ).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 200,
      code: 'INVALID_JSON',
      isTimeout: false,
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: 'not-a-boolean' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    await expect(
      requestValidatedJson({
        url: '/api/air-quality',
        schema: z.object({ ok: z.boolean() }),
      })
    ).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 200,
      code: 'INVALID_RESPONSE_SHAPE',
    });
  });

  it('extracts safe server error messages while sanitizing stack traces and non-JSON HTTP errors', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({ error: 'Upstream unavailable right now.', code: 'BAD_GATEWAY' }),
        {
          status: 502,
        }
      )
    );

    await expect(
      requestValidatedJson({ url: '/api/test', schema: z.object({ ok: z.boolean() }) })
    ).rejects.toMatchObject({
      message: 'Upstream unavailable right now.',
      status: 502,
      code: 'BAD_GATEWAY',
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: 'TypeError: secret crash\n    at internalHandler (/app/route.ts:12:4)',
        }),
        { status: 500 }
      )
    );

    await expect(
      requestValidatedJson({ url: '/api/test', schema: z.object({ ok: z.boolean() }) })
    ).rejects.toMatchObject({
      message: 'Request failed (HTTP 500). Please try again.',
      status: 500,
      code: 'HTTP_ERROR',
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('<html>503 Service Unavailable</html>', { status: 503 })
    );

    await expect(
      requestValidatedJson({ url: '/api/test', schema: z.object({ ok: z.boolean() }) })
    ).rejects.toMatchObject({
      message: 'Request failed (HTTP 503). Please try again.',
      status: 503,
      code: 'HTTP_ERROR',
    });
  });

  it('maps network rejections to NETWORK_ERROR and timeouts (including slow body reads) to REQUEST_TIMEOUT', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await expect(
      requestValidatedJson({ url: '/api/test', schema: z.object({ ok: z.boolean() }) })
    ).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 0,
      code: 'NETWORK_ERROR',
      isTimeout: false,
    });

    vi.useFakeTimers();
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('The operation was aborted.', 'AbortError')),
            { once: true }
          );
        })
    );

    const slowFetchPromise = requestValidatedJson({
      url: '/api/slow',
      schema: z.object({ ok: z.boolean() }),
      timeoutMs: 50,
    });
    const slowAssertion = expect(slowFetchPromise).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 408,
      code: 'REQUEST_TIMEOUT',
      isTimeout: true,
    });
    await vi.advanceTimersByTimeAsync(60);
    await slowAssertion;

    vi.spyOn(globalThis, 'fetch').mockImplementationOnce((_input, init) =>
      Promise.resolve({
        ok: true,
        status: 200,
        text: () =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener(
              'abort',
              () => reject(new DOMException('The operation was aborted.', 'AbortError')),
              { once: true }
            );
          }),
      } as unknown as Response)
    );

    const slowBodyPromise = requestValidatedJson({
      url: '/api/slow-body',
      schema: z.object({ ok: z.boolean() }),
      timeoutMs: 40,
    });
    const slowBodyAssertion = expect(slowBodyPromise).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 408,
      code: 'REQUEST_TIMEOUT',
      isTimeout: true,
    });
    await vi.advanceTimersByTimeAsync(50);
    await slowBodyAssertion;
  });

  it('preserves caller AbortError both before dispatch and mid-request without treating it as timeout', async () => {
    const preAborted = new AbortController();
    preAborted.abort();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    let caughtPreAbort: unknown;
    try {
      await requestValidatedJson({
        url: '/api/test',
        schema: z.object({ ok: z.boolean() }),
        signal: preAborted.signal,
      });
    } catch (err) {
      caughtPreAbort = err;
    }
    expect(isAbortError(caughtPreAbort)).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();

    const inFlightController = new AbortController();
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true }
          );
        })
    );

    const inFlightPromise = requestValidatedJson({
      url: '/api/test',
      schema: z.object({ ok: z.boolean() }),
      signal: inFlightController.signal,
      timeoutMs: 5000,
    });
    inFlightController.abort();

    let caughtInFlight: unknown;
    try {
      await inFlightPromise;
    } catch (err) {
      caughtInFlight = err;
    }
    expect(isAbortError(caughtInFlight)).toBe(true);
    expect(caughtInFlight instanceof ApiClientError).toBe(false);
  });
});
