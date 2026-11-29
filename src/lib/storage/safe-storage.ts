import { z } from 'zod';
import {
  latitudeSchema,
  longitudeSchema,
  locationNameSchema,
  countrySchema,
  checkJsonComplexity,
} from '@/lib/validation/api-schemas';
import { AQIStandard } from '@/types/air-quality';

/**
 * Runtime-validated localStorage wrapper.
 * Safely prevents malformed, corrupted, or outdated browser storage payloads
 * from crashing components or injecting invalid data into state.
 */
export function readValidatedStorage<T>(key: string, schema: z.ZodType<T>, fallback: T): T {
  if (typeof window === 'undefined') {
    return fallback;
  }

  try {
    const raw = globalThis.localStorage.getItem(key);
    if (!raw) {
      return fallback;
    }
    const parsedJson: unknown = JSON.parse(raw);
    const complexityCheck = checkJsonComplexity(parsedJson, {
      maxDepth: 6,
      maxArrayLength: 100,
      maxObjectKeys: 50,
      maxTotalNodes: 1500,
    });
    if (!complexityCheck.ok) {
      console.warn(
        `Stored data for key "${key}" exceeded complexity bounds; reverting to default.`
      );
      return fallback;
    }
    const validated = schema.safeParse(parsedJson);
    if (validated.success) {
      return validated.data;
    }
    console.warn(`Invalid stored data for key "${key}"; reverting to default.`);
    return fallback;
  } catch (err: unknown) {
    console.warn(`Failed to read localStorage key "${key}":`, err);
    return fallback;
  }
}

export function writeSafeStorage<T>(key: string, value: T): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    globalThis.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (err: unknown) {
    console.warn(`Failed to write localStorage key "${key}":`, err);
    return false;
  }
}

export const storedLocationSchema = z.object({
  name: locationNameSchema,
  admin1: z.string().trim().max(100).optional(),
  country: countrySchema.transform((v) => v ?? 'International'),
  latitude: latitudeSchema,
  longitude: longitudeSchema,
});

export const storedStandardSchema: z.ZodType<AQIStandard> = z.enum(['CPCB', 'US_EPA', 'EUROPEAN']);

export const routineProgressSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  completedIds: z.array(z.string().max(64)).max(20),
  skippedIds: z.array(z.string().max(64)).max(20),
});

export const storedIndoorChecklistSchema = z
  .array(
    z.object({
      id: z.string().min(1).max(64),
      label: z.string().max(300),
      category: z.enum(['filtration', 'ventilation', 'sources', 'cleaning']),
      timingHint: z.string().max(100),
      importance: z.enum(['Essential', 'Recommended', 'Good Practice']),
      completed: z.boolean(),
      scientificTip: z.string().max(500),
    })
  )
  .max(50);

export const storedCommunityChallengesSchema = z
  .array(
    z.object({
      id: z.string().min(1).max(64),
      title: z.string().max(200),
      badge: z.string().max(64),
      durationDays: z.number().int().positive(),
      goal: z.string().max(500),
      whyItMatters: z.string().max(1000),
      personalContribution: z.string().max(1000),
      collectiveImpactExplanation: z.string().max(1000),
      category: z.enum(['commute', 'home', 'waste', 'awareness']),
      steps: z
        .array(
          z.object({
            dayNumber: z.number().int().positive(),
            title: z.string().max(200),
            description: z.string().max(1000),
            actionableTip: z.string().max(500),
            completed: z.boolean(),
          })
        )
        .max(30),
    })
  )
  .max(20);

export const impactLogEntrySchema = z.object({
  id: z.string().min(1).max(64),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  baselineMode: z.enum(['petrol_car', 'diesel_car', 'two_wheeler']),
  alternativeMode: z.enum(['metro', 'bus', 'carpool_2p', 'bicycle', 'walking', 'wfh']),
  distanceKm: z.number().min(0).max(500),
  tripsCount: z.number().int().min(1).max(100),
  avoidedKgCO2e: z.number().min(0),
  exposureHoursAvoided: z.number().min(0).max(24),
  locationName: z.string().max(100),
});

export const storedImpactLogSchema = z.array(impactLogEntrySchema).max(60);
