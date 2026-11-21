import { AQICategoryCPCB, DominantPollutant } from '@/types/air-quality';

export interface CPCBBreakpoint {
  cLow: number;
  cHigh: number;
  iLow: number;
  iHigh: number;
}

/**
 * CPCB Indian National Air Quality Index (NAQI) Breakpoints (Official 2014 Standard)
 * Concentrations in µg/m³, except CO in mg/m³.
 *
 * Contiguous boundaries are used to eliminate integer gap bugs for fractional concentrations
 * (e.g. 30.01, 30.5, 30.99, 31, 31.5) without accidental fallthrough to zero or null.
 */
export const CPCB_BREAKPOINTS: Record<DominantPollutant, CPCBBreakpoint[]> = {
  'PM2.5': [
    { cLow: 0, cHigh: 30, iLow: 0, iHigh: 50 },
    { cLow: 30, cHigh: 60, iLow: 51, iHigh: 100 },
    { cLow: 60, cHigh: 90, iLow: 101, iHigh: 200 },
    { cLow: 90, cHigh: 120, iLow: 201, iHigh: 300 },
    { cLow: 120, cHigh: 250, iLow: 301, iHigh: 400 },
    { cLow: 250, cHigh: 500, iLow: 401, iHigh: 500 },
  ],
  PM10: [
    { cLow: 0, cHigh: 50, iLow: 0, iHigh: 50 },
    { cLow: 50, cHigh: 100, iLow: 51, iHigh: 100 },
    { cLow: 100, cHigh: 250, iLow: 101, iHigh: 200 },
    { cLow: 250, cHigh: 350, iLow: 201, iHigh: 300 },
    { cLow: 350, cHigh: 430, iLow: 301, iHigh: 400 },
    { cLow: 430, cHigh: 600, iLow: 401, iHigh: 500 },
  ],
  NO2: [
    { cLow: 0, cHigh: 40, iLow: 0, iHigh: 50 },
    { cLow: 40, cHigh: 80, iLow: 51, iHigh: 100 },
    { cLow: 80, cHigh: 180, iLow: 101, iHigh: 200 },
    { cLow: 180, cHigh: 280, iLow: 201, iHigh: 300 },
    { cLow: 280, cHigh: 400, iLow: 301, iHigh: 400 },
    { cLow: 400, cHigh: 600, iLow: 401, iHigh: 500 },
  ],
  SO2: [
    { cLow: 0, cHigh: 40, iLow: 0, iHigh: 50 },
    { cLow: 40, cHigh: 80, iLow: 51, iHigh: 100 },
    { cLow: 80, cHigh: 380, iLow: 101, iHigh: 200 },
    { cLow: 380, cHigh: 800, iLow: 201, iHigh: 300 },
    { cLow: 800, cHigh: 1600, iLow: 301, iHigh: 400 },
    { cLow: 1600, cHigh: 2000, iLow: 401, iHigh: 500 },
  ],
  CO: [
    { cLow: 0.0, cHigh: 1.0, iLow: 0, iHigh: 50 },
    { cLow: 1.0, cHigh: 2.0, iLow: 51, iHigh: 100 },
    { cLow: 2.0, cHigh: 10.0, iLow: 101, iHigh: 200 },
    { cLow: 10.0, cHigh: 17.0, iLow: 201, iHigh: 300 },
    { cLow: 17.0, cHigh: 34.0, iLow: 301, iHigh: 400 },
    { cLow: 34.0, cHigh: 50.0, iLow: 401, iHigh: 500 },
  ],
  O3: [
    { cLow: 0, cHigh: 50, iLow: 0, iHigh: 50 },
    { cLow: 50, cHigh: 100, iLow: 51, iHigh: 100 },
    { cLow: 100, cHigh: 168, iLow: 101, iHigh: 200 },
    { cLow: 168, cHigh: 208, iLow: 201, iHigh: 300 },
    { cLow: 208, cHigh: 748, iLow: 301, iHigh: 400 },
    { cLow: 748, cHigh: 1000, iLow: 401, iHigh: 500 },
  ],
};

/**
 * Standard source labels distinguishing Copernicus CAMS model estimates
 * from official CPCB ground monitoring station observations.
 */
export const CPCB_MODEL_SOURCE_LABEL = 'CPCB-breakpoint-based model estimate — CAMS / Open-Meteo';
export const CPCB_STATION_SOURCE_LABEL = 'CPCB Official Ground Monitoring Station Observation';
export const CPCB_UNAVAILABLE_LABEL = 'CPCB AQI unavailable — insufficient eligible data.';

/**
 * Returns the appropriate source attribution label.
 */
export function getCPCBSourceLabel(isModelEstimate: boolean, isSufficientData: boolean): string {
  if (!isSufficientData) {
    return CPCB_UNAVAILABLE_LABEL;
  }
  return isModelEstimate ? CPCB_MODEL_SOURCE_LABEL : CPCB_STATION_SOURCE_LABEL;
}

/**
 * Returns required averaging period in hours per pollutant according to CPCB NAQI guidelines.
 * 24 hours for PM2.5, PM10, NO2, SO2.
 * 8 hours for CO, O3.
 */
export function getRequiredAveragingPeriod(pollutant: DominantPollutant): number {
  switch (pollutant) {
    case 'CO':
    case 'O3':
      return 8;
    case 'PM2.5':
    case 'PM10':
    case 'NO2':
    case 'SO2':
    default:
      return 24;
  }
}

/**
 * Returns required minimum number of valid hourly observations for data sufficiency:
 * - 16 hours for 24-hr pollutants (66.7% coverage requirement): Official CPCB statutory rule.
 * - 6 hours for 8-hr pollutants (75% coverage requirement): Environmental data completeness convention.
 */
export function getRequiredMinHours(pollutant: DominantPollutant): number {
  switch (pollutant) {
    case 'CO':
    case 'O3':
      return 6; // Standard 75% completeness convention for 8-hr window
    case 'PM2.5':
    case 'PM10':
    case 'NO2':
    case 'SO2':
    default:
      return 16; // Statutory CPCB requirement (minimum 16 hours in 24 hours)
  }
}

/**
 * Validates whether an observation count meets CPCB data sufficiency criteria.
 */
export function validatePollutantCoverage(
  validHoursCount: number,
  windowHours: number,
  minHours: number
): boolean {
  if (validHoursCount < 0 || windowHours <= 0 || minHours <= 0) return false;
  return validHoursCount >= minHours;
}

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

/**
 * Calculates a backward-looking rolling average for an hourly time series.
 *
 * Rules:
 * - Window is strictly backward-looking ending at targetTimestamp (no future data leakage).
 * - Deduplicates duplicate timestamps safely.
 * - Handles unsorted / out-of-order timestamps by sorting ascending first.
 * - Treats null, undefined, NaN, Infinity, and negative values as invalid hours without substituting zeros.
 * - Preserves legitimate 0 values.
 * - Enforces minimum valid hours criteria (e.g. 16/24 or 6/8).
 * - Distinguishes native model samples from interpolated API points and station observations.
 */
export function calculateRollingAverage(
  records: HourlyDataPoint[],
  windowHours: number,
  minHours: number,
  targetTimestamp?: string | number | Date,
  isStationObservation: boolean = false
): RollingAverageResult {
  if (!records || records.length === 0 || windowHours <= 0 || minHours <= 0) {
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

  // Parse and filter valid timestamps
  const parsedPoints: { epoch: number; value: number | null; isNativeModelStep?: boolean }[] = [];
  for (const r of records) {
    if (r.timestamp === null || r.timestamp === undefined) continue;
    const epoch = new Date(r.timestamp).getTime();
    if (isNaN(epoch)) continue;

    const val = r.value;
    const cleanVal =
      val !== null &&
      val !== undefined &&
      typeof val === 'number' &&
      !isNaN(val) &&
      isFinite(val) &&
      val >= 0
        ? val
        : null;

    parsedPoints.push({ epoch, value: cleanVal, isNativeModelStep: r.isNativeModelStep });
  }

  if (parsedPoints.length === 0) {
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

  // Sort ascending by time
  parsedPoints.sort((a, b) => a.epoch - b.epoch);

  // Deduplicate identical timestamps (keep latest non-null value)
  const deduped: { epoch: number; value: number | null; isNativeModelStep?: boolean }[] = [];
  for (const pt of parsedPoints) {
    const last = deduped[deduped.length - 1];
    if (last && last.epoch === pt.epoch) {
      if (pt.value !== null) {
        last.value = pt.value;
        if (pt.isNativeModelStep !== undefined) last.isNativeModelStep = pt.isNativeModelStep;
      }
    } else {
      deduped.push({ epoch: pt.epoch, value: pt.value, isNativeModelStep: pt.isNativeModelStep });
    }
  }

  // Determine target timestamp (defaults to latest timestamp in dataset)
  let targetEpoch: number;
  if (targetTimestamp !== undefined && targetTimestamp !== null) {
    targetEpoch = new Date(targetTimestamp).getTime();
    if (isNaN(targetEpoch)) {
      targetEpoch = deduped[deduped.length - 1].epoch;
    }
  } else {
    targetEpoch = deduped[deduped.length - 1].epoch;
  }

  // Backward window of windowHours ending at targetEpoch
  // Temporal span covers up to windowHours before targetEpoch
  // 60-second tolerance accounts for minor clock skew or interval variance
  const windowStartEpoch = targetEpoch - windowHours * 3600000 - 60000;
  const windowEndEpoch = targetEpoch + 60000;

  const windowPoints = deduped.filter(
    (pt) => pt.epoch >= windowStartEpoch && pt.epoch <= windowEndEpoch
  );

  let sum = 0;
  let validHoursCount = 0;
  let explicitNativeCount = 0;

  for (const pt of windowPoints) {
    if (pt.value !== null) {
      sum += pt.value;
      validHoursCount++;
      if (pt.isNativeModelStep) {
        explicitNativeCount++;
      }
    }
  }

  const nativeModelSampleCount =
    explicitNativeCount > 0
      ? explicitNativeCount
      : validHoursCount > 0
        ? Math.max(1, Math.round(validHoursCount / 3))
        : 0;

  const interpolatedSampleCount = validHoursCount;
  const coverageDurationHours =
    windowPoints.length > 1
      ? Number(
          ((windowPoints[windowPoints.length - 1].epoch - windowPoints[0].epoch) / 3600000).toFixed(
            1
          )
        )
      : validHoursCount > 0
        ? 1
        : 0;

  const coverageRatio = Number((validHoursCount / windowHours).toFixed(3));
  const isSufficientCoverage = validatePollutantCoverage(validHoursCount, windowHours, minHours);

  const averagedValue =
    isSufficientCoverage && validHoursCount > 0 ? Number((sum / validHoursCount).toFixed(2)) : null;

  return {
    averagedValue,
    validHoursCount,
    nativeModelSampleCount,
    interpolatedSampleCount,
    coverageDurationHours,
    isStationObservation,
    coverageRatio,
    isSufficientCoverage,
    windowStart:
      windowPoints.length > 0
        ? new Date(windowPoints[0].epoch).toISOString()
        : new Date(targetEpoch - (windowHours - 1) * 3600000).toISOString(),
    windowEnd: new Date(targetEpoch).toISOString(),
  };
}

export interface AveragedPollutantResult {
  pollutant: DominantPollutant;
  value?: number | null;
  averagedValue: number | null;
  averagingPeriodHours: number;
  validHoursCount: number;
  nativeModelSampleCount?: number;
  interpolatedSampleCount?: number;
  coverageDurationHours?: number;
  isStationObservation?: boolean;
  requiredMinHours: number;
  coverageRatio: number;
  isSufficientCoverage: boolean;
  windowStart: string | null;
  windowEnd: string | null;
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
  const windowHours = getRequiredAveragingPeriod(pollutant);
  const minHours = getRequiredMinHours(pollutant);
  const result = calculateRollingAverage(
    records,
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
    isNaN(concentration) ||
    !isFinite(concentration) ||
    concentration < 0
  ) {
    return null;
  }

  const ranges = CPCB_BREAKPOINTS[pollutant];
  if (!ranges) return null;

  for (let i = 0; i < ranges.length; i++) {
    const range = ranges[i];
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
  const lastRange = ranges[ranges.length - 1];
  if (concentration > lastRange.cHigh) {
    const extrapolated =
      ((lastRange.iHigh - lastRange.iLow) / (lastRange.cHigh - lastRange.cLow)) *
        (concentration - lastRange.cLow) +
      lastRange.iLow;
    // CPCB maximum index scale is 500
    return Math.min(500, Math.round(extrapolated));
  }

  return 0;
}

/**
 * Returns the official CPCB category for a given AQI index.
 * Returns 'Insufficient Data' if aqi is null, undefined, NaN, or invalid.
 */
export function getCPCBCategory(
  aqi: number | null | undefined
): AQICategoryCPCB | 'Insufficient Data' {
  if (aqi === null || aqi === undefined || isNaN(aqi) || !isFinite(aqi) || aqi < 0) {
    return 'Insufficient Data';
  }
  if (aqi <= 50) return 'Good';
  if (aqi <= 100) return 'Satisfactory';
  if (aqi <= 200) return 'Moderate';
  if (aqi <= 300) return 'Poor';
  if (aqi <= 400) return 'Very Poor';
  return 'Severe';
}

/**
 * Health implication text according to CPCB documentation.
 */
export function getCPCBHealthImplication(category: AQICategoryCPCB | 'Insufficient Data'): string {
  switch (category) {
    case 'Good':
      return 'Minimal health impact. Air quality is considered satisfactory.';
    case 'Satisfactory':
      return 'May cause minor breathing discomfort to sensitive people.';
    case 'Moderate':
      return 'May cause breathing discomfort to people with lung disease, asthma, and heart conditions.';
    case 'Poor':
      return 'May cause breathing discomfort to most people on prolonged outdoor exposure.';
    case 'Very Poor':
      return 'May cause respiratory illness to people on prolonged exposure. Significant effect on sensitive groups.';
    case 'Severe':
      return 'May cause respiratory effects even on healthy people and serious health impacts on sensitive groups.';
    case 'Insufficient Data':
    default:
      return 'CPCB AQI unavailable — insufficient eligible data. Health implications cannot be reliably determined.';
  }
}

/**
 * Cautious, practical everyday advice for CPCB categories.
 */
export function getCPCBCautiousAdvisory(
  category: AQICategoryCPCB | 'Insufficient Data',
  dominant: DominantPollutant | null
): string {
  const pollutantLabel = dominant || 'pollutant';
  switch (category) {
    case 'Good':
      return 'Ideal conditions for outdoor walks, exercise, and natural ventilation.';
    case 'Satisfactory':
      return 'Generally safe for outdoor activities. Highly sensitive individuals should observe how they feel.';
    case 'Moderate':
      return `Elevated ${pollutantLabel} levels. Sensitive groups, elderly, and young children should moderate strenuous outdoor activities.`;
    case 'Poor':
      return `High ${pollutantLabel} concentration. Consider moving intense workouts indoors and keeping windows closed during peak traffic hours.`;
    case 'Very Poor':
      return `Critical ${pollutantLabel} levels. Avoid prolonged outdoor exertion. Use an effective N95/FFP2 mask when commuting outside. Keep air purifiers active indoors.`;
    case 'Severe':
      return `Severe pollution emergency. Remain indoors where possible, seal window gaps, run HEPA filtration, and avoid all unnecessary outdoor transit.`;
    case 'Insufficient Data':
    default:
      return 'Insufficient pollutant data to calculate CPCB AQI. Please check individual pollutant measurements below or consult local environmental advisories.';
  }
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

  for (const [key, input] of Object.entries(pollutants)) {
    const code = key as DominantPollutant;
    let concentration: number | null = null;
    let isCoverageOk = true;

    if (input !== null && input !== undefined) {
      if (typeof input === 'number') {
        concentration = !isNaN(input) && isFinite(input) && input >= 0 ? input : null;
      } else if (typeof input === 'object') {
        if (input.isSufficientCoverage === false) {
          isCoverageOk = false;
        }
        const candidate =
          'averagedValue' in input && input.averagedValue !== undefined
            ? input.averagedValue
            : 'value' in input
              ? input.value
              : null;
        if (candidate !== null && candidate !== undefined && typeof candidate === 'number') {
          concentration =
            !isNaN(candidate) && isFinite(candidate) && candidate >= 0 ? candidate : null;
        }
      }
    }

    if (isCoverageOk && concentration !== null) {
      const sub = calculateCPCBSubIndex(code, concentration);
      subIndices[code] = sub;
      if (sub !== null) {
        eligiblePollutantCount++;
        if (code === 'PM2.5' || code === 'PM10') {
          hasParticulate = true;
        }
        if (dominant === null || sub > maxIndex) {
          maxIndex = sub;
          dominant = code;
        }
      }
    } else {
      subIndices[code] = null;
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
