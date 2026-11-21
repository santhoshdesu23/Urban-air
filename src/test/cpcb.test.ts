import { describe, it, expect } from 'vitest';
import {
  calculateCPCBSubIndex,
  getCPCBCategory,
  calculateOverallCPCB,
  getCPCBHealthImplication,
  getCPCBCautiousAdvisory,
  getRequiredAveragingPeriod,
  getRequiredMinHours,
  validatePollutantCoverage,
  calculateRollingAverage,
  calculatePollutantAverage,
  getCPCBSourceLabel,
  CPCB_MODEL_SOURCE_LABEL,
  CPCB_STATION_SOURCE_LABEL,
  CPCB_UNAVAILABLE_LABEL,
  HourlyDataPoint,
} from '@/lib/air-quality/cpcb';

describe('CPCB National Air Quality Index (NAQI) Comprehensive Engine', () => {
  // --------------------------------------------------------------------------
  // 1. CATEGORY BOUNDARY TESTS
  // --------------------------------------------------------------------------
  it('1. maps CPCB categories across official index bounds', () => {
    expect(getCPCBCategory(0)).toBe('Good');
    expect(getCPCBCategory(50)).toBe('Good');
    expect(getCPCBCategory(51)).toBe('Satisfactory');
    expect(getCPCBCategory(100)).toBe('Satisfactory');
    expect(getCPCBCategory(101)).toBe('Moderate');
    expect(getCPCBCategory(200)).toBe('Moderate');
    expect(getCPCBCategory(201)).toBe('Poor');
    expect(getCPCBCategory(300)).toBe('Poor');
    expect(getCPCBCategory(301)).toBe('Very Poor');
    expect(getCPCBCategory(400)).toBe('Very Poor');
    expect(getCPCBCategory(401)).toBe('Severe');
    expect(getCPCBCategory(500)).toBe('Severe');
    expect(getCPCBCategory(650)).toBe('Severe');
  });

  it('2. maps invalid or null AQI to Insufficient Data', () => {
    expect(getCPCBCategory(null)).toBe('Insufficient Data');
    expect(getCPCBCategory(undefined)).toBe('Insufficient Data');
    expect(getCPCBCategory(NaN)).toBe('Insufficient Data');
    expect(getCPCBCategory(-10)).toBe('Insufficient Data');
    expect(getCPCBCategory(Infinity)).toBe('Insufficient Data');
  });

  // --------------------------------------------------------------------------
  // 2. BREAKPOINT LINEAR INTERPOLATION & CONTIGUOUS BOUNDARIES
  // --------------------------------------------------------------------------
  it('3. calculates PM2.5 sub-indices at standard integer breakpoint boundaries', () => {
    expect(calculateCPCBSubIndex('PM2.5', 0)).toBe(0);
    expect(calculateCPCBSubIndex('PM2.5', 30)).toBe(50);
    expect(calculateCPCBSubIndex('PM2.5', 60)).toBe(100);
    expect(calculateCPCBSubIndex('PM2.5', 90)).toBe(200);
    expect(calculateCPCBSubIndex('PM2.5', 120)).toBe(300);
    expect(calculateCPCBSubIndex('PM2.5', 250)).toBe(400);
    expect(calculateCPCBSubIndex('PM2.5', 500)).toBe(500);
  });

  it('4. eliminates integer gap bugs for fractional PM2.5 concentrations (30 to 31.5)', () => {
    // 30 -> 50 (Good)
    expect(calculateCPCBSubIndex('PM2.5', 30)).toBe(50);

    // 30.01 -> strictly falls into Satisfactory (51-100), never 0 or null
    const sub3001 = calculateCPCBSubIndex('PM2.5', 30.01);
    expect(sub3001).toBe(51);

    // 30.5 -> ~51.8 -> 52 (Satisfactory)
    const sub305 = calculateCPCBSubIndex('PM2.5', 30.5);
    expect(sub305).toBe(52);

    // 30.99 -> ~52.6 -> 53 (Satisfactory)
    const sub3099 = calculateCPCBSubIndex('PM2.5', 30.99);
    expect(sub3099).toBe(53);

    // 31.0 -> ~52.6 -> 53 (Satisfactory)
    const sub310 = calculateCPCBSubIndex('PM2.5', 31);
    expect(sub310).toBe(53);

    // 31.5 -> ~53.4 -> 53 (Satisfactory)
    const sub315 = calculateCPCBSubIndex('PM2.5', 31.5);
    expect(sub315).toBe(53);
  });

  it('5. calculates PM10 sub-indices accurately across all bands', () => {
    expect(calculateCPCBSubIndex('PM10', 0)).toBe(0);
    expect(calculateCPCBSubIndex('PM10', 50)).toBe(50);
    expect(calculateCPCBSubIndex('PM10', 50.5)).toBe(51);
    expect(calculateCPCBSubIndex('PM10', 100)).toBe(100);
    expect(calculateCPCBSubIndex('PM10', 250)).toBe(200);
    expect(calculateCPCBSubIndex('PM10', 350)).toBe(300);
    expect(calculateCPCBSubIndex('PM10', 430)).toBe(400);
    expect(calculateCPCBSubIndex('PM10', 600)).toBe(500);
  });

  it('6. calculates NO2 sub-indices accurately across all bands', () => {
    expect(calculateCPCBSubIndex('NO2', 0)).toBe(0);
    expect(calculateCPCBSubIndex('NO2', 40)).toBe(50);
    expect(calculateCPCBSubIndex('NO2', 40.5)).toBe(52);
    expect(calculateCPCBSubIndex('NO2', 80)).toBe(100);
    expect(calculateCPCBSubIndex('NO2', 180)).toBe(200);
    expect(calculateCPCBSubIndex('NO2', 280)).toBe(300);
    expect(calculateCPCBSubIndex('NO2', 400)).toBe(400);
    expect(calculateCPCBSubIndex('NO2', 600)).toBe(500);
  });

  it('7. calculates SO2 sub-indices accurately across all bands', () => {
    expect(calculateCPCBSubIndex('SO2', 0)).toBe(0);
    expect(calculateCPCBSubIndex('SO2', 40)).toBe(50);
    expect(calculateCPCBSubIndex('SO2', 80)).toBe(100);
    expect(calculateCPCBSubIndex('SO2', 380)).toBe(200);
    expect(calculateCPCBSubIndex('SO2', 800)).toBe(300);
    expect(calculateCPCBSubIndex('SO2', 1600)).toBe(400);
    expect(calculateCPCBSubIndex('SO2', 2000)).toBe(500);
  });

  it('8. calculates CO (mg/m3) sub-indices accurately across all bands', () => {
    expect(calculateCPCBSubIndex('CO', 0)).toBe(0);
    expect(calculateCPCBSubIndex('CO', 1.0)).toBe(50);
    expect(calculateCPCBSubIndex('CO', 1.05)).toBe(53);
    expect(calculateCPCBSubIndex('CO', 2.0)).toBe(100);
    expect(calculateCPCBSubIndex('CO', 10.0)).toBe(200);
    expect(calculateCPCBSubIndex('CO', 17.0)).toBe(300);
    expect(calculateCPCBSubIndex('CO', 34.0)).toBe(400);
    expect(calculateCPCBSubIndex('CO', 50.0)).toBe(500);
  });

  it('9. calculates O3 sub-indices accurately across all bands', () => {
    expect(calculateCPCBSubIndex('O3', 0)).toBe(0);
    expect(calculateCPCBSubIndex('O3', 50)).toBe(50);
    expect(calculateCPCBSubIndex('O3', 100)).toBe(100);
    expect(calculateCPCBSubIndex('O3', 168)).toBe(200);
    expect(calculateCPCBSubIndex('O3', 208)).toBe(300);
    expect(calculateCPCBSubIndex('O3', 748)).toBe(400);
    expect(calculateCPCBSubIndex('O3', 1000)).toBe(500);
  });

  it('10. caps extreme concentrations exceeding top breakpoint at CPCB maximum of 500', () => {
    expect(calculateCPCBSubIndex('PM2.5', 650)).toBe(500);
    expect(calculateCPCBSubIndex('PM10', 800)).toBe(500);
    expect(calculateCPCBSubIndex('CO', 75.0)).toBe(500);
  });

  it('11. preserves genuine 0 concentration without converting to null', () => {
    expect(calculateCPCBSubIndex('PM2.5', 0)).toBe(0);
    expect(calculateCPCBSubIndex('PM10', 0)).toBe(0);
    expect(calculateCPCBSubIndex('CO', 0)).toBe(0);
    expect(calculateCPCBSubIndex('NO2', 0)).toBe(0);
  });

  it('12. handles negative, NaN, Infinite, null, and undefined safely by returning null', () => {
    expect(calculateCPCBSubIndex('PM2.5', -1)).toBeNull();
    expect(calculateCPCBSubIndex('PM2.5', NaN)).toBeNull();
    expect(calculateCPCBSubIndex('PM2.5', Infinity)).toBeNull();
    expect(calculateCPCBSubIndex('PM2.5', -Infinity)).toBeNull();
    expect(calculateCPCBSubIndex('PM2.5', null)).toBeNull();
    expect(calculateCPCBSubIndex('PM2.5', undefined)).toBeNull();
  });

  // --------------------------------------------------------------------------
  // 3. AVERAGING PERIODS & DATA SUFFICIENCY RULES
  // --------------------------------------------------------------------------
  it('13. provides official averaging windows: 24h for PM2.5/PM10/NO2/SO2 and 8h for CO/O3', () => {
    expect(getRequiredAveragingPeriod('PM2.5')).toBe(24);
    expect(getRequiredAveragingPeriod('PM10')).toBe(24);
    expect(getRequiredAveragingPeriod('NO2')).toBe(24);
    expect(getRequiredAveragingPeriod('SO2')).toBe(24);
    expect(getRequiredAveragingPeriod('CO')).toBe(8);
    expect(getRequiredAveragingPeriod('O3')).toBe(8);
  });

  it('14. provides minimum valid hours: 16h for 24h pollutants and 6h for 8h pollutants', () => {
    expect(getRequiredMinHours('PM2.5')).toBe(16);
    expect(getRequiredMinHours('PM10')).toBe(16);
    expect(getRequiredMinHours('NO2')).toBe(16);
    expect(getRequiredMinHours('SO2')).toBe(16);
    expect(getRequiredMinHours('CO')).toBe(6);
    expect(getRequiredMinHours('O3')).toBe(6);
  });

  it('15. validates coverage thresholds strictly against criteria', () => {
    // 24-hr criteria (16h required)
    expect(validatePollutantCoverage(24, 24, 16)).toBe(true);
    expect(validatePollutantCoverage(16, 24, 16)).toBe(true);
    expect(validatePollutantCoverage(15, 24, 16)).toBe(false);
    expect(validatePollutantCoverage(0, 24, 16)).toBe(false);

    // 8-hr criteria (6h required)
    expect(validatePollutantCoverage(8, 8, 6)).toBe(true);
    expect(validatePollutantCoverage(6, 8, 6)).toBe(true);
    expect(validatePollutantCoverage(5, 8, 6)).toBe(false);
  });

  // --------------------------------------------------------------------------
  // 4. ROLLING AVERAGE ENGINE
  // --------------------------------------------------------------------------
  it('16. calculates 24-hr rolling average when 24 hours of valid observations are provided', () => {
    const records: HourlyDataPoint[] = [];
    const baseTime = new Date('2026-01-02T12:00:00Z').getTime();

    for (let i = 23; i >= 0; i--) {
      records.push({
        timestamp: new Date(baseTime - i * 3600000).toISOString(),
        value: 100,
      });
    }

    const result = calculateRollingAverage(records, 24, 16);
    expect(result.validHoursCount).toBe(24);
    expect(result.isSufficientCoverage).toBe(true);
    expect(result.averagedValue).toBe(100);
  });

  it('17. enforces 16-hour minimum for 24-hr window (returns null when < 16)', () => {
    const records: HourlyDataPoint[] = [];
    const baseTime = new Date('2026-01-02T12:00:00Z').getTime();

    // Only 15 valid hours, 9 missing/null
    for (let i = 23; i >= 0; i--) {
      records.push({
        timestamp: new Date(baseTime - i * 3600000).toISOString(),
        value: i < 15 ? 80 : null,
      });
    }

    const result = calculateRollingAverage(records, 24, 16);
    expect(result.validHoursCount).toBe(15);
    expect(result.isSufficientCoverage).toBe(false);
    expect(result.averagedValue).toBeNull();
  });

  it('18. calculates 8-hr rolling average for CO/O3 correctly', () => {
    const records: HourlyDataPoint[] = [];
    const baseTime = new Date('2026-01-02T12:00:00Z').getTime();

    for (let i = 7; i >= 0; i--) {
      records.push({
        timestamp: new Date(baseTime - i * 3600000).toISOString(),
        value: 2.0,
      });
    }

    const result = calculateRollingAverage(records, 8, 6);
    expect(result.validHoursCount).toBe(8);
    expect(result.isSufficientCoverage).toBe(true);
    expect(result.averagedValue).toBe(2.0);
  });

  it('19. enforces 6-hour minimum for 8-hr window', () => {
    const records: HourlyDataPoint[] = [];
    const baseTime = new Date('2026-01-02T12:00:00Z').getTime();

    // 5 valid hours, 3 missing
    for (let i = 7; i >= 0; i--) {
      records.push({
        timestamp: new Date(baseTime - i * 3600000).toISOString(),
        value: i < 5 ? 30 : null,
      });
    }

    const result = calculateRollingAverage(records, 8, 6);
    expect(result.validHoursCount).toBe(5);
    expect(result.isSufficientCoverage).toBe(false);
    expect(result.averagedValue).toBeNull();
  });

  it('20. sorts out-of-order timestamps chronologically before computing rolling window', () => {
    const baseTime = new Date('2026-01-02T12:00:00Z').getTime();
    const records: HourlyDataPoint[] = [
      { timestamp: new Date(baseTime).toISOString(), value: 50 },
      { timestamp: new Date(baseTime - 3600000).toISOString(), value: 40 },
      { timestamp: new Date(baseTime - 7200000).toISOString(), value: 30 },
    ];

    // Request window of 3 hours with min 3 hours
    const result = calculateRollingAverage(records, 3, 3);
    expect(result.validHoursCount).toBe(3);
    expect(result.isSufficientCoverage).toBe(true);
    expect(result.averagedValue).toBe(40); // (30 + 40 + 50) / 3 = 40
  });

  it('21. deduplicates duplicate timestamps by preserving the latest valid reading', () => {
    const target = '2026-01-02T12:00:00Z';
    const prior = '2026-01-02T11:00:00Z';
    const records: HourlyDataPoint[] = [
      { timestamp: prior, value: 50 },
      { timestamp: target, value: 60 },
      { timestamp: target, value: 70 }, // Duplicate of target with revised reading
    ];

    const result = calculateRollingAverage(records, 2, 2);
    expect(result.validHoursCount).toBe(2);
    expect(result.averagedValue).toBe(60); // (50 + 70) / 2 = 60
  });

  it('22. prevents future data leakage by strictly calculating backward from targetTimestamp', () => {
    const t0 = new Date('2026-01-02T10:00:00Z').getTime();
    const records: HourlyDataPoint[] = [
      { timestamp: new Date(t0).toISOString(), value: 50 },
      { timestamp: new Date(t0 + 3600000).toISOString(), value: 50 }, // 11:00
      { timestamp: new Date(t0 + 7200000).toISOString(), value: 50 }, // 12:00 (Target)
      { timestamp: new Date(t0 + 10800000).toISOString(), value: 500 }, // 13:00 (Future)
      { timestamp: new Date(t0 + 14400000).toISOString(), value: 500 }, // 14:00 (Future)
    ];

    const targetTime = new Date(t0 + 7200000).toISOString(); // 12:00
    const result = calculateRollingAverage(records, 3, 3, targetTime);

    expect(result.validHoursCount).toBe(3);
    expect(result.averagedValue).toBe(50); // Future readings of 500 are not leaked
  });

  it('23. calculatePollutantAverage wires the correct pollutant window and minimums', () => {
    const baseTime = new Date('2026-01-02T12:00:00Z').getTime();
    const records: HourlyDataPoint[] = [];
    for (let i = 23; i >= 0; i--) {
      records.push({
        timestamp: new Date(baseTime - i * 3600000).toISOString(),
        value: 45,
      });
    }

    const pm25Res = calculatePollutantAverage(records, 'PM2.5');
    expect(pm25Res.averagingPeriodHours).toBe(24);
    expect(pm25Res.requiredMinHours).toBe(16);
    expect(pm25Res.averagedValue).toBe(45);
    expect(pm25Res.isSufficientCoverage).toBe(true);

    const coRes = calculatePollutantAverage(records.slice(-8), 'CO');
    expect(coRes.averagingPeriodHours).toBe(8);
    expect(coRes.requiredMinHours).toBe(6);
    expect(coRes.averagedValue).toBe(45);
    expect(coRes.isSufficientCoverage).toBe(true);
  });

  // --------------------------------------------------------------------------
  // 5. OVERALL CPCB AQI & DATA SUFFICIENCY
  // --------------------------------------------------------------------------
  it('24. calculates overall CPCB AQI when >= 3 pollutants are valid and include PM2.5 or PM10', () => {
    const pollutants = {
      'PM2.5': 90, // subIndex: 200
      PM10: 100, // subIndex: 100
      NO2: 40, // subIndex: 50
    };

    const result = calculateOverallCPCB(pollutants);
    expect(result.isSufficientData).toBe(true);
    expect(result.aqi).toBe(200);
    expect(result.category).toBe('Moderate');
    expect(result.dominantPollutant).toBe('PM2.5');
  });

  it('25. selects the worst sub-index as overall AQI and designates the dominant pollutant', () => {
    const pollutants = {
      'PM2.5': 60, // subIndex: 100
      PM10: 250, // subIndex: 200 (Highest)
      NO2: 40, // subIndex: 50
      SO2: 40, // subIndex: 50
    };

    const result = calculateOverallCPCB(pollutants);
    expect(result.aqi).toBe(200);
    expect(result.dominantPollutant).toBe('PM10');
  });

  it('26. rejects overall CPCB calculation if fewer than 3 pollutants are eligible', () => {
    const result = calculateOverallCPCB({
      'PM2.5': 90,
      PM10: 100,
    });

    expect(result.isSufficientData).toBe(false);
    expect(result.aqi).toBeNull();
    expect(result.category).toBe('Insufficient Data');
    expect(result.dominantPollutant).toBeNull();
  });

  it('27. rejects overall CPCB calculation if both PM2.5 and PM10 are missing', () => {
    const result = calculateOverallCPCB({
      NO2: 80,
      SO2: 80,
      CO: 2.0,
      O3: 100,
    });

    expect(result.isSufficientData).toBe(false);
    expect(result.hasParticulate).toBe(false);
    expect(result.aqi).toBeNull();
    expect(result.category).toBe('Insufficient Data');
  });

  it('28. respects isSufficientCoverage flag when AveragedPollutantResult objects are passed', () => {
    // PM2.5 has data but failed 16-hr coverage threshold
    const result = calculateOverallCPCB({
      'PM2.5': {
        averagedValue: 90,
        isSufficientCoverage: false,
      },
      PM10: {
        averagedValue: 100,
        isSufficientCoverage: true,
      },
      NO2: {
        averagedValue: 40,
        isSufficientCoverage: true,
      },
      SO2: {
        averagedValue: 20,
        isSufficientCoverage: true,
      },
    });

    // PM10 is valid, NO2 is valid, SO2 is valid (3 pollutants with PM10 particulate)
    expect(result.isSufficientData).toBe(true);
    expect(result.subIndices['PM2.5']).toBeNull(); // Discarded due to insufficient coverage
    expect(result.subIndices.PM10).toBe(100);
    expect(result.aqi).toBe(100);
    expect(result.dominantPollutant).toBe('PM10');
  });

  // --------------------------------------------------------------------------
  // 6. SOURCE ATTRIBUTION & TRANSPARENT LABELING
  // --------------------------------------------------------------------------
  it('29. returns explicit CAMS model estimate vs official station labels', () => {
    expect(getCPCBSourceLabel(true, true)).toBe(CPCB_MODEL_SOURCE_LABEL);
    expect(getCPCBSourceLabel(false, true)).toBe(CPCB_STATION_SOURCE_LABEL);
    expect(getCPCBSourceLabel(true, false)).toBe(CPCB_UNAVAILABLE_LABEL);
    expect(getCPCBSourceLabel(false, false)).toBe(CPCB_UNAVAILABLE_LABEL);
  });

  // --------------------------------------------------------------------------
  // 7. HEALTH IMPLICATION & CAUTIOUS ADVISORY TEXT
  // --------------------------------------------------------------------------
  it('30. provides grounded health implications and advisory messages for all categories', () => {
    expect(getCPCBHealthImplication('Good')).toContain('Minimal health impact');
    expect(getCPCBHealthImplication('Satisfactory')).toContain('discomfort to sensitive people');
    expect(getCPCBHealthImplication('Moderate')).toContain('asthma');
    expect(getCPCBHealthImplication('Poor')).toContain('prolonged outdoor exposure');
    expect(getCPCBHealthImplication('Very Poor')).toContain('respiratory illness');
    expect(getCPCBHealthImplication('Severe')).toContain('healthy people');
    expect(getCPCBHealthImplication('Insufficient Data')).toContain('CPCB AQI unavailable');

    const adv = getCPCBCautiousAdvisory('Very Poor', 'PM2.5');
    expect(adv).toContain('N95');
    expect(adv).toContain('PM2.5');
  });
});
