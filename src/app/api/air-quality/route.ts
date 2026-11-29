import { NextRequest, NextResponse } from 'next/server';
import { airQualityService } from '@/lib/air-quality/service';
import { airQualityQuerySchema } from '@/lib/validation/api-schemas';
import { apiErrorResponse } from '@/lib/validation/api-response';
import {
  handleProtectedPreflight,
  methodNotAllowedResponse,
  withApiGuard,
} from '@/lib/security/api-guard';

export async function GET(request: NextRequest) {
  return withApiGuard(
    request,
    {
      endpoint: 'air-quality',
      onError: (err) => {
        console.error('Air quality API error:', err);
        return apiErrorResponse(
          'Air-quality information is temporarily unavailable',
          'AIR_QUALITY_UNAVAILABLE',
          502
        );
      },
    },
    async (rateLimitHeaders) => {
      const { searchParams } = new URL(request.url);
      const rawParams = {
        lat: searchParams.get('lat') ?? undefined,
        lon: searchParams.get('lon') ?? undefined,
        name: searchParams.get('name') ?? 'Selected Location',
        country: searchParams.get('country') ?? undefined,
      };

      const parsed = airQualityQuerySchema.safeParse(rawParams);
      if (!parsed.success) {
        return apiErrorResponse(
          'Invalid coordinates or parameters',
          'VALIDATION_ERROR',
          400,
          parsed.error.issues,
          rateLimitHeaders
        );
      }

      const { lat, lon, name, country } = parsed.data;
      const data = await airQualityService.getAirQuality(lat, lon, name, country);
      return NextResponse.json(data, { headers: rateLimitHeaders });
    }
  );
}

export function OPTIONS(request: NextRequest) {
  return handleProtectedPreflight(request, ['GET']);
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
