import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as getAirQuality, DELETE as deleteAirQuality } from '@/app/api/air-quality/route';
import {
  GET as searchLocations,
  OPTIONS as optionsLocations,
  POST as postLocations,
  PUT as putLocations,
  DELETE as deleteLocations,
} from '@/app/api/location/search/route';
import {
  POST as postRecommendations,
  OPTIONS as optionsRecommendations,
  PUT as putRecommendations,
  DELETE as deleteRecommendations,
} from '@/app/api/recommendations/route';
import {
  GET as getAssistant,
  PUT as putAssistant,
  DELETE as deleteAssistant,
} from '@/app/api/assistant/route';
import { airQualityService } from '@/lib/air-quality/service';
import { setRateLimitEnforcerOverride } from '@/lib/security/distributed-rate-limit';

const MOCK_AQI_PAYLOAD = {
  location: { name: 'BoundaryCity', latitude: 28.6, longitude: 77.2, country: 'India' },
  current: {
    aqi: 95,
    category: 'Satisfactory',
    dominantPollutant: 'PM2.5',
    usEpaAqi: 82,
    usEpaCategory: 'Moderate',
    europeanAqi: 2,
    europeanCategory: 'Fair',
    healthImplication: 'Acceptable air quality.',
    cautiousAdvisory: 'Normal routine.',
    isSufficientData: true,
    dataStatus: 'available' as const,
    pollutants: {
      'PM2.5': { pollutant: 'PM2.5', value: 32, averagedValue: 32, unit: 'ug/m3', aqi: 53 },
      PM10: { pollutant: 'PM10', value: 60, averagedValue: 60, unit: 'ug/m3', aqi: 60 },
      NO2: { pollutant: 'NO2', value: 20, averagedValue: 20, unit: 'ug/m3', aqi: 25 },
      SO2: { pollutant: 'SO2', value: 8, averagedValue: 8, unit: 'ug/m3', aqi: 10 },
      CO: { pollutant: 'CO', value: 0.7, averagedValue: 0.7, unit: 'mg/m3', aqi: 35 },
      O3: { pollutant: 'O3', value: 40, averagedValue: 40, unit: 'ug/m3', aqi: 40 },
    },
  },
  forecast: {
    hourly: [],
    daily: [],
    bestOutdoorWindow: null,
    highestRiskPeriod: null,
  },
  source: 'Copernicus CAMS',
  modelMetadata: {
    modelName: 'CAMS Global',
    domain: 'cams_global' as const,
    geographicDomain: 'Global',
    spatialResolution: '40km',
    nativeTemporalResolutionSeconds: 3600,
    isForecastModel: true,
  },
  fetchedAt: '2026-11-29T12:00:00.000Z',
  timezone: 'UTC',
  lastUpdated: '12:00',
  summary: 'Satisfactory conditions.',
};

const BASE_PROFILE = {
  lifestyle: 'working_professional',
  transport: 'public_transit',
  wakeUpTime: '06:30',
  workHoursStart: '09:00',
  workHoursEnd: '17:30',
  typicalCommuteMinutes: 40,
  exercisePreference: 'morning_outdoor',
  householdType: 'family',
  hasChildren: false,
  hasSeniors: false,
  hasSensitiveMembers: false,
  hasAirPurifier: false,
  hasKitchenExhaust: true,
  windowsFrequentlyOpened: true,
  cookingFuel: 'lpg_gas',
  homeSizeCategory: 'medium',
  budgetTier: 'low_cost',
};

describe('API Route Edge Cases & Contracts (T-4)', () => {
  beforeEach(() => {
    setRateLimitEnforcerOverride(() => ({
      errorResponse: null,
      result: {
        success: true,
        status: 200,
        limit: 60,
        remaining: 59,
        reset: Date.now() + 60_000,
        retryAfterSeconds: 0,
        headers: {
          'X-RateLimit-Limit': '60',
          'X-RateLimit-Remaining': '59',
          'X-RateLimit-Reset': String(Math.ceil((Date.now() + 60_000) / 1000)),
        },
        isDistributed: false,
      },
    }));
  });

  afterEach(() => {
    setRateLimitEnforcerOverride(null);
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  describe('/api/location/search', () => {
    it('returns 200 with search results and handles q length boundaries (2 and 100)', async () => {
      const spy = vi
        .spyOn(airQualityService, 'searchLocations')
        .mockResolvedValue([
          { id: 101, name: 'Delhi', latitude: 28.6139, longitude: 77.209, country: 'India' },
        ]);

      const res2 = await searchLocations(
        new NextRequest('http://localhost:3000/api/location/search?q=De')
      );
      expect(res2.status).toBe(200);
      const body2 = await res2.json();
      expect(body2.results).toHaveLength(1);
      expect(spy).toHaveBeenCalledWith('De');

      const q100 = 'a'.repeat(100);
      const res100 = await searchLocations(
        new NextRequest(`http://localhost:3000/api/location/search?q=${q100}`)
      );
      expect(res100.status).toBe(200);
    });

    it('returns 502 UPSTREAM_PROVIDER_ERROR when searchLocations rejects', async () => {
      vi.spyOn(airQualityService, 'searchLocations').mockRejectedValue(
        new Error('Upstream geocoding timeout')
      );

      const res = await searchLocations(
        new NextRequest('http://localhost:3000/api/location/search?q=Delhi')
      );
      expect(res.status).toBe(502);
      const body = await res.json();
      expect(body.code).toBe('UPSTREAM_PROVIDER_ERROR');
    });

    it('enforces CORS preflight, rejected origin 403, allowed origin header, and 405 methods', async () => {
      vi.stubEnv('NODE_ENV', 'production');
      vi.stubEnv('ALLOWED_ORIGINS', 'https://allowed.breathewise.test');

      const optOk = optionsLocations(
        new NextRequest('https://api.breathewise.test/api/location/search', {
          method: 'OPTIONS',
          headers: { origin: 'https://allowed.breathewise.test' },
        })
      );
      expect(optOk.status).toBe(204);
      expect(optOk.headers.get('Access-Control-Allow-Origin')).toBe(
        'https://allowed.breathewise.test'
      );

      const optDenied = optionsLocations(
        new NextRequest('https://api.breathewise.test/api/location/search', {
          method: 'OPTIONS',
          headers: { origin: 'https://evil.example.org' },
        })
      );
      expect(optDenied.status).toBe(403);

      const getDenied = await searchLocations(
        new NextRequest('https://api.breathewise.test/api/location/search?q=Delhi', {
          headers: { origin: 'https://evil.example.org' },
        })
      );
      expect(getDenied.status).toBe(403);

      expect(postLocations().status).toBe(405);
      expect(putLocations().status).toBe(405);
      expect(deleteLocations().status).toBe(405);
    });
  });

  describe('/api/recommendations', () => {
    it('enforces CORS, 413 payload limit, 405 methods, and commute boundaries (0 and 360)', async () => {
      vi.stubEnv('NODE_ENV', 'production');
      vi.stubEnv('ALLOWED_ORIGINS', 'https://allowed.breathewise.test');
      vi.spyOn(airQualityService, 'getAirQuality').mockResolvedValue(MOCK_AQI_PAYLOAD as never);

      const optOk = optionsRecommendations(
        new NextRequest('https://api.breathewise.test/api/recommendations', {
          method: 'OPTIONS',
          headers: { origin: 'https://allowed.breathewise.test' },
        })
      );
      expect(optOk.status).toBe(204);

      const rejected = await postRecommendations(
        new NextRequest('https://api.breathewise.test/api/recommendations', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            origin: 'https://evil.example.org',
          },
          body: JSON.stringify({ profile: BASE_PROFILE, lat: 28.6, lon: 77.2 }),
        })
      );
      expect(rejected.status).toBe(403);

      const oversized = await postRecommendations(
        new NextRequest('https://api.breathewise.test/api/recommendations', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            origin: 'https://allowed.breathewise.test',
          },
          body: JSON.stringify({
            profile: BASE_PROFILE,
            lat: 28.6,
            lon: 77.2,
            locationName: 'X'.repeat(70_000),
          }),
        })
      );
      expect(oversized.status).toBe(413);

      for (const commute of [0, 360]) {
        const res = await postRecommendations(
          new NextRequest('https://api.breathewise.test/api/recommendations', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              origin: 'https://allowed.breathewise.test',
            },
            body: JSON.stringify({
              profile: { ...BASE_PROFILE, typicalCommuteMinutes: commute },
              lat: 28.6,
              lon: 77.2,
            }),
          })
        );
        expect(res.status).toBe(200);
        expect(res.headers.get('Access-Control-Allow-Origin')).toBe(
          'https://allowed.breathewise.test'
        );
      }

      expect(putRecommendations().status).toBe(405);
      expect(deleteRecommendations().status).toBe(405);
    });
  });

  describe('/api/assistant & /api/air-quality', () => {
    it('returns 405 for unsupported HTTP methods on /api/assistant and /api/air-quality', () => {
      expect(getAssistant().status).toBe(405);
      expect(putAssistant().status).toBe(405);
      expect(deleteAssistant().status).toBe(405);
      expect(deleteAirQuality().status).toBe(405);
    });

    it('accepts exact coordinate boundaries (+/-90, +/-180) and defaults location name on /api/air-quality', async () => {
      const spy = vi
        .spyOn(airQualityService, 'getAirQuality')
        .mockResolvedValue(MOCK_AQI_PAYLOAD as never);

      const minRes = await getAirQuality(
        new NextRequest('http://localhost:3000/api/air-quality?lat=-90&lon=-180')
      );
      expect(minRes.status).toBe(200);
      expect(spy).toHaveBeenCalledWith(-90, -180, 'Selected Location', undefined);

      const maxRes = await getAirQuality(
        new NextRequest('http://localhost:3000/api/air-quality?lat=90&lon=180&name=Pole')
      );
      expect(maxRes.status).toBe(200);
      expect(spy).toHaveBeenCalledWith(90, 180, 'Pole', undefined);
    });
  });
});
