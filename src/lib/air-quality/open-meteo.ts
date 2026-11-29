import {
  AirQualityData,
  AirQualityDataStatus,
  AveragedPollutantResult,
  CamsDomain,
  DailyOutlookPoint,
  DominantPollutant,
  GeocodingResult,
  HourlyForecastPoint,
  ModelMetadata,
  PollutantMeasurement,
  PrimaryCamsDomain,
} from '@/types/air-quality';
import { AirQualityProvider } from './provider';
import {
  calculateOverallCPCB,
  calculatePollutantAverageFromPrepared,
  CPCBOverallResult,
  getCPCBCautiousAdvisory,
  getCPCBCategory,
  getCPCBHealthImplication,
  HourlyDataPoint,
  PreparedHourlyPoint,
  prepareHourlySeries,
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

interface ParsedTimePoint {
  index: number;
  epochMs: number | null;
  raw: string | number | null;
}

interface TimeFormatters {
  hourFormatter: Intl.DateTimeFormat;
  dateFormatter: Intl.DateTimeFormat;
  weekdayFormatter: Intl.DateTimeFormat;
}

const POLLUTANT_CODES: readonly DominantPollutant[] = ['PM2.5', 'PM10', 'NO2', 'SO2', 'CO', 'O3'];

const SAFE_LIMITS: Record<DominantPollutant, { limit: number; name: string }> = {
  'PM2.5': { limit: 60, name: 'CPCB 24-hr standard (60 µg/m³)' },
  PM10: { limit: 100, name: 'CPCB 24-hr standard (100 µg/m³)' },
  NO2: { limit: 80, name: 'CPCB 24-hr standard (80 µg/m³)' },
  SO2: { limit: 80, name: 'CPCB 24-hr standard (80 µg/m³)' },
  CO: { limit: 2.0, name: 'CPCB 8-hr standard (2.0 mg/m³)' },
  O3: { limit: 100, name: 'CPCB 8-hr standard (100 µg/m³)' },
};

const POLLUTANT_NAMES: Record<DominantPollutant, string> = {
  'PM2.5': 'Fine Particulate Matter (PM2.5)',
  PM10: 'Coarse Particulate Matter (PM10)',
  NO2: 'Nitrogen Dioxide (NO2)',
  SO2: 'Sulphur Dioxide (SO2)',
  CO: 'Carbon Monoxide (CO)',
  O3: 'Ozone (O3)',
};

const MS_PER_HOUR = 3600000;
const FORECAST_HORIZON_48_MS = 48 * MS_PER_HOUR;
const FORECAST_HORIZON_24_MS = 24 * MS_PER_HOUR;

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

function parseNumericTimestamp(ts: number): number | null {
  if (Number.isNaN(ts) || !Number.isFinite(ts) || ts <= 0) return null;
  return ts < 1e11 ? Math.round(ts * 1000) : Math.round(ts);
}

function parseStringTimestamp(ts: string, utcOffsetSeconds: number): number | null {
  const trimmed = ts.trim();
  if (!trimmed) return null;

  const num = Number(trimmed);
  if (!Number.isNaN(num) && Number.isFinite(num) && num > 1e8) {
    return num < 1e11 ? Math.round(num * 1000) : Math.round(num);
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
    return parseNumericTimestamp(ts);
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

export interface CurrentSelectionResult {
  currentIndex: number;
  selectedEpochMs: number | null;
  selectedTimestamp: string | null;
  modelAgeMinutes: number | null;
  isStale: boolean;
  dataStatus: AirQualityDataStatus;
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
 */
export function validateOpenMeteoResponse(raw: unknown): asserts raw is OpenMeteoApiResponse {
  if (!raw || typeof raw !== 'object') {
    throw new TypeError('Malformed air quality response: expected JSON object.');
  }

  const obj = raw as Record<string, unknown>;

  if (!obj.hourly || typeof obj.hourly !== 'object') {
    throw new TypeError('Malformed air quality response: missing "hourly" series object.');
  }

  const hourly = obj.hourly as Record<string, unknown>;

  if (!Array.isArray(hourly.time)) {
    throw new TypeError('Malformed air quality response: missing or invalid "time" array.');
  }

  if (hourly.time.length === 0) {
    throw new Error('Air quality provider returned an empty time series.');
  }
}

function createTimeFormatters(timezone: string): TimeFormatters {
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

function convertCoUgToMg(rawCoUg: number | null | undefined): number | null {
  const sanitized = sanitizeConcentration(rawCoUg);
  return sanitized === null ? null : Number((sanitized / 1000).toFixed(2));
}

function extractInstantaneousPollutants(
  hourly: OpenMeteoHourlyResponse,
  index: number
): Record<DominantPollutant, number | null> {
  if (index < 0) {
    return { 'PM2.5': null, PM10: null, NO2: null, SO2: null, CO: null, O3: null };
  }
  return {
    'PM2.5': sanitizeConcentration(hourly.pm2_5?.[index]),
    PM10: sanitizeConcentration(hourly.pm10?.[index]),
    NO2: sanitizeConcentration(hourly.nitrogen_dioxide?.[index]),
    SO2: sanitizeConcentration(hourly.sulphur_dioxide?.[index]),
    CO: convertCoUgToMg(hourly.carbon_monoxide?.[index]),
    O3: sanitizeConcentration(hourly.ozone?.[index]),
  };
}

function buildPreparedSeriesMap(
  hourly: OpenMeteoHourlyResponse,
  timePoints: ParsedTimePoint[],
  domain: CamsDomain
): Record<DominantPollutant, PreparedHourlyPoint[]> {
  const rawSeries: Record<DominantPollutant, HourlyDataPoint[]> = {
    'PM2.5': [],
    PM10: [],
    NO2: [],
    SO2: [],
    CO: [],
    O3: [],
  };

  for (let i = 0; i < timePoints.length; i++) {
    const pt = timePoints[i];
    if (pt.epochMs === null) continue;
    const isNative = isNativeModelTimestep(pt.epochMs, domain);

    rawSeries['PM2.5'].push({
      timestamp: pt.epochMs,
      value: sanitizeConcentration(hourly.pm2_5?.[i]),
      isNativeModelStep: isNative,
    });
    rawSeries.PM10.push({
      timestamp: pt.epochMs,
      value: sanitizeConcentration(hourly.pm10?.[i]),
      isNativeModelStep: isNative,
    });
    rawSeries.NO2.push({
      timestamp: pt.epochMs,
      value: sanitizeConcentration(hourly.nitrogen_dioxide?.[i]),
      isNativeModelStep: isNative,
    });
    rawSeries.SO2.push({
      timestamp: pt.epochMs,
      value: sanitizeConcentration(hourly.sulphur_dioxide?.[i]),
      isNativeModelStep: isNative,
    });
    rawSeries.CO.push({
      timestamp: pt.epochMs,
      value: convertCoUgToMg(hourly.carbon_monoxide?.[i]),
      isNativeModelStep: isNative,
    });
    rawSeries.O3.push({
      timestamp: pt.epochMs,
      value: sanitizeConcentration(hourly.ozone?.[i]),
      isNativeModelStep: isNative,
    });
  }

  return {
    'PM2.5': prepareHourlySeries(rawSeries['PM2.5']),
    PM10: prepareHourlySeries(rawSeries.PM10),
    NO2: prepareHourlySeries(rawSeries.NO2),
    SO2: prepareHourlySeries(rawSeries.SO2),
    CO: prepareHourlySeries(rawSeries.CO),
    O3: prepareHourlySeries(rawSeries.O3),
  };
}

function computeRollingAverageMap(
  seriesMap: Record<DominantPollutant, PreparedHourlyPoint[]>,
  targetEpochMs: number
): Record<DominantPollutant, AveragedPollutantResult> {
  return {
    'PM2.5': calculatePollutantAverageFromPrepared(
      seriesMap['PM2.5'],
      'PM2.5',
      targetEpochMs,
      false
    ),
    PM10: calculatePollutantAverageFromPrepared(seriesMap.PM10, 'PM10', targetEpochMs, false),
    NO2: calculatePollutantAverageFromPrepared(seriesMap.NO2, 'NO2', targetEpochMs, false),
    SO2: calculatePollutantAverageFromPrepared(seriesMap.SO2, 'SO2', targetEpochMs, false),
    CO: calculatePollutantAverageFromPrepared(seriesMap.CO, 'CO', targetEpochMs, false),
    O3: calculatePollutantAverageFromPrepared(seriesMap.O3, 'O3', targetEpochMs, false),
  };
}

function roundInstantaneousValue(code: DominantPollutant, instVal: number | null): number | null {
  if (instVal === null) return null;
  return code === 'CO' ? Number(instVal.toFixed(2)) : Number(instVal.toFixed(1));
}

function buildCurrentPollutantMeasurements(
  instantValues: Record<DominantPollutant, number | null>,
  avgMap: Record<DominantPollutant, AveragedPollutantResult>,
  cpcbResult: CPCBOverallResult
): Record<DominantPollutant, PollutantMeasurement> {
  const pollutants = {} as Record<DominantPollutant, PollutantMeasurement>;

  for (const code of POLLUTANT_CODES) {
    const avgInfo = avgMap[code];
    const instVal = instantValues[code];
    const isAvailable = instVal !== null || avgInfo.averagedValue !== null;

    pollutants[code] = {
      code,
      name: POLLUTANT_NAMES[code],
      value: roundInstantaneousValue(code, instVal),
      averagedValue: avgInfo.averagedValue ?? instVal,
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
      safeLimit: SAFE_LIMITS[code].limit,
      standardName: SAFE_LIMITS[code].name,
      isAvailable,
    };
  }

  return pollutants;
}

function buildSingleHourlyForecastPoint(
  hourly: OpenMeteoHourlyResponse,
  pt: ParsedTimePoint & { epochMs: number },
  seriesMap: Record<DominantPollutant, PreparedHourlyPoint[]>,
  domain: CamsDomain,
  formatters: TimeFormatters
): HourlyForecastPoint {
  const avgMap = computeRollingAverageMap(seriesMap, pt.epochMs);
  let ptCpcb = calculateOverallCPCB(avgMap, true);
  const instant = extractInstantaneousPollutants(hourly, pt.index);

  if (!ptCpcb.isSufficientData) {
    const instantFallback = calculateOverallCPCB(instant, true);
    if (instantFallback.isSufficientData) {
      ptCpcb = instantFallback;
    }
  }

  const dateObj = new Date(pt.epochMs);
  const ptUsAqi = sanitizeConcentration(hourly.us_aqi?.[pt.index]);
  const ptEuropeanAqi = sanitizeConcentration(hourly.european_aqi?.[pt.index]);
  const isNative = isNativeModelTimestep(pt.epochMs, domain);

  return {
    time: dateObj.toISOString(),
    timeEpochMs: pt.epochMs,
    hourFormatted: formatters.hourFormatter.format(dateObj),
    dateFormatted: formatters.dateFormatter.format(dateObj),
    isInterpolated: !isNative,
    isNativeModelStep: isNative,
    cpcbAqi: ptCpcb.aqi,
    usAqi: ptUsAqi === null ? null : Math.round(ptUsAqi),
    europeanAqi: ptEuropeanAqi === null ? null : Math.round(ptEuropeanAqi),
    pm25: instant['PM2.5'],
    pm10: instant.PM10,
    no2: instant.NO2,
    so2: instant.SO2,
    co: instant.CO,
    o3: instant.O3,
    pm25Averaged: avgMap['PM2.5'].averagedValue ?? instant['PM2.5'],
    pm10Averaged: avgMap.PM10.averagedValue ?? instant.PM10,
    dominantPollutant: ptCpcb.dominantPollutant,
    isFavorableForOutdoor: ptCpcb.aqi === null ? null : ptCpcb.aqi <= 100,
    isSufficientData: ptCpcb.isSufficientData,
    coverageHours: avgMap['PM2.5'].validHoursCount,
    nativeModelSampleCount: avgMap['PM2.5'].nativeModelSampleCount,
  };
}

function buildFallbackHourlyPoints(hourly: OpenMeteoHourlyResponse): HourlyForecastPoint[] {
  const rawTimes = hourly.time ?? [];
  return rawTimes.map((rawT, idx) => ({
    time: String(rawT ?? idx),
    timeEpochMs: undefined,
    hourFormatted: `${idx}:00`,
    cpcbAqi: null,
    usAqi: null,
    europeanAqi: null,
    pm25: sanitizeConcentration(hourly.pm2_5?.[idx]),
    pm10: sanitizeConcentration(hourly.pm10?.[idx]),
    no2: sanitizeConcentration(hourly.nitrogen_dioxide?.[idx]),
    so2: sanitizeConcentration(hourly.sulphur_dioxide?.[idx]),
    co: sanitizeConcentration(hourly.carbon_monoxide?.[idx]),
    o3: sanitizeConcentration(hourly.ozone?.[idx]),
    dominantPollutant: null,
    isFavorableForOutdoor: null,
    isSufficientData: false,
  }));
}

function buildHourlyForecastSeries(
  hourly: OpenMeteoHourlyResponse,
  timePoints: ParsedTimePoint[],
  seriesMap: Record<DominantPollutant, PreparedHourlyPoint[]>,
  domain: CamsDomain,
  formatters: TimeFormatters,
  startForecastEpoch: number
): HourlyForecastPoint[] {
  const futurePoints = timePoints.filter(
    (pt): pt is ParsedTimePoint & { epochMs: number } =>
      pt.epochMs !== null &&
      pt.epochMs >= startForecastEpoch &&
      pt.epochMs <= startForecastEpoch + FORECAST_HORIZON_48_MS
  );

  if (futurePoints.length === 0) {
    return buildFallbackHourlyPoints(hourly);
  }

  return futurePoints.map((pt) =>
    buildSingleHourlyForecastPoint(hourly, pt, seriesMap, domain, formatters)
  );
}

function aggregateDailyEntry(
  dateStr: string,
  points: HourlyForecastPoint[],
  weekdayFormatter: Intl.DateTimeFormat
): DailyOutlookPoint {
  const dayOfWeek = weekdayFormatter.format(new Date(points[0].timeEpochMs!));
  const validPoints = points.filter(
    (p): p is HourlyForecastPoint & { cpcbAqi: number } => p.cpcbAqi !== null
  );
  const nativeStepCount = validPoints.filter((p) => p.isNativeModelStep).length;

  if (validPoints.length < 4) {
    return {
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
    };
  }

  let minAqi = validPoints[0].cpcbAqi;
  let maxAqi = validPoints[0].cpcbAqi;
  let sumAqi = 0;
  let peakHour = validPoints[0];
  let bestHour = validPoints[0];

  for (const p of validPoints) {
    sumAqi += p.cpcbAqi;
    if (p.cpcbAqi < minAqi) minAqi = p.cpcbAqi;
    if (p.cpcbAqi > maxAqi) maxAqi = p.cpcbAqi;
    if (p.cpcbAqi > peakHour.cpcbAqi) peakHour = p;
    if (p.cpcbAqi < bestHour.cpcbAqi) bestHour = p;
  }

  const avgAqi = Math.round(sumAqi / validPoints.length);
  return {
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
  };
}

function buildDailyOutlookSeries(
  hourlyForecast: HourlyForecastPoint[],
  formatters: TimeFormatters
): DailyOutlookPoint[] {
  const dailyMap = new Map<string, HourlyForecastPoint[]>();

  for (const pt of hourlyForecast) {
    if (!pt.timeEpochMs) continue;
    const localDateKey = formatters.dateFormatter.format(new Date(pt.timeEpochMs));
    const list = dailyMap.get(localDateKey);
    if (list) {
      list.push(pt);
    } else {
      dailyMap.set(localDateKey, [pt]);
    }
  }

  return Array.from(dailyMap.entries())
    .slice(0, 5)
    .map(([dateStr, points]) => aggregateDailyEntry(dateStr, points, formatters.weekdayFormatter));
}

function formatBestWindowRecommendation(bestAqi: number): string {
  if (bestAqi <= 50) {
    return `Lowest modeled pollution period today (Est. AQI ~${bestAqi}, Good). Favorable for outdoor activities and natural ventilation.`;
  }
  if (bestAqi <= 100) {
    return `Lowest modeled pollution period today (Est. AQI ~${bestAqi}, Satisfactory). Generally suitable for outdoor routines.`;
  }
  return `Lowest modeled period in available forecast (Est. AQI ~${bestAqi}), though pollution remains elevated. Keep outdoor exertion light.`;
}

function deriveForecastWindows(
  hourlyForecast: HourlyForecastPoint[],
  startForecastEpoch: number,
  hourFormatter: Intl.DateTimeFormat
): {
  bestWindow: AirQualityData['forecast']['bestOutdoorWindow'];
  worstWindow: AirQualityData['forecast']['highestRiskPeriod'];
} {
  const validNext24 = hourlyForecast.filter(
    (p): p is HourlyForecastPoint & { cpcbAqi: number; timeEpochMs: number } =>
      p.cpcbAqi !== null &&
      typeof p.timeEpochMs === 'number' &&
      p.timeEpochMs >= startForecastEpoch &&
      p.timeEpochMs <= startForecastEpoch + FORECAST_HORIZON_24_MS
  );

  if (validNext24.length < 4) {
    return { bestWindow: null, worstWindow: null };
  }

  let bestIdx = 0;
  let worstIdx = 0;
  for (let i = 1; i < validNext24.length; i++) {
    if (validNext24[i].cpcbAqi < validNext24[bestIdx].cpcbAqi) bestIdx = i;
    if (validNext24[i].cpcbAqi > validNext24[worstIdx].cpcbAqi) worstIdx = i;
  }

  const best = validNext24[bestIdx];
  const worst = validNext24[worstIdx];

  const bestIntervalMs =
    bestIdx < validNext24.length - 1
      ? Math.max(MS_PER_HOUR, validNext24[bestIdx + 1].timeEpochMs - best.timeEpochMs)
      : MS_PER_HOUR;
  const worstIntervalMs =
    worstIdx < validNext24.length - 1
      ? Math.max(MS_PER_HOUR, validNext24[worstIdx + 1].timeEpochMs - worst.timeEpochMs)
      : MS_PER_HOUR;

  const bestEndMs = best.timeEpochMs + bestIntervalMs * 2;
  const worstEndMs = worst.timeEpochMs + worstIntervalMs * 2;

  const isLowPollution = best.cpcbAqi <= 100;
  const bestRecommendation = formatBestWindowRecommendation(best.cpcbAqi);

  const worstPollutant = worst.dominantPollutant ?? 'Particulates';
  const worstWarning = `Peak modeled pollution window (Est. AQI ~${worst.cpcbAqi}, ${worstPollutant} elevated). Stay indoors, close windows, and avoid arterial roadways.`;

  return {
    bestWindow: {
      startEpochMs: best.timeEpochMs,
      endEpochMs: bestEndMs,
      start: best.hourFormatted,
      end: hourFormatter.format(new Date(bestEndMs)),
      aqi: best.cpcbAqi,
      recommendation: bestRecommendation,
      isLowPollutionPeriod: isLowPollution,
    },
    worstWindow: {
      startEpochMs: worst.timeEpochMs,
      endEpochMs: worstEndMs,
      start: worst.hourFormatted,
      end: hourFormatter.format(new Date(worstEndMs)),
      aqi: worst.cpcbAqi,
      pollutant: worst.dominantPollutant,
      warning: worstWarning,
    },
  };
}

function formatDominantPollutantValue(domMeasurement: PollutantMeasurement): string {
  if (domMeasurement.averagedValue !== null) {
    return `${domMeasurement.averagedValue} ${domMeasurement.unit} (rolling avg)`;
  }
  if (domMeasurement.value !== null) {
    return `${domMeasurement.value} ${domMeasurement.unit}`;
  }
  return 'elevated';
}

function buildSummaryText(
  locationName: string,
  cpcbResult: CPCBOverallResult,
  pollutants: Record<DominantPollutant, PollutantMeasurement>
): string {
  if (cpcbResult.isSufficientData && cpcbResult.aqi !== null && cpcbResult.dominantPollutant) {
    const dom = cpcbResult.dominantPollutant;
    const valStr = formatDominantPollutantValue(pollutants[dom]);
    return `Air quality in ${locationName} is currently ${cpcbResult.category.toUpperCase()} (AQI ${cpcbResult.aqi}, CPCB standard model estimate). The dominant pollutant is ${dom} at ${valStr}. ${getCPCBCautiousAdvisory(cpcbResult.category, dom)}`;
  }

  return `Air quality index calculation is currently unavailable for ${locationName} due to insufficient pollutant data from the monitoring provider (requires at least 3 pollutants including PM2.5 or PM10 with sufficient hourly coverage). Individual pollutant readings are shown below where available.`;
}

function resolveDataStatus(
  selectionStatus: CurrentSelectionResult['dataStatus'],
  cpcbResult: CPCBOverallResult
): AirQualityData['current']['dataStatus'] {
  if (selectionStatus === 'stale') return 'stale';
  if (!cpcbResult.isSufficientData) return 'insufficient_data';
  return cpcbResult.aqi === null ? 'unavailable' : 'available';
}

function resolveRoundedHourlyIndex(
  series: (number | null)[] | undefined,
  index: number
): number | null {
  if (index < 0) return null;
  const rawVal = sanitizeConcentration(series?.[index]);
  return rawVal === null ? null : Math.round(rawVal);
}

function resolveCurrentCpcb(
  currentAvgMap: Record<DominantPollutant, AveragedPollutantResult>,
  instantValues: Record<DominantPollutant, number | null>,
  currentIndex: number
): CPCBOverallResult {
  const cpcbResult = calculateOverallCPCB(currentAvgMap, true);
  if (!cpcbResult.isSufficientData && currentIndex >= 0) {
    const instantCpcb = calculateOverallCPCB(instantValues, true);
    if (instantCpcb.isSufficientData) {
      return instantCpcb;
    }
  }
  return cpcbResult;
}

interface RawCacheEntry {
  raw: OpenMeteoApiResponse;
  expiresAt: number;
}

function resolveCountryName(country: string | undefined, timezone: string): string {
  if (country && country.trim().length > 0) {
    return country;
  }
  return timezone.includes('Kolkata') ? 'India' : 'International';
}

function parseGeocodingEntry(entry: unknown): GeocodingResult | null {
  if (typeof entry !== 'object' || entry === null) {
    return null;
  }
  const r = entry as Record<string, unknown>;
  if (
    typeof r.id !== 'number' ||
    !Number.isFinite(r.id) ||
    typeof r.name !== 'string' ||
    typeof r.latitude !== 'number' ||
    !Number.isFinite(r.latitude) ||
    typeof r.longitude !== 'number' ||
    !Number.isFinite(r.longitude) ||
    typeof r.country !== 'string'
  ) {
    return null;
  }
  return {
    id: r.id,
    name: r.name,
    latitude: r.latitude,
    longitude: r.longitude,
    elevation:
      typeof r.elevation === 'number' && Number.isFinite(r.elevation) ? r.elevation : undefined,
    admin1: typeof r.admin1 === 'string' ? r.admin1 : undefined,
    country: r.country,
    countryCode: typeof r.country_code === 'string' ? r.country_code : undefined,
  };
}

function validateAndMapGeocodingResponse(raw: unknown): GeocodingResult[] {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new TypeError('Invalid geocoding response: expected JSON object');
  }
  const results = (raw as Record<string, unknown>).results;
  if (results === undefined || results === null) {
    return [];
  }
  if (!Array.isArray(results)) {
    throw new TypeError('Invalid geocoding response: "results" must be an array');
  }
  return results.map(parseGeocodingEntry).filter((item): item is GeocodingResult => item !== null);
}

function buildStandardBreakdown(params: {
  cpcbResult: CPCBOverallResult;
  usAqi: number | null;
  usCategory: ReturnType<typeof getUSEPACategory>;
  europeanAqi: number | null;
  europeanCategory: ReturnType<typeof getEuropeanCategory>;
}): AirQualityData['current']['standardBreakdown'] {
  const { cpcbResult, usAqi, usCategory, europeanAqi, europeanCategory } = params;
  return {
    cpcb: {
      aqi: cpcbResult.aqi,
      category: cpcbResult.category,
      isAvailable: cpcbResult.isSufficientData && cpcbResult.aqi !== null,
      isSufficientData: cpcbResult.isSufficientData,
      sourceLabel: cpcbResult.sourceLabel,
      averagingPeriodDescription:
        '24-hr backward rolling average for PM2.5, PM10, NO2, SO2; 8-hr for CO, O3',
      calculationMethod: 'CPCB National Air Quality Index (NAQI) linear interpolation standard',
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
  };
}

function buildCurrentAirQualitySection(params: {
  cpcbResult: CPCBOverallResult;
  colorInfo: ReturnType<typeof getAQIColor>;
  dataStatus: AirQualityData['current']['dataStatus'];
  pollutants: Record<DominantPollutant, PollutantMeasurement>;
  standardBreakdown: AirQualityData['current']['standardBreakdown'];
}): AirQualityData['current'] {
  const { cpcbResult, colorInfo, dataStatus, pollutants, standardBreakdown } = params;
  return {
    aqi: cpcbResult.aqi,
    category: cpcbResult.category,
    colorHex: colorInfo.hex,
    badgeVariant: colorInfo.badgeVariant,
    dominantPollutant: cpcbResult.dominantPollutant,
    healthImplication: getCPCBHealthImplication(cpcbResult.category),
    cautiousAdvisory: getCPCBCautiousAdvisory(cpcbResult.category, cpcbResult.dominantPollutant),
    isSufficientData: cpcbResult.isSufficientData,
    dataStatus,
    sourceLabel: cpcbResult.sourceLabel,
    averagingSummary: cpcbResult.averagingSummary,
    pollutants,
    standardBreakdown,
  };
}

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
        return this.normalizeResponse(cached.raw, locationName, country);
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
    referenceNowEpoch?: number
  ): AirQualityData {
    validateOpenMeteoResponse(raw);
    const hourly = raw.hourly;
    const nowEpoch = referenceNowEpoch ?? Date.now();
    const nowIso = new Date(nowEpoch).toISOString();

    const timezone = raw.timezone ?? 'UTC';
    const utcOffsetSeconds =
      typeof raw.utc_offset_seconds === 'number' ? raw.utc_offset_seconds : 0;
    const modelMeta = determineModelMetadata(raw.latitude, raw.longitude);
    const formatters = createTimeFormatters(timezone);

    const timePoints: ParsedTimePoint[] = (hourly.time ?? []).map((t, idx) => ({
      index: idx,
      epochMs: parseTimestampToEpochMs(t, utcOffsetSeconds),
      raw: t,
    }));

    const currentSelection = selectLatestEligibleCurrentReading(timePoints, nowEpoch);
    const currentIndex = currentSelection.currentIndex;
    const currentEpochMs = currentSelection.selectedEpochMs ?? nowEpoch;
    const currentTimestampIso = currentSelection.selectedTimestamp ?? nowIso;

    // Pre-parse and sort all 6 pollutant series ONCE, then slice in O(log n)
    const seriesMap = buildPreparedSeriesMap(hourly, timePoints, modelMeta.domain);
    const instantValues = extractInstantaneousPollutants(hourly, currentIndex);
    const currentAvgMap = computeRollingAverageMap(seriesMap, currentEpochMs);
    const cpcbResult = resolveCurrentCpcb(currentAvgMap, instantValues, currentIndex);

    const usAqi = resolveRoundedHourlyIndex(hourly.us_aqi, currentIndex);
    const usCategory = getUSEPACategory(usAqi);
    const europeanAqi = resolveRoundedHourlyIndex(hourly.european_aqi, currentIndex);
    const europeanCategory = getEuropeanCategory(europeanAqi);

    const colorInfo = getAQIColor(cpcbResult.category);
    const pollutants = buildCurrentPollutantMeasurements(instantValues, currentAvgMap, cpcbResult);

    const startForecastEpoch = currentIndex < 0 ? nowEpoch : currentEpochMs;
    const hourlyForecast = buildHourlyForecastSeries(
      hourly,
      timePoints,
      seriesMap,
      modelMeta.domain,
      formatters,
      startForecastEpoch
    );
    const dailyOutlook = buildDailyOutlookSeries(hourlyForecast, formatters);
    const { bestWindow, worstWindow } = deriveForecastWindows(
      hourlyForecast,
      startForecastEpoch,
      formatters.hourFormatter
    );
    const summaryText = buildSummaryText(locationName, cpcbResult, pollutants);
    const dataStatus = resolveDataStatus(currentSelection.dataStatus, cpcbResult);
    const resolvedCountry = resolveCountryName(country, timezone);

    return {
      location: {
        name: locationName,
        country: resolvedCountry,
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
      current: buildCurrentAirQualitySection({
        cpcbResult,
        colorInfo,
        dataStatus,
        pollutants,
        standardBreakdown: buildStandardBreakdown({
          cpcbResult,
          usAqi,
          usCategory,
          europeanAqi,
          europeanCategory,
        }),
      }),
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
