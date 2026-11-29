import 'server-only';
import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';
import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/validation/api-response';
import {
  ENDPOINT_RATE_LIMITS,
  EndpointLimitConfig,
  ProtectedEndpoint,
  RateLimitCheckResult,
  buildRateLimitHeaders,
  derivePseudonymousIdentifier,
  getClientIp,
  getHashSecret,
  hasPartialUpstashConfig,
  hasUpstashRedisConfigured,
  isDeployedEnvironment,
  makeFailClosedResult,
  makeRateLimitedResult,
} from './rate-limit-config';
import {
  MAX_LOCAL_MEMORY_STORE_ENTRIES,
  checkLocalMemoryRateLimit,
  getLocalMemoryStoreSize,
  resetLocalMemoryRateLimit,
} from './local-memory-rate-limit';

export {
  ENDPOINT_RATE_LIMITS,
  MAX_LOCAL_MEMORY_STORE_ENTRIES,
  derivePseudonymousIdentifier,
  getClientIp,
  getHashSecret,
  getLocalMemoryStoreSize,
  hasPartialUpstashConfig,
  hasUpstashRedisConfigured,
  isDeployedEnvironment,
};
export type { EndpointLimitConfig, ProtectedEndpoint, RateLimitCheckResult };

export type RateLimiterLike = Pick<Ratelimit, 'limit'>;

let sharedRedisClient: Redis | null = null;
const upstashLimiters = new Map<ProtectedEndpoint, RateLimiterLike>();
const ephemeralCaches = new Map<ProtectedEndpoint, Map<string, number>>();

/**
 * Test-specific adapter to inject or override rate limiting decisions during unit testing
 * of non-rate-limit application logic (e.g., assistant reasoning, route schemas, etc.).
 */
export type RateLimitEnforcerOverride =
  | ((
      request: Request | NextRequest,
      endpoint: ProtectedEndpoint
    ) =>
      | Promise<{ errorResponse: NextResponse | null; result: RateLimitCheckResult } | null>
      | { errorResponse: NextResponse | null; result: RateLimitCheckResult }
      | null)
  | null;

let customEnforcerOverride: RateLimitEnforcerOverride = null;

export function setRateLimitEnforcerOverride(override: RateLimitEnforcerOverride): void {
  customEnforcerOverride = override;
}

/**
 * Allows injecting or replacing the shared Redis client (e.g. for testing cross-instance behavior).
 */
export function setSharedRedisClient(client: Redis | null): void {
  sharedRedisClient = client;
  upstashLimiters.clear();
}

/**
 * Allows injecting or replacing a limiter instance for a specific endpoint (for test verification).
 */
export function setMockLimiter(
  endpoint: ProtectedEndpoint,
  mockLimiter: RateLimiterLike | null
): void {
  if (mockLimiter) {
    upstashLimiters.set(endpoint, mockLimiter);
  } else {
    upstashLimiters.delete(endpoint);
  }
}

function getSharedRedisClient(): Redis | null {
  if (sharedRedisClient) {
    return sharedRedisClient;
  }
  if (!hasUpstashRedisConfigured()) {
    return null;
  }
  sharedRedisClient = Redis.fromEnv();
  return sharedRedisClient;
}

/**
 * Retrieves or lazily creates a shared Ratelimit instance for a given endpoint.
 */
export function getUpstashLimiter(endpoint: ProtectedEndpoint): RateLimiterLike | null {
  const redis = getSharedRedisClient();
  if (!redis) {
    return null;
  }

  let limiter = upstashLimiters.get(endpoint);
  if (!limiter) {
    const config = ENDPOINT_RATE_LIMITS[endpoint];
    const ephemeralCache = new Map<string, number>();
    ephemeralCaches.set(endpoint, ephemeralCache);

    limiter = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(config.limit, config.window),
      prefix: config.prefix,
      analytics: false,
      timeout: 3000,
      ephemeralCache,
    });
    upstashLimiters.set(endpoint, limiter);
  }

  return limiter;
}

async function queryUpstashLimiter(
  endpoint: ProtectedEndpoint,
  config: EndpointLimitConfig,
  pseudonymousId: string,
  isDeployed: boolean
): Promise<RateLimitCheckResult> {
  const limiter = getUpstashLimiter(endpoint);
  if (!limiter) {
    return makeFailClosedResult(config, 'limiter_init_failure', isDeployed);
  }

  try {
    const response = await limiter.limit(pseudonymousId);

    if (response.reason === 'timeout') {
      return makeFailClosedResult(config, 'upstash_timeout', true);
    }

    const retryAfterSeconds = Math.max(1, Math.ceil((response.reset - Date.now()) / 1000));

    if (!response.success) {
      return makeRateLimitedResult({
        config,
        limit: response.limit,
        resetMs: response.reset,
        retryAfterSeconds,
        isDistributed: true,
        reason: response.reason ?? 'rate_limited',
      });
    }

    return {
      success: true,
      status: 200,
      limit: response.limit,
      remaining: response.remaining,
      reset: response.reset,
      retryAfterSeconds: 0,
      headers: buildRateLimitHeaders(response.limit, response.remaining, response.reset),
      isDistributed: true,
    };
  } catch (err: unknown) {
    return makeFailClosedResult(config, err instanceof Error ? err.message : 'redis_error', true);
  }
}

/**
 * Checks rate limit for a request against a protected endpoint, failing closed on missing
 * deployed credentials, invalid client IP, or Redis unavailability.
 */
export async function checkRateLimit(
  request: Request | NextRequest,
  endpoint: ProtectedEndpoint
): Promise<RateLimitCheckResult> {
  const config = ENDPOINT_RATE_LIMITS[endpoint];
  const isDeployed = isDeployedEnvironment();

  const clientIp = getClientIp(request);
  if (!clientIp) {
    return makeFailClosedResult(config, 'missing_trusted_client_ip', isDeployed);
  }

  const hashSecret = getHashSecret();
  if (!hashSecret) {
    return makeFailClosedResult(config, 'missing_hash_secret', isDeployed);
  }

  const pseudonymousId = derivePseudonymousIdentifier(clientIp, hashSecret);

  if (hasPartialUpstashConfig()) {
    return makeFailClosedResult(config, 'partial_upstash_configuration', isDeployed);
  }

  const isUpstashConfigured = hasUpstashRedisConfigured() || Boolean(sharedRedisClient);
  if (isDeployed && !isUpstashConfigured) {
    return makeFailClosedResult(config, 'missing_deployed_credentials', true);
  }

  if (isUpstashConfigured) {
    return queryUpstashLimiter(endpoint, config, pseudonymousId, isDeployed);
  }

  return checkLocalMemoryRateLimit(endpoint, pseudonymousId);
}

/**
 * Enforces rate limiting on a NextRequest. Returns an HTTP error response (429 or 503)
 * if rate limit is exceeded or unverifiable, or null if the request may proceed.
 */
export async function enforceRateLimit(
  request: Request | NextRequest,
  endpoint: ProtectedEndpoint
): Promise<{ errorResponse: NextResponse | null; result: RateLimitCheckResult }> {
  if (customEnforcerOverride) {
    const overridden = await customEnforcerOverride(request, endpoint);
    if (overridden) {
      return overridden;
    }
  }

  const result = await checkRateLimit(request, endpoint);

  if (!result.success) {
    const status = result.status;
    const code =
      result.errorCode ?? (status === 503 ? 'RATE_LIMIT_UNAVAILABLE' : 'RATE_LIMIT_EXCEEDED');
    const message =
      status === 503
        ? 'Rate limiting is temporarily unavailable'
        : (result.errorMessage ?? 'Rate limit exceeded');

    const response = apiErrorResponse(message, code, status, undefined, result.headers);
    return { errorResponse: response, result };
  }

  return { errorResponse: null, result };
}

/**
 * Resets the rate limiting state for testing purposes.
 */
export function resetRateLimiter(endpoint?: ProtectedEndpoint): void {
  resetLocalMemoryRateLimit(endpoint);
  if (endpoint) {
    ephemeralCaches.get(endpoint)?.clear();
    upstashLimiters.delete(endpoint);
  } else {
    for (const cache of ephemeralCaches.values()) {
      cache.clear();
    }
    upstashLimiters.clear();
    customEnforcerOverride = null;
  }
}
