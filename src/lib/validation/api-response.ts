import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'INVALID_JSON'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'PAYLOAD_TOO_LARGE'
  | 'METHOD_NOT_ALLOWED'
  | 'RATE_LIMIT_EXCEEDED'
  | 'RATE_LIMIT_UNAVAILABLE'
  | 'AIR_QUALITY_UNAVAILABLE'
  | 'UPSTREAM_PROVIDER_ERROR'
  | 'INTERNAL_SERVER_ERROR'
  | 'REQUEST_ABORTED';

export interface ApiErrorBody {
  error: string;
  code: ApiErrorCode;
  details?: unknown;
}

/**
 * Creates a standardized, secure error response without leaking internal paths or stack traces.
 */
export function apiErrorResponse(
  message: string,
  code: ApiErrorCode,
  status: number,
  details?: unknown,
  headers?: HeadersInit
): NextResponse<ApiErrorBody> {
  const body: ApiErrorBody = {
    error: message,
    code,
  };

  if (details !== undefined && process.env.NODE_ENV !== 'production') {
    // Only pass sanitized details in non-production, or if details is an array of Zod issues
    if (Array.isArray(details)) {
      body.details = details.map((d: { path?: unknown; message?: unknown }) => ({
        path: d.path,
        message: d.message,
      }));
    }
  }

  return NextResponse.json(body, { status, headers });
}

export interface ParseJsonOptions {
  maxSizeBytes?: number;
  customErrorMessage?: string;
}

const DEFAULT_MAX_SIZE_BYTES = 64 * 1024; // 64 KB

/**
 * Safely parses and validates a JSON request body with:
 * 1. Content-Type inspection (rejects unexpected types like text/plain, application/xml, text/html)
 * 2. Payload size limiting (rejects oversized bodies)
 * 3. Malformed JSON exception handling (returns 400 INVALID_JSON)
 * 4. Strict Zod schema validation (rejects invalid/unexpected fields)
 */
export async function safeParseJsonBody<T>(
  request: NextRequest,
  schema: z.ZodSchema<T>,
  options: ParseJsonOptions = {}
): Promise<{ success: true; data: T } | { success: false; response: NextResponse<ApiErrorBody> }> {
  // 1. Content-Type check: reject explicitly unsupported media types
  const contentType = request.headers.get('content-type');
  if (
    contentType &&
    !contentType.includes('application/json') &&
    (contentType.includes('xml') ||
      contentType.includes('html') ||
      contentType.includes('form') ||
      contentType.includes('multipart') ||
      contentType.includes('octet-stream') ||
      contentType.includes('text/csv') ||
      contentType === 'text/plain')
  ) {
    return {
      success: false,
      response: apiErrorResponse(
        'Content-Type must be application/json',
        'UNSUPPORTED_MEDIA_TYPE',
        400
      ),
    };
  }

  // 2. Read raw text to enforce payload size limit
  const maxBytes = options.maxSizeBytes ?? DEFAULT_MAX_SIZE_BYTES;
  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return {
      success: false,
      response: apiErrorResponse('Failed to read request body', 'VALIDATION_ERROR', 400),
    };
  }

  const byteLength = new TextEncoder().encode(rawText).length;
  if (byteLength > maxBytes) {
    return {
      success: false,
      response: apiErrorResponse(
        `Payload too large. Maximum size is ${Math.round(maxBytes / 1024)}KB.`,
        'PAYLOAD_TOO_LARGE',
        400
      ),
    };
  }

  // 3. Parse JSON explicitly
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    return {
      success: false,
      response: apiErrorResponse('Invalid JSON payload', 'INVALID_JSON', 400),
    };
  }

  // 4. Validate with Zod schema
  const parsed = schema.safeParse(parsedJson);
  if (!parsed.success) {
    const defaultMsg = options.customErrorMessage || 'Invalid request data';
    return {
      success: false,
      response: apiErrorResponse(defaultMsg, 'VALIDATION_ERROR', 400, parsed.error.issues),
    };
  }

  return {
    success: true,
    data: parsed.data,
  };
}
