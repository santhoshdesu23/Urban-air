import {
  AirQualityData,
  AveragedPollutantResult,
  CamsDomain,
  DailyOutlookPoint,
  DominantPollutant,
  HourlyForecastPoint,
  PollutantMeasurement,
} from '@/types/air-quality';
import {
  CPCBOverallResult,
  HourlyDataPoint,
  PreparedHourlyPoint,
  calculateOverallCPCB,
  calculatePollutantAverageFromPrepared,
  getCPCBCautiousAdvisory,
  getCPCBCategory,
  getCPCBHealthImplication,
  prepareHourlySeries,
} from './cpcb';
import { getAQIColor, getEuropeanCategory, getUSEPACategory } from './standards';
import {
  CurrentSelectionResult,
  FORECAST_HORIZON_24_MS,
  FORECAST_HORIZON_48_MS,
  MS_PER_HOUR,
  OpenMeteoApiResponse,
  OpenMeteoHourlyResponse,
  ParsedTimePoint,
  TimeFormatters,
  createTimeFormatters,
  determineModelMetadata,
  isNativeModelTimestep,
  parseTimestampToEpochMs,
  selectLatestEligibleCurrentReading,
} from './open-meteo-time';
import { convertCoUgToMg, sanitizeConcentration } from './open-meteo-validation';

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

  for (const [i, pt] of timePoints.entries()) {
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

function buildSinglePollutantMeasurement(
  code: DominantPollutant,
  instantValues: Record<DominantPollutant, number | null>,
  avgMap: Record<DominantPollutant, AveragedPollutantResult>,
  cpcbResult: CPCBOverallResult
): PollutantMeasurement {
  const avgInfo = avgMap[code];
  const instVal = instantValues[code];
  const isAvailable = instVal !== null || avgInfo.averagedValue !== null;

  return {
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

function buildCurrentPollutantMeasurements(
  instantValues: Record<DominantPollutant, number | null>,
  avgMap: Record<DominantPollutant, AveragedPollutantResult>,
  cpcbResult: CPCBOverallResult
): Record<DominantPollutant, PollutantMeasurement> {
  return {
    'PM2.5': buildSinglePollutantMeasurement('PM2.5', instantValues, avgMap, cpcbResult),
    PM10: buildSinglePollutantMeasurement('PM10', instantValues, avgMap, cpcbResult),
    NO2: buildSinglePollutantMeasurement('NO2', instantValues, avgMap, cpcbResult),
    SO2: buildSinglePollutantMeasurement('SO2', instantValues, avgMap, cpcbResult),
    CO: buildSinglePollutantMeasurement('CO', instantValues, avgMap, cpcbResult),
    O3: buildSinglePollutantMeasurement('O3', instantValues, avgMap, cpcbResult),
  };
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
    co: convertCoUgToMg(hourly.carbon_monoxide?.[idx]),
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
  dayEpochMs: number,
  points: HourlyForecastPoint[],
  weekdayFormatter: Intl.DateTimeFormat
): DailyOutlookPoint {
  const dayOfWeek = weekdayFormatter.format(new Date(dayEpochMs));
  const validPoints = points.filter(
    (p): p is HourlyForecastPoint & { cpcbAqi: number } => p.cpcbAqi !== null
  );
  const nativeStepCount = validPoints.filter((p) => p.isNativeModelStep).length;

  const firstValid = validPoints[0];
  if (!firstValid || validPoints.length < 4) {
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

  let minAqi = firstValid.cpcbAqi;
  let maxAqi = firstValid.cpcbAqi;
  let sumAqi = 0;
  let peakHour = firstValid;
  let bestHour = firstValid;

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
  const dailyMap = new Map<string, { dayEpochMs: number; points: HourlyForecastPoint[] }>();

  for (const pt of hourlyForecast) {
    if (typeof pt.timeEpochMs !== 'number') continue;
    const localDateKey = formatters.dateFormatter.format(new Date(pt.timeEpochMs));
    const bucket = dailyMap.get(localDateKey);
    if (bucket) {
      bucket.points.push(pt);
    } else {
      dailyMap.set(localDateKey, { dayEpochMs: pt.timeEpochMs, points: [pt] });
    }
  }

  return Array.from(dailyMap.entries())
    .slice(0, 5)
    .map(([dateStr, bucket]) =>
      aggregateDailyEntry(dateStr, bucket.dayEpochMs, bucket.points, formatters.weekdayFormatter)
    );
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
  for (const [i, candidate] of validNext24.entries()) {
    const currentBest = validNext24[bestIdx];
    const currentWorst = validNext24[worstIdx];
    if (currentBest && candidate.cpcbAqi < currentBest.cpcbAqi) bestIdx = i;
    if (currentWorst && candidate.cpcbAqi > currentWorst.cpcbAqi) worstIdx = i;
  }

  const best = validNext24[bestIdx];
  const worst = validNext24[worstIdx];
  if (!best || !worst) {
    return { bestWindow: null, worstWindow: null };
  }

  const nextAfterBest = validNext24[bestIdx + 1];
  const bestIntervalMs = nextAfterBest
    ? Math.max(MS_PER_HOUR, nextAfterBest.timeEpochMs - best.timeEpochMs)
    : MS_PER_HOUR;
  const nextAfterWorst = validNext24[worstIdx + 1];
  const worstIntervalMs = nextAfterWorst
    ? Math.max(MS_PER_HOUR, nextAfterWorst.timeEpochMs - worst.timeEpochMs)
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
  cpcbResult: CPCBOverallResult,
  fromExpiredCache: boolean
): AirQualityData['current']['dataStatus'] {
  if (selectionStatus === 'stale' || fromExpiredCache) return 'stale';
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

function resolveCountryName(country: string | undefined, timezone: string): string {
  if (country && country.trim().length > 0) {
    return country;
  }
  return timezone.includes('Kolkata') ? 'India' : 'International';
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

/**
 * Normalizes a validated Open-Meteo API response into the BreatheWise domain `AirQualityData`.
 */
export function normalizeOpenMeteoPayload(
  raw: OpenMeteoApiResponse,
  locationName: string,
  country?: string,
  referenceNowEpoch?: number,
  options?: { fromExpiredCache?: boolean }
): AirQualityData {
  const hourly = raw.hourly;
  const nowEpoch = referenceNowEpoch ?? Date.now();
  const nowIso = new Date(nowEpoch).toISOString();
  const fromExpiredCache = options?.fromExpiredCache === true;

  const timezone = raw.timezone ?? 'UTC';
  const utcOffsetSeconds = typeof raw.utc_offset_seconds === 'number' ? raw.utc_offset_seconds : 0;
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
  const dataStatus = resolveDataStatus(currentSelection.dataStatus, cpcbResult, fromExpiredCache);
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
    isStale: currentSelection.isStale || fromExpiredCache,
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
      standardBreakdown: buildStandardBreakdown({
        cpcbResult,
        usAqi,
        usCategory,
        europeanAqi,
        europeanCategory,
      }),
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
