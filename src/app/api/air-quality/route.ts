import { NextRequest, NextResponse } from 'next/server';
import { airQualityService } from '@/lib/air-quality/service';
import { airQualityQuerySchema } from '@/lib/validation/api-schemas';
import { apiErrorResponse } from '@/lib/validation/api-response';
import { enforceRateLimit } from '@/lib/security/distributed-rate-limit';
import { applyCorsHeaders, enforceCorsOrigin, handleCorsPreflight } from '@/lib/security/cors';

const PRIVATE_NO_STORE_POLICY = 'private, no-store';

function applyNonCacheableHeaders(response: NextResponse): NextResponse {
  response.headers.set('Cache-Control', PRIVATE_NO_STORE_POLICY);
  response.headers.delete('CDN-Cache-Control');
  response.headers.delete('Vercel-CDN-Cache-Control');
  return response;
}

function finalizeAirQualityResponse(response: NextResponse, request: NextRequest): NextResponse {
  applyCorsHeaders(response, request);
  return applyNonCacheableHeaders(response);
}

function methodNotAllowedResponse(): NextResponse {
  return applyNonCacheableHeaders(
    apiErrorResponse('Method not allowed', 'METHOD_NOT_ALLOWED', 405)
  );
}

export async function GET(request: NextRequest) {
  const corsError = enforceCorsOrigin(request);
  if (corsError) {
    return finalizeAirQualityResponse(corsError, request);
  }

  let rateLimitHeaders: Record<string, string> | undefined;

  try {
    // 1. Distributed rate limiting check (Upstash Redis sliding window)
    const { errorResponse: rateLimitError, result: rateLimitResult } = await enforceRateLimit(
      request,
      'air-quality'
    );
    rateLimitHeaders = rateLimitResult.headers;

    if (rateLimitError) {
      return finalizeAirQualityResponse(rateLimitError, request);
    }

    const { searchParams } = new URL(request.url);
    const rawParams = {
      lat: searchParams.get('lat') ?? undefined,
      lon: searchParams.get('lon') ?? undefined,
      name: searchParams.get('name') ?? 'Selected Location',
      country: searchParams.get('country') ?? undefined,
    };

    const parsed = airQualityQuerySchema.safeParse(rawParams);
    if (!parsed.success) {
      return finalizeAirQualityResponse(
        apiErrorResponse(
          'Invalid coordinates or parameters',
          'VALIDATION_ERROR',
          400,
          parsed.error.issues,
          rateLimitHeaders
        ),
        request
      );
    }

    const { lat, lon, name, country } = parsed.data;
    const data = await airQualityService.getAirQuality(lat, lon, name, country);

    const response = NextResponse.json(data, {
      headers: rateLimitHeaders,
    });
    return finalizeAirQualityResponse(response, request);
  } catch (err: unknown) {
    console.error('Air quality API error:', err);
    return finalizeAirQualityResponse(
      apiErrorResponse(
        'Air-quality information is temporarily unavailable',
        'AIR_QUALITY_UNAVAILABLE',
        502,
        undefined,
        rateLimitHeaders
      ),
      request
    );
  }
}

export function OPTIONS(request: NextRequest) {
  return handleCorsPreflight(request, ['GET']);
}

export function POST() {
  return methodNotAllowedResponse();
}

export function PUT() {
  return methodNotAllowedResponse();
}

export function DELETE() {
  return methodNotAllowedResponse();
}
