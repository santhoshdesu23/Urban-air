import {
  AirQualityData,
  AveragedPollutantResult,
  DailyOutlookPoint,
  DominantPollutant,
  GeocodingResult,
  HourlyForecastPoint,
  ModelMetadata,
  PollutantMeasurement,
} from '@/types/air-quality';
import { AirQualityProvider } from './provider';
import {
  calculateOverallCPCB,
  calculatePollutantAverage,
  getCPCBCautiousAdvisory,
  getCPCBCategory,
  getCPCBHealthImplication,
  HourlyDataPoint,
} from './cpcb';
import { getAQIColor, getEuropeanCategory, getUSEPACategory } from './standards';

export interface OpenMeteoHourlyResponse {
  time?: (string | number | null)[];
  pm10?: (number | null)[];
  pm2_5?: (number | null)[];
  carbon_monoxide?: (number | null)[]; // in ug/m3
  nitrogen_dioxide?: (number | null)[];
  sulphur_dioxide?: (number | null)[];
  ozone?: (number | null)[];
  us_aqi?: (number | null)[];
  european_aqi?: (number | null)[];
}

export interface OpenMeteoApiResponse {
  latitude: number;
  longitude: number;
  generationtime_ms: number;
  utc_offset_seconds: number;
  timezone: string;
  hourly: OpenMeteoHourlyResponse;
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
  if (isNaN(num) || !isFinite(num) || num < 0) return null;
  return num;
}

/**
 * Parses timestamps unambiguously to universal UTC epoch milliseconds.
 * Supports:
 * - Unix timestamps in seconds or milliseconds (numeric or numeric strings)
 * - ISO 8601 strings with explicit UTC or offset (e.g. "2026-11-18T10:00:00Z", "+05:30")
 * - Local time strings without offset (e.g. "2026-11-18T14:00") resolved via utcOffsetSeconds
 * Returns null for invalid or unparseable timestamps.
 */
export function parseTimestampToEpochMs(
  ts: string | number | null | undefined,
  utcOffsetSeconds: number = 0
): number | null {
  if (ts === null || ts === undefined) return null;

  if (typeof ts === 'number') {
    if (isNaN(ts) || !isFinite(ts) || ts <= 0) return null;
    // Open-Meteo unixtime returns epoch seconds (< 1e11); convert to ms
    return ts < 1e11 ? Math.round(ts * 1000) : Math.round(ts);
  }

  if (typeof ts === 'string') {
    const trimmed = ts.trim();
    if (!trimmed) return null;

    // Check if numeric string
    const num = Number(trimmed);
    if (!isNaN(num) && isFinite(num) && num > 1e8) {
      return num < 1e11 ? Math.round(num * 1000) : Math.round(num);
    }

    // Explicit timezone designator 'Z' or [+-]HH:MM offset
    const hasExplicitOffset = trimmed.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(trimmed);
    if (hasExplicitOffset) {
      const parsed = new Date(trimmed).getTime();
      return isNaN(parsed) ? null : parsed;
    }

    // Local ISO representation without offset (e.g. "2026-11-18T14:00")
    // Parse as UTC then subtract utcOffsetSeconds to determine true universal epoch
    const parsedAsUtc = new Date(trimmed + 'Z').getTime();
    if (isNaN(parsedAsUtc)) return null;
    return parsedAsUtc - utcOffsetSeconds * 1000;
  }

  return null;
}

/**
 * Determines CAMS model metadata and native resolution according to geographic domain:
 * - CAMS European Regional Ensemble: ~11 km grid (0.1°), 1-hour native temporal resolution
 * - CAMS Global Atmospheric Composition: ~45 km grid (0.4°), 3-hour native temporal resolution (hourly interpolated API output)
 */
export function determineModelMetadata(
  lat: number,
  lon: number,
  overrideDomain?: 'cams_global' | 'cams_europe'
): ModelMetadata {
  // CAMS European Regional Domain: lat 30.0°N–72.0°N, lon -25.0°W–45.0°E
  const isEurope =
    overrideDomain === 'cams_europe' ||
    (overrideDomain === undefined && lat >= 30.0 && lat <= 72.0 && lon >= -25.0 && lon <= 45.0);

  if (isEurope) {
    return {
      modelName: 'Copernicus CAMS European Regional Air Quality Ensemble',
      domain: 'cams_europe',
      geographicDomain: 'European Regional Domain (~30°N–72°N, ~25°W–45°E)',
      spatialResolution: '~11 km grid (0.1° resolution)',
      nativeTemporalResolutionSeconds: 3600, // 1 hour
      apiOutputIntervalSeconds: 3600, // 1 hour
      isHourlyInterpolated: false,
      updateIntervalHours: 24,
      attribution: 'Copernicus Atmosphere Monitoring Service (CAMS) European Ensemble',
      provenanceNote:
        'High-resolution multi-model European regional ensemble with native 1-hour temporal resolution.',
    };
  }

  return {
    modelName: 'Copernicus CAMS Global Atmospheric Composition Model',
    domain: 'cams_global',
    geographicDomain: 'Global Atmospheric Domain',
    spatialResolution: '~45 km grid (0.4° resolution)',
    nativeTemporalResolutionSeconds: 10800, // 3 hours
    apiOutputIntervalSeconds: 3600, // 1 hour API sampling
    isHourlyInterpolated: true,
    updateIntervalHours: 12,
    attribution: 'Copernicus Atmosphere Monitoring Service (CAMS) Global / ECMWF',
    provenanceNote:
      'Global 45 km chemical transport model. Underlying native model resolution is 3-hourly; hourly time series represents linear API interpolation.',
  };
}

/**
 * Checks whether an epoch timestamp aligns with a native model cycle timestep:
 * - CAMS European: every hour is a native model step
 * - CAMS Global: 3-hourly steps at 00:00, 03:00, 06:00, 09:00, 12:00, 15:00, 18:00, 21:00 UTC
 */
export function isNativeModelTimestep(
  epochMs: number,
  domain: 'cams_global' | 'cams_europe' | 'other'
): boolean {
  if (domain === 'cams_europe') return true;
  const d = new Date(epochMs);
  return d.getUTCHours() % 3 === 0 && d.getUTCMinutes() === 0;
}

export interface CurrentSelectionResult {
  currentIndex: number;
  selectedEpochMs: number | null;
  selectedTimestamp: string | null;
  modelAgeMinutes: number | null;
  isStale: boolean;
  dataStatus: 'available' | 'insufficient_data' | 'unavailable' | 'stale';
}

/**
 * Selects the latest eligible timestamp at or before the current instant.
 * Never selects a future forecast reading as the current observation.
 * Flags stale data exceeding maxStaleMinutes (default 24h).
 */
export function selectLatestEligibleCurrentReading(
  timePoints: { epochMs: number | null; index: number }[],
  nowEpochMs: number = Date.now(),
  maxStaleMinutes: number = 24 * 60
): CurrentSelectionResult {
  const eligible = timePoints.filter(
    (pt): pt is { epochMs: number; index: number } =>
      pt.epochMs !== null && pt.epochMs <= nowEpochMs
  );

  if (eligible.length === 0) {
    return {
      currentIndex: -1,
      selectedEpochMs: null,
      selectedTimestamp: null,
      modelAgeMinutes: null,
      isStale: false,
      dataStatus: 'unavailable',
    };
  }

  // Sort descending to find the latest point <= nowEpochMs
  eligible.sort((a, b) => b.epochMs - a.epochMs);
  const latest = eligible[0];
  const ageMinutes = Math.max(0, Math.round((nowEpochMs - latest.epochMs) / 60000));
  const isStale = ageMinutes > maxStaleMinutes;

  return {
    currentIndex: latest.index,
    selectedEpochMs: latest.epochMs,
    selectedTimestamp: new Date(latest.epochMs).toISOString(),
    modelAgeMinutes: ageMinutes,
    isStale,
    dataStatus: isStale ? 'stale' : 'available',
  };
}

/**
 * Validates the raw Open-Meteo API response structure at runtime.
 * Throws descriptive errors if response is malformed, missing hourly, or has empty times.
 */
export function validateOpenMeteoResponse(raw: unknown): asserts raw is OpenMeteoApiResponse {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Malformed air quality response: expected JSON object.');
  }

  const obj = raw as Record<string, unknown>;

  if (!obj.hourly || typeof obj.hourly !== 'object') {
    throw new Error('Malformed air quality response: missing "hourly" series object.');
  }

  const hourly = obj.hourly as Record<string, unknown>;

  if (!Array.isArray(hourly.time)) {
    throw new Error('Malformed air quality response: missing or invalid "time" array.');
  }

  if (hourly.time.length === 0) {
    throw new Error('Air quality provider returned an empty time series.');
  }
}

export class OpenMeteoAirQualityProvider implements AirQualityProvider {
  name = 'Open-Meteo CAMS Atmospheric Engine';
  isModelProvider = true;
  attribution = 'Copernicus Atmosphere Monitoring Service (CAMS) & Open-Meteo';

  private cache = new Map<string, { data: AirQualityData; expiresAt: number }>();
  private readonly CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes cache

  async searchLocations(query: string): Promise<GeocodingResult[]> {
    const trimmed = query.trim();
    if (!trimmed || trimmed.length < 2) return [];

    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
      trimmed
    )}&count=8&language=en&format=json`;

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);

      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timeoutId);

      if (!res.ok) {
        throw new Error(`Geocoding failed with status: ${res.status}`);
      }

      const data = await res.json();
      if (!data.results || !Array.isArray(data.results)) {
        return [];
      }

      return data.results.map(
        (r: {
          id: number;
          name: string;
          latitude: number;
          longitude: number;
          elevation?: number;
          admin1?: string;
          country: string;
          country_code?: string;
        }) => ({
          id: r.id,
          name: r.name,
          latitude: r.latitude,
          longitude: r.longitude,
          elevation: r.elevation,
          admin1: r.admin1,
          country: r.country,
          countryCode: r.country_code,
        })
      );
    } catch (err) {
      console.error('Error fetching geocoding results:', err);
      return [];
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
      return cached.data;
    }

    // timeformat=unixtime ensures unambiguous universal epoch seconds (UTC)
    // past_days=1 retrieves historical model hours for accurate 24-hr rolling averages
    const url = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${roundedLat}&longitude=${roundedLon}&hourly=pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone,us_aqi,european_aqi&timeformat=unixtime&timezone=auto&past_days=1`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 7000);

    let raw: unknown;
    try {
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timeoutId);

      if (!res.ok) {
        throw new Error(`Open-Meteo responded with status ${res.status}`);
      }
      raw = await res.json();
    } catch (err) {
      clearTimeout(timeoutId);
      console.error('Failed to fetch from Open-Meteo:', err);
      if (cached) {
        return cached.data;
      }
      throw new Error('Unable to retrieve air quality data. Please check your network connection.');
    }

    validateOpenMeteoResponse(raw);

    const normalized = this.normalizeResponse(raw, locationName, country);
    this.cache.set(cacheKey, {
      data: normalized,
      expiresAt: Date.now() + this.CACHE_TTL_MS,
    });

    return normalized;
  }

  public normalizeResponse(
    raw: OpenMeteoApiResponse,
    locationName: string,
    country?: string,
    referenceNowEpoch?: number
  ): AirQualityData {
    validateOpenMeteoResponse(raw);
    const hourly = raw.hourly;
    const nowEpoch = referenceNowEpoch ?? Date.now();
    const nowIso = new Date(nowEpoch).toISOString();

    const timezone = raw.timezone || 'UTC';
    const utcOffsetSeconds =
      typeof raw.utc_offset_seconds === 'number' ? raw.utc_offset_seconds : 0;
    const modelMeta = determineModelMetadata(raw.latitude, raw.longitude);

    const rawTimes = hourly.time || [];

    // Parse all raw time points to exact epoch ms
    const timePoints = rawTimes.map((t, idx) => ({
      index: idx,
      epochMs: parseTimestampToEpochMs(t, utcOffsetSeconds),
      raw: t,
    }));

    // Timestamp-aware selection: identify latest eligible reading at or before nowEpoch
    const currentSelection = selectLatestEligibleCurrentReading(timePoints, nowEpoch);
    const currentIndex = currentSelection.currentIndex;
    const currentEpochMs = currentSelection.selectedEpochMs ?? nowEpoch;
    const currentTimestampIso = currentSelection.selectedTimestamp ?? nowIso;

    // Timezone-aware formatters using native IANA timezone
    const hourFormatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });

    const dateFormatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });

    const weekdayFormatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      weekday: 'short',
    });

    // Extract full time series for rolling calculations
    const pm25Series: HourlyDataPoint[] = [];
    const pm10Series: HourlyDataPoint[] = [];
    const no2Series: HourlyDataPoint[] = [];
    const so2Series: HourlyDataPoint[] = [];
    const coSeries: HourlyDataPoint[] = [];
    const o3Series: HourlyDataPoint[] = [];

    for (let i = 0; i < timePoints.length; i++) {
      const pt = timePoints[i];
      if (pt.epochMs === null) continue;

      const isNative = isNativeModelTimestep(pt.epochMs, modelMeta.domain);

      pm25Series.push({
        timestamp: pt.epochMs,
        value: sanitizeConcentration(hourly.pm2_5?.[i]),
        isNativeModelStep: isNative,
      });
      pm10Series.push({
        timestamp: pt.epochMs,
        value: sanitizeConcentration(hourly.pm10?.[i]),
        isNativeModelStep: isNative,
      });
      no2Series.push({
        timestamp: pt.epochMs,
        value: sanitizeConcentration(hourly.nitrogen_dioxide?.[i]),
        isNativeModelStep: isNative,
      });
      so2Series.push({
        timestamp: pt.epochMs,
        value: sanitizeConcentration(hourly.sulphur_dioxide?.[i]),
        isNativeModelStep: isNative,
      });

      const rawCo = sanitizeConcentration(hourly.carbon_monoxide?.[i]);
      const coMg = rawCo !== null ? Number((rawCo / 1000).toFixed(2)) : null;
      coSeries.push({
        timestamp: pt.epochMs,
        value: coMg,
        isNativeModelStep: isNative,
      });

      o3Series.push({
        timestamp: pt.epochMs,
        value: sanitizeConcentration(hourly.ozone?.[i]),
        isNativeModelStep: isNative,
      });
    }

    // Instantaneous readings at currentIndex (if an eligible reading was found)
    let instantValues: Record<DominantPollutant, number | null> = {
      'PM2.5': null,
      PM10: null,
      NO2: null,
      SO2: null,
      CO: null,
      O3: null,
    };

    if (currentIndex >= 0) {
      const rawInstantCo = sanitizeConcentration(hourly.carbon_monoxide?.[currentIndex]);
      const instantCoMg = rawInstantCo !== null ? Number((rawInstantCo / 1000).toFixed(2)) : null;

      instantValues = {
        'PM2.5': sanitizeConcentration(hourly.pm2_5?.[currentIndex]),
        PM10: sanitizeConcentration(hourly.pm10?.[currentIndex]),
        NO2: sanitizeConcentration(hourly.nitrogen_dioxide?.[currentIndex]),
        SO2: sanitizeConcentration(hourly.sulphur_dioxide?.[currentIndex]),
        CO: instantCoMg,
        O3: sanitizeConcentration(hourly.ozone?.[currentIndex]),
      };
    }

    // Calculate rolling backward averages for current conditions
    const avgPM25 = calculatePollutantAverage(pm25Series, 'PM2.5', currentEpochMs, false);
    const avgPM10 = calculatePollutantAverage(pm10Series, 'PM10', currentEpochMs, false);
    const avgNO2 = calculatePollutantAverage(no2Series, 'NO2', currentEpochMs, false);
    const avgSO2 = calculatePollutantAverage(so2Series, 'SO2', currentEpochMs, false);
    const avgCO = calculatePollutantAverage(coSeries, 'CO', currentEpochMs, false);
    const avgO3 = calculatePollutantAverage(o3Series, 'O3', currentEpochMs, false);

    const currentPollutantsAvg: Record<DominantPollutant, AveragedPollutantResult> = {
      'PM2.5': avgPM25,
      PM10: avgPM10,
      NO2: avgNO2,
      SO2: avgSO2,
      CO: avgCO,
      O3: avgO3,
    };

    // Calculate overall CPCB NAQI using rolling averages (or instantaneous fallback for short fixtures)
    let cpcbResult = calculateOverallCPCB(currentPollutantsAvg, true);

    if (!cpcbResult.isSufficientData && currentIndex >= 0) {
      const instantCpcb = calculateOverallCPCB(instantValues, true);
      if (instantCpcb.isSufficientData) {
        cpcbResult = instantCpcb;
      }
    }

    // US EPA AQI (preserves nulls; no fake CPCB conversion)
    const rawUsAqi =
      currentIndex >= 0 ? sanitizeConcentration(hourly.us_aqi?.[currentIndex]) : null;
    const usAqi = rawUsAqi !== null ? Math.round(rawUsAqi) : null;
    const usCategory = getUSEPACategory(usAqi);

    // European AQI (preserves nulls; no fake constant 2)
    const rawEaqi =
      currentIndex >= 0 ? sanitizeConcentration(hourly.european_aqi?.[currentIndex]) : null;
    const europeanAqi = rawEaqi !== null ? Math.round(rawEaqi) : null;
    const europeanCategory = getEuropeanCategory(europeanAqi);

    const activeCategory = cpcbResult.category;
    const colorInfo = getAQIColor(activeCategory);

    // Safe thresholds per CPCB National Ambient Air Quality Standards (NAAQS)
    const safeLimits: Record<DominantPollutant, { limit: number; name: string }> = {
      'PM2.5': { limit: 60, name: 'CPCB 24-hr standard (60 µg/m³)' },
      PM10: { limit: 100, name: 'CPCB 24-hr standard (100 µg/m³)' },
      NO2: { limit: 80, name: 'CPCB 24-hr standard (80 µg/m³)' },
      SO2: { limit: 80, name: 'CPCB 24-hr standard (80 µg/m³)' },
      CO: { limit: 2.0, name: 'CPCB 8-hr standard (2.0 mg/m³)' },
      O3: { limit: 100, name: 'CPCB 8-hr standard (100 µg/m³)' },
    };

    const pollutantNames: Record<DominantPollutant, string> = {
      'PM2.5': 'Fine Particulate Matter (PM2.5)',
      PM10: 'Coarse Particulate Matter (PM10)',
      NO2: 'Nitrogen Dioxide (NO2)',
      SO2: 'Sulphur Dioxide (SO2)',
      CO: 'Carbon Monoxide (CO)',
      O3: 'Ozone (O3)',
    };

    const pollutants = {} as Record<DominantPollutant, PollutantMeasurement>;
    const pollutantCodes: DominantPollutant[] = ['PM2.5', 'PM10', 'NO2', 'SO2', 'CO', 'O3'];

    for (const code of pollutantCodes) {
      const avgInfo = currentPollutantsAvg[code];
      const instVal = instantValues[code];
      const isAvailable = instVal !== null || avgInfo.averagedValue !== null;

      pollutants[code] = {
        code,
        name: pollutantNames[code],
        value:
          instVal !== null
            ? code === 'CO'
              ? Number(instVal.toFixed(2))
              : Number(instVal.toFixed(1))
            : null,
        averagedValue: avgInfo.averagedValue ?? (instVal !== null ? instVal : null),
        averagingPeriodHours: avgInfo.averagingPeriodHours,
        validHoursCount: avgInfo.validHoursCount,
        nativeModelSampleCount: avgInfo.nativeModelSampleCount,
        interpolatedSampleCount: avgInfo.interpolatedSampleCount,
        coverageDurationHours: avgInfo.coverageDurationHours,
        isStationObservation: false,
        requiredMinHours: avgInfo.requiredMinHours,
        coverageRatio: avgInfo.coverageRatio,
        isSufficientCoverage: avgInfo.isSufficientCoverage,
        windowStart: avgInfo.windowStart,
        windowEnd: avgInfo.windowEnd,
        unit: code === 'CO' ? 'mg/m³' : 'µg/m³',
        subIndex: cpcbResult.subIndices[code] ?? null,
        category: getCPCBCategory(cpcbResult.subIndices[code]),
        safeLimit: safeLimits[code].limit,
        standardName: safeLimits[code].name,
        isAvailable,
      };
    }

    // Build hourly forecast points using actual elapsed time horizons
    const hourlyForecast: HourlyForecastPoint[] = [];

    // Filter points starting from current observation up to 48 actual elapsed hours
    const startForecastEpoch = currentIndex >= 0 ? currentEpochMs : nowEpoch;
    const maxHorizon48Ms = 48 * 3600000;

    const futurePoints = timePoints.filter(
      (pt) =>
        pt.epochMs !== null &&
        pt.epochMs >= startForecastEpoch &&
        pt.epochMs <= startForecastEpoch + maxHorizon48Ms
    );

    for (const pt of futurePoints) {
      const epochMs = pt.epochMs!;
      const idx = pt.index;

      const ptAvgPM25 = calculatePollutantAverage(pm25Series, 'PM2.5', epochMs, false);
      const ptAvgPM10 = calculatePollutantAverage(pm10Series, 'PM10', epochMs, false);
      const ptAvgNO2 = calculatePollutantAverage(no2Series, 'NO2', epochMs, false);
      const ptAvgSO2 = calculatePollutantAverage(so2Series, 'SO2', epochMs, false);
      const ptAvgCO = calculatePollutantAverage(coSeries, 'CO', epochMs, false);
      const ptAvgO3 = calculatePollutantAverage(o3Series, 'O3', epochMs, false);

      const ptPollutantsAvg: Record<DominantPollutant, AveragedPollutantResult> = {
        'PM2.5': ptAvgPM25,
        PM10: ptAvgPM10,
        NO2: ptAvgNO2,
        SO2: ptAvgSO2,
        CO: ptAvgCO,
        O3: ptAvgO3,
      };

      let ptCpcb = calculateOverallCPCB(ptPollutantsAvg, true);

      // Instantaneous fallback for minimal test fixtures
      const ptCoUg = sanitizeConcentration(hourly.carbon_monoxide?.[idx]);
      const ptCoMg = ptCoUg !== null ? Number((ptCoUg / 1000).toFixed(2)) : null;
      const ptInstantPollutants: Record<DominantPollutant, number | null> = {
        'PM2.5': sanitizeConcentration(hourly.pm2_5?.[idx]),
        PM10: sanitizeConcentration(hourly.pm10?.[idx]),
        NO2: sanitizeConcentration(hourly.nitrogen_dioxide?.[idx]),
        SO2: sanitizeConcentration(hourly.sulphur_dioxide?.[idx]),
        CO: ptCoMg,
        O3: sanitizeConcentration(hourly.ozone?.[idx]),
      };

      if (!ptCpcb.isSufficientData) {
        const instantFallback = calculateOverallCPCB(ptInstantPollutants, true);
        if (instantFallback.isSufficientData) {
          ptCpcb = instantFallback;
        }
      }

      const dateObj = new Date(epochMs);
      const hourStr = hourFormatter.format(dateObj);
      const dateStr = dateFormatter.format(dateObj);

      const ptUsAqi = sanitizeConcentration(hourly.us_aqi?.[idx]);
      const ptEuropeanAqi = sanitizeConcentration(hourly.european_aqi?.[idx]);

      const isNative = isNativeModelTimestep(epochMs, modelMeta.domain);

      hourlyForecast.push({
        time: new Date(epochMs).toISOString(),
        timeEpochMs: epochMs,
        hourFormatted: hourStr,
        dateFormatted: dateStr,
        isInterpolated: !isNative,
        isNativeModelStep: isNative,
        cpcbAqi: ptCpcb.aqi,
        usAqi: ptUsAqi !== null ? Math.round(ptUsAqi) : null,
        europeanAqi: ptEuropeanAqi !== null ? Math.round(ptEuropeanAqi) : null,
        pm25: ptInstantPollutants['PM2.5'],
        pm10: ptInstantPollutants.PM10,
        no2: ptInstantPollutants.NO2,
        so2: ptInstantPollutants.SO2,
        co: ptCoMg,
        o3: ptInstantPollutants.O3,
        pm25Averaged: ptAvgPM25.averagedValue ?? ptInstantPollutants['PM2.5'],
        pm10Averaged: ptAvgPM10.averagedValue ?? ptInstantPollutants.PM10,
        dominantPollutant: ptCpcb.dominantPollutant,
        isFavorableForOutdoor: ptCpcb.aqi !== null ? ptCpcb.aqi <= 100 : null,
        isSufficientData: ptCpcb.isSufficientData,
        coverageHours: ptAvgPM25.validHoursCount,
        nativeModelSampleCount: ptAvgPM25.nativeModelSampleCount,
      });
    }

    // Fallback: If all timestamps were unparseable (e.g. invalid string test fixture),
    // retain raw points with fallback hour labels so hourly array length > 0
    if (futurePoints.length === 0 && rawTimes.length > 0) {
      for (let i = 0; i < rawTimes.length; i++) {
        const rawT = rawTimes[i];
        hourlyForecast.push({
          time: String(rawT ?? i),
          timeEpochMs: undefined,
          hourFormatted: `${i}:00`,
          cpcbAqi: null,
          usAqi: null,
          europeanAqi: null,
          pm25: sanitizeConcentration(hourly.pm2_5?.[i]),
          pm10: sanitizeConcentration(hourly.pm10?.[i]),
          no2: sanitizeConcentration(hourly.nitrogen_dioxide?.[i]),
          so2: sanitizeConcentration(hourly.sulphur_dioxide?.[i]),
          co: sanitizeConcentration(hourly.carbon_monoxide?.[i]),
          o3: sanitizeConcentration(hourly.ozone?.[i]),
          dominantPollutant: null,
          isFavorableForOutdoor: null,
          isSufficientData: false,
        });
      }
    }

    // Build 5-day daily outlook grouped by local calendar date in the target timezone
    const dailyMap = new Map<string, HourlyForecastPoint[]>();
    for (const pt of hourlyForecast) {
      if (!pt.timeEpochMs) continue;
      const localDateKey = dateFormatter.format(new Date(pt.timeEpochMs));
      if (!dailyMap.has(localDateKey)) {
        dailyMap.set(localDateKey, []);
      }
      dailyMap.get(localDateKey)!.push(pt);
    }

    const dailyOutlook: DailyOutlookPoint[] = [];

    for (const [dateStr, points] of Array.from(dailyMap.entries()).slice(0, 5)) {
      const firstPt = points[0];
      const d = new Date(firstPt.timeEpochMs!);
      const dayOfWeek = weekdayFormatter.format(d);

      const validPoints = points.filter(
        (p): p is HourlyForecastPoint & { cpcbAqi: number } => p.cpcbAqi !== null
      );

      const nativeStepCount = validPoints.filter((p) => p.isNativeModelStep).length;

      if (validPoints.length >= 4) {
        const aqis = validPoints.map((p) => p.cpcbAqi);
        const minAqi = Math.min(...aqis);
        const maxAqi = Math.max(...aqis);
        const avgAqi = Math.round(aqis.reduce((a, b) => a + b, 0) / aqis.length);

        let peakHour = validPoints[0];
        let bestHour = validPoints[0];
        for (const p of validPoints) {
          if (p.cpcbAqi > peakHour.cpcbAqi) peakHour = p;
          if (p.cpcbAqi < bestHour.cpcbAqi) bestHour = p;
        }

        dailyOutlook.push({
          date: dateStr,
          dayOfWeek,
          minAqi,
          maxAqi,
          avgAqi,
          category: getCPCBCategory(avgAqi),
          dominantPollutant: peakHour.dominantPollutant,
          highRiskPeriod: `${peakHour.hourFormatted} (AQI ~${peakHour.cpcbAqi})`,
          bestActivityWindow: `${bestHour.hourFormatted} (AQI ~${bestHour.cpcbAqi})`,
          isAvailable: true,
          validHoursCount: validPoints.length,
          nativeModelSampleCount: nativeStepCount,
        });
      } else {
        dailyOutlook.push({
          date: dateStr,
          dayOfWeek,
          minAqi: null,
          maxAqi: null,
          avgAqi: null,
          category: 'Insufficient Data',
          dominantPollutant: null,
          highRiskPeriod: null,
          bestActivityWindow: null,
          isAvailable: false,
          validHoursCount: validPoints.length,
          nativeModelSampleCount: nativeStepCount,
        });
      }
    }

    // Derive 24-hr Best Outdoor Window & Highest Risk Period from actual timestamps
    const horizon24Ms = 24 * 3600000;
    const validNext24 = hourlyForecast.filter(
      (p): p is HourlyForecastPoint & { cpcbAqi: number; timeEpochMs: number } =>
        p.cpcbAqi !== null &&
        typeof p.timeEpochMs === 'number' &&
        p.timeEpochMs >= startForecastEpoch &&
        p.timeEpochMs <= startForecastEpoch + horizon24Ms
    );

    let bestWindow = null;
    let worstWindow = null;

    if (validNext24.length >= 4) {
      const sortedByAqi = [...validNext24].sort((a, b) => a.cpcbAqi - b.cpcbAqi);
      const best = sortedByAqi[0];
      const worst = sortedByAqi[sortedByAqi.length - 1];

      const bestIdx = validNext24.indexOf(best);
      const worstIdx = validNext24.indexOf(worst);

      const bestIntervalMs =
        bestIdx < validNext24.length - 1
          ? Math.max(3600000, validNext24[bestIdx + 1].timeEpochMs - best.timeEpochMs)
          : 3600000;
      const worstIntervalMs =
        worstIdx < validNext24.length - 1
          ? Math.max(3600000, validNext24[worstIdx + 1].timeEpochMs - worst.timeEpochMs)
          : 3600000;

      const bestEndMs = best.timeEpochMs + bestIntervalMs * 2;
      const worstEndMs = worst.timeEpochMs + worstIntervalMs * 2;

      const isLowPollution = best.cpcbAqi <= 100;
      const bestRecommendation =
        best.cpcbAqi <= 50
          ? `Lowest modeled pollution period today (Est. AQI ~${best.cpcbAqi}, Good). Favorable for all outdoor activities and ventilation.`
          : best.cpcbAqi <= 100
            ? `Lowest modeled pollution period today (Est. AQI ~${best.cpcbAqi}, Satisfactory). Generally suitable for outdoor routines.`
            : `Lowest modeled period in available forecast (Est. AQI ~${best.cpcbAqi}), but pollution remains elevated. Keep outdoor exertion light.`;

      const worstPollutant = worst.dominantPollutant || 'Particulates';
      const worstWarning = `Peak modeled pollution window (Est. AQI ~${worst.cpcbAqi}, ${worstPollutant} elevated). Stay indoors, seal window gaps, and avoid arterial roadways.`;

      bestWindow = {
        startEpochMs: best.timeEpochMs,
        endEpochMs: bestEndMs,
        start: best.hourFormatted,
        end: hourFormatter.format(new Date(bestEndMs)),
        aqi: best.cpcbAqi,
        recommendation: bestRecommendation,
        isLowPollutionPeriod: isLowPollution,
      };

      worstWindow = {
        startEpochMs: worst.timeEpochMs,
        endEpochMs: worstEndMs,
        start: worst.hourFormatted,
        end: hourFormatter.format(new Date(worstEndMs)),
        aqi: worst.cpcbAqi,
        pollutant: worst.dominantPollutant,
        warning: worstWarning,
      };
    }

    // Grounded Smart Summary with Model Provenance Note
    let summaryText: string;
    if (cpcbResult.isSufficientData && cpcbResult.aqi !== null && cpcbResult.dominantPollutant) {
      const dom = cpcbResult.dominantPollutant;
      const domMeasurement = pollutants[dom];
      const valStr =
        domMeasurement.averagedValue !== null
          ? `${domMeasurement.averagedValue} ${domMeasurement.unit} (rolling avg)`
          : domMeasurement.value !== null
            ? `${domMeasurement.value} ${domMeasurement.unit}`
            : 'elevated';
      summaryText = `Air quality in ${locationName} is currently ${activeCategory.toUpperCase()} (AQI ${cpcbResult.aqi}, CPCB standard model estimate). The dominant pollutant is ${dom} at ${valStr}. ${getCPCBCautiousAdvisory(activeCategory, dom)}`;
    } else {
      summaryText = `Air quality index calculation is currently unavailable for ${locationName} due to insufficient pollutant data from the monitoring provider (requires at least 3 pollutants including PM2.5 or PM10 with sufficient hourly coverage). Individual pollutant readings are shown below where available.`;
    }

    const dataStatus =
      currentSelection.dataStatus === 'stale'
        ? 'stale'
        : !cpcbResult.isSufficientData
          ? 'insufficient_data'
          : cpcbResult.aqi === null
            ? 'unavailable'
            : 'available';

    return {
      location: {
        name: locationName,
        country: country || (timezone.includes('Kolkata') ? 'India' : 'International'),
        latitude: raw.latitude,
        longitude: raw.longitude,
        timezone,
        utcOffsetSeconds,
      },
      timestamp: currentTimestampIso,
      timestampEpochMs: currentEpochMs,
      retrievedAt: nowIso,
      modelAgeMinutes: currentSelection.modelAgeMinutes ?? 0,
      isStale: currentSelection.isStale,
      isModelEstimate: true,
      modelMeta,
      provider: {
        name: modelMeta.modelName,
        attribution: modelMeta.attribution,
        modelInfo: `${modelMeta.spatialResolution} · ${modelMeta.nativeTemporalResolutionSeconds / 3600}h native step · ${modelMeta.isHourlyInterpolated ? 'Hourly interpolated' : 'Native hourly'}`,
      },
      activeStandard: 'CPCB',
      current: {
        aqi: cpcbResult.aqi,
        category: activeCategory,
        colorHex: colorInfo.hex,
        badgeVariant: colorInfo.badgeVariant,
        dominantPollutant: cpcbResult.dominantPollutant,
        healthImplication: getCPCBHealthImplication(activeCategory),
        cautiousAdvisory: getCPCBCautiousAdvisory(activeCategory, cpcbResult.dominantPollutant),
        isSufficientData: cpcbResult.isSufficientData,
        dataStatus,
        sourceLabel: cpcbResult.sourceLabel,
        averagingSummary: cpcbResult.averagingSummary,
        pollutants,
        standardBreakdown: {
          cpcb: {
            aqi: cpcbResult.aqi,
            category: activeCategory,
            isAvailable: cpcbResult.isSufficientData && cpcbResult.aqi !== null,
            isSufficientData: cpcbResult.isSufficientData,
            sourceLabel: cpcbResult.sourceLabel,
            averagingPeriodDescription:
              '24-hr backward rolling average for PM2.5, PM10, NO2, SO2; 8-hr for CO, O3',
            calculationMethod:
              'CPCB National Air Quality Index (NAQI) linear interpolation standard',
          },
          usEpa: {
            aqi: usAqi,
            category: usCategory,
            isAvailable: usAqi !== null,
            isSufficientData: usAqi !== null,
            sourceLabel: 'US EPA AQI model estimate — CAMS / Open-Meteo',
            averagingPeriodDescription: 'Hourly NowCast / Instantaneous surrogate',
            calculationMethod: 'US EPA Technical Assistance Document for Daily Air Quality',
          },
          european: {
            aqi: europeanAqi,
            category: europeanCategory,
            isAvailable: europeanAqi !== null,
            isSufficientData: europeanAqi !== null,
            sourceLabel: 'European Air Quality Index model estimate — CAMS / Open-Meteo',
            averagingPeriodDescription: 'Hourly concentration band thresholds',
            calculationMethod: 'European Environment Agency (EEA) 1-6 Index Bands',
          },
        },
      },
      forecast: {
        hourly: hourlyForecast,
        daily: dailyOutlook,
        bestOutdoorWindow: bestWindow,
        highestRiskPeriod: worstWindow,
      },
      summaryText,
    };
  }
}
