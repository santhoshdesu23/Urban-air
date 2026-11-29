import 'server-only';
import net from 'node:net';
import crypto from 'node:crypto';
import { ipAddress } from '@vercel/functions';
import { NextRequest } from 'next/server';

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
 */
export function getClientIp(request: Request | NextRequest): string | null {
  let ip: string | undefined = ipAddress(request);
  ip ??= request.headers.get('x-real-ip') ?? undefined;

  if (isDeployedEnvironment()) {
    if (!ip || net.isIP(ip.trim()) === 0) {
      return null;
    }
    return ip.trim();
  }

  if (!ip) {
    const forwarded = request.headers.get('x-forwarded-for');
    if (forwarded) {
      const candidate = forwarded.split(',')[0]?.trim();
      if (candidate && net.isIP(candidate) !== 0) {
        ip = candidate;
      }
    }
  }

  if (!ip || net.isIP(ip.trim()) === 0) {
    return '127.0.0.1';
  }

  return ip.trim();
}

export function buildRateLimitHeaders(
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

export function makeRateLimitedResult(params: {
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
export function makeFailClosedResult(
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
