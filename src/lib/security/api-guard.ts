import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/validation/api-response';
import { enforceRateLimit, ProtectedEndpoint } from '@/lib/security/distributed-rate-limit';
import { applyCorsHeaders, enforceCorsOrigin, handleCorsPreflight } from '@/lib/security/cors';

const PRIVATE_NO_STORE_POLICY = 'private, no-store';

/**
 * Marks API responses non-cacheable across browsers and Vercel edge CDNs.
 */
export function applyNonCacheableHeaders(response: NextResponse): NextResponse {
  response.headers.set('Cache-Control', PRIVATE_NO_STORE_POLICY);
  response.headers.delete('CDN-Cache-Control');
  response.headers.delete('Vercel-CDN-Cache-Control');
  return response;
}

function attachMissingHeaders(response: NextResponse, extraHeaders?: Record<string, string>): void {
  if (!extraHeaders) return;
  for (const [key, value] of Object.entries(extraHeaders)) {
    if (!response.headers.has(key)) {
      response.headers.set(key, value);
    }
  }
}

function finalizeApiResponse(
  response: NextResponse,
  request: NextRequest,
  rateLimitHeaders?: Record<string, string>
): NextResponse {
  attachMissingHeaders(response, rateLimitHeaders);
  applyCorsHeaders(response, request);
  return applyNonCacheableHeaders(response);
}

export interface ApiGuardOptions {
  endpoint: ProtectedEndpoint;
  onError?: (error: unknown) => NextResponse;
}

/**
 * Enforces CORS origin checks, distributed rate limiting, consistent response
 * headers (`Vary`, `Access-Control-Allow-Origin`, `X-RateLimit-*`, `Cache-Control`),
 * and structured error responses across all protected API routes.
 */
export async function withApiGuard(
  request: NextRequest,
  options: Readonly<ApiGuardOptions>,
  handler: (rateLimitHeaders: Record<string, string>) => Promise<NextResponse> | NextResponse
): Promise<NextResponse> {
  const corsError = enforceCorsOrigin(request);
  if (corsError) {
    return finalizeApiResponse(corsError, request);
  }

  let rateLimitHeaders: Record<string, string> | undefined;
  try {
    const { errorResponse: rateLimitError, result: rateLimitResult } = await enforceRateLimit(
      request,
      options.endpoint
    );
    rateLimitHeaders = rateLimitResult.headers;

    if (rateLimitError) {
      return finalizeApiResponse(rateLimitError, request, rateLimitHeaders);
    }

    const response = await handler(rateLimitHeaders);
    return finalizeApiResponse(response, request, rateLimitHeaders);
  } catch (error: unknown) {
    const errorResponse = options.onError
      ? options.onError(error)
      : apiErrorResponse('Internal server error', 'INTERNAL_SERVER_ERROR', 500);
    return finalizeApiResponse(errorResponse, request, rateLimitHeaders);
  }
}

/**
 * Synchronous 405 Method Not Allowed handler with non-cacheable headers.
 */
export function methodNotAllowedResponse(): NextResponse {
  return applyNonCacheableHeaders(
    apiErrorResponse('Method not allowed', 'METHOD_NOT_ALLOWED', 405)
  );
}

/**
 * CORS preflight OPTIONS handler with non-cacheable headers.
 */
export function handleProtectedPreflight(
  request: NextRequest,
  allowedMethods: string[]
): NextResponse {
  return applyNonCacheableHeaders(handleCorsPreflight(request, allowedMethods));
}
