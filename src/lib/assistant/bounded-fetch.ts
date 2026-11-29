import { sanitizeErrorMessage } from './provider-config';

/**
 * Centralized, server-only default maximum AI provider response size.
 * Prevents uncontrolled resource consumption / memory exhaustion from remote LLM responses (GHSA-866g-f22w-33x8).
 */
export const DEFAULT_MAX_AI_RESPONSE_BYTES = 1024 * 1024; // 1 MiB

/**
 * Hard ceiling on allowable AI response body size across all environments.
 * Prevents configuration overrides from effectively disabling memory-exhaustion defenses.
 */
export const ABSOLUTE_MAX_AI_RESPONSE_BYTES = 10 * 1024 * 1024; // 10 MiB

/**
 * Reads and strictly validates MAX_AI_RESPONSE_BYTES from the environment.
 * Reverts to DEFAULT_MAX_AI_RESPONSE_BYTES if:
 * - Missing or empty
 * - Non-numeric or NaN
 * - Less than or equal to zero
 * - Infinite
 * - Excessively large (greater than ABSOLUTE_MAX_AI_RESPONSE_BYTES)
 */
export function getMaxAIResponseBytes(): number {
  const envVal = process.env.MAX_AI_RESPONSE_BYTES;
  if (envVal) {
    const trimmed = envVal.trim();
    const parsed = Number.parseInt(trimmed, 10);
    if (
      !Number.isNaN(parsed) &&
      Number.isFinite(parsed) &&
      parsed > 0 &&
      parsed <= ABSOLUTE_MAX_AI_RESPONSE_BYTES &&
      String(parsed) === trimmed
    ) {
      return parsed;
    }
  }
  return DEFAULT_MAX_AI_RESPONSE_BYTES;
}

/**
 * Dedicated error indicating that a remote AI provider response exceeded the maximum allowed size.
 * Preserves diagnostic byte counts without leaking credentials or raw response bodies.
 */
export class BoundedResponseSizeError extends Error {
  readonly code = 'RESPONSE_SIZE_EXCEEDED';
  readonly maxBytes: number;
  readonly actualBytes?: number;

  constructor(message: string, maxBytes: number, actualBytes?: number) {
    super(sanitizeErrorMessage(message));
    this.name = 'BoundedResponseSizeError';
    this.maxBytes = maxBytes;
    this.actualBytes = actualBytes;
    Object.setPrototypeOf(this, BoundedResponseSizeError.prototype);
  }
}

export interface BoundedFetchOptions {
  maxBytes?: number;
  customFetch?: typeof globalThis.fetch;
}

/**
 * Wraps a ReadableStream to count actual bytes read and abort/cancel the stream immediately
 * if total accumulated bytes exceed the configured maximum.
 */
function createBoundedStream(
  source: ReadableStream<Uint8Array>,
  maxBytes: number
): ReadableStream<Uint8Array> {
  let totalBytes = 0;
  const reader = source.getReader();

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          controller.close();
          return;
        }

        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel(
            `Provider response exceeded maximum allowed size of ${maxBytes} bytes`
          );
          controller.error(
            new BoundedResponseSizeError(
              `Provider response stream exceeded maximum allowed size of ${maxBytes} bytes (read ${totalBytes} bytes)`,
              maxBytes,
              totalBytes
            )
          );
          return;
        }

        controller.enqueue(value);
      } catch (err) {
        controller.error(err);
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}

function resolveEffectiveMaxBytes(rawMax: number | undefined): number {
  if (
    typeof rawMax === 'number' &&
    !Number.isNaN(rawMax) &&
    Number.isFinite(rawMax) &&
    rawMax > 0
  ) {
    return Math.min(rawMax, ABSOLUTE_MAX_AI_RESPONSE_BYTES);
  }
  return DEFAULT_MAX_AI_RESPONSE_BYTES;
}

async function rejectOversizedContentLength(response: Response, maxBytes: number): Promise<void> {
  const contentLengthHeader = response.headers.get('content-length');
  if (!contentLengthHeader) return;

  const contentLength = Number.parseInt(contentLengthHeader.trim(), 10);
  if (Number.isNaN(contentLength) || contentLength <= maxBytes) return;

  if (response.body) {
    await response.body
      .cancel(`Content-Length ${contentLength} exceeds maximum limit of ${maxBytes} bytes`)
      .catch(() => undefined);
  }
  throw new BoundedResponseSizeError(
    `Provider response exceeded maximum allowed size of ${maxBytes} bytes (Content-Length: ${contentLength})`,
    maxBytes,
    contentLength
  );
}

function attachResponseUrl(boundedResponse: Response, originalUrl: string): void {
  try {
    Object.defineProperty(boundedResponse, 'url', {
      value: originalUrl,
      configurable: true,
    });
  } catch {
    // Ignore in environments where url cannot be redefined
  }
}

/**
 * Creates a bounded custom fetch implementation that:
 * 1. Preserves request methods, headers, bodies, and AbortSignals.
 * 2. Enforces a bounded maximum response-body size (default 1 MiB).
 * 3. Inspects Content-Length upfront if present, rejecting immediately without reading body.
 * 4. Counts actual bytes read from response stream when Content-Length is missing or inaccurate.
 * 5. Cancels the response stream and rejects when limit is exceeded.
 * 6. Applies limits to successful JSON responses and error responses.
 * 7. Avoids reading an unlimited body into memory before checking its size.
 * 8. Preserves status, statusText, and response headers for valid responses.
 * 9. Preserves existing timeout and cancellation behavior.
 * 10. Returns sanitized errors without leaking credentials or raw response bodies.
 */
export function createBoundedFetch(
  options: BoundedFetchOptions = {}
): (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> {
  const fetchImpl = options.customFetch ?? globalThis.fetch;

  return async function boundedFetch(
    input: RequestInfo | URL,
    init?: RequestInit
  ): Promise<Response> {
    const maxBytes = resolveEffectiveMaxBytes(options.maxBytes ?? getMaxAIResponseBytes());

    // 1. Pass request through with full fidelity (method, headers, body, signal)
    const response = await fetchImpl(input, init);

    // 2. Early Content-Length check (handles both 2xx and error responses)
    await rejectOversizedContentLength(response, maxBytes);

    // 3. If no body (e.g. 204 No Content, 304), return directly
    if (!response.body) {
      return response;
    }

    // 4. Wrap body in streaming size limiter (catches missing or inaccurate Content-Length)
    const boundedBody = createBoundedStream(response.body, maxBytes);
    const boundedResponse = new Response(boundedBody, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
    attachResponseUrl(boundedResponse, response.url);
    return boundedResponse;
  };
}

/**
 * Singleton instance of bounded fetch configured with current environment limits.
 */
export const boundedAIProviderFetch = createBoundedFetch();
