import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  readValidatedStorage,
  writeSafeStorage,
  storedLocationSchema,
  routineProgressSchema,
  impactLogEntrySchema,
} from '@/lib/storage/safe-storage';
import {
  getAllowedOrigins,
  isOriginAllowed,
  applyCorsHeaders,
  enforceCorsOrigin,
  handleCorsPreflight,
} from '@/lib/security/cors';
import { z } from 'zod';

describe('safe-storage.ts — Runtime-Validated Browser Storage (T-2)', () => {
  const testSchema = z.object({ count: z.number().int().min(0) });
  const fallback = { count: 42 };

  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('returns fallback on SSR when window is undefined', () => {
    vi.stubGlobal('window', undefined);
    expect(readValidatedStorage('bw_test_key', testSchema, fallback)).toEqual(fallback);
    expect(writeSafeStorage('bw_test_key', { count: 7 })).toBe(false);
  });

  it('returns fallback when key is missing and reads valid JSON when present', () => {
    expect(readValidatedStorage('missing_key', testSchema, fallback)).toEqual(fallback);
    expect(writeSafeStorage('valid_key', { count: 9 })).toBe(true);
    expect(readValidatedStorage('valid_key', testSchema, fallback)).toEqual({ count: 9 });
  });

  it('returns fallback on corrupt JSON or schema validation failure', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    localStorage.setItem('corrupt_json', '{bad-json');
    expect(readValidatedStorage('corrupt_json', testSchema, fallback)).toEqual(fallback);

    localStorage.setItem('wrong_schema', JSON.stringify({ count: -5 }));
    expect(readValidatedStorage('wrong_schema', testSchema, fallback)).toEqual(fallback);
    expect(warnSpy).toHaveBeenCalledTimes(2);
  });

  it('returns false when localStorage.setItem throws QuotaExceededError or generic error', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const quotaError = new DOMException('Quota exceeded', 'QuotaExceededError');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw quotaError;
    });
    expect(writeSafeStorage('quota_key', { count: 1 })).toBe(false);

    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new Error('SecurityError');
    });
    expect(writeSafeStorage('err_key', { count: 2 })).toBe(false);
    expect(warnSpy).toHaveBeenCalledTimes(2);
  });

  it('validates storedLocationSchema, routineProgressSchema, and impactLogEntrySchema', () => {
    const parsedLoc = storedLocationSchema.parse({
      name: 'Delhi',
      latitude: 28.6139,
      longitude: 77.209,
    });
    expect(parsedLoc.country).toBe('International');

    expect(
      routineProgressSchema.safeParse({
        date: '2026-11-29',
        completedIds: ['step-1'],
        skippedIds: [],
      }).success
    ).toBe(true);
    expect(
      routineProgressSchema.safeParse({
        date: '11/29/2026',
        completedIds: [],
        skippedIds: [],
      }).success
    ).toBe(false);

    expect(
      impactLogEntrySchema.safeParse({
        id: 'log-1',
        date: '2026-11-29',
        baselineMode: 'petrol_car',
        alternativeMode: 'metro',
        distanceKm: 12.5,
        tripsCount: 2,
        avoidedKgCO2e: 1.8,
        exposureHoursAvoided: 0.5,
        locationName: 'Delhi',
      }).success
    ).toBe(true);
    expect(
      impactLogEntrySchema.safeParse({
        id: 'log-2',
        date: '2026-11-29',
        baselineMode: 'petrol_car',
        alternativeMode: 'metro',
        distanceKm: 10,
        tripsCount: 1,
        avoidedKgCO2e: 1,
        exposureHoursAvoided: 30, // exceeds max 24
        locationName: 'Delhi',
      }).success
    ).toBe(false);
  });
});

describe('cors.ts — Explicit CORS & Origin Allowlist (T-3)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('includes localhost origins in non-production and excludes them in production', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('ALLOWED_ORIGINS', '');
    vi.stubEnv('NEXT_PUBLIC_APP_URL', '');
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', '');
    vi.stubEnv('VERCEL_URL', '');

    const devOrigins = getAllowedOrigins();
    expect(devOrigins.has('http://localhost:3000')).toBe(true);
    expect(devOrigins.has('http://127.0.0.1:3000')).toBe(true);

    vi.stubEnv('NODE_ENV', 'production');
    const prodOrigins = getAllowedOrigins();
    expect(prodOrigins.has('http://localhost:3000')).toBe(false);
    expect(prodOrigins.has('http://127.0.0.1:3000')).toBe(false);
  });

  it('normalizes origins with and without schemes from ALLOWED_ORIGINS and Vercel env vars', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ALLOWED_ORIGINS', 'https://breathewise.example.com/path, custom.example.org , ');
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.breathewise.test');
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'breathewise-prod.vercel.app');
    vi.stubEnv('VERCEL_URL', 'https://breathewise-preview.vercel.app');

    const origins = getAllowedOrigins();
    expect(origins.has('https://breathewise.example.com')).toBe(true);
    expect(origins.has('https://custom.example.org')).toBe(true);
    expect(origins.has('https://app.breathewise.test')).toBe(true);
    expect(origins.has('https://breathewise-prod.vercel.app')).toBe(true);
    expect(origins.has('https://breathewise-preview.vercel.app')).toBe(true);
  });

  it('permits missing Origin, same-request Host, and rejects malformed or disallowed Origins', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ALLOWED_ORIGINS', 'https://trusted.example.com');

    const noOriginReq = new NextRequest('https://api.example.com/api/air-quality');
    expect(isOriginAllowed(noOriginReq)).toBe(true);

    const sameHostReq = new NextRequest('https://api.example.com/api/air-quality', {
      headers: { host: 'api.example.com', origin: 'https://api.example.com' },
    });
    expect(isOriginAllowed(sameHostReq)).toBe(true);

    const malformedReq = new NextRequest('https://api.example.com/api/air-quality', {
      headers: { origin: 'http://[::invalid' },
    });
    expect(isOriginAllowed(malformedReq)).toBe(false);
    expect(enforceCorsOrigin(malformedReq)?.status).toBe(403);

    const disallowedReq = new NextRequest('https://api.example.com/api/air-quality', {
      headers: { host: 'api.example.com', origin: 'https://evil.example.net' },
    });
    expect(isOriginAllowed(disallowedReq)).toBe(false);
    expect(enforceCorsOrigin(disallowedReq)?.status).toBe(403);
  });

  it('handles preflight OPTIONS and Vary/CORS headers for allowed vs disallowed origins', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ALLOWED_ORIGINS', 'https://trusted.example.com');

    const allowedPreflight = new NextRequest('https://api.example.com/api/location/search', {
      method: 'OPTIONS',
      headers: { origin: 'https://trusted.example.com' },
    });
    const res204 = handleCorsPreflight(allowedPreflight, ['GET']);
    expect(res204.status).toBe(204);
    expect(res204.headers.get('Access-Control-Allow-Origin')).toBe('https://trusted.example.com');
    expect(res204.headers.get('Access-Control-Allow-Methods')).toBe('GET, OPTIONS');
    expect(res204.headers.get('Vary')).toBe('Origin');

    const rejectedPreflight = new NextRequest('https://api.example.com/api/location/search', {
      method: 'OPTIONS',
      headers: { origin: 'https://attacker.example.com' },
    });
    const res403 = handleCorsPreflight(rejectedPreflight, ['GET']);
    expect(res403.status).toBe(403);

    const noOriginRes = applyCorsHeaders(
      new NextRequest('https://api.example.com/api/location/search') as unknown as never,
      allowedPreflight
    );
    expect(noOriginRes.headers.get('Access-Control-Allow-Origin')).toBe(
      'https://trusted.example.com'
    );
  });
});
