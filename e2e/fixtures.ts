import type { Page } from '@playwright/test';

export function buildE2EAirQualityPayload(name = 'New Delhi', country = 'India') {
  const baseEpoch = Date.now();
  const hourly = Array.from({ length: 6 }, (_, i) => {
    const t = new Date(baseEpoch + i * 3600_000);
    const hourStr = `${String(t.getUTCHours()).padStart(2, '0')}:00`;
    return {
      time: t.toISOString(),
      timeEpochMs: t.getTime(),
      hourFormatted: hourStr,
      dateFormatted: t.toISOString().slice(0, 10),
      isInterpolated: i % 3 !== 0,
      isNativeModelStep: i % 3 === 0,
      cpcbAqi: 140 + i * 10,
      usAqi: 130 + i * 8,
      europeanAqi: 3,
      pm25: 68 + i * 3,
      pm10: 115 + i * 4,
      no2: 38,
      so2: 12,
      co: 1.1,
      o3: 42,
      dominantPollutant: 'PM2.5' as const,
      isFavorableForOutdoor: false,
      isSufficientData: true,
    };
  });

  const daily = [
    {
      date: '2026-11-30',
      dayOfWeek: 'Mon',
      minAqi: 120,
      maxAqi: 210,
      avgAqi: 165,
      category: 'Moderate' as const,
      dominantPollutant: 'PM2.5' as const,
      highRiskPeriod: '08:00 (AQI ~210)',
      bestActivityWindow: '14:00 (AQI ~120)',
      isAvailable: true,
    },
    {
      date: '2026-12-01',
      dayOfWeek: 'Tue',
      minAqi: 110,
      maxAqi: 195,
      avgAqi: 152,
      category: 'Moderate' as const,
      dominantPollutant: 'PM2.5' as const,
      highRiskPeriod: '08:00 (AQI ~195)',
      bestActivityWindow: '15:00 (AQI ~110)',
      isAvailable: true,
    },
  ];

  return {
    location: {
      name,
      country,
      latitude: 28.6139,
      longitude: 77.209,
      timezone: 'Asia/Kolkata',
    },
    timestamp: new Date(baseEpoch).toISOString(),
    retrievedAt: new Date(baseEpoch).toISOString(),
    isModelEstimate: true,
    modelMeta: {
      modelName: 'Copernicus CAMS Global Atmospheric Composition Model',
      domain: 'cams_global',
      geographicDomain: 'Global Atmospheric Domain',
      spatialResolution: '~45 km grid',
      nativeTemporalResolutionSeconds: 10800,
      apiOutputIntervalSeconds: 3600,
      isHourlyInterpolated: true,
      updateIntervalHours: 12,
      attribution: 'Copernicus CAMS',
      provenanceNote: 'Modeled dispersion estimate',
    },
    provider: {
      name: 'Copernicus Atmospheric Service',
      attribution: 'CAMS & Open-Meteo',
      modelInfo: 'CAMS atmospheric model',
    },
    activeStandard: 'CPCB' as const,
    current: {
      aqi: 185,
      category: 'Moderate' as const,
      colorHex: '#b45309',
      badgeVariant: 'moderate' as const,
      dominantPollutant: 'PM2.5' as const,
      healthImplication: 'Breathing discomfort to sensitive people.',
      cautiousAdvisory: 'Reduce prolonged outdoor exertion.',
      isSufficientData: true,
      dataStatus: 'available' as const,
      pollutants: {
        'PM2.5': {
          code: 'PM2.5' as const,
          name: 'Fine Particulate Matter (PM2.5)',
          value: 85,
          unit: 'µg/m³',
          subIndex: 185,
          safeLimit: 60,
          standardName: 'CPCB 24-hr standard',
          isAvailable: true,
        },
        PM10: {
          code: 'PM10' as const,
          name: 'Coarse Particulate Matter (PM10)',
          value: 140,
          unit: 'µg/m³',
          subIndex: 127,
          safeLimit: 100,
          standardName: 'CPCB 24-hr standard',
          isAvailable: true,
        },
        NO2: {
          code: 'NO2' as const,
          name: 'Nitrogen Dioxide (NO2)',
          value: 40,
          unit: 'µg/m³',
          subIndex: 50,
          safeLimit: 80,
          standardName: 'CPCB 24-hr standard',
          isAvailable: true,
        },
        SO2: {
          code: 'SO2' as const,
          name: 'Sulphur Dioxide (SO2)',
          value: 12,
          unit: 'µg/m³',
          subIndex: 15,
          safeLimit: 80,
          standardName: 'CPCB 24-hr standard',
          isAvailable: true,
        },
        CO: {
          code: 'CO' as const,
          name: 'Carbon Monoxide (CO)',
          value: 1.1,
          unit: 'mg/m³',
          subIndex: 55,
          safeLimit: 2.0,
          standardName: 'CPCB 8-hr standard',
          isAvailable: true,
        },
        O3: {
          code: 'O3' as const,
          name: 'Ozone (O3)',
          value: 48,
          unit: 'µg/m³',
          subIndex: 48,
          safeLimit: 100,
          standardName: 'CPCB 8-hr standard',
          isAvailable: true,
        },
      },
      standardBreakdown: {
        cpcb: { aqi: 185, category: 'Moderate' as const, isSufficientData: true },
        usEpa: { aqi: 166, category: 'Unhealthy' as const, isAvailable: true },
        european: { aqi: 4, category: 'Poor' as const, isAvailable: true },
      },
    },
    forecast: {
      hourly,
      daily,
      bestOutdoorWindow: {
        start: '13:00',
        end: '15:00',
        aqi: 110,
        recommendation: 'Best outdoor window today.',
        isLowPollutionPeriod: false,
      },
      highestRiskPeriod: {
        start: '07:00',
        end: '09:00',
        aqi: 240,
        pollutant: 'PM2.5' as const,
        warning: 'Morning peak.',
      },
    },
    summaryText: `Air quality in ${name} is Moderate.`,
  };
}

export async function installMockApiRoutes(page: Page): Promise<void> {
  await page.route('**/api/air-quality**', async (route) => {
    const reqUrl = new URL(route.request().url());
    const name = reqUrl.searchParams.get('name') ?? 'New Delhi';
    const country = reqUrl.searchParams.get('country') ?? 'India';
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(buildE2EAirQualityPayload(name, country)),
    });
  });

  await page.route('**/api/location/search**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        results: [
          {
            id: 101,
            name: 'Pune',
            admin1: 'Maharashtra',
            country: 'India',
            countryCode: 'IN',
            latitude: 18.52,
            longitude: 73.85,
          },
          {
            id: 102,
            name: 'Patna',
            admin1: 'Bihar',
            country: 'India',
            countryCode: 'IN',
            latitude: 25.59,
            longitude: 85.13,
          },
        ],
      }),
    });
  });

  await page.route('**/api/assistant', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        structuredResponse: {
          summary: 'Prefer indoor exercise while CPCB AQI stays around 185.',
          aqiContext: 'Server AQI 185 (Moderate, dominant PM2.5).',
          recommendedActions: ['Exercise indoors', 'Use HEPA air filtration'],
          reasons: ['Elevated PM2.5 increases inhalation exposure during vigorous exertion.'],
          personalImpact: 'Lowers fine particulate intake during peak morning hours.',
          environmentalImpact: 'N/A',
          confidence: 'High',
          sources: ['CPCB NAQI Guidelines'],
          safetyCaveats: ['Not medical advice; consult a clinician if symptomatic.'],
        },
        isDeterministicFallback: false,
        provider: 'google',
        model: 'gemini-e2e-mock',
        providerNotice: 'Live AI response generated via Google Gemini.',
      }),
    });
  });
}
