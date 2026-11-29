import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextRequest } from 'next/server';
import { AppProvider } from '@/lib/context/app-context';
import DashboardPage from '@/app/page';
import PlannerPage from '@/app/planner/page';
import { ImpactView } from '@/components/features/impact/impact-view';
import { HourlyChart } from '@/components/features/air-quality/hourly-chart';
import { RoutineTimeline } from '@/components/features/planner/routine-timeline';
import { SustainabilityView } from '@/components/features/sustainability/sustainability-view';
import { DEFAULT_PLANNER_PROFILE, generateDailyPlan } from '@/lib/planner/generator';
import { OpenMeteoAirQualityProvider, OpenMeteoApiResponse } from '@/lib/air-quality/open-meteo';
import {
  checkRateLimit,
  MAX_LOCAL_MEMORY_STORE_ENTRIES,
  resetRateLimiter,
} from '@/lib/security/distributed-rate-limit';
import { checkJsonComplexity } from '@/lib/validation/api-schemas';
import { createMockAirQualityData } from '@/test/fixtures/air-quality';

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    ...rest
  }: Readonly<{ children: React.ReactNode; href: string } & Record<string, unknown>>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

describe('Expanded Branch & Regression Coverage (Part 2 T-02)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    resetRateLimiter();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('validates ImpactView and ProfileModal select controls, ignores invalid synthetic values, and updates state cleanly', async () => {
    const mockData = createMockAirQualityData();
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify(mockData), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    );

    render(
      <AppProvider>
        <PlannerPage />
        <ImpactView />
      </AppProvider>
    );

    await waitFor(() => {
      expect(
        screen.getAllByRole('button', { name: /Mark .* as complete/i }).length
      ).toBeGreaterThan(0);
    });

    // Open ProfileModal from PlannerPage and test validated selects, checkboxes, budget tiers, and save
    fireEvent.click(screen.getByRole('button', { name: /Edit Profile & Schedule/i }));
    const profileDialog = await screen.findByRole('dialog', {
      name: /Personalize Your Routine Planner/i,
    });

    const lifestyleSelect = within(profileDialog).getByLabelText('Lifestyle');
    const transportSelect = within(profileDialog).getByLabelText('Primary Transport');
    const exerciseSelect = within(profileDialog).getByLabelText('Exercise Preference');

    fireEvent.change(lifestyleSelect, { target: { value: 'senior' } });
    fireEvent.change(lifestyleSelect, { target: { value: 'invalid_option' } });
    expect((lifestyleSelect as HTMLSelectElement).value).toBe('senior');

    fireEvent.change(transportSelect, { target: { value: 'bicycle' } });
    fireEvent.change(transportSelect, { target: { value: 'helicopter' } });
    expect((transportSelect as HTMLSelectElement).value).toBe('bicycle');

    fireEvent.change(exerciseSelect, { target: { value: 'evening_indoor' } });
    fireEvent.change(exerciseSelect, { target: { value: 'invalid_exercise' } });
    expect((exerciseSelect as HTMLSelectElement).value).toBe('evening_indoor');

    fireEvent.click(within(profileDialog).getByLabelText('Children at Home'));
    fireEvent.click(within(profileDialog).getByLabelText('Air Purifier Available'));
    fireEvent.click(within(profileDialog).getByRole('button', { name: /Low-Cost/i }));
    fireEvent.click(within(profileDialog).getByRole('button', { name: /Save & Update Routine/i }));

    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: /Personalize Your Routine Planner/i })
      ).toBeNull();
    });

    // Test ImpactView select validation and clear history cancel + confirm flow
    const baselineSelect = screen.getByLabelText(/Baseline Commute Mode/i);
    const alternativeSelect = screen.getByLabelText(/Cleaner Alternative Chosen/i);

    fireEvent.change(baselineSelect, { target: { value: 'diesel_car' } });
    fireEvent.change(baselineSelect, { target: { value: 'jetpack' } });
    expect((baselineSelect as HTMLSelectElement).value).toBe('diesel_car');

    fireEvent.change(alternativeSelect, { target: { value: 'walking' } });
    fireEvent.change(alternativeSelect, { target: { value: 'rocket' } });
    expect((alternativeSelect as HTMLSelectElement).value).toBe('walking');

    fireEvent.click(screen.getByRole('button', { name: /Log Today's Commute Savings/i }));
    const clearBtn = await screen.findByRole('button', { name: /Clear History/i });
    fireEvent.click(clearBtn);

    const clearDialog = await screen.findByRole('dialog', {
      name: /Clear Saved Impact History/i,
    });
    fireEvent.click(within(clearDialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: /Clear History/i })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Clear History/i }));
    const confirmDialog = await screen.findByRole('dialog', {
      name: /Clear Saved Impact History/i,
    });
    fireEvent.click(within(confirmDialog).getByRole('button', { name: /Confirm Clear History/i }));
    expect(screen.queryByRole('button', { name: /Clear History/i })).toBeNull();
  });

  it('covers DashboardPage loading/loaded states, HourlyChart horizons/empty fallback, RoutineTimeline unavailable AQI sync, and SustainabilityView filters', async () => {
    let resolveAqiFetch!: (value: Response) => void;
    const mockData = createMockAirQualityData();
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveAqiFetch = resolve;
        })
    );

    const { unmount } = render(
      <AppProvider>
        <DashboardPage />
      </AppProvider>
    );

    expect(
      screen.getByRole('heading', { level: 1, name: /Retrieving Copernicus Atmospheric Data/i })
    ).toBeDefined();

    act(() => {
      resolveAqiFetch(
        new Response(JSON.stringify(mockData), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );
    });

    await waitFor(() => {
      expect(screen.getByRole('link', { name: /Full Planner/i })).toBeDefined();
    });
    expect(screen.getByRole('link', { name: /Open Indoor Guide/i })).toBeDefined();
    expect(screen.getByRole('link', { name: /View Impact Engine/i })).toBeDefined();
    expect(screen.getByRole('link', { name: /Chat with Advisor/i })).toBeDefined();

    // Open and close ProfileModal from DashboardRoutineSection
    fireEvent.click(await screen.findByRole('button', { name: /Edit Preferences/i }));
    const dashProfileDialog = await screen.findByRole('dialog', {
      name: /Personalize Your Routine Planner/i,
    });
    fireEvent.click(within(dashProfileDialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: /Personalize Your Routine Planner/i })).toBeNull();
    unmount();

    // HourlyChart horizon toggle & empty state
    const chartRender = render(<HourlyChart hourly={[]} bestWindow={null} highestRisk={null} />);
    fireEvent.click(screen.getByRole('button', { name: /48 Hours/i }));
    fireEvent.click(screen.getByRole('button', { name: /View Data Table/i }));
    expect(screen.getByText(/No hourly forecast entries are available/i)).toBeDefined();
    chartRender.unmount();

    // RoutineTimeline unavailable AQI regenerate announcement
    const planWithoutAqi = {
      ...generateDailyPlan(DEFAULT_PLANNER_PROFILE, mockData),
      aqiAtGeneration: null,
      exposureHoursAvoided: null,
    };
    const timelineRender = render(
      <RoutineTimeline
        plan={planWithoutAqi}
        onToggleComplete={vi.fn()}
        onToggleSkip={vi.fn()}
        onOpenProfile={vi.fn()}
        onRegenerate={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Re-sync with AQI/i }));
    expect(
      screen.getByText(
        /Routine re-synced using fallback guidance because live AQI data is unavailable/i
      )
    ).toBeDefined();
    timelineRender.unmount();

    // SustainabilityView category filters
    render(<SustainabilityView />);
    fireEvent.click(screen.getByRole('button', { name: /Clean Transportation/i }));
    fireEvent.click(screen.getByRole('button', { name: /Household Energy & Cooking/i }));
    fireEvent.click(screen.getByRole('button', { name: /Community & Anti-Burning/i }));
    fireEvent.click(screen.getByRole('button', { name: /All Categories/i }));
  });

  it('logs a warning and flags expired cache fallback responses as stale when Open-Meteo upstream fails', async () => {
    const provider = new OpenMeteoAirQualityProvider();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const nowSec = Math.floor(Date.now() / 1000);
    const sampleRaw: OpenMeteoApiResponse = {
      latitude: 28.6139,
      longitude: 77.209,
      generationtime_ms: 1.5,
      utc_offset_seconds: 19800,
      timezone: 'Asia/Kolkata',
      hourly: {
        time: Array.from({ length: 24 }, (_, idx) => nowSec - (23 - idx) * 3600),
        pm2_5: new Array(24).fill(85),
        pm10: new Array(24).fill(140),
        nitrogen_dioxide: new Array(24).fill(40),
        sulphur_dioxide: new Array(24).fill(15),
        carbon_monoxide: new Array(24).fill(1200),
        ozone: new Array(24).fill(35),
        us_aqi: new Array(24).fill(166),
        european_aqi: new Array(24).fill(62),
      },
    };

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify(sampleRaw), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }));

    const fresh = await provider.fetchAirQuality(28.6139, 77.209, 'New Delhi', 'India');
    expect(fresh.isStale).toBe(false);

    // Expire cache TTL (> 10 minutes) without invalidating clock for upstream test
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 11 * 60 * 1000);
    const staleFallback = await provider.fetchAirQuality(28.6139, 77.209, 'New Delhi', 'India');

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(staleFallback.isStale).toBe(true);
    expect(staleFallback.current.dataStatus).toBe('stale');
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('serving stale expired cache entry'),
      expect.objectContaining({ locationName: 'New Delhi' })
    );

    nowSpy.mockRestore();
    errSpy.mockRestore();
  });

  it('enforces local rate-limiter capacity ceiling and JSON complexity bounds cleanly', async () => {
    // JSON complexity edge branches
    const overArray = checkJsonComplexity({ arr: [1, 2, 3] }, { maxArrayLength: 2 });
    expect(overArray.ok).toBe(false);
    const overKeys = checkJsonComplexity({ a: 1, b: 2, c: 3 }, { maxObjectKeys: 2 });
    expect(overKeys.ok).toBe(false);
    const overDepth = checkJsonComplexity({ a: { b: { c: 1 } } }, { maxDepth: 1 });
    expect(overDepth.ok).toBe(false);
    const overNodes = checkJsonComplexity({ a: { b: [1, 2, 3] } }, { maxTotalNodes: 3 });
    expect(overNodes.ok).toBe(false);

    // Fill MAX_LOCAL_MEMORY_STORE_ENTRIES distinct IP buckets and verify 503 fail-closed behavior
    for (let i = 0; i < MAX_LOCAL_MEMORY_STORE_ENTRIES; i++) {
      const octet3 = Math.floor(i / 250);
      const octet4 = (i % 250) + 1;
      const req = new NextRequest('http://localhost:3000/api/air-quality', {
        headers: { 'x-real-ip': `10.10.${octet3}.${octet4}` },
      });
      const res = await checkRateLimit(req, 'air-quality');
      expect(res.success).toBe(true);
    }

    const overflowReq = new NextRequest('http://localhost:3000/api/air-quality', {
      headers: { 'x-real-ip': '10.20.1.1' },
    });
    const overflowRes = await checkRateLimit(overflowReq, 'air-quality');
    expect(overflowRes.success).toBe(false);
    expect(overflowRes.status).toBe(503);
    expect(overflowRes.reason).toBe('local_memory_capacity_exhausted');

    resetRateLimiter('air-quality');
    const recoveredRes = await checkRateLimit(overflowReq, 'air-quality');
    expect(recoveredRes.success).toBe(true);
  });
});
