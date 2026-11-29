import type { JSONSchema7, jsonSchema as aiJsonSchema } from 'ai';
import { z } from 'zod';
import type { AssistantStructuredResponse } from '@/types/assistant';

function numberParamError(
  requiredMessage: string,
  nonFiniteMessage: string,
  invalidTypeMessage: string
) {
  return (issue: { input: unknown }) => {
    if (issue.input === undefined) return requiredMessage;
    if (typeof issue.input === 'number') return nonFiniteMessage;
    return invalidTypeMessage;
  };
}

function stringParamError(requiredMessage: string, invalidTypeMessage: string) {
  return (issue: { input: unknown }) =>
    issue.input === undefined ? requiredMessage : invalidTypeMessage;
}

/**
 * Strict numerical coordinate schemas ensuring finite values within geographic boundaries.
 * Latitude must be within [-90, 90].
 * Longitude must be within [-180, 180].
 */
export const latitudeSchema = z
  .number({
    error: numberParamError(
      'Latitude is required',
      'Latitude must be a finite number',
      'Latitude must be a number'
    ),
  })
  .min(-90, 'Latitude must be >= -90')
  .max(90, 'Latitude must be <= 90');

export const longitudeSchema = z
  .number({
    error: numberParamError(
      'Longitude is required',
      'Longitude must be a finite number',
      'Longitude must be a number'
    ),
  })
  .min(-180, 'Longitude must be >= -180')
  .max(180, 'Longitude must be <= 180');

/**
 * Query parameter preprocessor for URL query strings (coercing strings to finite numbers).
 */
function coerceQueryCoordinate(val: unknown): number | undefined {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return undefined;
    const num = Number(trimmed);
    return Number.isNaN(num) || !Number.isFinite(num) ? undefined : num;
  }
  return typeof val === 'number' && Number.isFinite(val) ? val : undefined;
}

export const queryLatitudeSchema = z.preprocess(coerceQueryCoordinate, latitudeSchema);

export const queryLongitudeSchema = z.preprocess(coerceQueryCoordinate, longitudeSchema);

export const locationNameSchema = z
  .string({
    error: stringParamError('Location name is required', 'Location name must be a string'),
  })
  .trim()
  .min(1, 'Location name cannot be empty')
  .max(100, 'Location name cannot exceed 100 characters');

export const countrySchema = z
  .string()
  .trim()
  .max(100, 'Country name cannot exceed 100 characters')
  .optional();

export const searchQuerySchema = z
  .string({
    error: stringParamError('Search query is required', 'Search query must be a string'),
  })
  .trim()
  .min(2, 'Search query must be between 2 and 100 characters.')
  .max(100, 'Search query must be between 2 and 100 characters.');

/**
 * Query parameters schema for GET /api/air-quality
 */
export const airQualityQuerySchema = z
  .object({
    lat: queryLatitudeSchema,
    lon: queryLongitudeSchema,
    name: locationNameSchema.default('Selected Location'),
    country: countrySchema,
  })
  .strict();

/**
 * Query parameters schema for GET /api/location/search
 */
export const locationSearchQuerySchema = z
  .object({
    q: searchQuerySchema,
  })
  .strict();

const TIME_24H_REGEX = /^([0-1]?\d|2[0-3]):[0-5]\d$/;

/**
 * Strict schema for UserPlannerProfile
 */
export const plannerProfileSchema = z
  .object({
    lifestyle: z.enum(
      ['student', 'working_professional', 'work_from_home', 'homemaker', 'senior', 'other'],
      { error: () => 'Invalid lifestyle value' }
    ),
    transport: z.enum(
      ['walking', 'bicycle', 'two_wheeler', 'car', 'public_transit', 'carpool', 'wfh'],
      { error: () => 'Invalid transport mode' }
    ),
    wakeUpTime: z
      .string()
      .regex(TIME_24H_REGEX, 'Invalid wakeUpTime format (HH:MM)')
      .default('06:30'),
    workHoursStart: z
      .string()
      .regex(TIME_24H_REGEX, 'Invalid workHoursStart format (HH:MM)')
      .default('09:00'),
    workHoursEnd: z
      .string()
      .regex(TIME_24H_REGEX, 'Invalid workHoursEnd format (HH:MM)')
      .default('17:30'),
    typicalCommuteMinutes: z
      .number({ error: () => 'Commute minutes must be a number' })
      .int()
      .min(0, 'Commute duration cannot be negative')
      .max(360, 'Commute duration cannot exceed 360 minutes')
      .default(40),
    exercisePreference: z.enum([
      'morning_outdoor',
      'morning_indoor',
      'evening_outdoor',
      'evening_indoor',
      'none',
    ]),
    householdType: z
      .enum(['individual', 'family'], {
        error: () => 'Invalid householdType',
      })
      .default('family'),
    hasChildren: z.boolean().default(false),
    hasSeniors: z.boolean().default(false),
    hasSensitiveMembers: z.boolean().default(false),
    hasAirPurifier: z.boolean().default(false),
    hasKitchenExhaust: z.boolean().default(true),
    windowsFrequentlyOpened: z.boolean().default(true),
    cookingFuel: z
      .enum(['lpg_gas', 'electric_induction', 'traditional_biomass', 'other'])
      .default('lpg_gas'),
    homeSizeCategory: z.enum(['compact', 'medium', 'spacious']).default('medium'),
    budgetTier: z.enum(['no_cost', 'low_cost', 'moderate_budget']).default('low_cost'),
  })
  .strict();

/**
 * Recommendations request schema.
 * Replaces earlier unconstrained `airQuality: z.any()`.
 * Server is authoritative: requires coordinates so server fetches verified environmental data.
 */
export const recommendationsRequestSchema = z
  .object({
    profile: plannerProfileSchema,
    lat: latitudeSchema,
    lon: longitudeSchema,
    locationName: locationNameSchema.default('Selected Location'),
    country: countrySchema,
  })
  .strict();

/**
 * Assistant chat request schema.
 * Client-submitted AQI or pollutant readings are strictly rejected;
 * the server resolves authoritative environmental context from latitude and longitude.
 * Both coordinates must be provided together, or both omitted for general questions.
 */
export const assistantRequestSchema = z
  .object({
    message: z
      .string({
        error: stringParamError('Message is required', 'Message must be a string'),
      })
      .trim()
      .min(1, 'Message cannot be empty')
      .max(1000, 'Message cannot exceed 1000 characters'),
    locationName: locationNameSchema.default('Selected Location'),
    lat: latitudeSchema.optional(),
    lon: longitudeSchema.optional(),
    activeStandard: z.enum(['CPCB', 'US_EPA', 'EUROPEAN']).default('CPCB'),
    lifestyle: z.string().trim().max(50).optional(),
    transport: z.string().trim().max(50).optional(),
    hasSensitiveMembers: z.boolean().optional(),
  })
  .strict()
  .refine(
    (data) =>
      (data.lat !== undefined && data.lon !== undefined) ||
      (data.lat === undefined && data.lon === undefined),
    {
      message: 'Both latitude and longitude must be provided together, or both omitted',
      path: ['lat'],
    }
  );

export interface JsonComplexityLimits {
  maxDepth: number;
  maxArrayLength: number;
  maxObjectKeys: number;
  maxTotalNodes: number;
}

const DEFAULT_JSON_LIMITS: JsonComplexityLimits = {
  maxDepth: 8,
  maxArrayLength: 100,
  maxObjectKeys: 100,
  maxTotalNodes: 1500,
};

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function enqueueContainerChildren(
  node: object,
  depth: number,
  limits: JsonComplexityLimits,
  stack: Array<{ value: unknown; depth: number }>
): { ok: true } | { ok: false; reason: string } {
  if (Array.isArray(node)) {
    if (node.length > limits.maxArrayLength) {
      return { ok: false, reason: 'Array length exceeds maximum allowed bound' };
    }
    for (const item of node) {
      stack.push({ value: item, depth: depth + 1 });
    }
    return { ok: true };
  }

  if (!isPlainRecord(node)) {
    return { ok: true };
  }

  const entries = Object.entries(node);
  if (entries.length > limits.maxObjectKeys) {
    return { ok: false, reason: 'Object key count exceeds maximum allowed bound' };
  }
  for (const [, entryValue] of entries) {
    stack.push({ value: entryValue, depth: depth + 1 });
  }
  return { ok: true };
}

function resolveComplexityLimits(overrides?: Partial<JsonComplexityLimits>): JsonComplexityLimits {
  return {
    maxDepth: overrides?.maxDepth ?? DEFAULT_JSON_LIMITS.maxDepth,
    maxArrayLength: overrides?.maxArrayLength ?? DEFAULT_JSON_LIMITS.maxArrayLength,
    maxObjectKeys: overrides?.maxObjectKeys ?? DEFAULT_JSON_LIMITS.maxObjectKeys,
    maxTotalNodes: overrides?.maxTotalNodes ?? DEFAULT_JSON_LIMITS.maxTotalNodes,
  };
}

/**
 * Iterative pre-validation guard that rejects oversized arrays, excessive keys,
 * deep nesting, and large node graphs before Zod traverses collections.
 * Mitigates memory exhaustion vectors (including Zod GHSA-mrhx-c7xc-m3w5 on v3.x)
 * without claiming to replace an upstream validator upgrade.
 */
export function checkJsonComplexity(
  value: unknown,
  overrides?: Partial<JsonComplexityLimits>
): { ok: true } | { ok: false; reason: string } {
  const limits = resolveComplexityLimits(overrides);

  const stack: Array<{ value: unknown; depth: number }> = [{ value, depth: 0 }];
  const visited = new WeakSet<object>();
  let totalNodes = 0;

  while (stack.length > 0) {
    const entry = stack.pop();
    if (!entry) break;
    totalNodes += 1;
    if (totalNodes > limits.maxTotalNodes) {
      return { ok: false, reason: 'JSON node count exceeds maximum allowed bound' };
    }
    if (entry.depth > limits.maxDepth) {
      return { ok: false, reason: 'JSON nesting depth exceeds maximum allowed bound' };
    }

    const current = entry.value;
    if (typeof current !== 'object' || current === null || visited.has(current)) {
      continue;
    }
    visited.add(current);

    const stepResult = enqueueContainerChildren(current, entry.depth, limits, stack);
    if (!stepResult.ok) {
      return stepResult;
    }
  }

  return { ok: true };
}

/**
 * AI Assistant Structured Output validation schema.
 * Defends against invalid or hallucinated structures from AI models before returning to client.
 * Explicit array upper bounds guard against oversized collection parsing.
 */
export const assistantStructuredResponseSchema = z
  .object({
    summary: z.string().min(1, 'Summary cannot be empty'),
    aqiContext: z.string().min(1, 'AQI context cannot be empty'),
    recommendedActions: z
      .array(z.string())
      .min(1, 'At least one action required')
      .max(20, 'Recommended actions exceed maximum count'),
    reasons: z
      .array(z.string())
      .min(1, 'At least one reason required')
      .max(20, 'Reasons exceed maximum count'),
    personalImpact: z.string().min(1, 'Personal impact cannot be empty'),
    environmentalImpact: z.string().min(1, 'Environmental impact cannot be empty'),
    confidence: z.enum(['High', 'Moderate', 'Low']),
    sources: z
      .array(z.string())
      .min(1, 'At least one source required')
      .max(20, 'Sources exceed maximum count'),
    safetyCaveats: z
      .array(z.string())
      .min(1, 'At least one safety caveat required')
      .max(20, 'Safety caveats exceed maximum count'),
  })
  .strict();

export const ASSISTANT_OUTPUT_COMPLEXITY_LIMITS: JsonComplexityLimits = {
  maxDepth: 4,
  maxArrayLength: 20,
  maxObjectKeys: 20,
  maxTotalNodes: 250,
};

/**
 * Draft-07 JSON Schema sent to LLM providers (Google Gemini, OpenAI, and AI Gateway).
 * Omits unsupported OpenAI strict-mode length/count keywords (`minLength`, `minItems`,
 * `maxItems`) on the wire schema while keeping those strict bounds in Zod validation.
 */
export const ASSISTANT_RESPONSE_JSON_SCHEMA: JSONSchema7 = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  type: 'object',
  properties: {
    summary: { type: 'string' },
    aqiContext: { type: 'string' },
    recommendedActions: { type: 'array', items: { type: 'string' } },
    reasons: { type: 'array', items: { type: 'string' } },
    personalImpact: { type: 'string' },
    environmentalImpact: { type: 'string' },
    confidence: { type: 'string', enum: ['High', 'Moderate', 'Low'] },
    sources: { type: 'array', items: { type: 'string' } },
    safetyCaveats: { type: 'array', items: { type: 'string' } },
  },
  required: [
    'summary',
    'aqiContext',
    'recommendedActions',
    'reasons',
    'personalImpact',
    'environmentalImpact',
    'confidence',
    'sources',
    'safetyCaveats',
  ],
  additionalProperties: false,
};

/**
 * Validates untrusted AI structured output by running structural complexity checks
 * first, then invoking Zod validation only when complexity bounds pass.
 */
export function validateAssistantStructuredOutput(
  value: unknown
): { success: true; data: AssistantStructuredResponse } | { success: false; error: Error } {
  const complexityCheck = checkJsonComplexity(value, ASSISTANT_OUTPUT_COMPLEXITY_LIMITS);
  if (!complexityCheck.ok) {
    return {
      success: false,
      error: new Error(complexityCheck.reason),
    };
  }

  const parsed = assistantStructuredResponseSchema.safeParse(value);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error,
    };
  }

  return {
    success: true,
    data: parsed.data,
  };
}

/**
 * Builds an AI SDK v6 JSON Schema wrapper whose validation callback executes
 * `checkJsonComplexity` before Zod parses any generated structured output.
 */
export function createAssistantOutputSchema(jsonSchemaFactory: typeof aiJsonSchema) {
  return jsonSchemaFactory<AssistantStructuredResponse>(ASSISTANT_RESPONSE_JSON_SCHEMA, {
    validate: (value) => {
      const validated = validateAssistantStructuredOutput(value);
      return validated.success
        ? { success: true, value: validated.data }
        : { success: false, error: validated.error };
    },
  });
}

export type AirQualityQueryParams = z.infer<typeof airQualityQuerySchema>;
export type LocationSearchQueryParams = z.infer<typeof locationSearchQuerySchema>;
export type RecommendationsRequestBody = z.infer<typeof recommendationsRequestSchema>;
export type AssistantRequestBody = z.infer<typeof assistantRequestSchema>;
export type AssistantStructuredResponseOutput = z.infer<typeof assistantStructuredResponseSchema>;
