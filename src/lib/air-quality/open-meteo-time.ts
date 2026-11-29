import {
  AirQualityDataStatus,
  CamsDomain,
  ModelMetadata,
  PrimaryCamsDomain,
} from '@/types/air-quality';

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

export interface ParsedTimePoint {
  index: number;
  epochMs: number | null;
  raw: string | number | null;
}

export interface TimeFormatters {
  hourFormatter: Intl.DateTimeFormat;
  dateFormatter: Intl.DateTimeFormat;
  weekdayFormatter: Intl.DateTimeFormat;
}

export interface CurrentSelectionResult {
  currentIndex: number;
  selectedEpochMs: number | null;
  selectedTimestamp: string | null;
  modelAgeMinutes: number | null;
  isStale: boolean;
  dataStatus: AirQualityDataStatus;
}

export const MS_PER_HOUR = 3600000;
export const FORECAST_HORIZON_48_MS = 48 * MS_PER_HOUR;
export const FORECAST_HORIZON_24_MS = 24 * MS_PER_HOUR;

/**
 * Normalizes Unix timestamps expressed in either seconds or milliseconds to epoch ms.
 */
export function scaleNumericTimestampToEpochMs(
  ts: number,
  minExclusive: number = 0
): number | null {
  if (Number.isNaN(ts) || !Number.isFinite(ts) || ts <= minExclusive) {
    return null;
  }
  return ts < 1e11 ? Math.round(ts * 1000) : Math.round(ts);
}

function parseStringTimestamp(ts: string, utcOffsetSeconds: number): number | null {
  const trimmed = ts.trim();
  if (!trimmed) return null;

  const numericCandidate = scaleNumericTimestampToEpochMs(Number(trimmed), 1e8);
  if (numericCandidate !== null) {
    return numericCandidate;
  }

  const hasExplicitOffset = trimmed.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(trimmed);
  if (hasExplicitOffset) {
    const parsed = new Date(trimmed).getTime();
    return Number.isNaN(parsed) ? null : parsed;
  }

  const parsedAsUtc = new Date(trimmed + 'Z').getTime();
  return Number.isNaN(parsedAsUtc) ? null : parsedAsUtc - utcOffsetSeconds * 1000;
}

/**
 * Parses timestamps unambiguously to universal UTC epoch milliseconds.
 */
export function parseTimestampToEpochMs(
  ts: string | number | null | undefined,
  utcOffsetSeconds: number = 0
): number | null {
  if (typeof ts === 'number') {
    return scaleNumericTimestampToEpochMs(ts, 0);
  }
  if (typeof ts === 'string') {
    return parseStringTimestamp(ts, utcOffsetSeconds);
  }
  return null;
}

/**
 * Determines CAMS model metadata and native resolution according to geographic domain.
 */
export function determineModelMetadata(
  lat: number,
  lon: number,
  overrideDomain?: PrimaryCamsDomain
): ModelMetadata {
  const isEurope =
    overrideDomain === 'cams_europe' ||
    (overrideDomain === undefined && lat >= 30.0 && lat <= 72.0 && lon >= -25.0 && lon <= 45.0);

  if (isEurope) {
    return {
      modelName: 'Copernicus CAMS European Regional Air Quality Ensemble',
      domain: 'cams_europe',
      geographicDomain: 'European Regional Domain (~30°N–72°N, ~25°W–45°E)',
      spatialResolution: '~11 km grid (0.1° resolution)',
      nativeTemporalResolutionSeconds: 3600,
      apiOutputIntervalSeconds: 3600,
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
    nativeTemporalResolutionSeconds: 10800,
    apiOutputIntervalSeconds: 3600,
    isHourlyInterpolated: true,
    updateIntervalHours: 12,
    attribution: 'Copernicus Atmosphere Monitoring Service (CAMS) Global / ECMWF',
    provenanceNote:
      'Global 45 km chemical transport model. Underlying native model resolution is 3-hourly; hourly time series represents linear API interpolation.',
  };
}

/**
 * Checks whether an epoch timestamp aligns with a native model cycle timestep.
 */
export function isNativeModelTimestep(epochMs: number, domain: CamsDomain): boolean {
  if (domain === 'cams_europe') return true;
  const d = new Date(epochMs);
  return d.getUTCHours() % 3 === 0 && d.getUTCMinutes() === 0;
}

/**
 * Selects the latest eligible timestamp at or before the current instant.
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

  eligible.sort((a, b) => b.epochMs - a.epochMs);
  const latest = eligible[0];
  if (!latest) {
    return {
      currentIndex: -1,
      selectedEpochMs: null,
      selectedTimestamp: null,
      modelAgeMinutes: null,
      isStale: false,
      dataStatus: 'unavailable',
    };
  }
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
 * Creates timezone-aware date/time formatters for a location.
 */
export function createTimeFormatters(timezone: string): TimeFormatters {
  return {
    hourFormatter: new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }),
    dateFormatter: new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }),
    weekdayFormatter: new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      weekday: 'short',
    }),
  };
}
