import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as assistantRoute } from '@/app/api/assistant/route';
import { DEFAULT_PER_ATTEMPT_TIMEOUT_MS } from '@/lib/assistant/timeout-config';
import { airQualityService } from '@/lib/air-quality/service';
import { AirQualityData } from '@/types/air-quality';

interface MockGenerateTextOptions {
  abortSignal?: AbortSignal;
  maxOutputTokens?: number;
  system?: string;
}

function mockAiGenerateText(impl: (options: MockGenerateTextOptions) => unknown) {
  vi.doMock('ai', async (importOriginal) => {
    const actual = await importOriginal<typeof import('ai')>();
    return {
      ...actual,
      generateText: vi.fn().mockImplementation(impl),
    };
  });
}

const originalEnv = { ...process.env };

beforeEach(() => {
  vi.restoreAllMocks();
  process.env = { ...originalEnv };
});

afterEach(() => {
  vi.doUnmock('ai');
  process.env = { ...originalEnv };
});

describe('AI Provider Timeout & Fallback Handling (Prompt 5)', () => {
  it('1. Provider completes before timeout; timer is cleaned up and response returned', async () => {
    // Configure single provider candidate
    process.env.AI_PROVIDER = 'google';
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'AIzaSyTestKeyValid';
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY_1;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY_2;
    delete process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY_1;
    delete process.env.OPENAI_API_KEY_2;

    const mockStructuredData = {
      summary: 'Prompt outdoor running is acceptable in low AQI conditions.',
      aqiContext: 'Authoritative Air Quality: 45 AQI (CPCB standard), Dominant Pollutant: PM2.5',
      recommendedActions: ['Proceed with morning run in park.'],
      reasons: ['Air quality is in the Good category.'],
      personalImpact: 'Cardiovascular benefit with minimal exposure risk.',
      environmentalImpact: 'Zero ambient emissions.',
      confidence: 'High' as const,
      sources: ['CPCB Guidelines'],
      safetyCaveats: ['Monitor midday ozone if temperatures rise.'],
    };

    let passedAbortSignal: AbortSignal | undefined;
    let passedMaxOutputTokens: number | undefined;

    mockAiGenerateText(async (options: { abortSignal?: AbortSignal; maxOutputTokens?: number }) => {
      passedAbortSignal = options.abortSignal;
      passedMaxOutputTokens = options.maxOutputTokens;
      // Completes quickly within 50ms (well before 4500ms timeout)
      await new Promise((resolve) => setTimeout(resolve, 50));
      return { output: mockStructuredData };
    });

    const req = new NextRequest('http://localhost:3000/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Is it safe to run outside?',
        locationName: 'Delhi',
      }),
    });

    const res = await assistantRoute(req);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.isDeterministicFallback).toBe(false);
    expect(body.structuredResponse.summary).toContain('Prompt outdoor running');
    expect(passedAbortSignal).toBeDefined();
    expect(passedMaxOutputTokens).toBe(800);
    // Since it completed successfully, it should NOT have been aborted
    expect(passedAbortSignal?.aborted).toBe(false);
  });

  it('2. Provider times out; its abort signal is triggered', async () => {
    process.env.AI_PROVIDER = 'google';
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'AIzaSyTestKeyTimeout';
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY_1;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY_2;
    delete process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY_1;
    delete process.env.OPENAI_API_KEY_2;

    // Use a fast timeout for testing
    process.env.AI_ATTEMPT_TIMEOUT_MS = '100';

    let abortSignalObserved: AbortSignal | undefined;
    let abortEventFired = false;

    mockAiGenerateText((options: { abortSignal?: AbortSignal }) => {
      abortSignalObserved = options.abortSignal;
      if (options.abortSignal) {
        options.abortSignal.addEventListener('abort', () => {
          abortEventFired = true;
        });
      }
      // Hangs indefinitely until aborted
      return new Promise((_, reject) => {
        options.abortSignal?.addEventListener('abort', () => {
          reject(new Error('Operation aborted'));
        });
      });
    });

    const req = new NextRequest('http://localhost:3000/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Should I open windows?',
        locationName: 'Delhi',
      }),
    });

    const res = await assistantRoute(req);
    expect(res.status).toBe(200);

    const body = await res.json();
    // After timeout, cascades to deterministic fallback
    expect(body.isDeterministicFallback).toBe(true);
    expect(abortSignalObserved).toBeDefined();
    expect(abortSignalObserved?.aborted).toBe(true);
    expect(abortEventFired).toBe(true);
  });

  it('3. A timed-out attempt is aborted before the next fallback attempt begins', async () => {
    // Configure exactly two keys
    process.env.AI_PROVIDER = 'google';
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'Key1';
    process.env.GOOGLE_GENERATIVE_AI_API_KEY_1 = 'Key2';
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY_2;
    delete process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY_1;
    delete process.env.OPENAI_API_KEY_2;

    process.env.AI_ATTEMPT_TIMEOUT_MS = '100';

    const signals: AbortSignal[] = [];
    const executionOrder: string[] = [];

    mockAiGenerateText(async (options: { abortSignal?: AbortSignal }) => {
      if (options.abortSignal) {
        signals.push(options.abortSignal);
      }

      const attemptNum = signals.length;
      executionOrder.push(`start-${attemptNum}`);

      if (attemptNum === 1) {
        // Attempt 1 hangs until aborted
        return new Promise((_, reject) => {
          options.abortSignal?.addEventListener('abort', () => {
            executionOrder.push('aborted-1');
            reject(new Error('Attempt 1 aborted'));
          });
        });
      }

      // Attempt 2 succeeds
      executionOrder.push('finish-2');
      return {
        output: {
          summary: 'Fallback key succeeded after attempt 1 timeout.',
          aqiContext: 'AQI: 200',
          recommendedActions: ['Use indoor filtration.'],
          reasons: ['AQI elevated.'],
          personalImpact: 'Avoid fine particle inhalation.',
          environmentalImpact: 'Zero emissions.',
          confidence: 'Moderate' as const,
          sources: ['BreatheWise Standard'],
          safetyCaveats: ['Follow local advisories.'],
        },
      };
    });

    const req = new NextRequest('http://localhost:3000/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Advice for today?',
        locationName: 'Delhi',
      }),
    });

    const res = await assistantRoute(req);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.isDeterministicFallback).toBe(false);
    expect(body.structuredResponse.summary).toContain('Fallback key succeeded');

    // Verify ordering: Attempt 1 was aborted BEFORE Attempt 2 finished
    expect(signals.length).toBe(2);
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);

    expect(executionOrder).toEqual(['start-1', 'aborted-1', 'start-2', 'finish-2']);
  });

  it('4. A successful fallback provider returns the expected structured response', async () => {
    // Exactly 1 OpenAI key and 1 Google key
    process.env.AI_PROVIDER = 'openai';
    process.env.OPENAI_API_KEY = 'invalid-openai-key';
    delete process.env.OPENAI_API_KEY_1;
    delete process.env.OPENAI_API_KEY_2;
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'valid-google-key';
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY_1;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY_2;

    const fallbackResponse = {
      summary: 'Google Gemini fallback succeeded.',
      aqiContext: 'AQI: 120',
      recommendedActions: ['Keep windows ventilated in afternoon.'],
      reasons: ['Pollutant concentrations moderate.'],
      personalImpact: 'Healthy indoor air exchange.',
      environmentalImpact: 'Reduced fan energy.',
      confidence: 'High' as const,
      sources: ['WHO Guidelines'],
      safetyCaveats: ['Close windows if evening haze forms.'],
    };

    let callCount = 0;
    mockAiGenerateText(() => {
      callCount++;
      if (callCount === 1) {
        return Promise.reject(new Error('OpenAI authentication error 401'));
      }
      return Promise.resolve({ output: fallbackResponse });
    });

    const req = new NextRequest('http://localhost:3000/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Can I open windows?',
        locationName: 'Delhi',
      }),
    });

    const res = await assistantRoute(req);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.isDeterministicFallback).toBe(false);
    expect(body.structuredResponse.summary).toBe('Google Gemini fallback succeeded.');
    expect(body.provider).toBe('google');
    expect(body.providerNotice).toContain('automatic fallback');
  });

  it('5. All providers time out; deterministic fallback is returned', async () => {
    // Exactly 1 Google key and 1 OpenAI key
    process.env.AI_PROVIDER = 'google';
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'Key1';
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY_1;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY_2;
    process.env.OPENAI_API_KEY = 'Key2';
    delete process.env.OPENAI_API_KEY_1;
    delete process.env.OPENAI_API_KEY_2;

    process.env.AI_ATTEMPT_TIMEOUT_MS = '80';

    const abortedSignals: boolean[] = [];

    mockAiGenerateText((options: { abortSignal?: AbortSignal }) => {
      return new Promise((_, reject) => {
        options.abortSignal?.addEventListener('abort', () => {
          abortedSignals.push(true);
          reject(new Error('Timed out'));
        });
      });
    });

    vi.spyOn(airQualityService, 'getAirQuality').mockResolvedValue({
      location: {
        name: 'Delhi',
        country: 'India',
        latitude: 28.6139,
        longitude: 77.209,
        timezone: 'Asia/Kolkata',
      },
      timestamp: new Date().toISOString(),
      retrievedAt: new Date().toISOString(),
      isModelEstimate: false,
      provider: { name: 'CPCB', attribution: 'CPCB', modelInfo: '' },
      activeStandard: 'CPCB',
      current: {
        aqi: 350,
        category: 'Severe',
        colorHex: '#7e22ce',
        badgeVariant: 'severe',
        isSufficientData: true,
        dataStatus: 'available',
        dominantPollutant: 'PM2.5',
        healthImplication: 'Severe health impact.',
        cautiousAdvisory: 'Stay indoors.',
        pollutants: {} as AirQualityData['current']['pollutants'],
        standardBreakdown: {
          cpcb: { aqi: 350, category: 'Severe', isSufficientData: true },
          usEpa: { aqi: null, category: 'Unavailable', isAvailable: false },
          european: { aqi: null, category: 'Unavailable', isAvailable: false },
        },
      },
      forecast: {
        hourly: [],
        daily: [],
        bestOutdoorWindow: null,
        highestRiskPeriod: null,
      },
      summaryText: 'Air quality in Delhi is SEVERE (AQI 350).',
    });

    const req = new NextRequest('http://localhost:3000/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Is it safe to go running?',
        locationName: 'Delhi',
        lat: 28.6139,
        lon: 77.209,
      }),
    });

    const res = await assistantRoute(req);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.isDeterministicFallback).toBe(true);
    expect(body.providerNotice).toContain('deterministic environmental intelligence engine');
    expect(body.structuredResponse.summary.toLowerCase()).toContain('not recommended');
    expect(abortedSignals.length).toBe(2);
  });
});

describe('Client Cancellation, Route Budget & Redaction (Prompt 5)', () => {
  it('6. Client/request cancellation stops further attempts immediately (HTTP 499)', async () => {
    process.env.AI_PROVIDER = 'google';
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'Key1';
    process.env.GOOGLE_GENERATIVE_AI_API_KEY_1 = 'Key2';
    process.env.OPENAI_API_KEY = 'Key3';

    let callsMade = 0;
    const clientAbortController = new AbortController();

    mockAiGenerateText(async (options: { abortSignal?: AbortSignal }) => {
      callsMade++;
      return new Promise((_, reject) => {
        if (options.abortSignal?.aborted) {
          reject(new Error('Client aborted'));
          return;
        }
        options.abortSignal?.addEventListener('abort', () => {
          reject(new Error('Client aborted'));
        });
        // Asynchronously trigger client cancellation while attempt is in flight
        setTimeout(() => {
          clientAbortController.abort();
        }, 10);
      });
    });

    const req = new NextRequest('http://localhost:3000/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'What is the forecast?',
        locationName: 'Delhi',
      }),
    });
    Object.defineProperty(req, 'signal', {
      value: clientAbortController.signal,
      configurable: true,
    });

    const res = await assistantRoute(req);
    expect(res.status).toBe(499);

    const body = await res.json();
    expect(body.code).toBe('REQUEST_ABORTED');
    expect(body.error).toContain('cancelled by client');

    // Crucial check: Only 1 call was initiated; waterfall did NOT proceed to Key2 or Key3!
    expect(callsMade).toBe(1);
  });

  it('7. Client cancellation before processing begins returns 499 with 0 provider calls', async () => {
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'Key1';

    let callsMade = 0;
    mockAiGenerateText(() => {
      callsMade++;
      return Promise.resolve({ output: {} });
    });

    const clientAbortController = new AbortController();
    clientAbortController.abort(); // Pre-aborted

    const req = new NextRequest('http://localhost:3000/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Hello?',
        locationName: 'Delhi',
      }),
    });
    Object.defineProperty(req, 'signal', {
      value: clientAbortController.signal,
      configurable: true,
    });

    const res = await assistantRoute(req);
    expect(res.status).toBe(499);
    const body = await res.json();
    expect(body.code).toBe('REQUEST_ABORTED');
    expect(callsMade).toBe(0);
  });

  it('8. Overall route budget stops waterfall if cumulative time is exhausted', async () => {
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'Key1';
    process.env.GOOGLE_GENERATIVE_AI_API_KEY_1 = 'Key2';
    process.env.GOOGLE_GENERATIVE_AI_API_KEY_2 = 'Key3';
    process.env.OPENAI_API_KEY = 'Key4';

    // Set a very tight route budget of 150ms and attempt timeout of 100ms
    process.env.AI_ROUTE_TIMEOUT_MS = '150';
    process.env.AI_ATTEMPT_TIMEOUT_MS = '100';

    let attemptsStarted = 0;
    mockAiGenerateText((options: { abortSignal?: AbortSignal }) => {
      attemptsStarted++;
      return new Promise((_, reject) => {
        options.abortSignal?.addEventListener('abort', () => {
          reject(new Error('Timed out'));
        });
      });
    });

    const req = new NextRequest('http://localhost:3000/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Quick test',
        locationName: 'Delhi',
      }),
    });

    const res = await assistantRoute(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.isDeterministicFallback).toBe(true);

    // Because route budget is 150ms, after attempt 1 (100ms), attempt 2 gets at most 50ms, and route budget stops further attempts
    expect(attemptsStarted).toBeLessThanOrEqual(2);
  });

  it('9. Provider errors do not expose API keys or internal stack traces', async () => {
    process.env.OPENAI_API_KEY = 'sk-live-super-secret-key-abcdef123456';
    process.env.AI_PROVIDER = 'openai';
    delete process.env.OPENAI_API_KEY_1;
    delete process.env.OPENAI_API_KEY_2;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY_1;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY_2;

    mockAiGenerateText(() =>
      Promise.reject(
        new Error('Upstream failed with Authorization header sk-live-super-secret-key-abcdef123456')
      )
    );

    const req = new NextRequest('http://localhost:3000/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Will secret be leaked?',
        locationName: 'Delhi',
      }),
    });

    const res = await assistantRoute(req);
    expect(res.status).toBe(200);

    const bodyText = JSON.stringify(await res.json());
    expect(bodyText).not.toContain('sk-live-super-secret-key-abcdef123456');
    expect(bodyText).not.toContain('abcdef123456');
  });

  it('10. Confirms DEFAULT_PER_ATTEMPT_TIMEOUT_MS is 4500ms', () => {
    expect(DEFAULT_PER_ATTEMPT_TIMEOUT_MS).toBe(4500);
  });
});
