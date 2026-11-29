import { AirQualityData, GeocodingResult } from '@/types/air-quality';
import { AirQualityProvider } from './provider';
import { OpenMeteoApiResponse } from './open-meteo-time';
import {
  validateAndMapGeocodingResponse,
  validateOpenMeteoResponse,
} from './open-meteo-validation';
import { normalizeOpenMeteoPayload } from './open-meteo-normalize';

export {
  determineModelMetadata,
  isNativeModelTimestep,
  parseTimestampToEpochMs,
  selectLatestEligibleCurrentReading,
} from './open-meteo-time';
export type {
  CurrentSelectionResult,
  OpenMeteoApiResponse,
  OpenMeteoHourlyResponse,
} from './open-meteo-time';
export { sanitizeConcentration, validateOpenMeteoResponse } from './open-meteo-validation';

interface RawCacheEntry {
  raw: OpenMeteoApiResponse;
  expiresAt: number;
}

/**
 * Open-Meteo Copernicus CAMS air quality and geocoding provider implementation.
 */
export class OpenMeteoAirQualityProvider implements AirQualityProvider {
  name = 'Open-Meteo CAMS Atmospheric Engine';
  isModelProvider = true;
  attribution = 'Copernicus Atmosphere Monitoring Service (CAMS) & Open-Meteo';

  // Bounded FIFO cache of raw coordinate payloads with 10-minute TTL
  private readonly cache = new Map<string, RawCacheEntry>();
  private readonly CACHE_TTL_MS = 10 * 60 * 1000;
  private readonly MAX_CACHE_ENTRIES = 200;

  public clearCache(): void {
    this.cache.clear();
  }

  public getCacheSize(): number {
    return this.cache.size;
  }

  private setBoundedCache(key: string, entry: RawCacheEntry): void {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= this.MAX_CACHE_ENTRIES) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }
    this.cache.set(key, entry);
  }

  async searchLocations(query: string): Promise<GeocodingResult[]> {
    const trimmed = query.trim();
    if (!trimmed || trimmed.length < 2) return [];

    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
      trimmed
    )}&count=8&language=en&format=json`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);

    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) {
        throw new Error(`Geocoding failed with status: ${res.status}`);
      }

      const raw: unknown = await res.json();
      return validateAndMapGeocodingResponse(raw);
    } catch (err) {
      console.error('Error fetching geocoding results:', err);
      if (err instanceof Error || err instanceof DOMException) {
        throw err;
      }
      throw new Error('Failed to search locations');
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async fetchAirQuality(
    lat: number,
    lon: number,
    locationName: string,
    country?: string
  ): Promise<AirQualityData> {
    const roundedLat = Number(lat.toFixed(3));
    const roundedLon = Number(lon.toFixed(3));
    const cacheKey = `${roundedLat},${roundedLon}`;

    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return this.normalizeResponse(cached.raw, locationName, country);
    }

    const url = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${roundedLat}&longitude=${roundedLon}&hourly=pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone,us_aqi,european_aqi&timeformat=unixtime&timezone=auto&past_days=1`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 7000);

    let raw: unknown;
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) {
        throw new Error(`Open-Meteo responded with status ${res.status}`);
      }
      raw = await res.json();
    } catch (err) {
      console.error('Failed to fetch from Open-Meteo:', err);
      if (cached) {
        console.warn('[Open-Meteo] Upstream fetch failed; serving stale expired cache entry.', {
          locationName,
          cacheKey,
        });
        return this.normalizeResponse(cached.raw, locationName, country, undefined, {
          fromExpiredCache: true,
        });
      }
      throw new Error('Unable to retrieve air quality data. Please check your network connection.');
    } finally {
      clearTimeout(timeoutId);
    }

    validateOpenMeteoResponse(raw);
    this.setBoundedCache(cacheKey, {
      raw,
      expiresAt: Date.now() + this.CACHE_TTL_MS,
    });

    return this.normalizeResponse(raw, locationName, country);
  }

  public normalizeResponse(
    raw: OpenMeteoApiResponse,
    locationName: string,
    country?: string,
    referenceNowEpoch?: number,
    options?: { fromExpiredCache?: boolean }
  ): AirQualityData {
    validateOpenMeteoResponse(raw);
    return normalizeOpenMeteoPayload(raw, locationName, country, referenceNowEpoch, options);
  }
}
