import { describe, it, expect } from 'vitest';
import {
  aggregateWeeklyImpactLog,
  calculateAvoidedEmissions,
  createImpactLogEntry,
  getLocalDateKey,
  getPersonalExposureExplanation,
} from '@/lib/impact/calculator';

describe('Avoided Emissions & Impact Engine', () => {
  it('correctly calculates avoided emissions between petrol car and electric metro', () => {
    // 15 km, 10 trips = 150 km
    // Petrol car: 150 * 0.170 = 25.5 kg CO2e
    // Metro: 150 * 0.018 = 2.7 kg CO2e
    // Avoided: 25.5 - 2.7 = 22.8 kg CO2e
    const result = calculateAvoidedEmissions({
      baselineMode: 'petrol_car',
      alternativeMode: 'metro',
      distanceKm: 15,
      tripsCount: 10,
    });

    expect(result.distanceKmTotal).toBe(150);
    expect(result.baselineEmissionsKg).toBe(25.5);
    expect(result.alternativeEmissionsKg).toBe(2.7);
    expect(result.avoidedKgCO2e).toBe(22.8);
    expect(result.formula).toContain('Avoided Emissions');
    expect(result.sourceCitation).toContain('DEFRA');
  });

  it('correctly calculates avoided emissions for zero-emission active transit (walking/cycling)', () => {
    const result = calculateAvoidedEmissions({
      baselineMode: 'petrol_car',
      alternativeMode: 'walking',
      distanceKm: 5,
      tripsCount: 2,
    });

    expect(result.distanceKmTotal).toBe(10);
    expect(result.alternativeEmissionsKg).toBe(0);
    expect(result.avoidedKgCO2e).toBe(1.7); // 10 * 0.170
  });

  it('handles negative or zero distance inputs safely', () => {
    const result = calculateAvoidedEmissions({
      baselineMode: 'petrol_car',
      alternativeMode: 'metro',
      distanceKm: -5,
      tripsCount: 0,
    });

    expect(result.distanceKmTotal).toBe(0);
    expect(result.avoidedKgCO2e).toBe(0);
  });

  it('calculates carpooling 50% savings over solo car', () => {
    const identicalModes = calculateAvoidedEmissions({
      baselineMode: 'petrol_car',
      alternativeMode: 'metro',
      distanceKm: 0,
      tripsCount: 1,
    });
    expect(identicalModes.avoidedKgCO2e).toBe(0);

    const carpool = calculateAvoidedEmissions({
      baselineMode: 'petrol_car',
      alternativeMode: 'carpool_2p',
      distanceKm: 20,
      tripsCount: 1,
    });
    // 20 * (0.170 - 0.085) = 1.7 kg CO2e avoided
    expect(carpool.avoidedKgCO2e).toBe(1.7);
  });

  it('provides cautious non-medical personal exposure explanations', () => {
    const highAqiExplanation = getPersonalExposureExplanation(3.5, 320);
    expect(highAqiExplanation.headline).toContain('3.5 hours');
    expect(highAqiExplanation.cautiousCaveat).toContain(
      'does not constitute clinical medical diagnosis'
    );

    const moderateExplanation = getPersonalExposureExplanation(1.0, 80);
    expect(moderateExplanation.cautiousCaveat).toContain('Individual respiratory responses vary');
    expect(moderateExplanation.isAvailable).toBe(true);
  });

  describe('Prompt 8.1 Data Integrity: Zero Fabricated AQI Defaults', () => {
    it('7. missing AQI (null) does not become 150', () => {
      const result = getPersonalExposureExplanation(2.5, null);
      expect(result.isAvailable).toBe(false);
      expect(result.headline).toContain('unavailable');
      expect(result.explanation).not.toContain('150');
      expect(result.explanation).toContain('unavailable');
    });

    it('8. missing AQI (undefined) does not become zero or fabricate low-exposure claims', () => {
      const result = getPersonalExposureExplanation(2.5, undefined);
      expect(result.isAvailable).toBe(false);
      expect(result.headline).toContain('unavailable');
      expect(result.headline).not.toContain('0 hours of optimized exposure timing');
    });

    it('9. missing hoursAvoided (null/0) returns unavailable state rather than synthetic numbers', () => {
      const nullHours = getPersonalExposureExplanation(null, 200);
      expect(nullHours.isAvailable).toBe(false);

      const zeroHours = getPersonalExposureExplanation(0, 200);
      expect(zeroHours.isAvailable).toBe(false);
    });

    it('10. valid AQI produces the expected verified impact calculation and explanation', () => {
      const severeResult = getPersonalExposureExplanation(3.0, 280);
      expect(severeResult.isAvailable).toBe(true);
      expect(severeResult.headline).toContain('3 hours shielded from severe ambient pollution');

      const moderateResult = getPersonalExposureExplanation(1.5, 90);
      expect(moderateResult.isAvailable).toBe(true);
      expect(moderateResult.headline).toContain('1.5 hours of optimized exposure timing');
    });
  });

  describe('Persisted Weekly Impact Log Aggregation (Zero Fake Mock Data)', () => {
    it('11. initializes unlogged 7-day history strictly at zero without synthetic mock numbers', () => {
      const refDate = new Date(2026, 10, 28);
      const summary = aggregateWeeklyImpactLog([], refDate);

      expect(summary).toHaveLength(7);
      expect(
        summary.every((row) => row.co2e === 0 && row.exposure === 0 && row.entriesCount === 0)
      ).toBe(true);
    });

    it('12. aggregates logged commute avoidance entries by local date accurately', () => {
      const refDate = new Date(2026, 10, 28);
      const todayKey = getLocalDateKey(refDate);
      const entry = createImpactLogEntry(
        {
          baselineMode: 'petrol_car',
          alternativeMode: 'metro',
          distanceKm: 15,
          tripsCount: 10,
        },
        2.5,
        'New Delhi',
        refDate
      );

      const summary = aggregateWeeklyImpactLog([entry], refDate);
      const todayBucket = summary.find((row) => row.date === todayKey);

      expect(todayBucket).toBeDefined();
      expect(todayBucket?.co2e).toBe(22.8);
      expect(todayBucket?.exposure).toBe(2.5);
      expect(todayBucket?.entriesCount).toBe(1);
    });

    it('13. covers diesel_car, two_wheeler, bus, bicycle, wfh, clamping, aqi===250, and >7-day filtering (T-6)', () => {
      const dieselToBus = calculateAvoidedEmissions({
        baselineMode: 'diesel_car',
        alternativeMode: 'bus',
        distanceKm: 10,
        tripsCount: 1,
      });
      // (0.165 - 0.035) * 10 = 1.3
      expect(dieselToBus.avoidedKgCO2e).toBe(1.3);

      const twoWheelerToWfh = calculateAvoidedEmissions({
        baselineMode: 'two_wheeler',
        alternativeMode: 'wfh',
        distanceKm: 10,
        tripsCount: 1,
      });
      // (0.045 - 0.0) * 10 = 0.45
      expect(twoWheelerToWfh.avoidedKgCO2e).toBe(0.45);

      const clamped = calculateAvoidedEmissions({
        baselineMode: 'two_wheeler', // 0.045
        alternativeMode: 'carpool_2p', // 0.085 (higher than baseline)
        distanceKm: 10,
        tripsCount: 1,
      });
      expect(clamped.avoidedKgCO2e).toBe(0);

      const at250 = getPersonalExposureExplanation(2, 250);
      expect(at250.headline).toContain('optimized exposure timing');
      const above250 = getPersonalExposureExplanation(2, 251);
      expect(above250.headline).toContain('shielded from severe ambient pollution');

      const refDate = new Date(2026, 10, 28);
      const oldDate = new Date(2026, 10, 15);
      const oldEntry = createImpactLogEntry(
        { baselineMode: 'petrol_car', alternativeMode: 'bicycle', distanceKm: 10, tripsCount: 1 },
        null,
        'Delhi',
        oldDate
      );
      expect(oldEntry.exposureHoursAvoided).toBe(0);
      const summary = aggregateWeeklyImpactLog([oldEntry], refDate);
      expect(summary.every((row) => row.entriesCount === 0)).toBe(true);
    });
  });
});
