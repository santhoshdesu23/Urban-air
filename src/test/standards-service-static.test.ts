import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  getUSEPACategory,
  getEuropeanCategory,
  getAQIColor,
  getStandardHealthImplication,
  getStandardAdvisory,
} from '@/lib/air-quality/standards';
import { AirQualityService, PRESET_LOCATIONS } from '@/lib/air-quality/service';
import { COMMUNITY_CHALLENGES, COMMUNITY_ACTION_GUIDES } from '@/lib/community/challenges';
import {
  INDOOR_GUIDE_ITEMS,
  INITIAL_INDOOR_CHECKLIST,
  BUDGET_SOLUTIONS,
} from '@/lib/indoor-air/guide-data';
import { SUSTAINABLE_RECOMMENDATIONS } from '@/lib/sustainability/recommendations';
import {
  storedCommunityChallengesSchema,
  storedIndoorChecklistSchema,
} from '@/lib/storage/safe-storage';

describe('standards.ts — Boundary & Advisory Coverage (T-5)', () => {
  it.each([
    [null, 'Unavailable'],
    [undefined, 'Unavailable'],
    [Number.NaN, 'Unavailable'],
    [Number.POSITIVE_INFINITY, 'Unavailable'],
    [-1, 'Unavailable'],
    [0, 'Good'],
    [50, 'Good'],
    [51, 'Moderate'],
    [100, 'Moderate'],
    [101, 'Unhealthy for Sensitive Groups'],
    [150, 'Unhealthy for Sensitive Groups'],
    [151, 'Unhealthy'],
    [200, 'Unhealthy'],
    [201, 'Very Unhealthy'],
    [300, 'Very Unhealthy'],
    [301, 'Hazardous'],
    [500, 'Hazardous'],
    [650, 'Hazardous'],
  ])('getUSEPACategory(%s) === %s', (value, expected) => {
    expect(getUSEPACategory(value)).toBe(expected);
  });

  it.each([
    [null, 'Unavailable'],
    [undefined, 'Unavailable'],
    [Number.NaN, 'Unavailable'],
    [Number.POSITIVE_INFINITY, 'Unavailable'],
    [-1, 'Unavailable'],
    [0, 'Unavailable'],
    [1, 'Good'],
    [2, 'Fair'],
    [3, 'Moderate'],
    [4, 'Poor'],
    [5, 'Very Poor'],
    [6, 'Extremely Poor'],
    [7, 'Extremely Poor'],
  ])('getEuropeanCategory(%s) === %s', (value, expected) => {
    expect(getEuropeanCategory(value)).toBe(expected);
  });

  it.each([
    [null, 'moderate', '#64748b'],
    ['', 'moderate', '#64748b'],
    ['Unavailable', 'moderate', '#64748b'],
    ['Good', 'good', '#047857'],
    ['Fair', 'satisfactory', '#3f6212'],
    ['Satisfactory', 'satisfactory', '#3f6212'],
    ['Moderate', 'moderate', '#b45309'],
    ['Unhealthy for Sensitive Groups', 'moderate', '#b45309'],
    ['Poor', 'poor', '#c2410c'],
    ['Unhealthy', 'poor', '#c2410c'],
    ['Very Poor', 'veryPoor', '#b91c1c'],
    ['Very Unhealthy', 'veryPoor', '#b91c1c'],
    ['Severe', 'severe', '#6b21a8'],
    ['Hazardous', 'severe', '#6b21a8'],
    ['Extremely Poor', 'severe', '#6b21a8'],
  ])('getAQIColor(%s) returns variant %s and hex %s', (category, variant, hex) => {
    const style = getAQIColor(category);
    expect(style.badgeVariant).toBe(variant);
    expect(style.hex).toBe(hex);
  });

  it('returns standard-aligned health implications and advisories across standards', () => {
    expect(getStandardHealthImplication('CPCB', 'Severe', 'CPCB message')).toBe('CPCB message');
    expect(getStandardHealthImplication('US_EPA', 'Unavailable', 'ignored')).toContain(
      'unavailable'
    );
    expect(getStandardHealthImplication('US_EPA', 'Good', 'ignored')).toContain('Minimal health');
    expect(
      getStandardHealthImplication('US_EPA', 'Unhealthy for Sensitive Groups', 'ignored')
    ).toContain('reduce prolonged');
    expect(getStandardHealthImplication('EUROPEAN', 'Poor', 'ignored')).toContain('discomfort');
    expect(getStandardHealthImplication('EUROPEAN', 'Very Poor', 'ignored')).toContain(
      'High likelihood'
    );
    expect(getStandardHealthImplication('US_EPA', 'Hazardous', 'ignored')).toContain(
      'Emergency-level'
    );

    expect(getStandardAdvisory('CPCB', 'Poor', 'PM2.5', 'CPCB adv')).toBe('CPCB adv');
    expect(getStandardAdvisory('US_EPA', 'Unavailable', null, 'ignored')).toContain('unavailable');
    expect(getStandardAdvisory('EUROPEAN', 'Fair', 'O3', 'ignored')).toContain('favorable');
    expect(getStandardAdvisory('US_EPA', 'Moderate', 'NO2', 'ignored')).toContain('NO2');
    expect(getStandardAdvisory('US_EPA', 'Unhealthy', null, 'ignored')).toContain(
      'particulate pollutants'
    );
    expect(getStandardAdvisory('EUROPEAN', 'Extremely Poor', 'PM2.5', 'ignored')).toContain(
      'HEPA filtration'
    );
  });
});

describe('AirQualityService & Static Data Integrity (T-9)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('maintains AirQualityService singleton identity, valid presets, and provider delegation', async () => {
    const a = AirQualityService.getInstance();
    const b = AirQualityService.getInstance();
    expect(a).toBe(b);
    expect(a.getDefaultLocation()).toEqual(PRESET_LOCATIONS[0]);
    expect(PRESET_LOCATIONS.length).toBeGreaterThanOrEqual(5);

    for (const loc of PRESET_LOCATIONS) {
      expect(loc.name.trim().length).toBeGreaterThan(0);
      expect(loc.latitude).toBeGreaterThanOrEqual(-90);
      expect(loc.latitude).toBeLessThanOrEqual(90);
      expect(loc.longitude).toBeGreaterThanOrEqual(-180);
      expect(loc.longitude).toBeLessThanOrEqual(180);
    }

    const searchSpy = vi
      .spyOn(
        a as unknown as { provider: { searchLocations: (q: string) => Promise<unknown[]> } },
        'provider',
        'get'
      )
      .mockReturnValue({
        searchLocations: vi.fn().mockResolvedValue([{ id: 1, name: 'TestCity' }]),
      });
    const results = await a.searchLocations('TestCity');
    expect(results).toHaveLength(1);
    searchSpy.mockRestore();
  });

  it('validates static community, indoor-air, and sustainability datasets against schemas', () => {
    expect(storedCommunityChallengesSchema.safeParse(COMMUNITY_CHALLENGES).success).toBe(true);
    const challengeIds = new Set(COMMUNITY_CHALLENGES.map((c) => c.id));
    expect(challengeIds.size).toBe(COMMUNITY_CHALLENGES.length);
    for (const challenge of COMMUNITY_CHALLENGES) {
      expect(challenge.steps).toHaveLength(challenge.durationDays);
    }
    expect(COMMUNITY_ACTION_GUIDES.length).toBeGreaterThan(0);
    for (const guide of COMMUNITY_ACTION_GUIDES) {
      expect(guide.steps.length).toBeGreaterThan(0);
    }

    expect(storedIndoorChecklistSchema.safeParse(INITIAL_INDOOR_CHECKLIST).success).toBe(true);
    const checklistIds = new Set(INITIAL_INDOOR_CHECKLIST.map((item) => item.id));
    expect(checklistIds.size).toBe(INITIAL_INDOOR_CHECKLIST.length);
    expect(INDOOR_GUIDE_ITEMS.length).toBeGreaterThan(0);
    for (const guide of INDOOR_GUIDE_ITEMS) {
      expect(guide.dos.length).toBeGreaterThan(0);
      expect(guide.donts.length).toBeGreaterThan(0);
    }
    expect(Object.keys(BUDGET_SOLUTIONS)).toHaveLength(3);
    for (const tier of Object.values(BUDGET_SOLUTIONS)) {
      expect(tier.items.length).toBeGreaterThan(0);
    }

    const recIds = new Set(SUSTAINABLE_RECOMMENDATIONS.map((r) => r.id));
    expect(recIds.size).toBe(SUSTAINABLE_RECOMMENDATIONS.length);
    for (const rec of SUSTAINABLE_RECOMMENDATIONS) {
      expect(rec.practicalSteps.length).toBeGreaterThan(0);
    }
  });
});
