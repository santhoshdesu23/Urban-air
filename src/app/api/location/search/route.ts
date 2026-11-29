import { NextRequest, NextResponse } from 'next/server';
import { airQualityService } from '@/lib/air-quality/service';
import { locationSearchQuerySchema } from '@/lib/validation/api-schemas';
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
      endpoint: 'location-search',
      onError: (err) => {
        console.error('API Location search error:', err);
        return apiErrorResponse(
          'Location search service is temporarily unavailable.',
          'UPSTREAM_PROVIDER_ERROR',
          502
        );
      },
    },
    async (rateLimitHeaders) => {
      const { searchParams } = new URL(request.url);
      const q = searchParams.get('q') ?? '';

      const validation = locationSearchQuerySchema.safeParse({ q });
      if (!validation.success) {
        return apiErrorResponse(
          'Search query must be between 2 and 100 characters.',
          'VALIDATION_ERROR',
          400,
          validation.error.issues,
          rateLimitHeaders
        );
      }

      const results = await airQualityService.searchLocations(validation.data.q);
      return NextResponse.json({ results }, { headers: rateLimitHeaders });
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
