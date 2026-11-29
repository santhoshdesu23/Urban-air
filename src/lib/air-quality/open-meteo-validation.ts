import { GeocodingResult } from '@/types/air-quality';
import { OpenMeteoApiResponse } from './open-meteo-time';

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validates and sanitizes numeric concentration and AQI values.
 * Returns null if the value is null, undefined, empty string, NaN, non-finite, or negative.
 * Preserves legitimate 0 values.
 */
export function sanitizeConcentration(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'string' && val.trim() === '') return null;
  const num = Number(val);
  if (Number.isNaN(num) || !Number.isFinite(num) || num < 0) return null;
  return num;
}

/**
 * Converts Open-Meteo carbon monoxide values from µg/m³ to mg/m³ (CPCB standard unit).
 */
export function convertCoUgToMg(rawCoUg: number | null | undefined): number | null {
  const sanitized = sanitizeConcentration(rawCoUg);
  return sanitized === null ? null : Number((sanitized / 1000).toFixed(2));
}

/**
 * Validates the raw Open-Meteo API response structure at runtime.
 */
export function validateOpenMeteoResponse(raw: unknown): asserts raw is OpenMeteoApiResponse {
  if (!isPlainRecord(raw)) {
    throw new TypeError('Malformed air quality response: expected JSON object.');
  }

  const hourly = raw.hourly;

  if (!isPlainRecord(hourly)) {
    throw new TypeError('Malformed air quality response: missing "hourly" series object.');
  }

  if (!Array.isArray(hourly.time)) {
    throw new TypeError('Malformed air quality response: missing or invalid "time" array.');
  }

  if (hourly.time.length === 0) {
    throw new Error('Air quality provider returned an empty time series.');
  }
}

function parseGeocodingEntry(entry: unknown): GeocodingResult | null {
  if (!isPlainRecord(entry)) {
    return null;
  }

  const { id, name, latitude, longitude, country, elevation, admin1, country_code } = entry;

  if (
    typeof id !== 'number' ||
    !Number.isFinite(id) ||
    typeof name !== 'string' ||
    typeof latitude !== 'number' ||
    !Number.isFinite(latitude) ||
    typeof longitude !== 'number' ||
    !Number.isFinite(longitude) ||
    typeof country !== 'string'
  ) {
    return null;
  }

  return {
    id,
    name,
    latitude,
    longitude,
    elevation: typeof elevation === 'number' && Number.isFinite(elevation) ? elevation : undefined,
    admin1: typeof admin1 === 'string' ? admin1 : undefined,
    country,
    countryCode: typeof country_code === 'string' ? country_code : undefined,
  };
}

/**
 * Validates raw Open-Meteo geocoding payload and maps valid location entries.
 */
export function validateAndMapGeocodingResponse(raw: unknown): GeocodingResult[] {
  if (!isPlainRecord(raw)) {
    throw new TypeError('Invalid geocoding response: expected JSON object');
  }

  const results = raw.results;
  if (results === undefined || results === null) {
    return [];
  }
  if (!Array.isArray(results)) {
    throw new TypeError('Invalid geocoding response: "results" must be an array');
  }

  return results.map(parseGeocodingEntry).filter((item): item is GeocodingResult => item !== null);
}
