import { NextRequest, NextResponse } from 'next/server';
import { airQualityService } from '@/lib/air-quality/service';
import { locationSearchQuerySchema } from '@/lib/validation/api-schemas';
import { apiErrorResponse } from '@/lib/validation/api-response';
import { enforceRateLimit } from '@/lib/security/distributed-rate-limit';
import { applyCorsHeaders, enforceCorsOrigin, handleCorsPreflight } from '@/lib/security/cors';

export async function GET(request: NextRequest) {
  const corsError = enforceCorsOrigin(request);
  if (corsError) {
    return corsError;
  }

  try {
    // 1. Distributed rate limiting check (Upstash Redis sliding window)
    const { errorResponse: rateLimitError, result: rateLimitResult } = await enforceRateLimit(
      request,
      'location-search'
    );
    if (rateLimitError) {
      return applyCorsHeaders(rateLimitError, request);
    }

    const { searchParams } = new URL(request.url);
    const q = searchParams.get('q') ?? '';

    const validation = locationSearchQuerySchema.safeParse({ q });
    if (!validation.success) {
      return applyCorsHeaders(
        apiErrorResponse(
          'Search query must be between 2 and 100 characters.',
          'VALIDATION_ERROR',
          400,
          validation.error.issues
        ),
        request
      );
    }

    const results = await airQualityService.searchLocations(validation.data.q);
    return applyCorsHeaders(
      NextResponse.json({ results }, { headers: rateLimitResult.headers }),
      request
    );
  } catch (err: unknown) {
    console.error('API Location search error:', err);
    return applyCorsHeaders(
      apiErrorResponse(
        'Location search service is temporarily unavailable.',
        'UPSTREAM_PROVIDER_ERROR',
        502
      ),
      request
    );
  }
}

export function OPTIONS(request: NextRequest) {
  return handleCorsPreflight(request, ['GET']);
}

export function POST() {
  return apiErrorResponse('Method not allowed', 'METHOD_NOT_ALLOWED', 405);
}

export function PUT() {
  return apiErrorResponse('Method not allowed', 'METHOD_NOT_ALLOWED', 405);
}

export function DELETE() {
  return apiErrorResponse('Method not allowed', 'METHOD_NOT_ALLOWED', 405);
}
