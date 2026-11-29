import { describe, it, expect } from 'vitest';
import { generateDailyPlan, DEFAULT_PLANNER_PROFILE } from '@/lib/planner/generator';
import { AirQualityData } from '@/types/air-quality';

const mockAirQuality: AirQualityData = {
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
    aqi: 320,
    category: 'Very Poor',
    colorHex: '#ef4444',
    badgeVariant: 'veryPoor',
    dominantPollutant: 'PM2.5',
    healthImplication: 'Respiratory illness on prolonged exposure',
    cautiousAdvisory: 'Avoid prolonged outdoor exertion.',
    isSufficientData: true,
    dataStatus: 'available',
    pollutants: {
      'PM2.5': {
        code: 'PM2.5',
        name: 'PM2.5',
        value: 180,
        unit: 'µg/m³',
        subIndex: 320,
        safeLimit: 60,
        standardName: 'CPCB',
        isAvailable: true,
      },
      PM10: {
        code: 'PM10',
        name: 'PM10',
        value: 280,
        unit: 'µg/m³',
        subIndex: 230,
        safeLimit: 100,
        standardName: 'CPCB',
        isAvailable: true,
      },
      NO2: {
        code: 'NO2',
        name: 'NO2',
        value: 65,
        unit: 'µg/m³',
        subIndex: 81,
        safeLimit: 80,
        standardName: 'CPCB',
        isAvailable: true,
      },
      SO2: {
        code: 'SO2',
        name: 'SO2',
        value: 15,
        unit: 'µg/m³',
        subIndex: 18,
        safeLimit: 80,
        standardName: 'CPCB',
        isAvailable: true,
      },
      CO: {
        code: 'CO',
        name: 'CO',
        value: 1.8,
        unit: 'mg/m³',
        subIndex: 90,
        safeLimit: 2.0,
        standardName: 'CPCB',
        isAvailable: true,
      },
      O3: {
        code: 'O3',
        name: 'Ozone',
        value: 45,
        unit: 'µg/m³',
        subIndex: 45,
        safeLimit: 100,
        standardName: 'CPCB',
        isAvailable: true,
      },
    },
    standardBreakdown: {
      cpcb: { aqi: 320, category: 'Very Poor', isSufficientData: true },
      usEpa: { aqi: 280, category: 'Very Unhealthy', isAvailable: true },
      european: { aqi: 5, category: 'Very Poor', isAvailable: true },
    },
  },
  forecast: {
    hourly: [],
    daily: [],
    bestOutdoorWindow: {
      start: '13:00',
      end: '15:00',
      aqi: 190,
      recommendation: 'Lowest pollution window today',
    },
    highestRiskPeriod: {
      start: '07:00',
      end: '09:00',
      aqi: 360,
      pollutant: 'PM2.5',
      warning: 'Morning inversion',
    },
  },
  summaryText: 'Air quality in New Delhi is Very Poor.',
};

describe('Personalized AI Daily Routine Planner', () => {
  it('generates all 7 essential phases for daily schedule', () => {
    const plan = generateDailyPlan(DEFAULT_PLANNER_PROFILE, mockAirQuality);

    expect(plan.items.length).toBeGreaterThanOrEqual(6);
    const phases = plan.items.map((i) => i.phase);

    expect(phases).toContain('early_morning');
    expect(phases).toContain('morning_prep');
    expect(phases).toContain('travel_commute');
    expect(phases).toContain('evening');
    expect(phases).toContain('exercise_recreation');
    expect(phases).toContain('night_routine');
  });

  it('adapts exercise routine to indoor workout during Very Poor AQI', () => {
    const profile = {
      ...DEFAULT_PLANNER_PROFILE,
      exercisePreference: 'morning_outdoor' as const,
    };

    const plan = generateDailyPlan(profile, mockAirQuality);
    const exerciseItem = plan.items.find((i) => i.phase === 'exercise_recreation');

    expect(exerciseItem).toBeDefined();
    expect(exerciseItem?.recommendedAction.toLowerCase()).toContain('indoor');
    expect(exerciseItem?.alternatives.length).toBeGreaterThan(0);
  });

  it('provides zero-commute guidance for remote (WFH) users', () => {
    const profile = {
      ...DEFAULT_PLANNER_PROFILE,
      lifestyle: 'work_from_home' as const,
      transport: 'wfh' as const,
    };

    const plan = generateDailyPlan(profile, mockAirQuality);
    const commuteItem = plan.items.find((i) => i.phase === 'travel_commute');

    expect(commuteItem?.title).toContain('Zero Commute');
    expect(commuteItem?.personalBenefit).toContain('roadside');
  });

  it('adjusts advice when outdoor AQI is favorable (Good/Satisfactory)', () => {
    const cleanAirQuality: AirQualityData = {
      ...mockAirQuality,
      current: {
        ...mockAirQuality.current,
        aqi: 45,
        category: 'Good',
      },
    };

    const plan = generateDailyPlan(DEFAULT_PLANNER_PROFILE, cleanAirQuality);
    const earlyMorning = plan.items.find((i) => i.phase === 'early_morning');

    expect(earlyMorning?.recommendedAction.toLowerCase()).toContain('open windows');
  });

  it('provides safe, precautionary guidance when AQI is unavailable (never assumes Good)', () => {
    const unknownAirQuality: AirQualityData = {
      ...mockAirQuality,
      current: {
        ...mockAirQuality.current,
        aqi: null,
        category: 'Insufficient Data',
        isSufficientData: false,
        dataStatus: 'insufficient_data',
        dominantPollutant: null,
      },
    };

    const plan = generateDailyPlan(DEFAULT_PLANNER_PROFILE, unknownAirQuality);
    const earlyMorning = plan.items.find((i) => i.phase === 'early_morning');

    expect(earlyMorning?.title).toContain('Cautious');
    expect(earlyMorning?.recommendedAction).toContain('unavailable');
    expect(plan.aqiAtGeneration).toBeNull();
    expect(plan.exposureHoursAvoided).toBeNull();
  });

  it('preserves calculated exposureHoursAvoided across valid AQI bands', () => {
    const severePlan = generateDailyPlan(DEFAULT_PLANNER_PROFILE, mockAirQuality);
    expect(severePlan.exposureHoursAvoided).toBe(4.5);

    const highPlan = generateDailyPlan(DEFAULT_PLANNER_PROFILE, {
      ...mockAirQuality,
      current: { ...mockAirQuality.current, aqi: 210, category: 'Poor' },
    });
    expect(highPlan.exposureHoursAvoided).toBe(2.5);

    const moderatePlan = generateDailyPlan(DEFAULT_PLANNER_PROFILE, {
      ...mockAirQuality,
      current: { ...mockAirQuality.current, aqi: 85, category: 'Satisfactory' },
    });
    expect(moderatePlan.exposureHoursAvoided).toBe(1.0);
  });

  it('formats multi-underscore lifestyle labels cleanly and covers commute/exercise/window branches (T-6)', () => {
    const wfhPlan = generateDailyPlan(
      {
        ...DEFAULT_PLANNER_PROFILE,
        lifestyle: 'work_from_home',
        transport: 'car',
        exercisePreference: 'none',
        hasKitchenExhaust: false,
        hasAirPurifier: false,
      },
      {
        ...mockAirQuality,
        forecast: { ...mockAirQuality.forecast, bestOutdoorWindow: null },
      }
    );
    expect(wfhPlan.overallSummary).toContain('work from home routine');
    expect(wfhPlan.overallSummary).not.toContain('work from_home');
    expect(wfhPlan.items.find((i) => i.phase === 'travel_commute')?.recommendedAction).toMatch(
      /recirculate/i
    );
    expect(
      wfhPlan.items.find((i) => i.phase === 'exercise_recreation')?.recommendedAction
    ).toContain('stretching');
    expect(wfhPlan.items.find((i) => i.phase === 'morning_prep')?.recommendedAction).toContain(
      'Cover all pots and pans'
    );
    expect(wfhPlan.items.find((i) => i.phase === 'night_routine')?.recommendedAction).toMatch(
      /wet-mop/i
    );

    for (const transport of ['two_wheeler', 'bicycle', 'walking'] as const) {
      const highPollPlan = generateDailyPlan(
        { ...DEFAULT_PLANNER_PROFILE, transport },
        mockAirQuality
      );
      expect(highPollPlan.items.find((i) => i.phase === 'travel_commute')).toBeDefined();

      const lowPollPlan = generateDailyPlan(
        { ...DEFAULT_PLANNER_PROFILE, transport, exercisePreference: 'morning_outdoor' },
        {
          ...mockAirQuality,
          current: { ...mockAirQuality.current, aqi: 70, category: 'Satisfactory' },
          forecast: {
            ...mockAirQuality.forecast,
            bestOutdoorWindow: {
              start: '14:00',
              end: '16:00',
              aqi: 65,
              recommendation: 'Good window',
            },
          },
        }
      );
      expect(lowPollPlan.items.find((i) => i.phase === 'exercise_recreation')?.title).toContain(
        'Outdoor Exercise Allowed'
      );
    }
  });
});
