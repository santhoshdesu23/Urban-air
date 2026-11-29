import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import {
  getClientIp,
  checkRateLimit,
  enforceRateLimit,
  resetRateLimiter,
  hasUpstashRedisConfigured,
  hasPartialUpstashConfig,
  derivePseudonymousIdentifier,
  setSharedRedisClient,
  setMockLimiter,
  setRateLimitEnforcerOverride,
  getLocalMemoryStoreSize,
  MAX_LOCAL_MEMORY_STORE_ENTRIES,
  ENDPOINT_RATE_LIMITS,
  ProtectedEndpoint,
} from '@/lib/security/distributed-rate-limit';
import { airQualityService } from '@/lib/air-quality/service';
import { GET as airQualityRoute } from '@/app/api/air-quality/route';
import { GET as locationSearchRoute } from '@/app/api/location/search/route';
import { POST as recommendationsRoute } from '@/app/api/recommendations/route';
import { POST as assistantRoute } from '@/app/api/assistant/route';
import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';

const originalEnv = { ...process.env };

beforeEach(() => {
  vi.restoreAllMocks();
  process.env = { ...originalEnv };
  setSharedRedisClient(null);
  resetRateLimiter();
});

afterEach(() => {
  process.env = { ...originalEnv };
  setSharedRedisClient(null);
  resetRateLimiter();
});

// Helper to create a NextRequest with real IP
function createReq(url: string, ip: string, options: RequestInit = {}): NextRequest {
  const { signal, ...restOptions } = options;
  return new NextRequest(url, {
    ...restOptions,
    ...(signal ? { signal } : {}),
    headers: {
      ...(options.headers ?? {}),
      'x-real-ip': ip,
    },
  });
}

describe('1. Normal Successful Redis Check', () => {
  it('1. permits a request when Upstash Redis confirms decision under limit', async () => {
    // Mock Upstash Redis client
    const mockRedis = {
      eval: vi.fn().mockResolvedValue([19, 20]),
      evalsha: vi.fn().mockResolvedValue([19, 20]),
      mget: vi.fn().mockResolvedValue([]),
    } as unknown as Redis;

    setSharedRedisClient(mockRedis);
    process.env.UPSTASH_REDIS_REST_URL = 'https://fake.upstash.io';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'fake-token';
    process.env.RATE_LIMIT_HASH_SECRET = 'strong-secret-key-at-least-16-chars';

    const req = createReq('http://localhost:3000/api/assistant', '203.0.113.10');
    const { errorResponse, result } = await enforceRateLimit(req, 'assistant');

    expect(errorResponse).toBeNull();
    expect(result.success).toBe(true);
    expect(result.status).toBe(200);
    expect(result.limit).toBe(20);
    expect(result.remaining).toBe(19);
    expect(result.headers['X-RateLimit-Limit']).toBe('20');
    expect(result.headers['X-RateLimit-Remaining']).toBe('19');
  });
});

describe('2. Genuine Rate-Limit Violation', () => {
  it('2. returns HTTP 429 when genuine rate limit is exceeded', async () => {
    const mockRedis = {
      eval: vi.fn().mockResolvedValue([-1, 20]),
      evalsha: vi.fn().mockResolvedValue([-1, 20]),
      mget: vi.fn().mockResolvedValue([]),
    } as unknown as Redis;

    setSharedRedisClient(mockRedis);
    process.env.UPSTASH_REDIS_REST_URL = 'https://fake.upstash.io';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'fake-token';
    process.env.RATE_LIMIT_HASH_SECRET = 'strong-secret-key-at-least-16-chars';

    const req = createReq('http://localhost:3000/api/assistant', '203.0.113.11');
    const { errorResponse, result } = await enforceRateLimit(req, 'assistant');

    expect(errorResponse).not.toBeNull();
    expect(errorResponse?.status).toBe(429);
    const body = await errorResponse?.json();
    expect(body.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(body.error).toContain('rate limit exceeded');

    expect(result.success).toBe(false);
    expect(result.status).toBe(429);
    expect(result.remaining).toBe(0);
    expect(errorResponse?.headers.get('Retry-After')).toBeTruthy();
  });
});

describe('3. Fail-Closed on Upstash Timeout (reason === "timeout")', () => {
  it('3. returns HTTP 503 when Upstash returns reason: "timeout", even if success was reported true', async () => {
    // Simulate Upstash SDK timeout behavior: SDK returns reason: "timeout"
    // In @upstash/ratelimit, timeout fallback returns { success: true, reason: "timeout", ... }
    const mockLimiter = {
      limit: vi.fn().mockResolvedValue({
        success: true, // Upstash SDK returns success: true on timeout when fail-open timeout option is used
        reason: 'timeout',
        limit: 20,
        remaining: 10,
        reset: Date.now() + 60000,
      }),
    };

    setMockLimiter('assistant', mockLimiter);

    process.env.UPSTASH_REDIS_REST_URL = 'https://fake.upstash.io';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'fake-token';
    process.env.RATE_LIMIT_HASH_SECRET = 'strong-secret-key-at-least-16-chars';

    const req = createReq('http://localhost:3000/api/assistant', '203.0.113.12');
    const { errorResponse, result } = await enforceRateLimit(req, 'assistant');

    // CRITICAL SECURITY ASSERTION: Must fail closed (HTTP 503), NEVER treat as allowed!
    expect(errorResponse).not.toBeNull();
    expect(errorResponse?.status).toBe(503);
    const body = await errorResponse?.json();
    expect(body.code).toBe('RATE_LIMIT_UNAVAILABLE');
    expect(body.error).toBe('Rate limiting is temporarily unavailable');

    expect(result.success).toBe(false);
    expect(result.status).toBe(503);
    expect(result.reason).toBe('upstash_timeout');
  });
});

describe('4. Fail-Closed on Redis Network & Connection Errors', () => {
  it('4. returns HTTP 503 on Redis network error or socket timeout', async () => {
    const mockRedis = {
      eval: vi
        .fn()
        .mockRejectedValue(new Error('ETIMEDOUT: Connection refused to Upstash REST endpoint')),
      evalsha: vi
        .fn()
        .mockRejectedValue(new Error('ETIMEDOUT: Connection refused to Upstash REST endpoint')),
      mget: vi
        .fn()
        .mockRejectedValue(new Error('ETIMEDOUT: Connection refused to Upstash REST endpoint')),
    } as unknown as Redis;

    setSharedRedisClient(mockRedis);
    process.env.UPSTASH_REDIS_REST_URL = 'https://fake.upstash.io';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'fake-token';
    process.env.RATE_LIMIT_HASH_SECRET = 'strong-secret-key-at-least-16-chars';

    const req = createReq('http://localhost:3000/api/assistant', '203.0.113.13');
    const { errorResponse, result } = await enforceRateLimit(req, 'assistant');

    expect(errorResponse?.status).toBe(503);
    const body = await errorResponse?.json();
    expect(body.code).toBe('RATE_LIMIT_UNAVAILABLE');
    expect(result.status).toBe(503);
  });
});

describe('5. Fail-Closed on Redis Authentication Failure', () => {
  it('5. returns HTTP 503 on Redis authentication or invalid token error', async () => {
    const mockRedis = {
      eval: vi.fn().mockRejectedValue(new Error('Unauthorized: Invalid Upstash REST token')),
      evalsha: vi.fn().mockRejectedValue(new Error('Unauthorized: Invalid Upstash REST token')),
      mget: vi.fn().mockRejectedValue(new Error('Unauthorized: Invalid Upstash REST token')),
    } as unknown as Redis;

    setSharedRedisClient(mockRedis);
    process.env.UPSTASH_REDIS_REST_URL = 'https://fake.upstash.io';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'invalid-token';
    process.env.RATE_LIMIT_HASH_SECRET = 'strong-secret-key-at-least-16-chars';

    const req = createReq('http://localhost:3000/api/assistant', '203.0.113.14');
    const { errorResponse, result } = await enforceRateLimit(req, 'assistant');

    expect(errorResponse?.status).toBe(503);
    const body = await errorResponse?.json();
    expect(body.code).toBe('RATE_LIMIT_UNAVAILABLE');
    expect(result.status).toBe(503);
  });
});

describe('6. Missing Upstash Credentials in Production', () => {
  it('6. returns HTTP 503 in production when Upstash credentials are absent', async () => {
    const env = process.env as Record<string, string | undefined>;
    env.NODE_ENV = 'production';
    delete env.UPSTASH_REDIS_REST_URL;
    delete env.UPSTASH_REDIS_REST_TOKEN;
    env.RATE_LIMIT_HASH_SECRET = 'strong-secret-key-at-least-16-chars';

    const req = createReq('http://localhost:3000/api/assistant', '203.0.113.15');
    const { errorResponse, result } = await enforceRateLimit(req, 'assistant');

    expect(errorResponse?.status).toBe(503);
    const body = await errorResponse?.json();
    expect(body.code).toBe('RATE_LIMIT_UNAVAILABLE');
    expect(result.reason).toBe('missing_deployed_credentials');
  });
});

describe('7. Partial Upstash Configuration', () => {
  it('7. returns HTTP 503 when only one Upstash variable is configured', async () => {
    process.env.UPSTASH_REDIS_REST_URL = 'https://fake.upstash.io';
    delete process.env.UPSTASH_REDIS_REST_TOKEN; // Missing token!
    process.env.RATE_LIMIT_HASH_SECRET = 'strong-secret-key-at-least-16-chars';

    expect(hasPartialUpstashConfig()).toBe(true);

    const req = createReq('http://localhost:3000/api/assistant', '203.0.113.16');
    const { errorResponse, result } = await enforceRateLimit(req, 'assistant');

    expect(errorResponse?.status).toBe(503);
    const body = await errorResponse?.json();
    expect(body.code).toBe('RATE_LIMIT_UNAVAILABLE');
    expect(result.reason).toBe('partial_upstash_configuration');
  });
});

describe('8. Missing Trusted Production IP', () => {
  it('8. returns HTTP 503 in production when trusted IP is missing from request', async () => {
    const env = process.env as Record<string, string | undefined>;
    env.NODE_ENV = 'production';
    env.UPSTASH_REDIS_REST_URL = 'https://fake.upstash.io';
    env.UPSTASH_REDIS_REST_TOKEN = 'fake-token';
    env.RATE_LIMIT_HASH_SECRET = 'strong-secret-key-at-least-16-chars';

    // Request without x-real-ip header
    const req = new NextRequest('http://localhost:3000/api/assistant');

    const { errorResponse, result } = await enforceRateLimit(req, 'assistant');
    expect(errorResponse?.status).toBe(503);
    const body = await errorResponse?.json();
    expect(body.code).toBe('RATE_LIMIT_UNAVAILABLE');
    expect(result.reason).toBe('missing_trusted_client_ip');
  });
});

describe('9. Production Never Falls Back to 127.0.0.1 or Shared Placeholders', () => {
  it('9. returns null for IP and fails closed in production instead of returning 127.0.0.1', () => {
    const env = process.env as Record<string, string | undefined>;
    env.NODE_ENV = 'production';

    // Client sending spoofed X-Forwarded-For but lacking Vercel x-real-ip
    const req = new NextRequest('http://localhost:3000/api/assistant', {
      headers: {
        'x-forwarded-for': '198.51.100.99, 10.0.0.1',
      },
    });

    const ip = getClientIp(req);
    expect(ip).toBeNull(); // Must NOT be 127.0.0.1, unknown, or spoofed header!
  });
});

describe('10. Local Development In-Memory Fallback', () => {
  it('10. allows local development without Vercel deployment to use local fallback', async () => {
    const env = process.env as Record<string, string | undefined>;
    env.NODE_ENV = 'test';
    delete env.VERCEL;
    delete env.VERCEL_ENV;
    delete env.UPSTASH_REDIS_REST_URL;
    delete env.UPSTASH_REDIS_REST_TOKEN;

    const clientIp = '127.0.0.1';
    const req = createReq('http://localhost:3000/api/assistant', clientIp);

    // In local dev without credentials, local sliding window operates
    const res1 = await checkRateLimit(req, 'assistant');
    expect(res1.success).toBe(true);
    expect(res1.status).toBe(200);
    expect(res1.isDistributed).toBe(false);
    expect(res1.remaining).toBe(19);
  });
});

describe('11 & 12. HMAC-SHA256 Pseudonymization', () => {
  it('11. identical IP and secret produce identical identifiers', () => {
    const ip = '203.0.113.45';
    const secret = 'my-super-secret-key-123456';

    const id1 = derivePseudonymousIdentifier(ip, secret);
    const id2 = derivePseudonymousIdentifier(ip, secret);

    expect(id1).toBe(id2);
    expect(id1).toMatch(/^id_[0-9a-f]{64}$/);
  });

  it('12. different IPs produce different identifiers', () => {
    const secret = 'my-super-secret-key-123456';
    const id1 = derivePseudonymousIdentifier('203.0.113.45', secret);
    const id2 = derivePseudonymousIdentifier('203.0.113.46', secret);

    expect(id1).not.toBe(id2);
  });

  it('13. raw IP values never appear in Redis identifiers or loggable values', () => {
    const secret = 'my-super-secret-key-123456';
    const ip = '198.51.100.77';
    const identifier = derivePseudonymousIdentifier(ip, secret);

    // Verify raw IP or any subnet fragments are not contained
    expect(identifier).not.toContain(ip);
    expect(identifier).not.toContain('198.51.100');
    expect(identifier).not.toContain('77');
    expect(identifier.startsWith('id_')).toBe(true);
    expect(identifier).toHaveLength(67); // 'id_' (3) + 64 hex chars
  });
});

describe('14. Cross-Instance State Sharing via Shared Backend', () => {
  it('14. two independently constructed limiter instances share rate-limit state through the same mock backend', async () => {
    // Shared Redis storage simulating independent serverless container instances A and B
    const sharedStore = new Map<string, number>();

    const createMockRedis = () =>
      ({
        eval: vi
          .fn()
          .mockImplementation((_script: string, keys: string[], args: (string | number)[]) => {
            const key = keys[0] ?? '';
            const limit = Number(args[0]);
            const current = sharedStore.get(key) ?? 0;
            if (current >= limit) {
              return [-1, limit]; // Limit exceeded
            }
            const updated = current + 1;
            sharedStore.set(key, updated);
            return [limit - updated, limit]; // Remaining tokens
          }),
        evalsha: vi.fn().mockRejectedValue(new Error('NOSCRIPT')), // Triggers eval fallback
        mget: vi.fn().mockResolvedValue([]),
      }) as unknown as Redis;

    // Create Instance A
    const redisInstanceA = createMockRedis();
    const limiterA = new Ratelimit({
      redis: redisInstanceA,
      limiter: Ratelimit.slidingWindow(20, '60 s'),
      prefix: '@breathewise/rl:assistant',
      analytics: false,
      ephemeralCache: false, // Ensure purely distributed evaluation
    });

    // Create Instance B (independent instance on different serverless container)
    const redisInstanceB = createMockRedis();
    const limiterB = new Ratelimit({
      redis: redisInstanceB,
      limiter: Ratelimit.slidingWindow(20, '60 s'),
      prefix: '@breathewise/rl:assistant',
      analytics: false,
      ephemeralCache: false,
    });

    const pseudonym = 'id_test_shared_client_abc123';

    // Request 1 on Container A
    const resA1 = await limiterA.limit(pseudonym);
    expect(resA1.success).toBe(true);
    expect(resA1.remaining).toBe(19);

    // Request 2 on Container B (must see remaining = 18 due to shared state)
    const resB1 = await limiterB.limit(pseudonym);
    expect(resB1.success).toBe(true);
    expect(resB1.remaining).toBe(18);

    // Request 3 on Container A again
    const resA2 = await limiterA.limit(pseudonym);
    expect(resA2.success).toBe(true);
    expect(resA2.remaining).toBe(17);
  });
});

describe('15. Namespace Isolation', () => {
  it('15. different endpoint namespaces maintain separate counters', () => {
    const endpoints: ProtectedEndpoint[] = [
      'assistant',
      'air-quality',
      'location-search',
      'recommendations',
    ];

    const prefixes = endpoints.map((ep) => ENDPOINT_RATE_LIMITS[ep].prefix);
    const uniquePrefixes = new Set(prefixes);

    expect(uniquePrefixes.size).toBe(endpoints.length);
    expect(ENDPOINT_RATE_LIMITS.assistant.prefix).toBe('@breathewise/rl:assistant');
    expect(ENDPOINT_RATE_LIMITS['air-quality'].prefix).toBe('@breathewise/rl:air-quality');
    expect(ENDPOINT_RATE_LIMITS['location-search'].prefix).toBe('@breathewise/rl:location');
    expect(ENDPOINT_RATE_LIMITS.recommendations.prefix).toBe('@breathewise/rl:recommendations');
  });
});

describe('16. All Four Protected Routes Prevent Expensive Work on 503', () => {
  beforeEach(() => {
    // Configure an Upstash failure condition that forces 503
    const mockFailingRedis = {
      eval: vi.fn().mockRejectedValue(new Error('Connection timed out')),
      evalsha: vi.fn().mockRejectedValue(new Error('Connection timed out')),
      mget: vi.fn().mockRejectedValue(new Error('Connection timed out')),
    } as unknown as Redis;

    setSharedRedisClient(mockFailingRedis);
    process.env.UPSTASH_REDIS_REST_URL = 'https://fake.upstash.io';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'fake-token';
    process.env.RATE_LIMIT_HASH_SECRET = 'strong-secret-key-at-least-16-chars';
  });

  it('16a. GET /api/air-quality returns 503 and aborts without calling upstream service', async () => {
    const getAirQualitySpy = vi.spyOn(airQualityService, 'getAirQuality');

    const req = createReq(
      'http://localhost:3000/api/air-quality?lat=28.6139&lon=77.2090&name=Delhi',
      '203.0.113.20'
    );

    const res = await airQualityRoute(req);
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.code).toBe('RATE_LIMIT_UNAVAILABLE');

    // CRITICAL: Expensive Open-Meteo call was NOT made
    expect(getAirQualitySpy).not.toHaveBeenCalled();
  });

  it('16b. GET /api/location/search returns 503 and aborts without calling geocoding service', async () => {
    const searchLocationsSpy = vi.spyOn(airQualityService, 'searchLocations');

    const req = createReq('http://localhost:3000/api/location/search?q=Delhi', '203.0.113.21');

    const res = await locationSearchRoute(req);
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.code).toBe('RATE_LIMIT_UNAVAILABLE');

    // CRITICAL: Upstream geocoding call was NOT made
    expect(searchLocationsSpy).not.toHaveBeenCalled();
  });

  it('16c. POST /api/recommendations returns 503 and aborts without generating plan', async () => {
    const getAirQualitySpy = vi.spyOn(airQualityService, 'getAirQuality');

    const req = createReq('http://localhost:3000/api/recommendations', '203.0.113.22', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lat: 28.6139,
        lon: 77.209,
        locationName: 'Delhi',
        profile: {
          activityPreferences: ['walking'],
          commuteMode: 'metro',
          respiratorySensitivity: 'none',
        },
      }),
    });

    const res = await recommendationsRoute(req);
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.code).toBe('RATE_LIMIT_UNAVAILABLE');

    expect(getAirQualitySpy).not.toHaveBeenCalled();
  });

  it('16d. POST /api/assistant returns 503 and aborts before AI generation or deterministic fallback', async () => {
    const req = createReq('http://localhost:3000/api/assistant', '203.0.113.23', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Can I exercise outdoors today?',
        locationName: 'Delhi',
      }),
    });

    const res = await assistantRoute(req);
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.code).toBe('RATE_LIMIT_UNAVAILABLE');
  });
});

describe('17. All Four Routes Preserve Existing HTTP 429 Behavior', () => {
  beforeEach(() => {
    // Configure an Upstash rate limit exhausted condition (HTTP 429)
    const mockExhaustedRedis = {
      eval: vi.fn().mockResolvedValue([-1, 60]),
      evalsha: vi.fn().mockResolvedValue([-1, 60]),
      mget: vi.fn().mockResolvedValue([]),
    } as unknown as Redis;

    setSharedRedisClient(mockExhaustedRedis);
    process.env.UPSTASH_REDIS_REST_URL = 'https://fake.upstash.io';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'fake-token';
    process.env.RATE_LIMIT_HASH_SECRET = 'strong-secret-key-at-least-16-chars';
  });

  it('17a. GET /api/air-quality returns 429 on exceeded rate limit', async () => {
    const req = createReq(
      'http://localhost:3000/api/air-quality?lat=28.6139&lon=77.2090&name=Delhi',
      '203.0.113.30'
    );
    const res = await airQualityRoute(req);
    expect(res.status).toBe(429);
    const body = await res.json();
    expect(body.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(res.headers.get('Retry-After')).toBeTruthy();
  });

  it('17b. GET /api/location/search returns 429 on exceeded rate limit', async () => {
    const req = createReq('http://localhost:3000/api/location/search?q=Delhi', '203.0.113.31');
    const res = await locationSearchRoute(req);
    expect(res.status).toBe(429);
    const body = await res.json();
    expect(body.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(res.headers.get('Retry-After')).toBeTruthy();
  });

  it('17c. POST /api/recommendations returns 429 on exceeded rate limit', async () => {
    const req = createReq('http://localhost:3000/api/recommendations', '203.0.113.32', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lat: 28.6139,
        lon: 77.209,
        locationName: 'Delhi',
        profile: {
          activityPreferences: ['walking'],
          commuteMode: 'metro',
          respiratorySensitivity: 'none',
        },
      }),
    });
    const res = await recommendationsRoute(req);
    expect(res.status).toBe(429);
    const body = await res.json();
    expect(body.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(res.headers.get('Retry-After')).toBeTruthy();
  });

  it('17d. POST /api/assistant returns 429 on exceeded rate limit', async () => {
    const req = createReq('http://localhost:3000/api/assistant', '203.0.113.33', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Can I exercise outdoors today?',
        locationName: 'Delhi',
      }),
    });
    const res = await assistantRoute(req);
    expect(res.status).toBe(429);
    const body = await res.json();
    expect(body.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(res.headers.get('Retry-After')).toBeTruthy();
  });
});

describe('7. Prompt 8.1 Test Isolation & Adapter Verification', () => {
  it('18. full suite runs without live Upstash credentials', () => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;

    expect(hasUpstashRedisConfigured()).toBe(false);
  });

  it('19. setRateLimitEnforcerOverride allows mocking route rate-limiting without calling Redis', async () => {
    setRateLimitEnforcerOverride(() => ({
      errorResponse: null,
      result: {
        success: true,
        status: 200,
        limit: 100,
        remaining: 99,
        reset: Date.now() + 60000,
        retryAfterSeconds: 0,
        headers: { 'X-RateLimit-Limit': '100' },
        isDistributed: false,
      },
    }));

    const req = createReq('http://localhost:3000/api/assistant', '192.0.2.1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Testing adapter isolation',
        locationName: 'Delhi',
      }),
    });

    const res = await assistantRoute(req);
    expect(res.status).toBe(200);
    expect(res.headers.get('X-RateLimit-Limit')).toBe('100');

    // Reset limiter clears the override
    resetRateLimiter();
  });

  it('20. rate-limit 429 behavior terminates route immediately via custom override', async () => {
    const { apiErrorResponse } = await import('@/lib/validation/api-response');
    setRateLimitEnforcerOverride(() => ({
      errorResponse: apiErrorResponse(
        'Simulated 429 rate limit exceeded',
        'RATE_LIMIT_EXCEEDED',
        429,
        undefined,
        { 'Retry-After': '45' }
      ),
      result: {
        success: false,
        status: 429,
        errorCode: 'RATE_LIMIT_EXCEEDED',
        errorMessage: 'Simulated 429 rate limit exceeded',
        limit: 20,
        remaining: 0,
        reset: Date.now() + 45000,
        retryAfterSeconds: 45,
        headers: { 'Retry-After': '45' },
        isDistributed: false,
      },
    }));

    const req = createReq('http://localhost:3000/api/assistant', '192.0.2.2', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Will be rate limited',
        locationName: 'Delhi',
      }),
    });

    const res = await assistantRoute(req);
    expect(res.status).toBe(429);
    const body = await res.json();
    expect(body.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(res.headers.get('Retry-After')).toBe('45');

    resetRateLimiter();
  });

  it('21. rate-limit 503 fail-closed behavior terminates route immediately via custom override', async () => {
    const { apiErrorResponse } = await import('@/lib/validation/api-response');
    setRateLimitEnforcerOverride(() => ({
      errorResponse: apiErrorResponse(
        'Rate limiting is temporarily unavailable',
        'RATE_LIMIT_UNAVAILABLE',
        503
      ),
      result: {
        success: false,
        status: 503,
        errorCode: 'RATE_LIMIT_UNAVAILABLE',
        errorMessage: 'Rate limiting is temporarily unavailable',
        limit: 20,
        remaining: 0,
        reset: Date.now() + 60000,
        retryAfterSeconds: 0,
        headers: {},
        isDistributed: true,
      },
    }));

    const req = createReq('http://localhost:3000/api/assistant', '192.0.2.3', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Will fail closed',
        locationName: 'Delhi',
      }),
    });

    const res = await assistantRoute(req);
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.code).toBe('RATE_LIMIT_UNAVAILABLE');

    resetRateLimiter();
  });

  it('22. resetRateLimiter() clears overrides, memory windows, and limiters so tests pass in any execution order', async () => {
    setRateLimitEnforcerOverride(() => ({
      errorResponse: null,
      result: {
        success: true,
        status: 200,
        limit: 10,
        remaining: 9,
        reset: Date.now() + 60000,
        retryAfterSeconds: 0,
        headers: {},
        isDistributed: false,
      },
    }));

    // Reset
    resetRateLimiter();

    // After reset, calling checkRateLimit uses standard local memory without override
    const req = createReq('http://localhost:3000/api/assistant', '192.0.2.4');
    const res = await checkRateLimit(req, 'assistant');
    expect(res.status).toBe(200);
    expect(res.isDistributed).toBe(false);
  });
});

describe('18. Bounded Local In-Memory Store Capacity & Expiration Policy (Prompt 8.18)', () => {
  it('23. enforces capacity boundary, preserves active identities, and fails closed for new identities when full', async () => {
    const env = process.env as Record<string, string | undefined>;
    env.NODE_ENV = 'test';
    delete env.VERCEL;
    delete env.VERCEL_ENV;
    delete env.UPSTASH_REDIS_REST_URL;
    delete env.UPSTASH_REDIS_REST_TOKEN;
    delete env.RATE_LIMIT_HASH_SECRET;

    resetRateLimiter();

    // Fill store to exact MAX_LOCAL_MEMORY_STORE_ENTRIES capacity with distinct IPs
    for (let i = 0; i < MAX_LOCAL_MEMORY_STORE_ENTRIES; i += 1) {
      const octet3 = Math.floor(i / 250);
      const octet4 = (i % 250) + 1;
      const ip = `10.1.${octet3}.${octet4}`;
      const res = await checkRateLimit(
        createReq('http://localhost:3000/api/assistant', ip),
        'assistant'
      );
      expect(res.status).toBe(200);
      expect(res.isDistributed).toBe(false);
    }

    expect(getLocalMemoryStoreSize()).toBe(MAX_LOCAL_MEMORY_STORE_ENTRIES);

    // A brand-new identity beyond capacity must fail closed (503) rather than evicting an active bucket
    const overflowRes = await checkRateLimit(
      createReq('http://localhost:3000/api/assistant', '10.99.99.99'),
      'assistant'
    );
    expect(overflowRes.success).toBe(false);
    expect(overflowRes.status).toBe(503);
    expect(overflowRes.errorCode).toBe('RATE_LIMIT_UNAVAILABLE');
    expect(overflowRes.reason).toBe('local_memory_capacity_exhausted');
    expect(getLocalMemoryStoreSize()).toBe(MAX_LOCAL_MEMORY_STORE_ENTRIES);

    // Active identity already in the store MUST still be tracked accurately and rate-limited at 20 requests
    const existingIp = '10.1.0.1';
    for (let reqNum = 2; reqNum <= ENDPOINT_RATE_LIMITS.assistant.limit; reqNum += 1) {
      const nextAllowed = await checkRateLimit(
        createReq('http://localhost:3000/api/assistant', existingIp),
        'assistant'
      );
      expect(nextAllowed.status).toBe(200);
      expect(nextAllowed.remaining).toBe(ENDPOINT_RATE_LIMITS.assistant.limit - reqNum);
    }

    const throttledExisting = await checkRateLimit(
      createReq('http://localhost:3000/api/assistant', existingIp),
      'assistant'
    );
    expect(throttledExisting.success).toBe(false);
    expect(throttledExisting.status).toBe(429);
    expect(throttledExisting.errorCode).toBe('RATE_LIMIT_EXCEEDED');
  });

  it('24. removes expired entries on capacity pressure and resets sliding-window allowances without timers', async () => {
    vi.useFakeTimers();
    try {
      const startTime = new Date('2026-01-01T00:00:00.000Z').getTime();
      vi.setSystemTime(startTime);

      const env = process.env as Record<string, string | undefined>;
      env.NODE_ENV = 'test';
      delete env.VERCEL;
      delete env.VERCEL_ENV;
      delete env.UPSTASH_REDIS_REST_URL;
      delete env.UPSTASH_REDIS_REST_TOKEN;
      delete env.RATE_LIMIT_HASH_SECRET;

      resetRateLimiter();

      // Populate store to maximum capacity at t = startTime
      for (let i = 0; i < MAX_LOCAL_MEMORY_STORE_ENTRIES; i += 1) {
        const octet3 = Math.floor(i / 250);
        const octet4 = (i % 250) + 1;
        await checkRateLimit(
          createReq('http://localhost:3000/api/assistant', `10.2.${octet3}.${octet4}`),
          'assistant'
        );
      }
      expect(getLocalMemoryStoreSize()).toBe(MAX_LOCAL_MEMORY_STORE_ENTRIES);

      // Advance time past the 60s sliding window so all earlier entries expire
      vi.setSystemTime(startTime + ENDPOINT_RATE_LIMITS.assistant.windowMs + 1000);

      // A new identity triggers expired-entry reclamation instead of rejecting at full capacity
      const freshRes = await checkRateLimit(
        createReq('http://localhost:3000/api/assistant', '10.88.88.88'),
        'assistant'
      );
      expect(freshRes.success).toBe(true);
      expect(freshRes.status).toBe(200);
      expect(freshRes.remaining).toBe(19);
      expect(getLocalMemoryStoreSize()).toBe(1);

      // Previously tracked identity resets cleanly after window expiration
      const resetRes = await checkRateLimit(
        createReq('http://localhost:3000/api/assistant', '10.2.0.1'),
        'assistant'
      );
      expect(resetRes.success).toBe(true);
      expect(resetRes.remaining).toBe(19);
    } finally {
      vi.useRealTimers();
    }
  });

  it('25. production never falls back to localMemoryStore when Upstash is missing or unavailable', async () => {
    const env = process.env as Record<string, string | undefined>;
    env.NODE_ENV = 'test';
    delete env.VERCEL;
    delete env.VERCEL_ENV;
    delete env.UPSTASH_REDIS_REST_URL;
    delete env.UPSTASH_REDIS_REST_TOKEN;
    delete env.RATE_LIMIT_HASH_SECRET;

    resetRateLimiter();

    // Seed one non-production local entry first
    await checkRateLimit(createReq('http://localhost:3000/api/assistant', '10.3.0.1'), 'assistant');
    expect(getLocalMemoryStoreSize()).toBe(1);

    // Switch to deployed production without Redis -> must fail closed 503 without touching localMemoryStore
    env.NODE_ENV = 'production';
    env.RATE_LIMIT_HASH_SECRET = 'prod-hash-secret-minimum-32-chars!!';
    const missingRes = await checkRateLimit(
      createReq('http://localhost:3000/api/assistant', '10.3.0.99'),
      'assistant'
    );
    expect(missingRes.success).toBe(false);
    expect(missingRes.status).toBe(503);
    expect(missingRes.errorCode).toBe('RATE_LIMIT_UNAVAILABLE');
    expect(missingRes.isDistributed).toBe(true);
    expect(missingRes.reason).toBe('missing_deployed_credentials');
    expect(getLocalMemoryStoreSize()).toBe(1);

    // Switch to deployed Vercel production with failing Redis -> still fails closed 503 without falling back to localMemoryStore
    env.UPSTASH_REDIS_REST_URL = 'https://fake.upstash.io';
    env.UPSTASH_REDIS_REST_TOKEN = 'fake-token';
    setMockLimiter('assistant', {
      limit: vi.fn().mockRejectedValue(new Error('Redis unreachable')),
    });

    const failedRes = await checkRateLimit(
      createReq('http://localhost:3000/api/assistant', '10.3.0.100'),
      'assistant'
    );
    expect(failedRes.success).toBe(false);
    expect(failedRes.status).toBe(503);
    expect(failedRes.errorCode).toBe('RATE_LIMIT_UNAVAILABLE');
    expect(failedRes.isDistributed).toBe(true);
    expect(getLocalMemoryStoreSize()).toBe(1);
  });
});
