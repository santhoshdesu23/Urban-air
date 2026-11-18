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

export interface PollutantMeasurement {
  code: DominantPollutant;
  name: string;
  value: number | null; // in ug/m3 or mg/m3 for CO (null if unavailable)
  unit: string;
  subIndex: number | null; // CPCB Sub-Index or standard sub-index (null if unavailable)
  category?: string | null;
  safeLimit: number; // reference safe standard (e.g. 24-hr CPCB or WHO guideline)
  standardName: string;
  isAvailable: boolean;
}

export interface HourlyForecastPoint {
  time: string; // ISO 8601 string
  hourFormatted: string; // "14:00"
  cpcbAqi: number | null;
  usAqi: number | null;
  europeanAqi: number | null;
  pm25: number | null;
  pm10: number | null;
  no2: number | null;
  so2: number | null;
  co: number | null;
  o3: number | null;
  dominantPollutant: DominantPollutant | null;
  isFavorableForOutdoor: boolean | null;
  isSufficientData: boolean;
}

export interface DailyOutlookPoint {
  date: string; // YYYY-MM-DD
  dayOfWeek: string; // "Mon", "Tue"
  minAqi: number | null;
  maxAqi: number | null;
  avgAqi: number | null;
  category: string; // CPCB category or "Insufficient Data" / "Unavailable"
  dominantPollutant: DominantPollutant | null;
  highRiskPeriod: string | null; // e.g. "Morning 06:00 - 09:00" or null
  bestActivityWindow: string | null; // e.g. "Afternoon 13:00 - 16:00" or null
  isAvailable: boolean;
}

export interface AirQualityData {
  location: {
    name: string;
    admin1?: string; // State / Province
    country: string;
    countryCode?: string;
    latitude: number;
    longitude: number;
    timezone?: string;
  };
  timestamp: string; // ISO 8601 of reading / model run
  retrievedAt: string; // ISO 8601 when fetched
  isModelEstimate: boolean; // true for CAMS / Open-Meteo model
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
    dataStatus: 'available' | 'insufficient_data' | 'unavailable';
    pollutants: Record<DominantPollutant, PollutantMeasurement>;
    standardBreakdown: {
      cpcb: {
        aqi: number | null;
        category: AQICategoryCPCB | 'Insufficient Data';
        isSufficientData: boolean;
      };
      usEpa: {
        aqi: number | null;
        category: AQICategoryUSEPA | 'Unavailable';
        isAvailable: boolean;
      };
      european: {
        aqi: number | null;
        category: AQICategoryEuropean | 'Unavailable';
        isAvailable: boolean;
      };
    };
  };
  forecast: {
    hourly: HourlyForecastPoint[];
    daily: DailyOutlookPoint[];
    bestOutdoorWindow: {
      start: string;
      end: string;
      aqi: number;
      recommendation: string;
    } | null;
    highestRiskPeriod: {
      start: string;
      end: string;
      aqi: number;
      pollutant: DominantPollutant;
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
