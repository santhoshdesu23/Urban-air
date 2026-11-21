import { z } from 'zod';

/**
 * Strict numerical coordinate schemas ensuring finite values within geographic boundaries.
 * Latitude must be within [-90, 90].
 * Longitude must be within [-180, 180].
 */
export const latitudeSchema = z
  .number({
    required_error: 'Latitude is required',
    invalid_type_error: 'Latitude must be a number',
  })
  .finite('Latitude must be a finite number')
  .min(-90, 'Latitude must be >= -90')
  .max(90, 'Latitude must be <= 90');

export const longitudeSchema = z
  .number({
    required_error: 'Longitude is required',
    invalid_type_error: 'Longitude must be a number',
  })
  .finite('Longitude must be a finite number')
  .min(-180, 'Longitude must be >= -180')
  .max(180, 'Longitude must be <= 180');

/**
 * Query parameter preprocessors for URL query strings (coercing strings to finite numbers)
 */
export const queryLatitudeSchema = z.preprocess((val) => {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return undefined;
    const num = Number(trimmed);
    return isNaN(num) || !isFinite(num) ? undefined : num;
  }
  return typeof val === 'number' && isFinite(val) ? val : undefined;
}, latitudeSchema);

export const queryLongitudeSchema = z.preprocess((val) => {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return undefined;
    const num = Number(trimmed);
    return isNaN(num) || !isFinite(num) ? undefined : num;
  }
  return typeof val === 'number' && isFinite(val) ? val : undefined;
}, longitudeSchema);

export const locationNameSchema = z
  .string({ required_error: 'Location name is required' })
  .trim()
  .min(1, 'Location name cannot be empty')
  .max(100, 'Location name cannot exceed 100 characters');

export const countrySchema = z
  .string()
  .trim()
  .max(100, 'Country name cannot exceed 100 characters')
  .optional();

export const searchQuerySchema = z
  .string({ required_error: 'Search query is required' })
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

/**
 * Strict schema for UserPlannerProfile
 */
export const plannerProfileSchema = z
  .object({
    lifestyle: z.enum(
      ['student', 'working_professional', 'work_from_home', 'homemaker', 'senior', 'other'],
      { errorMap: () => ({ message: 'Invalid lifestyle value' }) }
    ),
    transport: z.enum(
      ['walking', 'bicycle', 'two_wheeler', 'car', 'public_transit', 'carpool', 'wfh'],
      { errorMap: () => ({ message: 'Invalid transport mode' }) }
    ),
    wakeUpTime: z
      .string()
      .regex(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, 'Invalid wakeUpTime format (HH:MM)')
      .default('06:30'),
    workHoursStart: z
      .string()
      .regex(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, 'Invalid workHoursStart format (HH:MM)')
      .default('09:00'),
    workHoursEnd: z
      .string()
      .regex(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, 'Invalid workHoursEnd format (HH:MM)')
      .default('17:30'),
    typicalCommuteMinutes: z
      .number({ invalid_type_error: 'Commute minutes must be a number' })
      .finite()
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
        errorMap: () => ({ message: 'Invalid householdType' }),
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
 * Browser-supplied environmental measurements are strictly bounded or validated.
 * Latitude and longitude allow the server to fetch authoritative environmental context.
 */
export const assistantRequestSchema = z
  .object({
    message: z
      .string({ required_error: 'Message is required' })
      .trim()
      .min(1, 'Message cannot be empty')
      .max(1000, 'Message cannot exceed 1000 characters'),
    locationName: locationNameSchema.default('Selected Location'),
    lat: latitudeSchema.optional(),
    lon: longitudeSchema.optional(),
    currentAqi: z.number().finite().min(0).max(1000).nullable().optional(),
    dominantPollutant: z.string().trim().max(20).nullable().optional(),
    activeStandard: z.enum(['CPCB', 'US_EPA', 'EUROPEAN']).default('CPCB'),
    lifestyle: z.string().trim().max(50).optional(),
    transport: z.string().trim().max(50).optional(),
    hasSensitiveMembers: z.boolean().optional(),
  })
  .strict();

/**
 * AI Assistant Structured Output validation schema.
 * Defends against invalid or hallucinated structures from AI models before returning to client.
 */
export const assistantStructuredResponseSchema = z
  .object({
    summary: z.string().min(1, 'Summary cannot be empty'),
    aqiContext: z.string().min(1, 'AQI context cannot be empty'),
    recommendedActions: z.array(z.string()).min(1, 'At least one action required'),
    reasons: z.array(z.string()).min(1, 'At least one reason required'),
    personalImpact: z.string().min(1, 'Personal impact cannot be empty'),
    environmentalImpact: z.string().min(1, 'Environmental impact cannot be empty'),
    confidence: z.enum(['High', 'Moderate', 'Low']),
    sources: z.array(z.string()).min(1, 'At least one source required'),
    safetyCaveats: z.array(z.string()).min(1, 'At least one safety caveat required'),
  })
  .strict();

export type AirQualityQueryParams = z.infer<typeof airQualityQuerySchema>;
export type LocationSearchQueryParams = z.infer<typeof locationSearchQuerySchema>;
export type RecommendationsRequestBody = z.infer<typeof recommendationsRequestSchema>;
export type AssistantRequestBody = z.infer<typeof assistantRequestSchema>;
