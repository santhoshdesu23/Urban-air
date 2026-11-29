import { describe, it, expect, vi } from 'vitest';
import { GET as getAirQuality } from '@/app/api/air-quality/route';
import { GET as searchLocations } from '@/app/api/location/search/route';
import { POST as assistantRoute } from '@/app/api/assistant/route';
import { safeParseJsonBody } from '@/lib/validation/api-response';
import { NextRequest } from 'next/server';
import { z } from 'zod';

describe('API Route Handlers Validation & Security', () => {
  it('validates coordinates strictly on /api/air-quality', async () => {
    // Latitude > 90 should fail validation
    const req = new NextRequest('http://localhost:3000/api/air-quality?lat=999&lon=77');
    const res = await getAirQuality(req);

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain('Invalid coordinates');
  });

  it('validates search query length on /api/location/search', async () => {
    // Query less than 2 characters should be rejected
    const req = new NextRequest('http://localhost:3000/api/location/search?q=a');
    const res = await searchLocations(req);

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain('between 2 and 100');
  });

  it('validates assistant payload and returns structured fallback on /api/assistant', async () => {
    const req = new NextRequest('http://localhost:3000/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Is it safe to run outside?',
        locationName: 'Delhi',
      }),
    });

    const res = await assistantRoute(req);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.structuredResponse).toBeDefined();
    expect(body.structuredResponse.summary).toBeDefined();
    expect(typeof body.isDeterministicFallback).toBe('boolean');
    expect(typeof body.providerNotice).toBe('string');
  });

  it('rejects empty message on /api/assistant', async () => {
    const req = new NextRequest('http://localhost:3000/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '',
      }),
    });

    const res = await assistantRoute(req);
    expect(res.status).toBe(400);
  });
});

const boundedBodyTestSchema = z.object({ message: z.string() }).strict();

function createChunkedRequest(
  chunks: Uint8Array[],
  headers: Record<string, string> = { 'Content-Type': 'application/json' },
  onCancel?: (reason?: unknown) => void,
  onPullCount?: () => void
): NextRequest {
  let index = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      onPullCount?.();
      if (index < chunks.length) {
        controller.enqueue(chunks[index++]);
      } else {
        controller.close();
      }
    },
    cancel(reason) {
      onCancel?.(reason);
    },
  });

  return new NextRequest('http://localhost:3000/api/assistant', {
    method: 'POST',
    headers,
    body: stream,
    duplex: 'half',
  });
}

function expectValidMessageResult(
  result: Awaited<ReturnType<typeof safeParseJsonBody<{ message: string }>>>,
  expectedMessage: string
): void {
  expect(result.success).toBe(true);
  if (!result.success) {
    throw new Error('Expected safeParseJsonBody to succeed');
  }
  expect(result.data.message).toBe(expectedMessage);
}

async function expectFailedJsonResult(
  result: Awaited<ReturnType<typeof safeParseJsonBody<unknown>>>,
  expectedStatus: number,
  expectedCode: string
): Promise<void> {
  expect(result.success).toBe(false);
  if (result.success) {
    throw new Error(`Expected failure status ${expectedStatus}`);
  }
  expect(result.response.status).toBe(expectedStatus);
  const errBody = await result.response.json();
  expect(errBody.code).toBe(expectedCode);
}

describe('Bounded Streaming Request-Body Byte Limits (safeParseJsonBody)', () => {
  it('accepts streamed JSON body strictly below the byte limit', async () => {
    const payload = new TextEncoder().encode(JSON.stringify({ message: 'hi' }));
    const req = createChunkedRequest([payload.slice(0, 8), payload.slice(8)]);

    const result = await safeParseJsonBody(req, boundedBodyTestSchema, { maxSizeBytes: 64 });
    expectValidMessageResult(result, 'hi');
  });

  it('accepts streamed JSON body exactly at the byte limit', async () => {
    const bodyBytes = new TextEncoder().encode(JSON.stringify({ message: 'exact' }));
    const req = createChunkedRequest([bodyBytes]);

    const result = await safeParseJsonBody(req, boundedBodyTestSchema, {
      maxSizeBytes: bodyBytes.byteLength,
    });
    expectValidMessageResult(result, 'exact');
  });

  it('rejects body exceeding byte limit by 1 byte even when Content-Length under-reports', async () => {
    const bodyBytes = new TextEncoder().encode(JSON.stringify({ message: 'over' }));
    const req = createChunkedRequest([bodyBytes], {
      'Content-Type': 'application/json',
      'Content-Length': '5',
    });

    const result = await safeParseJsonBody(req, boundedBodyTestSchema, {
      maxSizeBytes: bodyBytes.byteLength - 1,
    });
    await expectFailedJsonResult(result, 413, 'PAYLOAD_TOO_LARGE');
  });

  it('counts multibyte UTF-8 bytes accurately across chunk splits and rejects byte overflow', async () => {
    // 4-byte emoji split across two chunks: string length < byteLength
    const emojiJson = JSON.stringify({ message: '😀😀😀' });
    const fullBytes = new TextEncoder().encode(emojiJson);
    const splitPoint = Math.floor(fullBytes.byteLength / 2);

    const exactReq = createChunkedRequest([
      fullBytes.slice(0, splitPoint),
      fullBytes.slice(splitPoint),
    ]);
    const okRes = await safeParseJsonBody(exactReq, boundedBodyTestSchema, {
      maxSizeBytes: fullBytes.byteLength,
    });
    expectValidMessageResult(okRes, '😀😀😀');

    // String .length is smaller than UTF-8 byte length; byte limit equal to string length must reject
    expect(emojiJson.length).toBeLessThan(fullBytes.byteLength);
    const overReq = createChunkedRequest([
      fullBytes.slice(0, splitPoint),
      fullBytes.slice(splitPoint),
    ]);
    const rejectRes = await safeParseJsonBody(overReq, boundedBodyTestSchema, {
      maxSizeBytes: emojiJson.length,
    });
    await expectFailedJsonResult(rejectRes, 413, 'PAYLOAD_TOO_LARGE');
  });

  it('cancels oversized stream immediately without reading all remaining chunks', async () => {
    const chunk20B = new TextEncoder().encode('A'.repeat(20));
    const chunks = Array.from({ length: 20 }, () => chunk20B);
    const onCancel = vi.fn();
    let pulls = 0;

    const req = createChunkedRequest(
      chunks,
      { 'Content-Type': 'application/json' },
      onCancel,
      () => {
        pulls += 1;
      }
    );

    const result = await safeParseJsonBody(req, boundedBodyTestSchema, { maxSizeBytes: 50 });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(pulls).toBeLessThan(20);
    await expectFailedJsonResult(result, 413, 'PAYLOAD_TOO_LARGE');
  });
});

describe('safeParseJsonBody Payload, Nesting & Media-Type Validation', () => {
  it('rejects malformed JSON payload cleanly after bounded read', async () => {
    const malformed = new TextEncoder().encode('{"message": ');
    const req = createChunkedRequest([malformed]);

    const result = await safeParseJsonBody(req, boundedBodyTestSchema, { maxSizeBytes: 1024 });
    await expectFailedJsonResult(result, 400, 'INVALID_JSON');
  });

  it('rejects empty or missing request body safely', async () => {
    const missingBodyReq = new NextRequest('http://localhost:3000/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    const missingRes = await safeParseJsonBody(missingBodyReq, boundedBodyTestSchema);
    await expectFailedJsonResult(missingRes, 400, 'INVALID_JSON');

    const emptyStreamReq = createChunkedRequest([]);
    const emptyRes = await safeParseJsonBody(emptyStreamReq, boundedBodyTestSchema);
    await expectFailedJsonResult(emptyRes, 400, 'INVALID_JSON');
  });

  it('handles stream read errors safely without crashing', async () => {
    const failingStream = new ReadableStream<Uint8Array>({
      pull() {
        return Promise.reject(new Error('Simulated socket reset'));
      },
    });
    const req = new NextRequest('http://localhost:3000/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: failingStream,
      duplex: 'half',
    });

    const result = await safeParseJsonBody(req, boundedBodyTestSchema);
    await expectFailedJsonResult(result, 400, 'VALIDATION_ERROR');
  });

  it('rejects oversized collections before invoking Zod element parsing', async () => {
    let elementParseCalls = 0;
    const itemSchema = z.string().refine(() => {
      elementParseCalls += 1;
      return true;
    });
    const collectionSchema = z.object({ items: z.array(itemSchema).max(10) }).strict();

    const oversizedPayload = new TextEncoder().encode(
      JSON.stringify({ items: Array.from({ length: 250 }, () => 123) })
    );
    const req = createChunkedRequest([oversizedPayload]);

    const result = await safeParseJsonBody(req, collectionSchema, { maxSizeBytes: 64 * 1024 });
    expect(elementParseCalls).toBe(0);
    await expectFailedJsonResult(result, 400, 'VALIDATION_ERROR');
  });

  it('rejects excessively nested JSON payloads safely before Zod schema validation', async () => {
    let nested: Record<string, unknown> = { leaf: 'value' };
    for (let depth = 0; depth < 15; depth += 1) {
      nested = { child: nested };
    }
    const payload = new TextEncoder().encode(JSON.stringify(nested));
    const req = createChunkedRequest([payload]);

    const result = await safeParseJsonBody(req, boundedBodyTestSchema, { maxSizeBytes: 64 * 1024 });
    await expectFailedJsonResult(result, 400, 'VALIDATION_ERROR');
  });

  it('enforces strict JSON media-type allowlist with UTF-8 charset and 415 status codes', async () => {
    const validBytes = new TextEncoder().encode(JSON.stringify({ message: 'valid' }));

    for (const accepted of [
      'application/json',
      'application/json; charset=UTF-8',
      'APPLICATION/JSON; CHARSET=utf-8',
      'application/json; charset="UTF-8"',
    ]) {
      const okReq = createChunkedRequest([validBytes], { 'Content-Type': accepted });
      const okRes = await safeParseJsonBody(okReq, boundedBodyTestSchema);
      expect(okRes.success).toBe(true);
    }

    for (const rejected of [
      'text/plain',
      'text/plain;charset=UTF-8',
      'application/xml',
      'application/problem+json',
      'application/json; charset=iso-8859-1',
    ]) {
      const badReq = createChunkedRequest([validBytes], { 'Content-Type': rejected });
      const badRes = await safeParseJsonBody(badReq, boundedBodyTestSchema);
      await expectFailedJsonResult(badRes, 415, 'UNSUPPORTED_MEDIA_TYPE');
    }

    // Missing Content-Type header on streamed request must return 415
    const missingHeaderReq = createChunkedRequest([validBytes], {});
    const missingRes = await safeParseJsonBody(missingHeaderReq, boundedBodyTestSchema);
    await expectFailedJsonResult(missingRes, 415, 'UNSUPPORTED_MEDIA_TYPE');
  });
});
