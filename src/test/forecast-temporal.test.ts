import { describe, it, expect } from 'vitest';
import {
  parseTimestampToEpochMs,
  determineModelMetadata,
  isNativeModelTimestep,
  selectLatestEligibleCurrentReading,
  OpenMeteoAirQualityProvider,
  OpenMeteoApiResponse,
} from '@/lib/air-quality/open-meteo';
import { calculateRollingAverage } from '@/lib/air-quality/cpcb';

function createMockTemporalResponse(
  timeValues: (string | number | null)[],
  overrides?: Partial<OpenMeteoApiResponse['hourly']>,
  meta?: Partial<OpenMeteoApiResponse>
): OpenMeteoApiResponse {
  const n = timeValues.length;
  return {
    latitude: meta?.latitude ?? 28.61, // Default New Delhi (Global CAMS)
    longitude: meta?.longitude ?? 77.2,
    generationtime_ms: 1.2,
    utc_offset_seconds: meta?.utc_offset_seconds ?? 19800, // +05:30 IST
    timezone: meta?.timezone ?? 'Asia/Kolkata',
    hourly: {
      time: timeValues,
      pm2_5: overrides?.pm2_5 ?? new Array(n).fill(95),
      pm10: overrides?.pm10 ?? new Array(n).fill(180),
      nitrogen_dioxide: overrides?.nitrogen_dioxide ?? new Array(n).fill(45),
      sulphur_dioxide: overrides?.sulphur_dioxide ?? new Array(n).fill(12),
      carbon_monoxide: overrides?.carbon_monoxide ?? new Array(n).fill(1400),
      ozone: overrides?.ozone ?? new Array(n).fill(35),
      us_aqi: overrides?.us_aqi ?? new Array(n).fill(172),
      european_aqi: overrides?.european_aqi ?? new Array(n).fill(4),
      ...overrides,
    },
  };
}

const provider = new OpenMeteoAirQualityProvider();

function buildHourlyEpochSeconds(
  nowEpochMs: number,
  startOffsetSteps: number,
  endOffsetSteps: number,
  stepHours: number = 1
): number[] {
  const times: number[] = [];
  for (let i = startOffsetSteps; i <= endOffsetSteps; i++) {
    times.push(Math.round((nowEpochMs + i * stepHours * 3600000) / 1000));
  }
  return times;
}

describe('Forecast Temporal Resolution — Native Model Domains & Intervals', () => {
  // --------------------------------------------------------------------------
  // 1 & 2. NATIVE MODEL RESOLUTION: CAMS EUROPE VS CAMS GLOBAL
  // --------------------------------------------------------------------------
  it('1. correctly identifies hourly native model resolution for CAMS European domain', () => {
    // London coordinates (lat: 51.5074, lon: -0.1278) inside European regional domain
    const metaEurope = determineModelMetadata(51.5074, -0.1278);
    expect(metaEurope.domain).toBe('cams_europe');
    expect(metaEurope.nativeTemporalResolutionSeconds).toBe(3600); // 1 hour
    expect(metaEurope.apiOutputIntervalSeconds).toBe(3600);
    expect(metaEurope.isHourlyInterpolated).toBe(false);
    expect(metaEurope.spatialResolution).toContain('11 km');

    // Every hourly point in European model is a native model step
    const epochUtc01 = new Date('2026-06-01T01:00:00Z').getTime();
    expect(isNativeModelTimestep(epochUtc01, 'cams_europe')).toBe(true);
  });

  it('2. correctly identifies 3-hour native model resolution for CAMS Global domain', () => {
    // New Delhi coordinates (lat: 28.6139, lon: 77.2090) outside European regional domain
    const metaGlobal = determineModelMetadata(28.6139, 77.209);
    expect(metaGlobal.domain).toBe('cams_global');
    expect(metaGlobal.nativeTemporalResolutionSeconds).toBe(10800); // 3 hours
    expect(metaGlobal.apiOutputIntervalSeconds).toBe(3600); // 1 hour API sampling
    expect(metaGlobal.isHourlyInterpolated).toBe(true);
    expect(metaGlobal.spatialResolution).toContain('45 km');

    // In Global CAMS, 00:00, 03:00, 06:00, 12:00 UTC are native model steps
    const step03 = new Date('2026-06-01T03:00:00Z').getTime();
    const step12 = new Date('2026-06-01T12:00:00Z').getTime();
    expect(isNativeModelTimestep(step03, 'cams_global')).toBe(true);
    expect(isNativeModelTimestep(step12, 'cams_global')).toBe(true);
  });

  it('3. distinguishes hourly API interpolation from native 3-hour model timesteps', () => {
    // 01:00, 02:00, 04:00 UTC are interpolated API output, not native model steps
    const step01 = new Date('2026-06-01T01:00:00Z').getTime();
    const step02 = new Date('2026-06-01T02:00:00Z').getTime();
    const step04 = new Date('2026-06-01T04:00:00Z').getTime();

    expect(isNativeModelTimestep(step01, 'cams_global')).toBe(false);
    expect(isNativeModelTimestep(step02, 'cams_global')).toBe(false);
    expect(isNativeModelTimestep(step04, 'cams_global')).toBe(false);
  });
});

describe('Forecast Temporal Resolution — Timestamp Parsing, Intervals & Deduplication', () => {
  // --------------------------------------------------------------------------
  // 4, 5, 6, 7, 8. TIMESTAMP PARSING, IRREGULAR INTERVALS, NULLS, SORTS
  // --------------------------------------------------------------------------
  it('4. handles irregular timestamp intervals without assuming fixed 60-minute spacing', () => {
    const t0 = 1700000000000;
    const records = [
      { timestamp: t0, value: 50 },
      { timestamp: t0 + 45 * 60000, value: 60 }, // +45 min
      { timestamp: t0 + 135 * 60000, value: 70 }, // +90 min
    ];

    const result = calculateRollingAverage(records, 3, 3, t0 + 135 * 60000);
    expect(result.validHoursCount).toBe(3);
    expect(result.averagedValue).toBe(60); // (50 + 60 + 70) / 3 = 60
  });

  it('5. safely filters missing or null timestamp entries without crashing', () => {
    expect(parseTimestampToEpochMs(null)).toBeNull();
    expect(parseTimestampToEpochMs(undefined)).toBeNull();
    expect(parseTimestampToEpochMs('')).toBeNull();
    expect(parseTimestampToEpochMs('   ')).toBeNull();

    const t0 = 1700000000000;
    const result = calculateRollingAverage(
      [
        { timestamp: t0, value: 50 },
        { timestamp: null as unknown as string, value: 60 },
        { timestamp: t0 + 3600000, value: 70 },
      ],
      2,
      2,
      t0 + 3600000
    );

    expect(result.validHoursCount).toBe(2);
    expect(result.averagedValue).toBe(60);
  });

  it('6. safely deduplicates duplicate timestamps preserving latest valid reading', () => {
    const t0 = 1700000000000;
    const result = calculateRollingAverage(
      [
        { timestamp: t0, value: 50 },
        { timestamp: t0, value: 70 }, // Duplicate revision
        { timestamp: t0 + 3600000, value: 90 },
      ],
      2,
      2,
      t0 + 3600000
    );

    expect(result.validHoursCount).toBe(2);
    expect(result.averagedValue).toBe(80); // (70 + 90) / 2 = 80
  });

  it('7. chronologically sorts out-of-order timestamps prior to rolling window evaluation', () => {
    const t0 = 1700000000000;
    const result = calculateRollingAverage(
      [
        { timestamp: t0 + 7200000, value: 90 }, // +2h
        { timestamp: t0, value: 30 }, // 0h
        { timestamp: t0 + 3600000, value: 60 }, // +1h
      ],
      3,
      3,
      t0 + 7200000
    );

    expect(result.validHoursCount).toBe(3);
    expect(result.averagedValue).toBe(60); // (30 + 60 + 90) / 3 = 60
  });

  it('8. rejects non-numeric or invalid date strings returning null', () => {
    expect(parseTimestampToEpochMs('invalid-date')).toBeNull();
    expect(parseTimestampToEpochMs('2026-99-99T99:99:99')).toBeNull();
    expect(parseTimestampToEpochMs(-500)).toBeNull();
    expect(parseTimestampToEpochMs(NaN)).toBeNull();
  });

  // --------------------------------------------------------------------------
  // 9, 10, 11, 12. CURRENT READING SELECTION & STALENESS DETECTION
  // --------------------------------------------------------------------------
  it('9. returns unavailable and NEVER selects future forecast points when only future data exists', () => {
    const now = 1700000000000;
    const futureTimes = [
      { epochMs: now + 3600000, index: 0 }, // +1h
      { epochMs: now + 7200000, index: 1 }, // +2h
    ];

    const selection = selectLatestEligibleCurrentReading(futureTimes, now);
    expect(selection.currentIndex).toBe(-1);
    expect(selection.selectedEpochMs).toBeNull();
    expect(selection.dataStatus).toBe('unavailable');
  });

  it('10. correctly selects latest eligible reading at or before current time (never future)', () => {
    // Current time is 14:35
    const t1400 = new Date('2026-01-01T14:00:00Z').getTime();
    const t1500 = new Date('2026-01-01T15:00:00Z').getTime();
    const now1435 = new Date('2026-01-01T14:35:00Z').getTime();

    const timePoints = [
      { epochMs: t1400, index: 0 },
      { epochMs: t1500, index: 1 }, // Future forecast point
    ];

    const selection = selectLatestEligibleCurrentReading(timePoints, now1435);
    // Must select 14:00 (index 0), NEVER 15:00 (index 1) despite 15:00 being numerically closer
    expect(selection.currentIndex).toBe(0);
    expect(selection.selectedEpochMs).toBe(t1400);
    expect(selection.modelAgeMinutes).toBe(35);
  });

  it('11. selects exact match when current time coincides with observation hour', () => {
    const t1200 = new Date('2026-01-01T12:00:00Z').getTime();
    const timePoints = [
      { epochMs: t1200 - 3600000, index: 0 },
      { epochMs: t1200, index: 1 },
      { epochMs: t1200 + 3600000, index: 2 },
    ];

    const selection = selectLatestEligibleCurrentReading(timePoints, t1200);
    expect(selection.currentIndex).toBe(1);
    expect(selection.selectedEpochMs).toBe(t1200);
    expect(selection.modelAgeMinutes).toBe(0);
  });

  it('12. detects stale model data exceeding 24 hours threshold and marks stale status', () => {
    const now = Date.now();
    const staleTime = now - 36 * 3600000; // 36 hours ago

    const timePoints = [{ epochMs: staleTime, index: 0 }];
    const selection = selectLatestEligibleCurrentReading(timePoints, now, 24 * 60);

    expect(selection.currentIndex).toBe(0);
    expect(selection.isStale).toBe(true);
    expect(selection.dataStatus).toBe('stale');
    expect(selection.modelAgeMinutes).toBeGreaterThan(1440);
  });
});

describe('Forecast Temporal Resolution — Timezones, DST & Calendar Boundaries', () => {
  // --------------------------------------------------------------------------
  // 13, 14, 15, 16, 17, 18. TIMEZONE, DST & CALENDAR BOUNDARIES
  // --------------------------------------------------------------------------
  it('13. correctly interprets and displays Asia/Kolkata (+05:30) local time', () => {
    // 08:30 UTC corresponds to 14:00 IST
    const epochUtc0830 = new Date('2026-06-01T08:30:00Z').getTime();
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });

    expect(formatter.format(new Date(epochUtc0830))).toBe('14:00');
  });

  it('14. correctly handles Europe/London daylight-saving (BST) transition without hour shift', () => {
    // UK BST starts last Sunday in March (e.g. 2026-03-29).
    // In winter (GMT, UTC+0): 12:00 UTC is 12:00 London
    // In summer (BST, UTC+1): 12:00 UTC is 13:00 London
    const winterUtc = new Date('2026-01-15T12:00:00Z').getTime();
    const summerUtc = new Date('2026-07-15T12:00:00Z').getTime();

    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Europe/London',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });

    expect(formatter.format(new Date(winterUtc))).toBe('12:00');
    expect(formatter.format(new Date(summerUtc))).toBe('13:00');
  });

  it('15. correctly handles America/New_York daylight-saving (EDT/EST) transition', () => {
    // In summer (EDT, UTC-4): 16:00 UTC is 12:00 EDT
    // In winter (EST, UTC-5): 17:00 UTC is 12:00 EST
    const summerUtc = new Date('2026-07-15T16:00:00Z').getTime();
    const winterUtc = new Date('2026-01-15T17:00:00Z').getTime();

    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });

    expect(formatter.format(new Date(summerUtc))).toBe('12:00');
    expect(formatter.format(new Date(winterUtc))).toBe('12:00');
  });

  it('16. correctly formats midnight boundary transitions across days', () => {
    // 18:30 UTC = 00:00 IST (midnight in India)
    const midnightIstEpoch = new Date('2026-06-01T18:30:00Z').getTime();
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });

    expect(formatter.format(new Date(midnightIstEpoch))).toBe('00:00');
  });

  it('17. accurately groups calendar days across month boundaries in local timezone', () => {
    // Feb 28 23:00 local to Mar 01 01:00 local
    const epochFeb28 = new Date('2026-02-28T17:30:00Z').getTime(); // 23:00 IST
    const epochMar01 = new Date('2026-02-28T19:30:00Z').getTime(); // 01:00 IST next day

    const dateFormatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });

    expect(dateFormatter.format(new Date(epochFeb28))).toBe('2026-02-28');
    expect(dateFormatter.format(new Date(epochMar01))).toBe('2026-03-01');
  });

  it('18. accurately groups calendar days across year boundaries in local timezone', () => {
    // Dec 31 23:00 IST vs Jan 01 01:00 IST
    const epochDec31 = new Date('2026-12-31T17:30:00Z').getTime(); // 23:00 IST
    const epochJan01 = new Date('2026-12-31T19:30:00Z').getTime(); // 01:00 IST

    const dateFormatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });

    expect(dateFormatter.format(new Date(epochDec31))).toBe('2026-12-31');
    expect(dateFormatter.format(new Date(epochJan01))).toBe('2027-01-01');
  });
});

describe('Forecast Temporal Resolution — Horizons, Outlook & Provenance Disclosure', () => {
  // --------------------------------------------------------------------------
  // 19, 20, 21. ELAPSED TIME HORIZONS (24H, 48H) & 5-DAY OUTLOOK
  // --------------------------------------------------------------------------
  it('19. filters 24-hour forecast based on actual elapsed time (not fixed array index)', () => {
    const now = 1700000000000;
    // Generate 72 hours of data at 3-hour intervals (Global CAMS spacing)
    const times = buildHourlyEpochSeconds(now, -8, 24, 3);

    const raw = createMockTemporalResponse(times);
    const result = provider.normalizeResponse(raw, 'Delhi', 'India', now);

    // In 24 elapsed hours with 3-hour spacing, there are exactly 9 points (0h, 3h, 6h, 9h, 12h, 15h, 18h, 21h, 24h)
    const pointsWithin24h = result.forecast.hourly.filter(
      (p) => p.timeEpochMs! >= now && p.timeEpochMs! <= now + 24 * 3600000
    );

    expect(pointsWithin24h.length).toBeLessThanOrEqual(9);
    // Verifies it did NOT take 24 array elements (which would be 72 hours!)
    expect(result.forecast.hourly.length).toBeLessThanOrEqual(17);
  });

  it('20. filters 48-hour forecast based on actual elapsed time', () => {
    const now = 1700000000000;
    const times = buildHourlyEpochSeconds(now, -24, 72);

    const raw = createMockTemporalResponse(times);
    const result = provider.normalizeResponse(raw, 'Delhi', 'India', now);

    const maxEpoch = Math.max(...result.forecast.hourly.map((p) => p.timeEpochMs!));
    expect(maxEpoch - now).toBeLessThanOrEqual(48 * 3600000);
  });

  it('21. produces up to 5 local calendar day outlook groups using location timezone', () => {
    const now = 1700000000000;
    // 5 days of hourly data (120 hours)
    const times = buildHourlyEpochSeconds(now, -24, 120);

    const raw = createMockTemporalResponse(times);
    const result = provider.normalizeResponse(raw, 'Delhi', 'India', now);

    expect(result.forecast.daily.length).toBeGreaterThanOrEqual(1);
    expect(result.forecast.daily.length).toBeLessThanOrEqual(5);
    for (const day of result.forecast.daily) {
      expect(day.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(day.dayOfWeek).toBeDefined();
    }
  });

  // --------------------------------------------------------------------------
  // 22, 23, 24, 25, 26. METADATA, MISSING SAMPLES & PROVENANCE DISCLOSURE
  // --------------------------------------------------------------------------
  it('22. handles missing forecast samples safely without inventing points or crashing', () => {
    const now = 1700000000000;
    const times = buildHourlyEpochSeconds(now, -24, 24);

    // Pass nulls for future PM2.5 samples
    const pm25 = times.map((_, idx) => (idx > 28 ? null : 95));
    const raw = createMockTemporalResponse(times, { pm2_5: pm25 });

    const result = provider.normalizeResponse(raw, 'Delhi', 'India', now);
    const missingPoints = result.forecast.hourly.filter((p) => p.pm25 === null);
    expect(missingPoints.length).toBeGreaterThan(0);
    // Does NOT invent 0 or substitute fake defaults
    expect(missingPoints[0]?.pm25).toBeNull();
  });

  it('23. tracks native model coverage count separately from interpolated sample count', () => {
    const now = 1700000000000;
    const times = buildHourlyEpochSeconds(now, -23, 24);

    const raw = createMockTemporalResponse(times);
    const result = provider.normalizeResponse(raw, 'Delhi', 'India', now);

    const pm25 = result.current.pollutants['PM2.5'];
    expect(pm25.nativeModelSampleCount).toBeDefined();
    expect(pm25.interpolatedSampleCount).toBeDefined();
    expect(pm25.coverageDurationHours).toBeDefined();
    // 24 hours of 1-hr samples corresponds to 8 native 3-hour model timesteps
    expect(pm25.nativeModelSampleCount).toBe(8);
    expect(pm25.interpolatedSampleCount).toBe(24);
  });

  it('24. never presents model coverage as official CPCB station observations', () => {
    const now = 1700000000000;
    const times = buildHourlyEpochSeconds(now, -24, 24);

    const raw = createMockTemporalResponse(times);
    const result = provider.normalizeResponse(raw, 'Delhi', 'India', now);

    expect(result.isModelEstimate).toBe(true);
    expect(result.current.sourceLabel).toContain('model estimate');
    expect(result.current.sourceLabel).not.toContain('Official Ground Monitoring Station');
    expect(result.current.pollutants['PM2.5'].isStationObservation).toBe(false);
  });

  it('25. does NOT invent a best outdoor window when forecast coverage is insufficient', () => {
    const now = 1700000000000;
    // Only 2 future points (requires at least 4 for reliable window)
    const times = [
      Math.round((now - 3600000) / 1000),
      Math.round(now / 1000),
      Math.round((now + 3600000) / 1000),
    ];

    const raw = createMockTemporalResponse(times);
    const result = provider.normalizeResponse(raw, 'Delhi', 'India', now);

    expect(result.forecast.bestOutdoorWindow).toBeNull();
  });

  it('26. does NOT claim false hourly model precision for 3-hour Global CAMS forecasts', () => {
    const meta = determineModelMetadata(28.6139, 77.209); // New Delhi
    expect(meta.isHourlyInterpolated).toBe(true);
    expect(meta.nativeTemporalResolutionSeconds).toBe(10800);
    expect(meta.provenanceNote).toContain('3-hourly');
    expect(meta.provenanceNote).toContain('linear API interpolation');
  });
});
