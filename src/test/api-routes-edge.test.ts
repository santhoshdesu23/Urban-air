import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import {
  GET as getAirQuality,
  OPTIONS as optionsAirQuality,
  POST as postAirQuality,
  PUT as putAirQuality,
  DELETE as deleteAirQuality,
} from '@/app/api/air-quality/route';
import {
  GET as searchLocations,
  OPTIONS as optionsLocations,
  POST as postLocations,
  PUT as putLocations,
  DELETE as deleteLocations,
} from '@/app/api/location/search/route';
import {
  POST as postRecommendations,
  OPTIONS as optionsRecommendations,
  GET as getRecommendations,
  PUT as putRecommendations,
  DELETE as deleteRecommendations,
} from '@/app/api/recommendations/route';
import {
  POST as postAssistant,
  OPTIONS as optionsAssistant,
  GET as getAssistant,
  PUT as putAssistant,
  DELETE as deleteAssistant,
} from '@/app/api/assistant/route';
import { airQualityService } from '@/lib/air-quality/service';
import { setRateLimitEnforcerOverride } from '@/lib/security/distributed-rate-limit';
import { withApiGuard } from '@/lib/security/api-guard';
import { apiErrorResponse } from '@/lib/validation/api-response';
import { createMockAirQualityData } from '@/test/fixtures/air-quality';

const MOCK_AQI_PAYLOAD = createMockAirQualityData({
  location: { name: 'BoundaryCity', latitude: 28.6, longitude: 77.2, country: 'India' },
  current: {
    ...createMockAirQualityData().current,
    aqi: 95,
    category: 'Satisfactory',
  },
});

const BASE_PROFILE = {
  lifestyle: 'working_professional',
  transport: 'public_transit',
  wakeUpTime: '06:30',
  workHoursStart: '09:00',
  workHoursEnd: '17:30',
  typicalCommuteMinutes: 40,
  exercisePreference: 'morning_outdoor',
  householdType: 'family',
  hasChildren: false,
  hasSeniors: false,
  hasSensitiveMembers: false,
  hasAirPurifier: false,
  hasKitchenExhaust: true,
  windowsFrequentlyOpened: true,
  cookingFuel: 'lpg_gas',
  homeSizeCategory: 'medium',
  budgetTier: 'low_cost',
};

const ALLOWED_ORIGIN = 'https://allowed.breathewise.test';
const DENIED_ORIGIN = 'https://evil.example.org';

function expectNonCacheable(res: Response): void {
  expect(res.headers.get('Cache-Control')).toBe('private, no-store');
}

function expectAllowedCors(res: Response, origin: string = ALLOWED_ORIGIN): void {
  expect(res.headers.get('Access-Control-Allow-Origin')).toBe(origin);
  expect(res.headers.get('Vary')).toBe('Origin');
}

function expectDeniedCors(res: Response): void {
  expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
  expect(res.headers.get('Vary')).toBe('Origin');
}

function expectMethodNotAllowed(res: Response): void {
  expect(res.status).toBe(405);
  expectNonCacheable(res);
}

describe('API Route Edge Cases & Contracts (T-4)', () => {
  beforeEach(() => {
    setRateLimitEnforcerOverride(() => ({
      errorResponse: null,
      result: {
        success: true,
        status: 200,
        limit: 60,
        remaining: 59,
        reset: Date.now() + 60_000,
        retryAfterSeconds: 0,
        headers: {
          'X-RateLimit-Limit': '60',
          'X-RateLimit-Remaining': '59',
          'X-RateLimit-Reset': String(Math.ceil((Date.now() + 60_000) / 1000)),
        },
        isDistributed: false,
      },
    }));
  });

  afterEach(() => {
    setRateLimitEnforcerOverride(null);
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  describe('/api/location/search', () => {
    it('returns 200 with search results and handles q length boundaries (2 and 100)', async () => {
      const spy = vi
        .spyOn(airQualityService, 'searchLocations')
        .mockResolvedValue([
          { id: 101, name: 'Delhi', latitude: 28.6139, longitude: 77.209, country: 'India' },
        ]);

      const res2 = await searchLocations(
        new NextRequest('http://localhost:3000/api/location/search?q=De')
      );
      expect(res2.status).toBe(200);
      expectNonCacheable(res2);
      const body2 = await res2.json();
      expect(body2.results).toHaveLength(1);
      expect(spy).toHaveBeenCalledWith('De');

      const q100 = 'a'.repeat(100);
      const res100 = await searchLocations(
        new NextRequest(`http://localhost:3000/api/location/search?q=${q100}`)
      );
      expect(res100.status).toBe(200);
    });

    it('returns 502 UPSTREAM_PROVIDER_ERROR when searchLocations rejects', async () => {
      vi.spyOn(airQualityService, 'searchLocations').mockRejectedValue(
        new Error('Upstream geocoding timeout')
      );

      const res = await searchLocations(
        new NextRequest('http://localhost:3000/api/location/search?q=Delhi')
      );
      expect(res.status).toBe(502);
      expect(res.headers.get('Cache-Control')).toBe('private, no-store');
      expect(res.headers.get('X-RateLimit-Limit')).toBe('60');
      const body = await res.json();
      expect(body.code).toBe('UPSTREAM_PROVIDER_ERROR');
    });

    it('enforces CORS preflight, rejected origin 403, allowed origin header, and 405 methods', async () => {
      vi.stubEnv('NODE_ENV', 'production');
      vi.stubEnv('ALLOWED_ORIGINS', 'https://allowed.breathewise.test');

      const optOk = optionsLocations(
        new NextRequest('https://api.breathewise.test/api/location/search', {
          method: 'OPTIONS',
          headers: { origin: 'https://allowed.breathewise.test' },
        })
      );
      expect(optOk.status).toBe(204);
      expect(optOk.headers.get('Access-Control-Allow-Origin')).toBe(
        'https://allowed.breathewise.test'
      );

      const optDenied = optionsLocations(
        new NextRequest('https://api.breathewise.test/api/location/search', {
          method: 'OPTIONS',
          headers: { origin: 'https://evil.example.org' },
        })
      );
      expect(optDenied.status).toBe(403);

      const getDenied = await searchLocations(
        new NextRequest('https://api.breathewise.test/api/location/search?q=Delhi', {
          headers: { origin: 'https://evil.example.org' },
        })
      );
      expect(getDenied.status).toBe(403);

      expectMethodNotAllowed(postLocations());
      expectMethodNotAllowed(putLocations());
      expectMethodNotAllowed(deleteLocations());
    });
  });

  describe('/api/recommendations', () => {
    it('enforces CORS, 413 payload limit, 405 methods, and commute boundaries (0 and 360)', async () => {
      vi.stubEnv('NODE_ENV', 'production');
      vi.stubEnv('ALLOWED_ORIGINS', 'https://allowed.breathewise.test');
      vi.spyOn(airQualityService, 'getAirQuality').mockResolvedValue(MOCK_AQI_PAYLOAD);

      const optOk = optionsRecommendations(
        new NextRequest('https://api.breathewise.test/api/recommendations', {
          method: 'OPTIONS',
          headers: { origin: 'https://allowed.breathewise.test' },
        })
      );
      expect(optOk.status).toBe(204);

      const rejected = await postRecommendations(
        new NextRequest('https://api.breathewise.test/api/recommendations', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            origin: 'https://evil.example.org',
          },
          body: JSON.stringify({ profile: BASE_PROFILE, lat: 28.6, lon: 77.2 }),
        })
      );
      expect(rejected.status).toBe(403);

      const oversized = await postRecommendations(
        new NextRequest('https://api.breathewise.test/api/recommendations', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            origin: 'https://allowed.breathewise.test',
          },
          body: JSON.stringify({
            profile: BASE_PROFILE,
            lat: 28.6,
            lon: 77.2,
            locationName: 'X'.repeat(70_000),
          }),
        })
      );
      expect(oversized.status).toBe(413);
      expectNonCacheable(oversized);
      expectAllowedCors(oversized);

      for (const commute of [0, 360]) {
        const res = await postRecommendations(
          new NextRequest('https://api.breathewise.test/api/recommendations', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              origin: 'https://allowed.breathewise.test',
            },
            body: JSON.stringify({
              profile: { ...BASE_PROFILE, typicalCommuteMinutes: commute },
              lat: 28.6,
              lon: 77.2,
            }),
          })
        );
        expect(res.status).toBe(200);
        expectNonCacheable(res);
        expectAllowedCors(res);
      }

      expectMethodNotAllowed(getRecommendations());
      expectMethodNotAllowed(putRecommendations());
      expectMethodNotAllowed(deleteRecommendations());
    });
  });

  describe('/api/assistant & /api/air-quality', () => {
    it('returns 405 with non-cacheable headers for unsupported HTTP methods on /api/assistant and /api/air-quality', () => {
      for (const res of [
        getAssistant(),
        putAssistant(),
        deleteAssistant(),
        postAirQuality(),
        putAirQuality(),
        deleteAirQuality(),
      ]) {
        expectMethodNotAllowed(res);
      }
    });

    it('accepts exact coordinate boundaries (+/-90, +/-180), defaults location name, and rejects invalid coordinates with CORS + no-store', async () => {
      vi.stubEnv('NODE_ENV', 'production');
      vi.stubEnv('ALLOWED_ORIGINS', ALLOWED_ORIGIN);
      const spy = vi.spyOn(airQualityService, 'getAirQuality').mockResolvedValue(MOCK_AQI_PAYLOAD);

      const minRes = await getAirQuality(
        new NextRequest('https://api.breathewise.test/api/air-quality?lat=-90&lon=-180', {
          headers: { origin: ALLOWED_ORIGIN },
        })
      );
      expect(minRes.status).toBe(200);
      expectNonCacheable(minRes);
      expectAllowedCors(minRes);
      expect(spy).toHaveBeenCalledWith(-90, -180, 'Selected Location', undefined);

      const maxRes = await getAirQuality(
        new NextRequest('http://localhost:3000/api/air-quality?lat=90&lon=180&name=Pole')
      );
      expect(maxRes.status).toBe(200);
      expectNonCacheable(maxRes);
      expect(spy).toHaveBeenCalledWith(90, 180, 'Pole', undefined);

      const badRes = await getAirQuality(
        new NextRequest('https://api.breathewise.test/api/air-quality?lat=999&lon=77', {
          headers: { origin: ALLOWED_ORIGIN },
        })
      );
      expect(badRes.status).toBe(400);
      expectNonCacheable(badRes);
      expectAllowedCors(badRes);
    });
  });

  describe('Shared API Guard & Cross-Route CORS / Cache-Control Contracts', () => {
    it.each([
      {
        name: '/api/air-quality',
        url: 'https://api.breathewise.test/api/air-quality?lat=28.6&lon=77.2',
        method: 'GET',
        allowedMethods: 'GET, OPTIONS',
        optionsHandler: optionsAirQuality,
        invoke: (req: NextRequest) => getAirQuality(req),
      },
      {
        name: '/api/location/search',
        url: 'https://api.breathewise.test/api/location/search?q=Delhi',
        method: 'GET',
        allowedMethods: 'GET, OPTIONS',
        optionsHandler: optionsLocations,
        invoke: (req: NextRequest) => searchLocations(req),
      },
      {
        name: '/api/recommendations',
        url: 'https://api.breathewise.test/api/recommendations',
        method: 'POST',
        allowedMethods: 'POST, OPTIONS',
        optionsHandler: optionsRecommendations,
        invoke: (req: NextRequest) => postRecommendations(req),
      },
      {
        name: '/api/assistant',
        url: 'https://api.breathewise.test/api/assistant',
        method: 'POST',
        allowedMethods: 'POST, OPTIONS',
        optionsHandler: optionsAssistant,
        invoke: (req: NextRequest) => postAssistant(req),
      },
    ])(
      'enforces OPTIONS preflight (204/403), denied origin 403, Vary, and Cache-Control on $name',
      async ({ url, method, allowedMethods, optionsHandler, invoke }) => {
        vi.stubEnv('NODE_ENV', 'production');
        vi.stubEnv('ALLOWED_ORIGINS', ALLOWED_ORIGIN);

        const preflightOk = optionsHandler(
          new NextRequest(url, { method: 'OPTIONS', headers: { origin: ALLOWED_ORIGIN } })
        );
        expect(preflightOk.status).toBe(204);
        expectNonCacheable(preflightOk);
        expectAllowedCors(preflightOk);
        expect(preflightOk.headers.get('Access-Control-Allow-Methods')).toBe(allowedMethods);
        expect(preflightOk.headers.get('Access-Control-Allow-Headers')).toBe('Content-Type');
        expect(preflightOk.headers.get('Access-Control-Max-Age')).toBe('86400');

        const preflightDenied = optionsHandler(
          new NextRequest(url, { method: 'OPTIONS', headers: { origin: DENIED_ORIGIN } })
        );
        expect(preflightDenied.status).toBe(403);
        expectNonCacheable(preflightDenied);
        expect(preflightDenied.headers.get('Access-Control-Allow-Origin')).toBeNull();

        const deniedReq = new NextRequest(url, {
          method,
          headers: {
            origin: DENIED_ORIGIN,
            ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
          },
          ...(method === 'POST' ? { body: JSON.stringify({ message: 'test' }) } : {}),
        });
        const deniedRes = await invoke(deniedReq);
        expect(deniedRes.status).toBe(403);
        expectNonCacheable(deniedRes);
        expectDeniedCors(deniedRes);
      }
    );

    it('withApiGuard attaches Cache-Control, CORS, and rate-limit headers across 200, 429, 500, and 502 responses', async () => {
      vi.stubEnv('NODE_ENV', 'production');
      vi.stubEnv('ALLOWED_ORIGINS', ALLOWED_ORIGIN);

      const okRes = await withApiGuard(
        new NextRequest('https://api.breathewise.test/api/air-quality', {
          headers: { origin: ALLOWED_ORIGIN },
        }),
        { endpoint: 'air-quality' },
        () => NextResponse.json({ ok: true })
      );
      expect(okRes.status).toBe(200);
      expectNonCacheable(okRes);
      expectAllowedCors(okRes);
      expect(okRes.headers.get('X-RateLimit-Limit')).toBe('60');

      const defaultErrRes = await withApiGuard(
        new NextRequest('https://api.breathewise.test/api/air-quality', {
          headers: { origin: ALLOWED_ORIGIN },
        }),
        { endpoint: 'air-quality' },
        () => {
          throw new Error('Unexpected failure');
        }
      );
      expect(defaultErrRes.status).toBe(500);
      expectNonCacheable(defaultErrRes);
      expectAllowedCors(defaultErrRes);
      expect(defaultErrRes.headers.get('X-RateLimit-Limit')).toBe('60');

      const customErrRes = await withApiGuard(
        new NextRequest('https://api.breathewise.test/api/air-quality', {
          headers: { origin: ALLOWED_ORIGIN },
        }),
        {
          endpoint: 'air-quality',
          onError: () => apiErrorResponse('Upstream failed', 'UPSTREAM_PROVIDER_ERROR', 502),
        },
        () => {
          throw new Error('Upstream down');
        }
      );
      expect(customErrRes.status).toBe(502);
      expectNonCacheable(customErrRes);
      expectAllowedCors(customErrRes);
      expect(customErrRes.headers.get('X-RateLimit-Limit')).toBe('60');

      setRateLimitEnforcerOverride(() => ({
        errorResponse: apiErrorResponse(
          'Too many requests',
          'RATE_LIMIT_EXCEEDED',
          429,
          undefined,
          {
            'Retry-After': '30',
          }
        ),
        result: {
          success: false,
          status: 429,
          errorCode: 'RATE_LIMIT_EXCEEDED',
          errorMessage: 'Too many requests',
          limit: 60,
          remaining: 0,
          reset: Date.now() + 30_000,
          retryAfterSeconds: 30,
          headers: {
            'X-RateLimit-Limit': '60',
            'X-RateLimit-Remaining': '0',
            'X-RateLimit-Reset': String(Math.ceil((Date.now() + 30_000) / 1000)),
            'Retry-After': '30',
          },
          isDistributed: false,
        },
      }));

      const throttledRes = await withApiGuard(
        new NextRequest('https://api.breathewise.test/api/air-quality', {
          headers: { origin: ALLOWED_ORIGIN },
        }),
        { endpoint: 'air-quality' },
        () => NextResponse.json({ ok: true })
      );
      expect(throttledRes.status).toBe(429);
      expectNonCacheable(throttledRes);
      expectAllowedCors(throttledRes);
      expect(throttledRes.headers.get('Retry-After')).toBe('30');
      expect(throttledRes.headers.get('X-RateLimit-Limit')).toBe('60');
    });

    it('preserves X-RateLimit-*, CORS, and Cache-Control headers on 400/413/415 body-parse errors across /api/assistant and /api/recommendations', async () => {
      vi.stubEnv('NODE_ENV', 'production');
      vi.stubEnv('ALLOWED_ORIGINS', ALLOWED_ORIGIN);

      const cases: Array<{
        name: string;
        invoke: (req: NextRequest) => Promise<Response>;
        url: string;
        headers: Record<string, string>;
        body: string;
        expectedStatus: number;
      }> = [
        {
          name: '/api/assistant 415 unsupported media type',
          invoke: postAssistant,
          url: 'https://api.breathewise.test/api/assistant',
          headers: { 'Content-Type': 'text/plain', origin: ALLOWED_ORIGIN },
          body: '{"message":"hello"}',
          expectedStatus: 415,
        },
        {
          name: '/api/assistant 400 invalid JSON',
          invoke: postAssistant,
          url: 'https://api.breathewise.test/api/assistant',
          headers: { 'Content-Type': 'application/json', origin: ALLOWED_ORIGIN },
          body: '{"message":',
          expectedStatus: 400,
        },
        {
          name: '/api/assistant 413 oversized payload',
          invoke: postAssistant,
          url: 'https://api.breathewise.test/api/assistant',
          headers: { 'Content-Type': 'application/json', origin: ALLOWED_ORIGIN },
          body: JSON.stringify({ message: 'x'.repeat(70_000) }),
          expectedStatus: 413,
        },
        {
          name: '/api/recommendations 415 unsupported media type',
          invoke: postRecommendations,
          url: 'https://api.breathewise.test/api/recommendations',
          headers: { 'Content-Type': 'text/plain', origin: ALLOWED_ORIGIN },
          body: '{}',
          expectedStatus: 415,
        },
        {
          name: '/api/recommendations 400 schema error',
          invoke: postRecommendations,
          url: 'https://api.breathewise.test/api/recommendations',
          headers: { 'Content-Type': 'application/json', origin: ALLOWED_ORIGIN },
          body: JSON.stringify({ lat: 999, lon: 77 }),
          expectedStatus: 400,
        },
        {
          name: '/api/recommendations 413 oversized payload',
          invoke: postRecommendations,
          url: 'https://api.breathewise.test/api/recommendations',
          headers: { 'Content-Type': 'application/json', origin: ALLOWED_ORIGIN },
          body: JSON.stringify({
            profile: BASE_PROFILE,
            lat: 28.6,
            lon: 77.2,
            locationName: 'Y'.repeat(70_000),
          }),
          expectedStatus: 413,
        },
      ];

      for (const tc of cases) {
        const res = await tc.invoke(
          new NextRequest(tc.url, { method: 'POST', headers: tc.headers, body: tc.body })
        );
        expect(res.status, tc.name).toBe(tc.expectedStatus);
        expectNonCacheable(res);
        expectAllowedCors(res);
        expect(res.headers.get('X-RateLimit-Limit')).toBe('60');
        expect(res.headers.get('X-RateLimit-Remaining')).toBe('59');
        expect(res.headers.get('X-RateLimit-Reset')).toBeTruthy();
      }
    });
  });
});
