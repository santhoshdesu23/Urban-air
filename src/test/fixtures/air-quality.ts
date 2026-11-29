import type { AirQualityData } from '@/types/air-quality';

export function createMockAirQualityData(
  overrides?: Partial<Omit<AirQualityData, 'current' | 'forecast' | 'location'>> & {
    location?: Partial<AirQualityData['location']>;
    current?: Partial<AirQualityData['current']>;
    forecast?: Partial<AirQualityData['forecast']>;
  }
): AirQualityData {
  const base: AirQualityData = {
    location: {
      name: 'New Delhi',
      country: 'India',
      latitude: 28.6139,
      longitude: 77.209,
      timezone: 'Asia/Kolkata',
    },
    timestamp: new Date().toISOString(),
    retrievedAt: new Date().toISOString(),
    isModelEstimate: true,
    provider: {
      name: 'Copernicus Atmospheric Service',
      attribution: 'CAMS & Open-Meteo',
      modelInfo: 'CAMS atmospheric model',
    },
    activeStandard: 'CPCB',
    current: {
      aqi: 185,
      category: 'Moderate',
      colorHex: '#b45309',
      badgeVariant: 'moderate',
      dominantPollutant: 'PM2.5',
      healthImplication: 'Breathing discomfort to sensitive people.',
      cautiousAdvisory: 'Reduce prolonged outdoor exertion.',
      isSufficientData: true,
      dataStatus: 'available',
      pollutants: {
        'PM2.5': {
          code: 'PM2.5',
          name: 'PM2.5',
          value: 85,
          unit: 'µg/m³',
          subIndex: 185,
          safeLimit: 60,
          standardName: 'CPCB',
          isAvailable: true,
        },
        PM10: {
          code: 'PM10',
          name: 'PM10',
          value: 140,
          unit: 'µg/m³',
          subIndex: 127,
          safeLimit: 100,
          standardName: 'CPCB',
          isAvailable: true,
        },
        NO2: {
          code: 'NO2',
          name: 'NO2',
          value: 40,
          unit: 'µg/m³',
          subIndex: 50,
          safeLimit: 80,
          standardName: 'CPCB',
          isAvailable: true,
        },
        SO2: {
          code: 'SO2',
          name: 'SO2',
          value: 12,
          unit: 'µg/m³',
          subIndex: 15,
          safeLimit: 80,
          standardName: 'CPCB',
          isAvailable: true,
        },
        CO: {
          code: 'CO',
          name: 'CO',
          value: 1.1,
          unit: 'mg/m³',
          subIndex: 55,
          safeLimit: 2.0,
          standardName: 'CPCB',
          isAvailable: true,
        },
        O3: {
          code: 'O3',
          name: 'Ozone',
          value: 48,
          unit: 'µg/m³',
          subIndex: 48,
          safeLimit: 100,
          standardName: 'CPCB',
          isAvailable: true,
        },
      },
      standardBreakdown: {
        cpcb: { aqi: 185, category: 'Moderate', isSufficientData: true },
        usEpa: { aqi: 166, category: 'Unhealthy', isAvailable: true },
        european: { aqi: 4, category: 'Poor', isAvailable: true },
      },
    },
    forecast: {
      hourly: [],
      daily: [],
      bestOutdoorWindow: {
        start: '13:00',
        end: '15:00',
        aqi: 110,
        recommendation: 'Best window today.',
      },
      highestRiskPeriod: {
        start: '07:00',
        end: '09:00',
        aqi: 240,
        pollutant: 'PM2.5',
        warning: 'Morning peak.',
      },
    },
    summaryText: 'Air quality in New Delhi is Moderate.',
  };

  return {
    ...base,
    ...overrides,
    location: { ...base.location, ...overrides?.location },
    current: { ...base.current, ...overrides?.current },
    forecast: { ...base.forecast, ...overrides?.forecast },
  };
}
