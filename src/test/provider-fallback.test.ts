import { describe, it, expect, vi, beforeEach } from 'vitest';
import { POST as assistantRoute } from '@/app/api/assistant/route';
import { NextRequest } from 'next/server';
import { airQualityService } from '@/lib/air-quality/service';
import { AirQualityData } from '@/types/air-quality';

function createMockAirQualityForFallback(
  cityName: string,
  lat: number,
  lon: number,
  aqi: number,
  dominantPollutant: 'PM2.5' | 'PM10'
): AirQualityData {
  return {
    location: {
      name: cityName,
      country: 'India',
      latitude: lat,
      longitude: lon,
      timezone: 'Asia/Kolkata',
    },
    timestamp: new Date().toISOString(),
    retrievedAt: new Date().toISOString(),
    isModelEstimate: false,
    provider: { name: 'CPCB', attribution: 'CPCB', modelInfo: '' },
    activeStandard: 'CPCB',
    current: {
      aqi,
      category: aqi > 300 ? 'Severe' : 'Poor',
      colorHex: aqi > 300 ? '#7e22ce' : '#f97316',
      badgeVariant: aqi > 300 ? 'severe' : 'poor',
      isSufficientData: true,
      dataStatus: 'available',
      dominantPollutant,
      healthImplication: 'Elevated pollution risk.',
      cautiousAdvisory: 'Reduce outdoor exertion.',
      pollutants: {} as AirQualityData['current']['pollutants'],
      standardBreakdown: {
        cpcb: { aqi, category: aqi > 300 ? 'Severe' : 'Poor', isSufficientData: true },
        usEpa: { aqi: null, category: 'Unavailable', isAvailable: false },
        european: { aqi: null, category: 'Unavailable', isAvailable: false },
      },
    },
    forecast: {
      hourly: [],
      daily: [],
      bestOutdoorWindow: null,
      highestRiskPeriod: null,
    },
    summaryText: `Air quality in ${cityName} is ${aqi} AQI.`,
  };
}

describe('AI Provider Multi-Key & Multi-Provider Fallback Suite', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('cascades to deterministic engine when credentials are absent or fail', async () => {
    const originalEnv = { ...process.env };
    delete process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY_1;
    delete process.env.OPENAI_API_KEY_2;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY_1;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY_2;

    vi.spyOn(airQualityService, 'getAirQuality').mockResolvedValue(
      createMockAirQualityForFallback('Delhi', 28.6139, 77.209, 310, 'PM2.5')
    );

    const req = new NextRequest('http://localhost:3000/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Is it safe to go running today in Delhi?',
        locationName: 'Delhi',
        lat: 28.6139,
        lon: 77.209,
        activeStandard: 'CPCB',
      }),
    });

    const res = await assistantRoute(req);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.isDeterministicFallback).toBe(true);
    expect(body.structuredResponse).toBeDefined();
    expect(body.structuredResponse.summary.toLowerCase()).toContain('not recommended');
    expect(body.structuredResponse.aqiContext).toContain('310');
    expect(body.structuredResponse.aqiContext).toContain('PM2.5');
    expect(body.providerNotice).toContain('BreatheWise deterministic');

    process.env = originalEnv;
  });

  it('rejects empty query messages with HTTP 400', async () => {
    const req = new NextRequest('http://localhost:3000/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '',
        locationName: 'Delhi',
      }),
    });

    const res = await assistantRoute(req);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain('Invalid request data');
  });

  it('rejects excessively long messages (>1000 chars) with HTTP 400', async () => {
    const req = new NextRequest('http://localhost:3000/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'a'.repeat(1001),
        locationName: 'Delhi',
      }),
    });

    const res = await assistantRoute(req);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain('Invalid request data');
  });

  it('enforces grounded facts: response reflects server authoritative AQI and dominant pollutant', async () => {
    vi.spyOn(airQualityService, 'getAirQuality').mockResolvedValue(
      createMockAirQualityForFallback('Mumbai', 19.076, 72.8777, 245, 'PM10')
    );

    const req = new NextRequest('http://localhost:3000/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'What should my family do today?',
        locationName: 'Mumbai',
        lat: 19.076,
        lon: 72.8777,
        activeStandard: 'CPCB',
      }),
    });

    const res = await assistantRoute(req);
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.structuredResponse).toBeDefined();
    expect(body.structuredResponse.aqiContext).toContain('245');
    expect(body.structuredResponse.reasons.length).toBeGreaterThan(0);
    expect(body.structuredResponse.recommendedActions.length).toBeGreaterThan(0);
    expect(body.structuredResponse.safetyCaveats.length).toBeGreaterThan(0);
  });
});
