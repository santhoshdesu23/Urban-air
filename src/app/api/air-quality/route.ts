import { NextRequest, NextResponse } from 'next/server';
import { airQualityService } from '@/lib/air-quality/service';
import { airQualityQuerySchema } from '@/lib/validation/api-schemas';
import { apiErrorResponse } from '@/lib/validation/api-response';
import { enforceRateLimit } from '@/lib/security/distributed-rate-limit';

export async function GET(request: NextRequest) {
  try {
    // 1. Distributed rate limiting check (Upstash Redis sliding window)
    const { errorResponse: rateLimitError, result: rateLimitResult } = await enforceRateLimit(
      request,
      'air-quality'
    );
    if (rateLimitError) {
      return rateLimitError;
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
      return apiErrorResponse(
        'Invalid coordinates or parameters',
        'VALIDATION_ERROR',
        400,
        parsed.error.issues
      );
    }

    const { lat, lon, name, country } = parsed.data;
    const data = await airQualityService.getAirQuality(lat, lon, name, country);

    return NextResponse.json(data, {
      headers: {
        'Cache-Control': 'public, s-maxage=600, stale-while-revalidate=300',
        ...rateLimitResult.headers,
      },
    });
  } catch (err: unknown) {
    console.error('Air quality API error:', err);
    return apiErrorResponse(
      'Air-quality information is temporarily unavailable',
      'AIR_QUALITY_UNAVAILABLE',
      502
    );
  }
}

export async function POST() {
  return apiErrorResponse('Method not allowed', 'METHOD_NOT_ALLOWED', 405);
}

export async function PUT() {
  return apiErrorResponse('Method not allowed', 'METHOD_NOT_ALLOWED', 405);
}

export async function DELETE() {
  return apiErrorResponse('Method not allowed', 'METHOD_NOT_ALLOWED', 405);
}
