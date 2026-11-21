import { describe, it, expect } from 'vitest';
import { generateDeterministicResponse } from '@/lib/assistant/expert-engine';
import { AssistantChatRequest } from '@/types/assistant';

describe('Deterministic Environmental Intelligence Engine', () => {
  const baseReq: AssistantChatRequest = {
    message: 'Is it safe to go running today?',
    locationName: 'Delhi',
    currentAqi: 310,
    dominantPollutant: 'PM2.5',
    activeStandard: 'CPCB',
  };

  it('answers running inquiry with high pollution warnings and indoor alternatives', () => {
    const res = generateDeterministicResponse(baseReq);

    expect(res.summary.toLowerCase()).toContain('not recommended');
    expect(res.recommendedActions.length).toBeGreaterThan(0);
    expect(res.reasons.length).toBeGreaterThan(0);
    expect(res.sources.length).toBeGreaterThan(0);
    expect(res.safetyCaveats.length).toBeGreaterThan(0);
    expect(res.confidence).toBe('High');
  });

  it('answers window opening inquiry with diurnal inversion advice', () => {
    const res = generateDeterministicResponse({
      ...baseReq,
      message: 'Should I open my windows right now?',
      currentAqi: 240,
    });

    expect(res.summary.toLowerCase()).toContain('window');
    expect(
      res.recommendedActions.some(
        (a) =>
          a.toLowerCase().includes('shut') ||
          a.toLowerCase().includes('flush') ||
          a.toLowerCase().includes('midday')
      )
    ).toBe(true);
  });

  it('answers commute inquiry with mass transit and N95 masking advice', () => {
    const res = generateDeterministicResponse({
      ...baseReq,
      message: 'How should I commute to work today?',
    });

    expect(
      res.recommendedActions.some(
        (a) => a.toLowerCase().includes('metro') || a.toLowerCase().includes('recirculate')
      )
    ).toBe(true);
    expect(res.environmentalImpact).toContain('kg CO2e');
  });

  it('answers severe smog inquiries with family sanctuary guidelines', () => {
    const res = generateDeterministicResponse({
      ...baseReq,
      message: 'What should my family do during severe winter smog?',
    });

    expect(
      res.recommendedActions.some(
        (a) => a.toLowerCase().includes('sanctuary') || a.toLowerCase().includes('hepa')
      )
    ).toBe(true);
    expect(res.safetyCaveats[0]).toContain('medical');
  });

  it('explains PM2.5 physics accurately without fabricated statistics', () => {
    const res = generateDeterministicResponse({
      ...baseReq,
      message: 'What does PM2.5 mean?',
    });

    expect(res.summary).toContain('2.5 micrometers');
    expect(res.sources).toContain('World Health Organization (WHO) Air Quality Guidelines');
  });

  describe('Prompt 8.1 Dominant Pollutant Data Integrity', () => {
    it('11. missing dominant pollutant displays and communicates Unavailable rather than inventing PM2.5', () => {
      const res = generateDeterministicResponse({
        ...baseReq,
        dominantPollutant: null,
      });

      // Context and summary must not falsely claim PM2.5 is dominant when null
      expect(res.aqiContext).not.toContain('PM2.5 dominant');
      expect(res.aqiContext).toContain('dominant pollutant unavailable');
      expect(res.summary).toContain('dominant: Unavailable');
    });

    it('12. a valid PM2.5 result accurately displays PM2.5', () => {
      const res = generateDeterministicResponse({
        ...baseReq,
        dominantPollutant: 'PM2.5',
      });

      expect(res.aqiContext).toContain('PM2.5 dominant');
      expect(res.summary).toContain('dominant: PM2.5');
    });

    it('13. non-PM2.5 pollutant (e.g. PM10 or NO2) is faithfully reported and not silently replaced with PM2.5', () => {
      const resPM10 = generateDeterministicResponse({
        ...baseReq,
        dominantPollutant: 'PM10',
      });
      expect(resPM10.aqiContext).toContain('PM10 dominant');
      expect(resPM10.aqiContext).not.toContain('PM2.5 dominant');
      expect(resPM10.summary).toContain('dominant: PM10');

      const resNO2 = generateDeterministicResponse({
        ...baseReq,
        dominantPollutant: 'NO2',
      });
      expect(resNO2.aqiContext).toContain('NO2 dominant');
      expect(resNO2.aqiContext).not.toContain('PM2.5 dominant');
      expect(resNO2.summary).toContain('dominant: NO2');
    });
  });
});
