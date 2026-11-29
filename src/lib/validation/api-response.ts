import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { checkJsonComplexity } from '@/lib/validation/api-schemas';

export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'INVALID_JSON'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'PAYLOAD_TOO_LARGE'
  | 'METHOD_NOT_ALLOWED'
  | 'CORS_ORIGIN_DENIED'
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
  headers?: HeadersInit;
}

const DEFAULT_MAX_SIZE_BYTES = 64 * 1024; // 64 KB
const ALLOWED_JSON_MEDIA_TYPES = new Set(['application/json']);
const ALLOWED_JSON_CHARSETS = new Set(['utf-8', 'utf8']);

function isAcceptedJsonContentType(contentTypeHeader: string | null): boolean {
  if (!contentTypeHeader) {
    return false;
  }

  const segments = contentTypeHeader.split(';');
  const mediaType = segments[0]?.trim().toLowerCase() ?? '';
  if (!ALLOWED_JSON_MEDIA_TYPES.has(mediaType)) {
    return false;
  }

  for (let i = 1; i < segments.length; i += 1) {
    const param = segments[i]?.trim();
    if (!param) {
      continue;
    }
    const eqIndex = param.indexOf('=');
    if (eqIndex === -1) {
      return false;
    }
    const key = param.slice(0, eqIndex).trim().toLowerCase();
    const rawValue = param.slice(eqIndex + 1).trim();
    const value = rawValue.replaceAll(/^"|"$/g, '').toLowerCase();
    if (key === 'charset' && !ALLOWED_JSON_CHARSETS.has(value)) {
      return false;
    }
  }

  return true;
}

type BoundedBodyReadResult =
  { ok: true; text: string } | { ok: false; kind: 'too_large' | 'read_error' | 'aborted' };

function concatUint8Chunks(chunks: Uint8Array[], totalBytes: number): Uint8Array {
  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

async function consumeStreamWithLimit(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  maxBytes: number,
  signal?: AbortSignal
): Promise<BoundedBodyReadResult> {
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    if (signal?.aborted) {
      await reader.cancel('Request aborted by client').catch(() => undefined);
      return { ok: false, kind: 'aborted' };
    }

    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    if (!value || value.byteLength === 0) {
      continue;
    }

    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      chunks.length = 0;
      await reader
        .cancel('Request payload exceeds maximum allowed byte size')
        .catch(() => undefined);
      return { ok: false, kind: 'too_large' };
    }

    chunks.push(value);
  }

  if (totalBytes === 0) {
    return { ok: true, text: '' };
  }

  const combined = concatUint8Chunks(chunks, totalBytes);
  return { ok: true, text: new TextDecoder('utf-8', { fatal: true }).decode(combined) };
}

/**
 * Reads a request body stream chunk-by-chunk up to `maxBytes` without buffering
 * oversized payloads into memory first or trusting Content-Length headers.
 * Cancels the stream reader immediately when `maxBytes` is exceeded.
 */
async function readBoundedRequestBodyText(
  request: NextRequest,
  maxBytes: number
): Promise<BoundedBodyReadResult> {
  if (request.signal?.aborted) {
    return { ok: false, kind: 'aborted' };
  }

  if (!request.body) {
    return { ok: true, text: '' };
  }

  const reader = request.body.getReader();
  try {
    return await consumeStreamWithLimit(reader, maxBytes, request.signal);
  } catch {
    await reader.cancel().catch(() => undefined);
    return request.signal?.aborted
      ? { ok: false, kind: 'aborted' }
      : { ok: false, kind: 'read_error' };
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Reader already released
    }
  }
}

/**
 * Safely parses and validates a JSON request body with:
 * 1. Explicit Content-Type allowlist inspection (accepts application/json with UTF-8 charset; returns 415 otherwise)
 * 2. Bounded streaming payload size enforcement (cancels stream reads when limit is exceeded; returns 413)
 * 3. Malformed JSON exception handling (returns 400 INVALID_JSON)
 * 4. Structural complexity bounds + strict Zod schema validation (returns 400 VALIDATION_ERROR)
 */
export async function safeParseJsonBody<T>(
  request: NextRequest,
  schema: z.ZodType<T>,
  options: ParseJsonOptions = {}
): Promise<{ success: true; data: T } | { success: false; response: NextResponse<ApiErrorBody> }> {
  // 1. Explicit JSON Content-Type allowlist check (independent of charset parameter formatting)
  const contentType = request.headers.get('content-type');
  if (!isAcceptedJsonContentType(contentType)) {
    return {
      success: false,
      response: apiErrorResponse(
        'Content-Type must be application/json',
        'UNSUPPORTED_MEDIA_TYPE',
        415,
        undefined,
        options.headers
      ),
    };
  }

  // 2. Bounded stream read enforcing max byte size chunk-by-chunk
  const maxBytes = options.maxSizeBytes ?? DEFAULT_MAX_SIZE_BYTES;
  const bodyRead = await readBoundedRequestBodyText(request, maxBytes);
  if (!bodyRead.ok) {
    if (bodyRead.kind === 'too_large') {
      return {
        success: false,
        response: apiErrorResponse(
          `Payload too large. Maximum size is ${Math.round(maxBytes / 1024)}KB.`,
          'PAYLOAD_TOO_LARGE',
          413,
          undefined,
          options.headers
        ),
      };
    }
    if (bodyRead.kind === 'aborted') {
      return {
        success: false,
        response: apiErrorResponse(
          'Request cancelled by client',
          'REQUEST_ABORTED',
          499,
          undefined,
          options.headers
        ),
      };
    }
    return {
      success: false,
      response: apiErrorResponse(
        'Failed to read request body',
        'VALIDATION_ERROR',
        400,
        undefined,
        options.headers
      ),
    };
  }

  const rawText = bodyRead.text;

  // 3. Parse JSON explicitly
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    return {
      success: false,
      response: apiErrorResponse(
        'Invalid JSON payload',
        'INVALID_JSON',
        400,
        undefined,
        options.headers
      ),
    };
  }

  // 4. Pre-validation structural bounds (reject oversized collections / deep nesting before Zod)
  const complexityCheck = checkJsonComplexity(parsedJson, {
    maxDepth: 8,
    maxArrayLength: 100,
    maxObjectKeys: 100,
    maxTotalNodes: 1000,
  });
  if (!complexityCheck.ok) {
    return {
      success: false,
      response: apiErrorResponse(
        options.customErrorMessage ?? 'Invalid request data',
        'VALIDATION_ERROR',
        400,
        undefined,
        options.headers
      ),
    };
  }

  // 5. Validate with Zod schema
  const parsed = schema.safeParse(parsedJson);
  if (!parsed.success) {
    const defaultMsg = options.customErrorMessage ?? 'Invalid request data';
    return {
      success: false,
      response: apiErrorResponse(
        defaultMsg,
        'VALIDATION_ERROR',
        400,
        parsed.error.issues,
        options.headers
      ),
    };
  }

  return {
    success: true,
    data: parsed.data,
  };
}
