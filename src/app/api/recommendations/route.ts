import { NextRequest, NextResponse } from 'next/server';
import { generateDailyPlan } from '@/lib/planner/generator';
import { airQualityService } from '@/lib/air-quality/service';
import { recommendationsRequestSchema } from '@/lib/validation/api-schemas';
import { apiErrorResponse, safeParseJsonBody } from '@/lib/validation/api-response';
import { enforceRateLimit } from '@/lib/security/distributed-rate-limit';
import { applyCorsHeaders, enforceCorsOrigin, handleCorsPreflight } from '@/lib/security/cors';

export async function POST(request: NextRequest) {
  const corsError = enforceCorsOrigin(request);
  if (corsError) {
    return corsError;
  }

  try {
    // 1. Distributed rate limiting check (Upstash Redis sliding window)
    const { errorResponse: rateLimitError, result: rateLimitResult } = await enforceRateLimit(
      request,
      'recommendations'
    );
    if (rateLimitError) {
      return applyCorsHeaders(rateLimitError, request);
    }

    const parseResult = await safeParseJsonBody(request, recommendationsRequestSchema, {
      customErrorMessage: 'Invalid profile data',
    });

    if (!parseResult.success) {
      return applyCorsHeaders(parseResult.response, request);
    }

    const { profile, lat, lon, locationName, country } = parseResult.data;

    // Retrieve trusted environmental data server-side
    let airQuality;
    try {
      airQuality = await airQualityService.getAirQuality(
        lat,
        lon,
        locationName || 'Selected Location',
        country
      );
    } catch (providerErr: unknown) {
      console.error('Recommendations API: upstream provider failure:', providerErr);
      return applyCorsHeaders(
        apiErrorResponse(
          'Air-quality information is temporarily unavailable',
          'AIR_QUALITY_UNAVAILABLE',
          502
        ),
        request
      );
    }

    // Generate routine grounded strictly in server-verified environmental context
    const plan = generateDailyPlan(profile, airQuality);

    return applyCorsHeaders(
      NextResponse.json({ plan }, { headers: rateLimitResult.headers }),
      request
    );
  } catch (err: unknown) {
    console.error('Recommendations error:', err);
    return applyCorsHeaders(
      apiErrorResponse('Failed to generate personalized daily plan.', 'INTERNAL_SERVER_ERROR', 500),
      request
    );
  }
}

export function OPTIONS(request: NextRequest) {
  return handleCorsPreflight(request, ['POST']);
}

export function GET() {
  return apiErrorResponse('Method not allowed', 'METHOD_NOT_ALLOWED', 405);
}

export function PUT() {
  return apiErrorResponse('Method not allowed', 'METHOD_NOT_ALLOWED', 405);
}

export function DELETE() {
  return apiErrorResponse('Method not allowed', 'METHOD_NOT_ALLOWED', 405);
}
