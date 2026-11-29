import 'server-only';
import net from 'node:net';
import crypto from 'node:crypto';
import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';
import { ipAddress } from '@vercel/functions';
import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/validation/api-response';

/**
 * BreatheWise Distributed Rate Limiting (Prompt 6.1 Hardened)
 *
 * Implements production-grade, distributed rate limiting using Upstash Redis
 * with sliding-window algorithm, fail-closed security posture, and HMAC-SHA256
 * pseudonymization for Vercel Serverless Functions.
 *
 * Security Architecture:
 * 1. Fail-Closed Posture:
 *    - In deployed environments (Vercel Production/Preview, NODE_ENV=production),
 *      any Redis timeout (`reason === "timeout"`), connection refusal, network error,
 *      authentication failure, or missing credential fails closed with HTTP 503
 *      `RATE_LIMIT_UNAVAILABLE`.
 *    - The protected route's expensive computations (AI SDK waterfalls, Open-Meteo
 *      upstream proxies) are NEVER executed when the rate-limit decision cannot be verified.
 * 2. Strict Deployed vs Local Dev Boundaries:
 *    - Local development without Vercel deployment may use an in-memory sliding-window fallback.
 *    - Deployed environments (Vercel Preview/Production or NODE_ENV=production) are strictly
 *      prohibited from using local memory fallbacks.
 * 3. Safe Client Identification & Anti-Spoofing:
 *    - Uses `@vercel/functions` `ipAddress(request)` which inspects the trusted `x-real-ip`
 *      header injected by Vercel Edge proxies.
 *    - Client-supplied arbitrary `X-Forwarded-For` values are never trusted in deployed environments.
 *    - Validates IPv4/IPv6 format strictly using Node's `net.isIP()`.
 *    - If trusted IP is missing or invalid in a deployed environment, fails closed with HTTP 503.
 *    - Never returns `127.0.0.1` or a shared placeholder as a production identity.
 * 4. HMAC-SHA256 Pseudonymization:
 *    - Before querying Redis, client IPs are pseudonymized using HMAC-SHA256 with
 *      a server-only secret (`RATE_LIMIT_HASH_SECRET`).
 *    - Raw IP addresses are NEVER stored in Redis keys, headers, or log messages.
 * 5. Ephemeral Cache Optimization:
 *    - `ephemeralCache: new Map<string, number>()` is used strictly as a short-circuit
 *      latency optimization to quickly reject previously blocked identifiers; it is
 *      NOT the authoritative store.
 */

export type ProtectedEndpoint = 'assistant' | 'air-quality' | 'location-search' | 'recommendations';

export interface EndpointLimitConfig {
  limit: number;
  window: `${number} ${'s' | 'm' | 'h' | 'd'}`;
  windowMs: number;
  prefix: string;
  errorMessage: string;
}

export const ENDPOINT_RATE_LIMITS: Record<ProtectedEndpoint, EndpointLimitConfig> = {
  assistant: {
    limit: 20,
    window: '60 s',
    windowMs: 60 * 1000,
    prefix: '@breathewise/rl:assistant',
    errorMessage:
      'Assistant query rate limit exceeded. Please wait a minute before asking another question.',
  },
  'air-quality': {
    limit: 60,
    window: '60 s',
    windowMs: 60 * 1000,
    prefix: '@breathewise/rl:air-quality',
    errorMessage: 'Air quality API rate limit exceeded. Please reduce request frequency.',
  },
  'location-search': {
    limit: 60,
    window: '60 s',
    windowMs: 60 * 1000,
    prefix: '@breathewise/rl:location',
    errorMessage:
      'Location search rate limit exceeded. Please wait a moment before searching again.',
  },
  recommendations: {
    limit: 30,
    window: '60 s',
    windowMs: 60 * 1000,
    prefix: '@breathewise/rl:recommendations',
    errorMessage:
      'Recommendation routine rate limit exceeded. Please wait a minute before requesting another plan.',
  },
};

export interface RateLimitCheckResult {
  success: boolean;
  status: 200 | 429 | 503;
  errorCode?: 'RATE_LIMIT_EXCEEDED' | 'RATE_LIMIT_UNAVAILABLE';
  errorMessage?: string;
  limit: number;
  remaining: number;
  reset: number; // Unix timestamp in ms
  retryAfterSeconds: number;
  headers: Record<string, string>;
  isDistributed: boolean;
  reason?: string;
}

/**
 * Maximum number of concurrent rate-limit identity buckets kept in the local
 * development / offline fallback store. Prevents unbounded memory growth without
 * evicting active identities or allowing identity-rotation limit resets.
 */
export const MAX_LOCAL_MEMORY_STORE_ENTRIES = 1000;
const LOCAL_MEMORY_CLEANUP_INTERVAL_OPS = 64;

// In-Memory sliding-window store strictly for offline local dev/testing when Upstash is unconfigured
interface MemoryWindowEntry {
  timestamps: number[];
  expiresAt: number;
}
const localMemoryStore = new Map<string, MemoryWindowEntry>();
let localMemoryOperationCount = 0;

/**
 * Returns the current number of entries held in the local fallback store.
 */
export function getLocalMemoryStoreSize(): number {
  return localMemoryStore.size;
}

/**
 * Determines whether the code is executing in a deployed environment (Vercel Preview/Production or NODE_ENV=production).
 */
export function isDeployedEnvironment(): boolean {
  if (process.env.VERCEL === '1' && process.env.VERCEL_ENV !== 'development') {
    return true;
  }
  if (process.env.NODE_ENV === 'production') {
    return true;
  }
  return false;
}

/**
 * Checks if Upstash Redis credentials are completely configured in the environment.
 */
export function hasUpstashRedisConfigured(): boolean {
  return Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
}

/**
 * Checks if Upstash Redis credentials are only partially configured (an invalid configuration).
 */
export function hasPartialUpstashConfig(): boolean {
  const hasUrl = Boolean(process.env.UPSTASH_REDIS_REST_URL);
  const hasToken = Boolean(process.env.UPSTASH_REDIS_REST_TOKEN);
  return (hasUrl && !hasToken) || (!hasUrl && hasToken);
}

/**
 * Retrieves the secret used for HMAC-SHA256 pseudonymization.
 * In deployed environments, requires a strong secret (>= 16 characters).
 */
export function getHashSecret(): string | null {
  const secret = process.env.RATE_LIMIT_HASH_SECRET;
  if (secret && secret.trim().length >= 16) {
    return secret.trim();
  }

  if (isDeployedEnvironment()) {
    // Missing or insufficient secret in deployed environment
    return null;
  }

  // Development/test fallback secret (strictly unshared and local-only)
  return 'dev-local-hmac-secret-breathewise-key-32ch';
}

/**
 * Computes a stable, pseudonymous HMAC-SHA256 identifier from a validated client IP.
 * Guarantees that raw IP addresses are never transmitted to or stored in Redis keys.
 */
export function derivePseudonymousIdentifier(clientIp: string, secret: string): string {
  const hmac = crypto.createHmac('sha256', secret).update(clientIp).digest('hex');
  return `id_${hmac}`;
}

/**
 * Safely extracts and validates the client IP address.
 *
 * Rules:
 * - Uses `@vercel/functions` ipAddress(request) (backed by Vercel edge x-real-ip).
 * - Validates IPv4/IPv6 strictly using `net.isIP()`.
 * - In deployed environments, arbitrary client-supplied X-Forwarded-For is untrusted and rejected.
 * - In deployed environments, returns `null` if trusted IP is missing or invalid.
 * - Localhost fallback (127.0.0.1) is restricted exclusively to local development or isolated test environments.
 */
export function getClientIp(request: Request | NextRequest): string | null {
  // 1. Primary: Use Vercel's official ipAddress helper (inspects x-real-ip injected by Vercel edge)
  // 2. Secondary check for x-real-ip header directly
  let ip: string | undefined = ipAddress(request);
  ip ??= request.headers.get('x-real-ip') ?? undefined;

  // 3. Deployed environment check: strict validation without untrusted fallbacks
  if (isDeployedEnvironment()) {
    if (!ip || net.isIP(ip.trim()) === 0) {
      return null;
    }
    return ip.trim();
  }

  // 4. Non-deployed environment fallback (local proxies, ngrok, dev servers)
  if (!ip) {
    const forwarded = request.headers.get('x-forwarded-for');
    if (forwarded) {
      const candidate = forwarded.split(',')[0].trim();
      if (net.isIP(candidate) !== 0) {
        ip = candidate;
      }
    }
  }

  // 5. Localhost fallback permitted strictly in local dev / tests
  if (!ip || net.isIP(ip.trim()) === 0) {
    return '127.0.0.1';
  }

  return ip.trim();
}

// Module-scope state for Upstash Redis clients and rate limiters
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

/**
 * Initializes or returns the shared module-level Upstash Redis client.
 */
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
    // Ephemeral cache: latency optimization for blocked identifiers, NOT authoritative
    const ephemeralCache = new Map<string, number>();
    ephemeralCaches.set(endpoint, ephemeralCache);

    limiter = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(config.limit, config.window),
      prefix: config.prefix,
      analytics: false, // Disabled to minimize background commands
      timeout: 3000, // 3-second bounded timeout
      ephemeralCache,
    });
    upstashLimiters.set(endpoint, limiter);
  }

  return limiter;
}

function buildRateLimitHeaders(
  limit: number,
  remaining: number,
  resetMs: number,
  retryAfterSeconds?: number
): Record<string, string> {
  const headers: Record<string, string> = {
    'X-RateLimit-Limit': String(limit),
    'X-RateLimit-Remaining': String(Math.max(0, remaining)),
    'X-RateLimit-Reset': String(Math.ceil(resetMs / 1000)),
  };
  if (retryAfterSeconds !== undefined) {
    headers['Retry-After'] = String(retryAfterSeconds);
  }
  return headers;
}

function makeRateLimitedResult(params: {
  config: EndpointLimitConfig;
  limit: number;
  resetMs: number;
  retryAfterSeconds: number;
  isDistributed: boolean;
  reason: string;
}): RateLimitCheckResult {
  return {
    success: false,
    status: 429,
    errorCode: 'RATE_LIMIT_EXCEEDED',
    errorMessage: params.config.errorMessage,
    limit: params.limit,
    remaining: 0,
    reset: params.resetMs,
    retryAfterSeconds: params.retryAfterSeconds,
    headers: buildRateLimitHeaders(params.limit, 0, params.resetMs, params.retryAfterSeconds),
    isDistributed: params.isDistributed,
    reason: params.reason,
  };
}

/**
 * Generates a fail-closed HTTP 503 RateLimitCheckResult.
 */
function makeFailClosedResult(
  config: EndpointLimitConfig,
  reason: string,
  isDistributed: boolean
): RateLimitCheckResult {
  return {
    success: false,
    status: 503,
    errorCode: 'RATE_LIMIT_UNAVAILABLE',
    errorMessage: 'Rate limiting is temporarily unavailable',
    limit: config.limit,
    remaining: 0,
    reset: Date.now() + config.windowMs,
    retryAfterSeconds: 0,
    headers: {},
    isDistributed,
    reason,
  };
}

/**
 * Removes all expired entries whose sliding window has completely elapsed.
 * Bounded O(N) sweep (N <= MAX_LOCAL_MEMORY_STORE_ENTRIES) without timers.
 */
function pruneExpiredLocalMemoryEntries(now: number): void {
  for (const [entryKey, entry] of localMemoryStore.entries()) {
    if (entry.expiresAt <= now || entry.timestamps.length === 0) {
      localMemoryStore.delete(entryKey);
    }
  }
}

/**
 * Fallback sliding-window implementation for local development and offline unit tests.
 */
function checkLocalMemoryRateLimit(
  endpoint: ProtectedEndpoint,
  pseudonymousId: string
): RateLimitCheckResult {
  const config = ENDPOINT_RATE_LIMITS[endpoint];
  const key = `${config.prefix}:${pseudonymousId}`;
  const now = Date.now();
  const windowStart = now - config.windowMs;

  localMemoryOperationCount += 1;
  if (localMemoryOperationCount >= LOCAL_MEMORY_CLEANUP_INTERVAL_OPS) {
    localMemoryOperationCount = 0;
    pruneExpiredLocalMemoryEntries(now);
  }

  let entry = localMemoryStore.get(key);
  if (!entry) {
    if (localMemoryStore.size >= MAX_LOCAL_MEMORY_STORE_ENTRIES) {
      pruneExpiredLocalMemoryEntries(now);
    }
    if (localMemoryStore.size >= MAX_LOCAL_MEMORY_STORE_ENTRIES) {
      // Never evict active identities; fail closed for new identities when full.
      return makeFailClosedResult(config, 'local_memory_capacity_exhausted', false);
    }
    entry = { timestamps: [], expiresAt: now + config.windowMs };
    localMemoryStore.set(key, entry);
  }

  // Filter timestamps within current sliding window
  entry.timestamps = entry.timestamps.filter((ts) => ts > windowStart);

  const isAllowed = entry.timestamps.length < config.limit;
  if (isAllowed) {
    entry.timestamps.push(now);
  }
  const latestTimestamp = entry.timestamps.at(-1) ?? now;
  entry.expiresAt = latestTimestamp + config.windowMs;

  const remaining = Math.max(0, config.limit - entry.timestamps.length);
  const oldestTimestamp = entry.timestamps[0] ?? now;
  const resetMs = oldestTimestamp + config.windowMs;
  const retryAfterSeconds = Math.max(1, Math.ceil((resetMs - now) / 1000));

  if (!isAllowed) {
    return makeRateLimitedResult({
      config,
      limit: config.limit,
      resetMs,
      retryAfterSeconds,
      isDistributed: false,
      reason: 'memory_rate_limited',
    });
  }

  return {
    success: true,
    status: 200,
    limit: config.limit,
    remaining,
    reset: resetMs,
    retryAfterSeconds: 0,
    headers: buildRateLimitHeaders(config.limit, remaining, resetMs),
    isDistributed: false,
  };
}

/**
 * Checks rate limit for a request against a protected endpoint.
 *
 * Enforces fail-closed behavior:
 * - Missing/invalid IP in deployed environment -> 503
 * - Missing/partial credentials in deployed environment -> 503
 * - Upstash timeout (reason === 'timeout') -> 503
 * - Redis network/auth/malformed response errors -> 503
 * - Exceeded rate limit -> 429
 * - Verified under-limit decision -> 200 (allowed)
 */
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

    // CRITICAL: Explicitly detect Upstash SDK timeout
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
    const status = result.status; // 429 or 503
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
  if (endpoint) {
    const config = ENDPOINT_RATE_LIMITS[endpoint];
    for (const key of localMemoryStore.keys()) {
      if (key.startsWith(config.prefix)) {
        localMemoryStore.delete(key);
      }
    }
    ephemeralCaches.get(endpoint)?.clear();
    upstashLimiters.delete(endpoint);
  } else {
    localMemoryStore.clear();
    localMemoryOperationCount = 0;
    for (const cache of ephemeralCaches.values()) {
      cache.clear();
    }
    upstashLimiters.clear();
    customEnforcerOverride = null;
  }
}
