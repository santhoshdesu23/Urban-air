import type {
  AQICategoryCPCB,
  AveragedPollutantResult,
  DominantPollutant,
} from '@/types/air-quality';
import {
  CPCB_BREAKPOINTS,
  CPCB_POLLUTANT_CODES,
  getCPCBCategory,
  getCPCBSourceLabel,
  getRequiredAveragingPeriod,
  getRequiredMinHours,
  validatePollutantCoverage,
} from './cpcb-breakpoints';

export {
  CPCB_BREAKPOINTS,
  CPCB_MODEL_SOURCE_LABEL,
  CPCB_STATION_SOURCE_LABEL,
  CPCB_UNAVAILABLE_LABEL,
  getCPCBCautiousAdvisory,
  getCPCBCategory,
  getCPCBHealthImplication,
  getCPCBSourceLabel,
  getRequiredAveragingPeriod,
  getRequiredMinHours,
  validatePollutantCoverage,
} from './cpcb-breakpoints';
export type { CPCBBreakpoint } from './cpcb-breakpoints';

export interface HourlyDataPoint {
  timestamp: string | number | Date;
  value: number | null | undefined;
  isNativeModelStep?: boolean;
}

export interface RollingAverageResult {
  averagedValue: number | null;
  validHoursCount: number;
  nativeModelSampleCount: number;
  interpolatedSampleCount: number;
  coverageDurationHours: number;
  isStationObservation: boolean;
  coverageRatio: number;
  isSufficientCoverage: boolean;
  windowStart: string | null;
  windowEnd: string | null;
}

export interface PreparedHourlyPoint {
  epoch: number;
  value: number | null;
  isNativeModelStep?: boolean;
}

function parseValidHourlyPoint(r: HourlyDataPoint): PreparedHourlyPoint | null {
  if (r.timestamp === null || r.timestamp === undefined) return null;
  const epoch = typeof r.timestamp === 'number' ? r.timestamp : new Date(r.timestamp).getTime();
  if (Number.isNaN(epoch) || !Number.isFinite(epoch)) return null;

  const val = r.value;
  const cleanVal =
    typeof val === 'number' && !Number.isNaN(val) && Number.isFinite(val) && val >= 0 ? val : null;

  return { epoch, value: cleanVal, isNativeModelStep: r.isNativeModelStep };
}

function appendDedupedPoint(deduped: PreparedHourlyPoint[], pt: PreparedHourlyPoint): void {
  const last = deduped.at(-1);
  if (last?.epoch !== pt.epoch) {
    deduped.push({ epoch: pt.epoch, value: pt.value, isNativeModelStep: pt.isNativeModelStep });
    return;
  }
  if (pt.value !== null) {
    last.value = pt.value;
    if (pt.isNativeModelStep !== undefined) {
      last.isNativeModelStep = pt.isNativeModelStep;
    }
  }
}

/**
 * Parses timestamps, filters valid concentrations, sorts chronologically ascending,
 * and deduplicates identical timestamps once so rolling windows can be sliced in O(log n).
 */
export function prepareHourlySeries(records: HourlyDataPoint[]): PreparedHourlyPoint[] {
  if (!records || records.length === 0) {
    return [];
  }

  const parsedPoints: PreparedHourlyPoint[] = [];
  for (const r of records) {
    const pt = parseValidHourlyPoint(r);
    if (pt) parsedPoints.push(pt);
  }

  if (parsedPoints.length === 0) {
    return [];
  }

  parsedPoints.sort((a, b) => a.epoch - b.epoch);

  const deduped: PreparedHourlyPoint[] = [];
  for (const pt of parsedPoints) {
    appendDedupedPoint(deduped, pt);
  }
  return deduped;
}

function lowerBoundEpoch(points: PreparedHourlyPoint[], targetEpoch: number): number {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const midPoint = points[mid];
    if (midPoint && midPoint.epoch < targetEpoch) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

function emptyRollingResult(isStationObservation: boolean): RollingAverageResult {
  return {
    averagedValue: null,
    validHoursCount: 0,
    nativeModelSampleCount: 0,
    interpolatedSampleCount: 0,
    coverageDurationHours: 0,
    isStationObservation,
    coverageRatio: 0,
    isSufficientCoverage: false,
    windowStart: null,
    windowEnd: null,
  };
}

function resolveTargetEpoch(
  deduped: PreparedHourlyPoint[],
  targetTimestamp?: string | number | Date
): number {
  const latestEpoch = deduped.at(-1)?.epoch ?? 0;
  if (targetTimestamp === undefined || targetTimestamp === null) {
    return latestEpoch;
  }
  const targetEpoch =
    typeof targetTimestamp === 'number' ? targetTimestamp : new Date(targetTimestamp).getTime();
  return Number.isNaN(targetEpoch) || !Number.isFinite(targetEpoch) ? latestEpoch : targetEpoch;
}

function resolveNativeSampleCount(explicitNativeCount: number, validHoursCount: number): number {
  if (explicitNativeCount > 0) return explicitNativeCount;
  return validHoursCount > 0 ? Math.max(1, Math.round(validHoursCount / 3)) : 0;
}

function resolveCoverageDurationHours(
  deduped: PreparedHourlyPoint[],
  startIdx: number,
  endIdx: number,
  validHoursCount: number
): number {
  const startPoint = deduped[startIdx];
  const endPoint = deduped[endIdx - 1];
  if (endIdx - startIdx > 1 && startPoint && endPoint) {
    return Number(((endPoint.epoch - startPoint.epoch) / 3600000).toFixed(1));
  }
  return validHoursCount > 0 ? 1 : 0;
}

/**
 * Evaluates a backward-looking rolling average over a pre-sorted, deduplicated series.
 */
export function calculateRollingAveragePrepared(
  deduped: PreparedHourlyPoint[],
  windowHours: number,
  minHours: number,
  targetTimestamp?: string | number | Date,
  isStationObservation: boolean = false
): RollingAverageResult {
  if (deduped.length === 0 || windowHours <= 0 || minHours <= 0) {
    return emptyRollingResult(isStationObservation);
  }

  const targetEpoch = resolveTargetEpoch(deduped, targetTimestamp);
  const windowStartEpoch = targetEpoch - windowHours * 3600000 - 60000;
  const windowEndEpoch = targetEpoch + 60000;

  const startIdx = lowerBoundEpoch(deduped, windowStartEpoch);
  const endIdx = lowerBoundEpoch(deduped, windowEndEpoch + 1);

  let sum = 0;
  let validHoursCount = 0;
  let explicitNativeCount = 0;

  for (let i = startIdx; i < endIdx; i++) {
    const pt = deduped[i];
    if (pt?.value === null || pt?.value === undefined) continue;
    sum += pt.value;
    validHoursCount++;
    if (pt.isNativeModelStep) explicitNativeCount++;
  }

  const nativeModelSampleCount = resolveNativeSampleCount(explicitNativeCount, validHoursCount);
  const firstWindowPoint = deduped[startIdx];
  const coverageDurationHours = resolveCoverageDurationHours(
    deduped,
    startIdx,
    endIdx,
    validHoursCount
  );
  const coverageRatio = Number((validHoursCount / windowHours).toFixed(3));
  const isSufficientCoverage = validatePollutantCoverage(validHoursCount, windowHours, minHours);
  const averagedValue =
    isSufficientCoverage && validHoursCount > 0 ? Number((sum / validHoursCount).toFixed(2)) : null;

  return {
    averagedValue,
    validHoursCount,
    nativeModelSampleCount,
    interpolatedSampleCount: validHoursCount,
    coverageDurationHours,
    isStationObservation,
    coverageRatio,
    isSufficientCoverage,
    windowStart: firstWindowPoint
      ? new Date(firstWindowPoint.epoch).toISOString()
      : new Date(targetEpoch - (windowHours - 1) * 3600000).toISOString(),
    windowEnd: new Date(targetEpoch).toISOString(),
  };
}

/**
 * Calculates a backward-looking rolling average for an hourly time series.
 */
export function calculateRollingAverage(
  records: HourlyDataPoint[],
  windowHours: number,
  minHours: number,
  targetTimestamp?: string | number | Date,
  isStationObservation: boolean = false
): RollingAverageResult {
  if (!records || records.length === 0 || windowHours <= 0 || minHours <= 0) {
    return emptyRollingResult(isStationObservation);
  }
  const deduped = prepareHourlySeries(records);
  return calculateRollingAveragePrepared(
    deduped,
    windowHours,
    minHours,
    targetTimestamp,
    isStationObservation
  );
}

export type { AveragedPollutantResult } from '@/types/air-quality';

export function calculatePollutantAverageFromPrepared(
  prepared: PreparedHourlyPoint[],
  pollutant: DominantPollutant,
  targetTimestamp?: string | number | Date,
  isStationObservation: boolean = false
): AveragedPollutantResult {
  const windowHours = getRequiredAveragingPeriod(pollutant);
  const minHours = getRequiredMinHours(pollutant);
  const result = calculateRollingAveragePrepared(
    prepared,
    windowHours,
    minHours,
    targetTimestamp,
    isStationObservation
  );

  return {
    pollutant,
    averagedValue: result.averagedValue,
    averagingPeriodHours: windowHours,
    validHoursCount: result.validHoursCount,
    nativeModelSampleCount: result.nativeModelSampleCount,
    interpolatedSampleCount: result.interpolatedSampleCount,
    coverageDurationHours: result.coverageDurationHours,
    isStationObservation: result.isStationObservation,
    requiredMinHours: minHours,
    coverageRatio: result.coverageRatio,
    isSufficientCoverage: result.isSufficientCoverage,
    windowStart: result.windowStart,
    windowEnd: result.windowEnd,
  };
}

/**
 * Calculates a pollutant's rolling average using its official CPCB averaging period and threshold.
 */
export function calculatePollutantAverage(
  records: HourlyDataPoint[],
  pollutant: DominantPollutant,
  targetTimestamp?: string | number | Date,
  isStationObservation: boolean = false
): AveragedPollutantResult {
  const prepared = prepareHourlySeries(records);
  return calculatePollutantAverageFromPrepared(
    prepared,
    pollutant,
    targetTimestamp,
    isStationObservation
  );
}

/**
 * Calculates a single pollutant's CPCB Sub-Index via official linear interpolation formula.
 *
 * Formula:
 * Ip = [ (I_Hi - I_Lo) / (B_Hi - B_Lo) * (Cp - B_Lo) ] + I_Lo
 *
 * Returns null if concentration is null, undefined, NaN, Infinite, or negative.
 * Preserves genuine 0 values (concentration 0 yields sub-index 0).
 */
export function calculateCPCBSubIndex(
  pollutant: DominantPollutant,
  concentration: number | null | undefined
): number | null {
  if (
    concentration === null ||
    concentration === undefined ||
    Number.isNaN(concentration) ||
    !Number.isFinite(concentration) ||
    concentration < 0
  ) {
    return null;
  }

  const ranges = CPCB_BREAKPOINTS[pollutant];
  if (!ranges || ranges.length === 0) return null;

  for (const [i, range] of ranges.entries()) {
    // First band is inclusive of 0 [cLow, cHigh].
    // Subsequent bands are (cLow, cHigh] to create contiguous intervals without integer gaps.
    const isMatch =
      i === 0
        ? concentration >= range.cLow && concentration <= range.cHigh
        : concentration > range.cLow && concentration <= range.cHigh;

    if (isMatch) {
      const index =
        ((range.iHigh - range.iLow) / (range.cHigh - range.cLow)) * (concentration - range.cLow) +
        range.iLow;
      return Math.round(index);
    }
  }

  // If concentration exceeds highest defined breakpoint:
  const lastRange = ranges.at(-1);
  if (lastRange && concentration > lastRange.cHigh) {
    const extrapolated =
      ((lastRange.iHigh - lastRange.iLow) / (lastRange.cHigh - lastRange.cLow)) *
        (concentration - lastRange.cLow) +
      lastRange.iLow;
    // CPCB maximum index scale is 500
    return Math.min(500, Math.round(extrapolated));
  }

  return 0;
}

export type PollutantInput =
  | number
  | null
  | undefined
  | AveragedPollutantResult
  | {
      value?: number | null;
      averagedValue?: number | null;
      isSufficientCoverage?: boolean;
    };

export interface CPCBOverallResult {
  aqi: number | null;
  category: AQICategoryCPCB | 'Insufficient Data';
  dominantPollutant: DominantPollutant | null;
  subIndices: Partial<Record<DominantPollutant, number | null>>;
  isSufficientData: boolean;
  eligiblePollutantCount: number;
  hasParticulate: boolean;
  sourceLabel: string;
  averagingSummary: string;
}

function sanitizePositiveNumber(val: unknown): number | null {
  return typeof val === 'number' && !Number.isNaN(val) && Number.isFinite(val) && val >= 0
    ? val
    : null;
}

function extractEligibleConcentration(input: PollutantInput): number | null {
  if (input === null || input === undefined) {
    return null;
  }
  if (typeof input === 'number') {
    return sanitizePositiveNumber(input);
  }
  if (input.isSufficientCoverage === false) {
    return null;
  }
  const candidate = input.averagedValue ?? input.value;
  return sanitizePositiveNumber(candidate);
}

/**
 * Determines overall CPCB AQI and dominant pollutant following CPCB NAQI guidelines.
 *
 * Requirements:
 * 1. At least 3 valid pollutants.
 * 2. At least one must be PM2.5 or PM10.
 * 3. Individual pollutants must meet their coverage criteria (16/24h or 6/8h) when passed as averaged objects.
 * 4. Overall AQI is the maximum of eligible sub-indices.
 * 5. If data is insufficient, aqi is null, category is 'Insufficient Data', never converts to 0 or Good.
 */
export function calculateOverallCPCB(
  pollutants: Partial<Record<DominantPollutant, PollutantInput>>,
  isModelEstimate: boolean = true
): CPCBOverallResult {
  const subIndices: Partial<Record<DominantPollutant, number | null>> = {};
  let maxIndex = 0;
  let dominant: DominantPollutant | null = null;
  let hasParticulate = false;
  let eligiblePollutantCount = 0;

  for (const code of CPCB_POLLUTANT_CODES) {
    if (!Object.hasOwn(pollutants, code)) {
      continue;
    }
    const input = pollutants[code];
    const concentration = extractEligibleConcentration(input);
    const sub = concentration === null ? null : calculateCPCBSubIndex(code, concentration);
    subIndices[code] = sub;

    if (sub === null) {
      continue;
    }

    eligiblePollutantCount++;
    if (code === 'PM2.5' || code === 'PM10') {
      hasParticulate = true;
    }
    if (dominant === null || sub > maxIndex) {
      maxIndex = sub;
      dominant = code;
    }
  }

  // CPCB NAQI requirement: At least 3 pollutants, including PM10 or PM2.5
  const isSufficientData = eligiblePollutantCount >= 3 && hasParticulate;
  const sourceLabel = getCPCBSourceLabel(isModelEstimate, isSufficientData);
  const averagingSummary =
    'CPCB standard: 24-hr backward rolling average for PM2.5, PM10, NO2, SO2 (min. 16h valid); 8-hr for CO, O3 (min. 6h valid).';

  if (!isSufficientData) {
    return {
      aqi: null,
      category: 'Insufficient Data',
      dominantPollutant: null,
      subIndices,
      isSufficientData: false,
      eligiblePollutantCount,
      hasParticulate,
      sourceLabel,
      averagingSummary,
    };
  }

  return {
    aqi: maxIndex,
    category: getCPCBCategory(maxIndex),
    dominantPollutant: dominant,
    subIndices,
    isSufficientData: true,
    eligiblePollutantCount,
    hasParticulate,
    sourceLabel,
    averagingSummary,
  };
}
