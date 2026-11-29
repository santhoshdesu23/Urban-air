import { z } from 'zod';
import {
  assistantStructuredResponseSchema,
  latitudeSchema,
  longitudeSchema,
} from '@/lib/validation/api-schemas';
import type { AirQualityData, GeocodingResult } from '@/types/air-quality';
import type { AssistantChatRequest, AssistantStructuredResponse } from '@/types/assistant';

const DEFAULT_API_TIMEOUT_MS = 12_000;
const ASSISTANT_API_TIMEOUT_MS = 28_000;
const MAX_SAFE_ERROR_LENGTH = 240;

const dominantPollutantEnum = z.enum(['PM2.5', 'PM10', 'NO2', 'SO2', 'CO', 'O3']);
const aqiStandardEnum = z.enum(['CPCB', 'US_EPA', 'EUROPEAN']);

const pollutantMeasurementSchema = z.object({
  code: dominantPollutantEnum,
  name: z.string(),
  value: z.number().nullable(),
  averagedValue: z.number().nullable().optional(),
  averagingPeriodHours: z.number().optional(),
  validHoursCount: z.number().optional(),
  nativeModelSampleCount: z.number().optional(),
  interpolatedSampleCount: z.number().optional(),
  coverageDurationHours: z.number().optional(),
  isStationObservation: z.boolean().optional(),
  requiredMinHours: z.number().optional(),
  coverageRatio: z.number().optional(),
  isSufficientCoverage: z.boolean().optional(),
  windowStart: z.string().nullable().optional(),
  windowEnd: z.string().nullable().optional(),
  unit: z.string(),
  subIndex: z.number().nullable(),
  category: z.string().nullable().optional(),
  safeLimit: z.number(),
  standardName: z.string(),
  isAvailable: z.boolean(),
});

const hourlyForecastPointSchema = z.object({
  time: z.string(),
  timeEpochMs: z.number().optional(),
  hourFormatted: z.string(),
  dateFormatted: z.string().optional(),
  isInterpolated: z.boolean().optional(),
  isNativeModelStep: z.boolean().optional(),
  cpcbAqi: z.number().nullable(),
  usAqi: z.number().nullable(),
  europeanAqi: z.number().nullable(),
  pm25: z.number().nullable(),
  pm10: z.number().nullable(),
  no2: z.number().nullable(),
  so2: z.number().nullable(),
  co: z.number().nullable(),
  o3: z.number().nullable(),
  pm25Averaged: z.number().nullable().optional(),
  pm10Averaged: z.number().nullable().optional(),
  dominantPollutant: dominantPollutantEnum.nullable(),
  isFavorableForOutdoor: z.boolean().nullable(),
  isSufficientData: z.boolean(),
  coverageHours: z.number().optional(),
  nativeModelSampleCount: z.number().optional(),
});

const dailyOutlookPointSchema = z.object({
  date: z.string(),
  dayOfWeek: z.string(),
  minAqi: z.number().nullable(),
  maxAqi: z.number().nullable(),
  avgAqi: z.number().nullable(),
  category: z.string(),
  dominantPollutant: dominantPollutantEnum.nullable(),
  highRiskPeriod: z.string().nullable(),
  bestActivityWindow: z.string().nullable(),
  isAvailable: z.boolean(),
  validHoursCount: z.number().optional(),
  nativeModelSampleCount: z.number().optional(),
  coverageDurationHours: z.number().optional(),
});

function createStandardEntrySchema<TCat extends z.ZodType>(categorySchema: TCat) {
  return z.object({
    aqi: z.number().nullable(),
    category: categorySchema,
    isAvailable: z.boolean().optional(),
    isSufficientData: z.boolean().optional(),
    sourceLabel: z.string().optional(),
    averagingPeriodDescription: z.string().optional(),
    calculationMethod: z.string().optional(),
  });
}

export const airQualityDataResponseSchema: z.ZodType<AirQualityData> = z.object({
  location: z.object({
    name: z.string(),
    admin1: z.string().optional(),
    country: z.string(),
    countryCode: z.string().optional(),
    latitude: z.number(),
    longitude: z.number(),
    timezone: z.string().optional(),
    utcOffsetSeconds: z.number().optional(),
  }),
  timestamp: z.string(),
  timestampEpochMs: z.number().optional(),
  retrievedAt: z.string(),
  modelAgeMinutes: z.number().optional(),
  isStale: z.boolean().optional(),
  isModelEstimate: z.boolean(),
  modelMeta: z
    .object({
      modelName: z.string(),
      domain: z.enum(['cams_global', 'cams_europe', 'other']),
      geographicDomain: z.string(),
      spatialResolution: z.string(),
      nativeTemporalResolutionSeconds: z.number(),
      apiOutputIntervalSeconds: z.number(),
      isHourlyInterpolated: z.boolean(),
      modelInitTimestamp: z.string().nullable().optional(),
      lastUpdateTimestamp: z.string().nullable().optional(),
      updateIntervalHours: z.number().optional(),
      attribution: z.string(),
      provenanceNote: z.string(),
    })
    .optional(),
  provider: z.object({
    name: z.string(),
    attribution: z.string(),
    modelInfo: z.string(),
  }),
  activeStandard: aqiStandardEnum,
  current: z.object({
    aqi: z.number().nullable(),
    category: z.string(),
    colorHex: z.string(),
    badgeVariant: z.enum(['good', 'satisfactory', 'moderate', 'poor', 'veryPoor', 'severe']),
    dominantPollutant: dominantPollutantEnum.nullable(),
    healthImplication: z.string(),
    cautiousAdvisory: z.string(),
    isSufficientData: z.boolean(),
    dataStatus: z.enum(['available', 'insufficient_data', 'unavailable', 'stale']),
    sourceLabel: z.string().optional(),
    averagingSummary: z.string().optional(),
    pollutants: z.object({
      'PM2.5': pollutantMeasurementSchema,
      PM10: pollutantMeasurementSchema,
      NO2: pollutantMeasurementSchema,
      SO2: pollutantMeasurementSchema,
      CO: pollutantMeasurementSchema,
      O3: pollutantMeasurementSchema,
    }),
    standardBreakdown: z.object({
      cpcb: createStandardEntrySchema(
        z.enum([
          'Good',
          'Satisfactory',
          'Moderate',
          'Poor',
          'Very Poor',
          'Severe',
          'Insufficient Data',
        ])
      ),
      usEpa: createStandardEntrySchema(
        z.enum([
          'Good',
          'Moderate',
          'Unhealthy for Sensitive Groups',
          'Unhealthy',
          'Very Unhealthy',
          'Hazardous',
          'Unavailable',
        ])
      ),
      european: createStandardEntrySchema(
        z.enum(['Good', 'Fair', 'Moderate', 'Poor', 'Very Poor', 'Extremely Poor', 'Unavailable'])
      ),
    }),
  }),
  forecast: z.object({
    hourly: z.array(hourlyForecastPointSchema),
    daily: z.array(dailyOutlookPointSchema),
    bestOutdoorWindow: z
      .object({
        startEpochMs: z.number().optional(),
        endEpochMs: z.number().optional(),
        start: z.string(),
        end: z.string(),
        aqi: z.number(),
        recommendation: z.string(),
        isLowPollutionPeriod: z.boolean().optional(),
      })
      .nullable(),
    highestRiskPeriod: z
      .object({
        startEpochMs: z.number().optional(),
        endEpochMs: z.number().optional(),
        start: z.string(),
        end: z.string(),
        aqi: z.number(),
        pollutant: dominantPollutantEnum.nullable(),
        warning: z.string(),
      })
      .nullable(),
  }),
  summaryText: z.string(),
});

export interface AssistantApiResponse {
  structuredResponse: AssistantStructuredResponse;
  isDeterministicFallback?: boolean;
  providerNotice?: string;
  provider?: string;
  model?: string;
}

export const assistantApiResponseSchema: z.ZodType<AssistantApiResponse> = z.object({
  structuredResponse: assistantStructuredResponseSchema,
  isDeterministicFallback: z.boolean().optional(),
  providerNotice: z.string().optional(),
  provider: z.string().optional(),
  model: z.string().optional(),
});

export const geocodingItemSchema: z.ZodType<GeocodingResult> = z.object({
  id: z.number(),
  name: z.string(),
  latitude: latitudeSchema,
  longitude: longitudeSchema,
  elevation: z.number().optional(),
  admin1: z.string().optional(),
  country: z.string(),
  countryCode: z.string().optional(),
});

export const locationSearchResponseSchema = z.object({
  results: z.array(geocodingItemSchema),
});

const apiErrorPayloadSchema = z.object({
  error: z.string().optional(),
  code: z.string().optional(),
});

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly isTimeout: boolean;

  constructor(
    message: string,
    options: Readonly<{ status: number; code?: string; isTimeout?: boolean }>
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = options.status;
    this.code = options.code ?? 'API_CLIENT_ERROR';
    this.isTimeout = options.isTimeout ?? false;
  }
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

function isUnsafeServerDetail(text: string): boolean {
  return (
    text.includes('\n    at ') ||
    text.includes('TypeError:') ||
    text.includes('SyntaxError:') ||
    text.includes('ReferenceError:') ||
    text.includes('ECONNREFUSED')
  );
}

function sanitizeClientErrorMessage(raw: string | undefined, status: number): string {
  const fallback = `Request failed (HTTP ${status}). Please try again.`;
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_SAFE_ERROR_LENGTH || isUnsafeServerDetail(trimmed)) {
    return fallback;
  }
  return trimmed;
}

async function readResponseJsonSafely(
  response: Response
): Promise<{ ok: true; data: unknown } | { ok: false }> {
  if (typeof response.text === 'function') {
    const rawText = await response.text();
    if (!rawText.trim()) {
      return { ok: false };
    }
    try {
      return { ok: true, data: JSON.parse(rawText) };
    } catch {
      return { ok: false };
    }
  }
  try {
    return { ok: true, data: await response.json() };
  } catch {
    return { ok: false };
  }
}

async function parseErrorResponse(response: Response): Promise<ApiClientError> {
  const parsedBody = await readResponseJsonSafely(response);
  if (!parsedBody.ok) {
    return new ApiClientError(`Request failed (HTTP ${response.status}). Please try again.`, {
      status: response.status,
      code: 'HTTP_ERROR',
    });
  }

  const errShape = apiErrorPayloadSchema.safeParse(parsedBody.data);
  if (!errShape.success) {
    return new ApiClientError(`Request failed (HTTP ${response.status}). Please try again.`, {
      status: response.status,
      code: 'HTTP_ERROR',
    });
  }

  return new ApiClientError(sanitizeClientErrorMessage(errShape.data.error, response.status), {
    status: response.status,
    code: errShape.data.code ?? 'HTTP_ERROR',
  });
}

function createAbortControllerWithTimeout(callerSignal?: AbortSignal, timeoutMs?: number) {
  const controller = new AbortController();
  let timedOut = false;

  const onCallerAbort = () => {
    controller.abort(callerSignal?.reason);
  };

  if (callerSignal) {
    callerSignal.addEventListener('abort', onCallerAbort, { once: true });
  }

  const timerId =
    timeoutMs !== undefined && timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : undefined;

  return {
    signal: controller.signal,
    hasTimedOut: () => timedOut,
    cleanup: () => {
      if (timerId !== undefined) clearTimeout(timerId);
      callerSignal?.removeEventListener('abort', onCallerAbort);
    },
  };
}

export interface RequestValidatedJsonOptions<T> {
  url: string;
  schema: z.ZodType<T>;
  method?: 'GET' | 'POST';
  body?: unknown;
  signal?: AbortSignal;
  timeoutMs?: number;
}

function mapThrownRequestError(
  err: unknown,
  callerSignal: AbortSignal | undefined,
  hasTimedOut: () => boolean
): never {
  if (callerSignal?.aborted) {
    throw new DOMException('The operation was aborted.', 'AbortError');
  }
  if (hasTimedOut()) {
    throw new ApiClientError('Request timed out. Please try again.', {
      status: 408,
      code: 'REQUEST_TIMEOUT',
      isTimeout: true,
    });
  }
  if (isAbortError(err)) {
    throw err;
  }
  if (err instanceof ApiClientError) {
    throw err;
  }
  throw new ApiClientError('Network request failed. Please check your connection.', {
    status: 0,
    code: 'NETWORK_ERROR',
  });
}

export async function requestValidatedJson<T>(
  options: Readonly<RequestValidatedJsonOptions<T>>
): Promise<T> {
  const { url, schema, method = 'GET', body, signal: callerSignal, timeoutMs } = options;
  if (callerSignal?.aborted) {
    throw new DOMException('The operation was aborted.', 'AbortError');
  }

  const linked = createAbortControllerWithTimeout(callerSignal, timeoutMs);
  let response: Response;
  let parsedJson: { ok: true; data: unknown } | { ok: false };
  try {
    response = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: linked.signal,
    });

    if (callerSignal?.aborted) {
      throw new DOMException('The operation was aborted.', 'AbortError');
    }

    if (!response.ok) {
      throw await parseErrorResponse(response);
    }

    parsedJson = await readResponseJsonSafely(response);
  } catch (err: unknown) {
    mapThrownRequestError(err, callerSignal, linked.hasTimedOut);
  } finally {
    linked.cleanup();
  }

  if (callerSignal?.aborted) {
    throw new DOMException('The operation was aborted.', 'AbortError');
  }

  if (!parsedJson.ok) {
    throw new ApiClientError('Received invalid JSON from server.', {
      status: response.status,
      code: 'INVALID_JSON',
    });
  }

  const validated = schema.safeParse(parsedJson.data);
  if (!validated.success) {
    throw new ApiClientError('Received unexpected data format from server.', {
      status: response.status,
      code: 'INVALID_RESPONSE_SHAPE',
    });
  }

  return validated.data;
}

export async function fetchAirQualityForLocation(
  loc: Readonly<{ latitude: number; longitude: number; name: string; country: string }>,
  signal?: AbortSignal,
  timeoutMs: number = DEFAULT_API_TIMEOUT_MS
): Promise<AirQualityData> {
  const url = `/api/air-quality?lat=${loc.latitude}&lon=${loc.longitude}&name=${encodeURIComponent(
    loc.name
  )}&country=${encodeURIComponent(loc.country)}`;
  return requestValidatedJson({
    url,
    schema: airQualityDataResponseSchema,
    signal,
    timeoutMs,
  });
}

export async function fetchLocationSuggestions(
  trimmedQuery: string,
  signal?: AbortSignal,
  timeoutMs: number = DEFAULT_API_TIMEOUT_MS
): Promise<GeocodingResult[]> {
  const url = `/api/location/search?q=${encodeURIComponent(trimmedQuery)}`;
  const payload = await requestValidatedJson({
    url,
    schema: locationSearchResponseSchema,
    signal,
    timeoutMs,
  });
  return payload.results;
}

export type AssistantClientRequest = Omit<AssistantChatRequest, 'currentAqi' | 'dominantPollutant'>;

export async function fetchAssistantAdvice(
  payload: Readonly<AssistantClientRequest>,
  signal?: AbortSignal,
  timeoutMs: number = ASSISTANT_API_TIMEOUT_MS
): Promise<AssistantApiResponse> {
  return requestValidatedJson({
    url: '/api/assistant',
    method: 'POST',
    body: payload,
    schema: assistantApiResponseSchema,
    signal,
    timeoutMs,
  });
}
