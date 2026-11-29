import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  OpenMeteoAirQualityProvider,
  sanitizeConcentration,
  validateOpenMeteoResponse,
  OpenMeteoApiResponse,
} from '@/lib/air-quality/open-meteo';
import {
  calculateOverallCPCB,
  calculateCPCBSubIndex,
  getCPCBCategory,
} from '@/lib/air-quality/cpcb';
import {
  getUSEPACategory,
  getEuropeanCategory,
  getAQIColor,
  getStandardAdvisory,
  getStandardHealthImplication,
} from '@/lib/air-quality/standards';

function createMockApiResponse(
  overrides?: Partial<OpenMeteoApiResponse['hourly']>
): OpenMeteoApiResponse {
  const times = [
    new Date(Date.now() - 3600000).toISOString(),
    new Date().toISOString(),
    new Date(Date.now() + 3600000).toISOString(),
    new Date(Date.now() + 7200000).toISOString(),
    new Date(Date.now() + 10800000).toISOString(),
    new Date(Date.now() + 14400000).toISOString(),
    new Date(Date.now() + 18000000).toISOString(),
    new Date(Date.now() + 21600000).toISOString(),
  ];

  return {
    latitude: 28.61,
    longitude: 77.2,
    generationtime_ms: 1.2,
    utc_offset_seconds: 19800,
    timezone: 'Asia/Kolkata',
    hourly: {
      time: times,
      pm2_5: [85, 95, 110, 120, 105, 90, 80, 75],
      pm10: [150, 180, 200, 210, 190, 170, 160, 150],
      nitrogen_dioxide: [40, 45, 50, 55, 48, 42, 38, 35],
      sulphur_dioxide: [10, 12, 14, 15, 13, 11, 10, 9],
      carbon_monoxide: [1200, 1400, 1600, 1500, 1300, 1100, 1000, 900], // in ug/m3 -> 1.4 mg/m3
      ozone: [30, 35, 40, 45, 38, 32, 28, 25],
      us_aqi: [165, 172, 178, 182, 175, 168, 162, 158],
      european_aqi: [4, 4, 4, 4, 4, 3, 3, 3],
      ...overrides,
    },
  };
}

describe('Data Integrity & Zero Fabricated Values Suite', () => {
  const provider = new OpenMeteoAirQualityProvider();

  // 1. All pollutant values valid
  it('1. calculates correct AQI and sub-indices when all pollutants are valid', () => {
    const raw = createMockApiResponse();
    const result = provider.normalizeResponse(raw, 'Delhi', 'India');

    expect(result.current.aqi).toBeGreaterThan(0);
    expect(result.current.isSufficientData).toBe(true);
    expect(result.current.dataStatus).toBe('available');
    expect(result.current.dominantPollutant).toBeDefined();
    expect(result.current.pollutants['PM2.5'].value).toBe(95);
    expect(result.current.pollutants.PM10.value).toBe(180);
    expect(result.current.pollutants.CO.value).toBe(1.4); // 1400 ug/m3 -> 1.4 mg/m3
    expect(result.current.standardBreakdown.usEpa.aqi).toBe(172);
    expect(result.current.standardBreakdown.european.aqi).toBe(4);
  });

  // 2. PM2.5 missing
  it('2. handles missing PM2.5 without inventing values or crashing (relies on PM10)', () => {
    const raw = createMockApiResponse({
      pm2_5: [null, null, null, null, null, null, null, null],
    });
    const result = provider.normalizeResponse(raw, 'Delhi', 'India');

    expect(result.current.pollutants['PM2.5'].value).toBeNull();
    expect(result.current.pollutants['PM2.5'].subIndex).toBeNull();
    expect(result.current.pollutants['PM2.5'].isAvailable).toBe(false);
    // CPCB NAQI still valid because PM10, NO2, SO2, CO, O3 are present (>=3 with particulate)
    expect(result.current.isSufficientData).toBe(true);
    expect(result.current.dominantPollutant).not.toBe('PM2.5');
    expect(result.current.dominantPollutant).toBe('PM10');
  });

  // 3. PM10 missing
  it('3. handles missing PM10 without inventing values (relies on PM2.5)', () => {
    const raw = createMockApiResponse({
      pm10: [null, null, null, null, null, null, null, null],
    });
    const result = provider.normalizeResponse(raw, 'Delhi', 'India');

    expect(result.current.pollutants.PM10.value).toBeNull();
    expect(result.current.pollutants.PM10.subIndex).toBeNull();
    expect(result.current.pollutants.PM10.isAvailable).toBe(false);
    expect(result.current.isSufficientData).toBe(true);
    expect(result.current.dominantPollutant).toBe('PM2.5');
  });

  // 4. NO2 missing
  it('4. handles missing NO2 without substituting fake default concentrations', () => {
    const raw = createMockApiResponse({
      nitrogen_dioxide: [null, null, null, null, null, null, null, null],
    });
    const result = provider.normalizeResponse(raw, 'Delhi', 'India');

    expect(result.current.pollutants.NO2.value).toBeNull();
    expect(result.current.pollutants.NO2.subIndex).toBeNull();
    expect(result.current.pollutants.NO2.isAvailable).toBe(false);
    expect(result.current.isSufficientData).toBe(true);
  });

  // 5. Multiple pollutants missing
  it('5. handles multiple missing pollutants (PM10, SO2, O3 missing)', () => {
    const raw = createMockApiResponse({
      pm10: [null, null, null, null, null, null, null, null],
      sulphur_dioxide: [null, null, null, null, null, null, null, null],
      ozone: [null, null, null, null, null, null, null, null],
    });
    const result = provider.normalizeResponse(raw, 'Delhi', 'India');

    expect(result.current.pollutants.PM10.value).toBeNull();
    expect(result.current.pollutants.SO2.value).toBeNull();
    expect(result.current.pollutants.O3.value).toBeNull();
    // 3 remaining pollutants: PM2.5, NO2, CO -> exactly satisfies >= 3 with PM2.5!
    expect(result.current.isSufficientData).toBe(true);
    expect(result.current.aqi).toBeGreaterThan(0);
  });

  // 6. All pollutant data missing
  it('6. produces Insufficient Data and null AQI when all pollutants are null', () => {
    const raw = createMockApiResponse({
      pm2_5: [null, null, null, null, null, null, null, null],
      pm10: [null, null, null, null, null, null, null, null],
      nitrogen_dioxide: [null, null, null, null, null, null, null, null],
      sulphur_dioxide: [null, null, null, null, null, null, null, null],
      carbon_monoxide: [null, null, null, null, null, null, null, null],
      ozone: [null, null, null, null, null, null, null, null],
    });
    const result = provider.normalizeResponse(raw, 'Delhi', 'India');

    expect(result.current.aqi).toBeNull();
    expect(result.current.category).toBe('Insufficient Data');
    expect(result.current.dominantPollutant).toBeNull();
    expect(result.current.isSufficientData).toBe(false);
    expect(result.current.dataStatus).toBe('insufficient_data');
    expect(result.current.cautiousAdvisory).toContain('Insufficient pollutant data');
    expect(result.summaryText).toContain('insufficient pollutant data');
  });

  // 7. Legitimate zero concentration
  it('7. preserves genuine 0 concentration and does not treat 0 as missing data', () => {
    expect(sanitizeConcentration(0)).toBe(0);
    expect(calculateCPCBSubIndex('PM2.5', 0)).toBe(0);
    expect(calculateCPCBSubIndex('CO', 0)).toBe(0);

    const cpcb = calculateOverallCPCB({
      'PM2.5': 0,
      PM10: 0,
      NO2: 0,
    });
    expect(cpcb.isSufficientData).toBe(true);
    expect(cpcb.aqi).toBe(0);
    expect(cpcb.category).toBe('Good');
  });

  // 8. NaN, Infinity, and invalid numbers
  it('8. treats NaN, Infinity, -10, and non-numeric inputs as null (unavailable)', () => {
    expect(sanitizeConcentration(NaN)).toBeNull();
    expect(sanitizeConcentration(Infinity)).toBeNull();
    expect(sanitizeConcentration(-Infinity)).toBeNull();
    expect(sanitizeConcentration(-15)).toBeNull();
    expect(sanitizeConcentration('invalid')).toBeNull();
    expect(sanitizeConcentration('')).toBeNull();
    expect(sanitizeConcentration(undefined)).toBeNull();
    expect(sanitizeConcentration(null)).toBeNull();

    expect(calculateCPCBSubIndex('PM2.5', NaN)).toBeNull();
    expect(calculateCPCBSubIndex('PM2.5', Infinity)).toBeNull();
    expect(calculateCPCBSubIndex('PM2.5', -50)).toBeNull();
  });

  // 9. Missing US AQI
  it('9. does not invent or substitute CPCB AQI when US AQI is missing from provider', () => {
    const raw = createMockApiResponse({
      us_aqi: [null, null, null, null, null, null, null, null],
    });
    const result = provider.normalizeResponse(raw, 'Delhi', 'India');

    expect(result.current.standardBreakdown.usEpa.aqi).toBeNull();
    expect(result.current.standardBreakdown.usEpa.category).toBe('Unavailable');
    expect(result.current.standardBreakdown.usEpa.isAvailable).toBe(false);
    expect(getUSEPACategory(null)).toBe('Unavailable');
  });

  // 10. Missing European AQI
  it('10. does not invent a constant 2 when European AQI is missing from provider', () => {
    const raw = createMockApiResponse({
      european_aqi: [null, null, null, null, null, null, null, null],
    });
    const result = provider.normalizeResponse(raw, 'Delhi', 'India');

    expect(result.current.standardBreakdown.european.aqi).toBeNull();
    expect(result.current.standardBreakdown.european.category).toBe('Unavailable');
    expect(result.current.standardBreakdown.european.isAvailable).toBe(false);
    expect(getEuropeanCategory(null)).toBe('Unavailable');
  });

  // 11. Insufficient CPCB data (e.g. missing both PM2.5 and PM10, or only 2 pollutants)
  it('11. refuses to calculate CPCB AQI if fewer than 3 pollutants or missing both PM2.5 and PM10', () => {
    // Only NO2 and SO2 (no particulate matter)
    const resultNoParticulate = calculateOverallCPCB({
      NO2: 40,
      SO2: 20,
      CO: 1.0,
      O3: 30,
    });
    expect(resultNoParticulate.isSufficientData).toBe(false);
    expect(resultNoParticulate.aqi).toBeNull();
    expect(resultNoParticulate.category).toBe('Insufficient Data');

    // Only PM2.5 and NO2 (only 2 pollutants, requires >=3)
    const resultTwoPollutants = calculateOverallCPCB({
      'PM2.5': 80,
      NO2: 40,
    });
    expect(resultTwoPollutants.isSufficientData).toBe(false);
    expect(resultTwoPollutants.aqi).toBeNull();
    expect(resultTwoPollutants.category).toBe('Insufficient Data');
  });

  // 12. Empty forecast time series
  it('12. throws validation error on empty forecast time array without fabricating data', () => {
    const malformed = {
      latitude: 28.61,
      longitude: 77.2,
      generationtime_ms: 1.0,
      utc_offset_seconds: 0,
      timezone: 'UTC',
      hourly: {
        time: [],
      },
    };

    expect(() => validateOpenMeteoResponse(malformed)).toThrow(
      'Air quality provider returned an empty time series.'
    );
  });

  // 13. Null forecast entries
  it('13. preserves nulls in hourly forecast and does not substitute 0 or false outdoors', () => {
    const raw = createMockApiResponse({
      pm2_5: [80, null, null, 120, null, null, null, null],
      pm10: [150, null, null, 200, null, null, null, null],
    });
    const result = provider.normalizeResponse(raw, 'Delhi', 'India');

    // Index 1 has missing particulates
    const secondHour = result.forecast.hourly[1];
    expect(secondHour?.pm25).toBeNull();
    expect(secondHour?.pm10).toBeNull();
    expect(secondHour?.cpcbAqi).toBeNull();
    expect(secondHour?.isFavorableForOutdoor).toBeNull();
  });

  // 14. Invalid timestamps in time array
  it('14. excludes invalid timestamps without throwing or fabricating fake hours', () => {
    const rawInvalidOnly = createMockApiResponse({
      time: ['invalid-date', 'not-a-timestamp', '2026-99-99T99:99:99Z'],
      pm2_5: [50, 60, 70],
      pm10: [90, 100, 110],
    });
    const invalidResult = provider.normalizeResponse(rawInvalidOnly, 'Delhi', 'India');
    expect(invalidResult.current.aqi).toBeNull();
    expect(invalidResult.current.dataStatus).toBe('insufficient_data');
    expect(invalidResult.forecast.bestOutdoorWindow).toBeNull();
    expect(invalidResult.forecast.highestRiskPeriod).toBeNull();
    expect(invalidResult.forecast.daily).toEqual([]);
    expect(invalidResult.forecast.hourly.every((pt) => pt.timeEpochMs === undefined)).toBe(true);

    const nowMs = Date.now();
    const t1 = new Date(nowMs + 10 * 3600_000).toISOString().slice(0, 13) + ':00';
    const t2 = new Date(nowMs + 11 * 3600_000).toISOString().slice(0, 13) + ':00';
    const rawMixed = {
      ...createMockApiResponse({
        time: ['invalid-date', t2, 'not-a-timestamp', t1],
        pm2_5: [999, 65, 888, 45],
        pm10: [999, 110, 888, 80],
      }),
      utc_offset_seconds: 0,
    };
    const mixedResult = provider.normalizeResponse(rawMixed, 'Delhi', 'India');
    expect(mixedResult.forecast.hourly).toHaveLength(2);
    expect(mixedResult.forecast.hourly.every((pt) => typeof pt.timeEpochMs === 'number')).toBe(
      true
    );
    expect(mixedResult.forecast.hourly.map((pt) => pt.pm25)).toEqual([65, 45]);
  });

  // 15. Malformed API response structure
  it('15. rejects malformed API responses safely via runtime validation', () => {
    expect(() => validateOpenMeteoResponse(null)).toThrow('expected JSON object');
    expect(() => validateOpenMeteoResponse({})).toThrow('missing "hourly"');
    expect(() => validateOpenMeteoResponse({ hourly: {} })).toThrow('missing or invalid "time"');
  });

  // 16. Category and Color safety: Insufficient Data never maps to Good or Severe
  it('16. maps Insufficient Data to neutral slate color and never to Good green or Severe purple', () => {
    expect(getCPCBCategory(null)).toBe('Insufficient Data');
    expect(getCPCBCategory(NaN)).toBe('Insufficient Data');
    expect(getCPCBCategory(-5)).toBe('Insufficient Data');

    const color = getAQIColor('Insufficient Data');
    expect(color.hex).toBe('#64748b'); // Slate-500 neutral
    expect(color.bgClass).toContain('slate');

    const unavailColor = getAQIColor('Unavailable');
    expect(unavailColor.hex).toBe('#64748b');
  });

  // 17. Cache correctness, coordinate alias isolation & bounded FIFO eviction
  describe('Provider Cache Hit/Miss, Multi-Input Key Isolation & Bounded FIFO Eviction', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('17. serves cached coordinate payload across city aliases without mixing city names', async () => {
      const cacheProvider = new OpenMeteoAirQualityProvider();
      const raw = createMockApiResponse();
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(JSON.stringify(raw), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );

      const first = await cacheProvider.fetchAirQuality(28.6139, 77.209, 'New Delhi', 'India');
      const second = await cacheProvider.fetchAirQuality(
        28.6139,
        77.209,
        'Connaught Place',
        'India'
      );

      // Upstream API called only once for identical rounded coordinates
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(first.location.name).toBe('New Delhi');
      expect(second.location.name).toBe('Connaught Place');
      expect(second.summaryText).toContain('Connaught Place');
      expect(cacheProvider.getCacheSize()).toBe(1);
    });

    it('18. bounds in-memory cache with FIFO eviction at 200 entries and supports clearCache()', async () => {
      const cacheProvider = new OpenMeteoAirQualityProvider();
      const raw = createMockApiResponse();
      vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
        Promise.resolve(
          new Response(JSON.stringify(raw), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        )
      );

      for (let i = 0; i < 205; i++) {
        await cacheProvider.fetchAirQuality(10 + i * 0.01, 70, `City-${i}`, 'India');
      }

      expect(cacheProvider.getCacheSize()).toBe(200);
      cacheProvider.clearCache();
      expect(cacheProvider.getCacheSize()).toBe(0);
    });

    it('19. returns standard-aligned health implications and advisories for US EPA and EAQI', () => {
      expect(getStandardHealthImplication('US_EPA', 'Unhealthy', 'CPCB fallback')).toContain(
        'respiratory discomfort'
      );
      expect(getStandardAdvisory('EUROPEAN', 'Poor', 'PM10', 'CPCB fallback')).toContain('PM10');
      expect(getAQIColor('Satisfactory').textClass).toBe('text-lime-800');
      expect(getAQIColor('Good').badgeClass).toContain('text-emerald-900');
    });

    it('20. searchLocations validates JSON, maps valid results, and propagates upstream/timeout/invalid-JSON errors', async () => {
      const searchProvider = new OpenMeteoAirQualityProvider();

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            results: [
              { id: 1, name: 'Pune', latitude: 18.52, longitude: 73.85, country: 'India' },
              { id: 'bad-id', name: 'Invalid' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
      const valid = await searchProvider.searchLocations('Pune');
      expect(valid).toHaveLength(1);
      expect(valid[0]?.name).toBe('Pune');

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify(['unexpected-array']), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );
      await expect(searchProvider.searchLocations('Pune')).rejects.toThrow(
        'Invalid geocoding response'
      );

      vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(
        new DOMException('Aborted', 'AbortError')
      );
      await expect(searchProvider.searchLocations('Pune')).rejects.toThrow('Aborted');

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response('Server Error', { status: 503 })
      );
      await expect(searchProvider.searchLocations('Pune')).rejects.toThrow(
        'Geocoding failed with status: 503'
      );
    });

    it('21. converts CO from ug/m3 to mg/m3 consistently in both normal and fallback hourly paths without scaling other pollutants', () => {
      const refNow = Date.UTC(2026, 4, 15, 10, 0, 0);
      const normalRaw: OpenMeteoApiResponse = {
        latitude: 28.61,
        longitude: 77.2,
        generationtime_ms: 1.1,
        utc_offset_seconds: 0,
        timezone: 'UTC',
        hourly: {
          time: ['2026-05-15T10:00', '2026-05-15T11:00'],
          pm2_5: [95, 95],
          pm10: [180, 180],
          nitrogen_dioxide: [45, 45],
          sulphur_dioxide: [12, 12],
          carbon_monoxide: [1400, 1400],
          ozone: [35, 35],
          us_aqi: [172, 172],
          european_aqi: [4, 4],
        },
      };

      const fallbackRaw: OpenMeteoApiResponse = {
        ...normalRaw,
        hourly: {
          ...normalRaw.hourly,
          time: ['unparseable-t0', 'unparseable-t1'],
        },
      };

      const normalNormalized = provider.normalizeResponse(normalRaw, 'Delhi', 'India', refNow);
      const fallbackNormalized = provider.normalizeResponse(fallbackRaw, 'Delhi', 'India', refNow);

      expect(normalNormalized.current.pollutants.CO.value).toBe(1.4);
      expect(normalNormalized.forecast.hourly[0]?.co).toBe(1.4);
      expect(fallbackNormalized.forecast.hourly[0]?.isSufficientData).toBe(false);
      expect(fallbackNormalized.forecast.hourly[0]?.co).toBe(
        normalNormalized.forecast.hourly[0]?.co
      );
      expect(fallbackNormalized.forecast.hourly[0]?.co).toBe(1.4);

      expect(fallbackNormalized.forecast.hourly[0]?.pm25).toBe(95);
      expect(fallbackNormalized.forecast.hourly[0]?.pm10).toBe(180);
      expect(fallbackNormalized.forecast.hourly[0]?.no2).toBe(45);
      expect(fallbackNormalized.forecast.hourly[0]?.so2).toBe(12);
      expect(fallbackNormalized.forecast.hourly[0]?.o3).toBe(35);
    });
  });
});
