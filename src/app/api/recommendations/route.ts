import { NextRequest, NextResponse } from 'next/server';
import { generateDailyPlan } from '@/lib/planner/generator';
import { airQualityService } from '@/lib/air-quality/service';
import { recommendationsRequestSchema } from '@/lib/validation/api-schemas';
import { apiErrorResponse, safeParseJsonBody } from '@/lib/validation/api-response';
import { UserPlannerProfile } from '@/types/planner';
import { enforceRateLimit } from '@/lib/security/distributed-rate-limit';

export async function POST(request: NextRequest) {
  try {
    // 1. Distributed rate limiting check (Upstash Redis sliding window)
    const { errorResponse: rateLimitError, result: rateLimitResult } = await enforceRateLimit(
      request,
      'recommendations'
    );
    if (rateLimitError) {
      return rateLimitError;
    }

    const parseResult = await safeParseJsonBody(request, recommendationsRequestSchema, {
      customErrorMessage: 'Invalid profile data',
    });

    if (!parseResult.success) {
      return parseResult.response;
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
      return apiErrorResponse(
        'Air-quality information is temporarily unavailable',
        'AIR_QUALITY_UNAVAILABLE',
        502
      );
    }

    // Generate routine grounded strictly in server-verified environmental context
    const plan = generateDailyPlan(profile as UserPlannerProfile, airQuality);

    return NextResponse.json({ plan }, { headers: rateLimitResult.headers });
  } catch (err: unknown) {
    console.error('Recommendations error:', err);
    return apiErrorResponse(
      'Failed to generate personalized daily plan.',
      'INTERNAL_SERVER_ERROR',
      500
    );
  }
}

export async function GET() {
  return apiErrorResponse('Method not allowed', 'METHOD_NOT_ALLOWED', 405);
}

export async function PUT() {
  return apiErrorResponse('Method not allowed', 'METHOD_NOT_ALLOWED', 405);
}

export async function DELETE() {
  return apiErrorResponse('Method not allowed', 'METHOD_NOT_ALLOWED', 405);
}
