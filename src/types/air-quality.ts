export type AQIStandard = 'CPCB' | 'US_EPA' | 'EUROPEAN';

export type AQICategoryCPCB =
  'Good' | 'Satisfactory' | 'Moderate' | 'Poor' | 'Very Poor' | 'Severe';

export type AQICategoryUSEPA =
  | 'Good'
  | 'Moderate'
  | 'Unhealthy for Sensitive Groups'
  | 'Unhealthy'
  | 'Very Unhealthy'
  | 'Hazardous';

export type AQICategoryEuropean =
  'Good' | 'Fair' | 'Moderate' | 'Poor' | 'Very Poor' | 'Extremely Poor';

export type DominantPollutant = 'PM2.5' | 'PM10' | 'NO2' | 'SO2' | 'CO' | 'O3';

export type AirQualityDataSourceType = 'measured_station' | 'model_estimate';

export type CamsDomain = 'cams_global' | 'cams_europe' | 'other';
export type PrimaryCamsDomain = Exclude<CamsDomain, 'other'>;
export type AirQualityDataStatus = 'available' | 'insufficient_data' | 'unavailable' | 'stale';

export interface ModelMetadata {
  modelName: string;
  domain: CamsDomain;
  geographicDomain: string;
  spatialResolution: string;
  nativeTemporalResolutionSeconds: number;
  apiOutputIntervalSeconds: number;
  isHourlyInterpolated: boolean;
  modelInitTimestamp?: string | null;
  lastUpdateTimestamp?: string | null;
  updateIntervalHours?: number;
  attribution: string;
  provenanceNote: string;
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

export interface PollutantMeasurement {
  code: DominantPollutant;
  name: string;
  value: number | null; // latest/instantaneous concentration (ug/m3, CO in mg/m3)
  averagedValue?: number | null; // CPCB rolling average concentration (24-hr or 8-hr)
  averagingPeriodHours?: number; // 24 for PM2.5/PM10/NO2/SO2, 8 for CO/O3
  validHoursCount?: number; // count of valid hourly observations in window
  nativeModelSampleCount?: number; // count of independent native model timesteps
  interpolatedSampleCount?: number; // count of hourly interpolated values in window
  coverageDurationHours?: number; // temporal span in hours
  isStationObservation?: boolean; // false for CAMS
  requiredMinHours?: number; // 16 for 24-hr (66.7%), 6 for 8-hr (75%)
  coverageRatio?: number; // validHoursCount / averagingPeriodHours
  isSufficientCoverage?: boolean; // validHoursCount >= requiredMinHours
  windowStart?: string | null;
  windowEnd?: string | null;
  unit: string;
  subIndex: number | null; // CPCB Sub-Index calculated from averagedValue
  category?: string | null;
  safeLimit: number; // reference safe standard (e.g. 24-hr CPCB standard)
  standardName: string;
  isAvailable: boolean;
}

export interface HourlyForecastPoint {
  time: string; // ISO 8601 string or localized representation
  timeEpochMs?: number; // unambiguous UTC epoch milliseconds
  hourFormatted: string; // "14:00" in location timezone
  dateFormatted?: string; // "2026-11-19" in location timezone
  isInterpolated?: boolean; // true if interpolated between native model nodes
  isNativeModelStep?: boolean; // true if native model step (e.g. 3h for CAMS Global)
  cpcbAqi: number | null; // CPCB AQI derived from rolling average ending at this hour
  usAqi: number | null;
  europeanAqi: number | null;
  pm25: number | null;
  pm10: number | null;
  no2: number | null;
  so2: number | null;
  co: number | null;
  o3: number | null;
  pm25Averaged?: number | null;
  pm10Averaged?: number | null;
  dominantPollutant: DominantPollutant | null;
  isFavorableForOutdoor: boolean | null;
  isSufficientData: boolean;
  coverageHours?: number;
  nativeModelSampleCount?: number;
}

export interface DailyOutlookPoint {
  date: string; // YYYY-MM-DD
  dayOfWeek: string; // "Mon", "Tue"
  minAqi: number | null;
  maxAqi: number | null;
  avgAqi: number | null; // arithmetic average of valid forecast hourly AQI values
  category: string; // CPCB category or "Insufficient Data" / "Unavailable"
  dominantPollutant: DominantPollutant | null;
  highRiskPeriod: string | null; // e.g. "Morning 06:00 (AQI ~220)" or null
  bestActivityWindow: string | null; // e.g. "Afternoon 13:00 (AQI ~85)" or null
  isAvailable: boolean;
  validHoursCount?: number;
  nativeModelSampleCount?: number;
  coverageDurationHours?: number;
}

export interface StandardBreakdownEntry<TCat = string> {
  aqi: number | null;
  category: TCat;
  isAvailable?: boolean;
  isSufficientData?: boolean;
  sourceLabel?: string;
  averagingPeriodDescription?: string;
  calculationMethod?: string;
}

export interface AirQualityData {
  location: {
    name: string;
    admin1?: string; // State / Province
    country: string;
    countryCode?: string;
    latitude: number;
    longitude: number;
    timezone?: string; // IANA timezone string (e.g. "Asia/Kolkata")
    utcOffsetSeconds?: number;
  };
  timestamp: string; // ISO 8601 of latest eligible model estimate
  timestampEpochMs?: number; // UTC epoch ms of current valid estimate
  retrievedAt: string; // ISO 8601 when fetched
  modelAgeMinutes?: number; // age of model valid time relative to retrieval
  isStale?: boolean; // true if model valid time is older than 24 hours
  isModelEstimate: boolean; // true for CAMS / Open-Meteo model
  modelMeta?: ModelMetadata; // explicit model resolution, domain, and update cadence
  provider: {
    name: string;
    attribution: string;
    modelInfo: string;
  };
  activeStandard: AQIStandard;
  current: {
    aqi: number | null;
    category: string;
    colorHex: string;
    badgeVariant: 'good' | 'satisfactory' | 'moderate' | 'poor' | 'veryPoor' | 'severe';
    dominantPollutant: DominantPollutant | null;
    healthImplication: string;
    cautiousAdvisory: string;
    isSufficientData: boolean;
    dataStatus: AirQualityDataStatus;
    sourceLabel?: string; // Explicit distinction: CPCB station vs CAMS model estimate
    averagingSummary?: string; // e.g. "Based on 24-hr rolling average for PM2.5/PM10/NO2/SO2 and 8-hr for CO/O3"
    pollutants: Record<DominantPollutant, PollutantMeasurement>;
    standardBreakdown: {
      cpcb: StandardBreakdownEntry<AQICategoryCPCB | 'Insufficient Data'>;
      usEpa: StandardBreakdownEntry<AQICategoryUSEPA | 'Unavailable'>;
      european: StandardBreakdownEntry<AQICategoryEuropean | 'Unavailable'>;
    };
  };
  forecast: {
    hourly: HourlyForecastPoint[];
    daily: DailyOutlookPoint[];
    bestOutdoorWindow: {
      startEpochMs?: number;
      endEpochMs?: number;
      start: string;
      end: string;
      aqi: number;
      recommendation: string;
      isLowPollutionPeriod?: boolean;
    } | null;
    highestRiskPeriod: {
      startEpochMs?: number;
      endEpochMs?: number;
      start: string;
      end: string;
      aqi: number;
      pollutant: DominantPollutant | null;
      warning: string;
    } | null;
  };
  summaryText: string;
}

export interface GeocodingResult {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  elevation?: number;
  admin1?: string;
  country: string;
  countryCode?: string;
}
