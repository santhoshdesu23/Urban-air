import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/validation/api-response';

/**
 * Explicit CORS & Origin Allowlist Helper (Vercel Serverless Compatible).
 *
 * Security rules:
 * - Never allows wildcard `*` Access-Control-Allow-Origin.
 * - Never trusts broad hosting suffixes such as `*.vercel.app`.
 * - Resolves exact allowed origins from:
 *   1. `ALLOWED_ORIGINS` (comma-separated explicit origins)
 *   2. `NEXT_PUBLIC_APP_URL`
 *   3. Exact Vercel canonical deployment host (`VERCEL_PROJECT_PRODUCTION_URL`, `VERCEL_URL`)
 *   4. `http://localhost:3000` / `http://127.0.0.1:3000` exclusively when NODE_ENV !== 'production'
 * - Same-origin browser requests matching the request Host header are permitted.
 * - Direct non-browser / SSR requests without an `Origin` header are unaffected.
 */

function normalizeOrigin(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const withScheme =
    trimmed.startsWith('http://') || trimmed.startsWith('https://')
      ? trimmed
      : `https://${trimmed}`;
  try {
    return new URL(withScheme).origin;
  } catch {
    return null;
  }
}

export function getAllowedOrigins(): Set<string> {
  const origins = new Set<string>();

  const rawList = process.env.ALLOWED_ORIGINS;
  if (rawList) {
    for (const item of rawList.split(',')) {
      const normalized = normalizeOrigin(item);
      if (normalized) {
        origins.add(normalized);
      }
    }
  }

  const appUrlOrigin = normalizeOrigin(process.env.NEXT_PUBLIC_APP_URL);
  if (appUrlOrigin) {
    origins.add(appUrlOrigin);
  }

  const prodVercelOrigin = normalizeOrigin(process.env.VERCEL_PROJECT_PRODUCTION_URL);
  if (prodVercelOrigin) {
    origins.add(prodVercelOrigin);
  }

  const currentVercelOrigin = normalizeOrigin(process.env.VERCEL_URL);
  if (currentVercelOrigin) {
    origins.add(currentVercelOrigin);
  }

  if (process.env.NODE_ENV !== 'production') {
    origins.add('http://localhost:3000');
    origins.add('http://127.0.0.1:3000');
  }

  return origins;
}

function isSameRequestHost(request: Request | NextRequest, originHeader: string): boolean {
  const host = request.headers.get('host');
  if (!host) return false;
  try {
    const parsedOrigin = new URL(originHeader);
    return parsedOrigin.host === host;
  } catch {
    return false;
  }
}

export function isOriginAllowed(request: Request | NextRequest): boolean {
  const originHeader = request.headers.get('origin');
  if (!originHeader) {
    // Non-CORS / same-origin navigation or server-to-server call without Origin header
    return true;
  }

  const normalizedOrigin = normalizeOrigin(originHeader);
  if (!normalizedOrigin) {
    return false;
  }

  if (isSameRequestHost(request, normalizedOrigin)) {
    return true;
  }

  const allowlist = getAllowedOrigins();
  return allowlist.has(normalizedOrigin);
}

export function applyCorsHeaders(
  response: NextResponse,
  request: Request | NextRequest
): NextResponse {
  response.headers.set('Vary', 'Origin');
  const originHeader = request.headers.get('origin');
  if (originHeader && isOriginAllowed(request)) {
    const normalized = normalizeOrigin(originHeader);
    if (normalized) {
      response.headers.set('Access-Control-Allow-Origin', normalized);
    }
  }
  return response;
}

export function enforceCorsOrigin(request: NextRequest): NextResponse | null {
  if (!isOriginAllowed(request)) {
    return apiErrorResponse(
      'Cross-origin request denied by CORS policy',
      'CORS_ORIGIN_DENIED',
      403
    );
  }
  return null;
}

export function handleCorsPreflight(request: NextRequest, allowedMethods: string[]): NextResponse {
  if (!isOriginAllowed(request)) {
    return apiErrorResponse(
      'Cross-origin preflight denied by CORS policy',
      'CORS_ORIGIN_DENIED',
      403
    );
  }

  const response = new NextResponse(null, { status: 204 });
  response.headers.set('Access-Control-Allow-Methods', [...allowedMethods, 'OPTIONS'].join(', '));
  response.headers.set('Access-Control-Allow-Headers', 'Content-Type');
  response.headers.set('Access-Control-Max-Age', '86400');
  return applyCorsHeaders(response, request);
}
