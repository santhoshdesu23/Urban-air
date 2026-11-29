import { NextRequest, NextResponse } from 'next/server';
import { generateDailyPlan } from '@/lib/planner/generator';
import { airQualityService } from '@/lib/air-quality/service';
import { recommendationsRequestSchema } from '@/lib/validation/api-schemas';
import { apiErrorResponse, safeParseJsonBody } from '@/lib/validation/api-response';
import {
  handleProtectedPreflight,
  methodNotAllowedResponse,
  withApiGuard,
} from '@/lib/security/api-guard';

export async function POST(request: NextRequest) {
  return withApiGuard(
    request,
    {
      endpoint: 'recommendations',
      onError: (err) => {
        console.error('Recommendations error:', err);
        return apiErrorResponse(
          'Failed to generate personalized daily plan.',
          'INTERNAL_SERVER_ERROR',
          500
        );
      },
    },
    async (rateLimitHeaders) => {
      const parseResult = await safeParseJsonBody(request, recommendationsRequestSchema, {
        customErrorMessage: 'Invalid profile data',
        headers: rateLimitHeaders,
      });
      if (!parseResult.success) {
        return parseResult.response;
      }

      const { profile, lat, lon, locationName, country } = parseResult.data;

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
          502,
          undefined,
          rateLimitHeaders
        );
      }

      const plan = generateDailyPlan(profile, airQuality);
      return NextResponse.json({ plan }, { headers: rateLimitHeaders });
    }
  );
}

export function OPTIONS(request: NextRequest) {
  return handleProtectedPreflight(request, ['POST']);
}

export function GET() {
  return methodNotAllowedResponse();
}

export function PUT() {
  return methodNotAllowedResponse();
}

export function DELETE() {
  return methodNotAllowedResponse();
}
