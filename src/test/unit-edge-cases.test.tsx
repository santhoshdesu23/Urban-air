import React, { useEffect } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { parseNumericDraft } from '@/lib/validation/numeric-draft';
import { ClientPortal } from '@/components/ui/client-portal';
import { DEFAULT_PLANNER_PROFILE } from '@/lib/planner/generator';
import { PRESET_LOCATIONS } from '@/lib/air-quality/service';
import { createMockAirQualityData } from '@/test/fixtures/air-quality';

describe('Unit & Edge-Case Coverage (Phase C4)', () => {
  afterEach(() => {
    vi.doUnmock('@/lib/context/app-context');
    vi.restoreAllMocks();
    vi.resetModules();
  });

  describe('parseNumericDraft edge cases', () => {
    it('rejects scientific notation, negative values, empty/whitespace drafts, and invalid symbols', () => {
      const intOpts = {
        min: 0,
        max: 180,
        integer: true,
        unitLabel: 'minutes',
        valueLabel: 'commute duration',
      };
      const decOpts = {
        min: 0.1,
        max: 250,
        integer: false,
        unitLabel: 'km',
      };

      expect(parseNumericDraft('', intOpts)).toEqual({
        valid: false,
        value: 0,
        error: 'Enter a commute duration between 0 and 180 minutes.',
      });
      expect(parseNumericDraft('   ', decOpts)).toEqual({
        valid: false,
        value: 0.1,
        error: 'Enter a value between 0.1 and 250 km.',
      });

      for (const bad of ['1e2', '1E3', '-5', '-0.1', '12..3', 'abc']) {
        expect(parseNumericDraft(bad, intOpts).valid).toBe(false);
        expect(parseNumericDraft(bad, decOpts).valid).toBe(false);
      }

      const decimalForInt = parseNumericDraft('12.5', intOpts);
      expect(decimalForInt.valid).toBe(false);
      expect(decimalForInt.error).toContain('whole numbers');
    });

    it('accepts decimals when integer is false and enforces exact inclusive min/max bounds', () => {
      const decOpts = { min: 0.1, max: 250, integer: false, unitLabel: 'km' };
      const intOpts = { min: 1, max: 30, integer: true, unitLabel: 'trips' };

      expect(parseNumericDraft(' 0.1 ', decOpts)).toEqual({ valid: true, value: 0.1, error: null });
      expect(parseNumericDraft('250', decOpts)).toEqual({ valid: true, value: 250, error: null });
      expect(parseNumericDraft('12.5', decOpts)).toEqual({ valid: true, value: 12.5, error: null });

      expect(parseNumericDraft('0.09', decOpts)).toEqual({
        valid: false,
        value: 0.1,
        error: 'Value must be between 0.1 and 250 km.',
      });
      expect(parseNumericDraft('250.1', decOpts)).toEqual({
        valid: false,
        value: 0.1,
        error: 'Value must be between 0.1 and 250 km.',
      });

      expect(parseNumericDraft('1', intOpts)).toEqual({ valid: true, value: 1, error: null });
      expect(parseNumericDraft('30', intOpts)).toEqual({ valid: true, value: 30, error: null });
      expect(parseNumericDraft('0', intOpts).error).toBe('Value must be between 1 and 30 trips.');
      expect(parseNumericDraft('31', intOpts).error).toBe('Value must be between 1 and 30 trips.');
    });
  });

  describe('ClientPortal client and SSR (!isClient) branches', () => {
    it('renders children directly into document.body on the client', () => {
      const { container } = render(
        <div data-testid="portal-parent">
          <ClientPortal>
            <div data-testid="portal-child">Mounted In Body</div>
          </ClientPortal>
        </div>
      );

      const parentEl = container.querySelector('[data-testid="portal-parent"]');
      const portalEl = screen.getByTestId('portal-child');
      expect(parentEl?.contains(portalEl)).toBe(false);
      expect(portalEl.parentElement).toBe(document.body);
    });

    it('returns null during SSR (!isClient) without touching document.body', () => {
      const html = renderToStaticMarkup(
        <ClientPortal>
          <span>Should Not Render On Server</span>
        </ClientPortal>
      );
      expect(html).toBe('');
    });
  });

  describe('DashboardPage missing air-quality fallback branch', () => {
    it('renders fallback heading cleanly when airQuality is null and neither loading nor error is active', async () => {
      const airQualityValue = {
        currentLocation: PRESET_LOCATIONS[0],
        airQuality: null,
        isLoadingAqi: false,
        aqiError: null,
        activeStandard: 'CPCB' as const,
        setActiveStandard: vi.fn(),
        selectLocation: vi.fn(),
        detectUserLocation: vi.fn(),
        locationPermissionStatus: 'prompt' as const,
        refreshAqi: vi.fn(),
      };
      const plannerValue = {
        profile: DEFAULT_PLANNER_PROFILE,
        updateProfile: vi.fn(),
        dailyPlan: null,
        toggleRoutineComplete: vi.fn(),
        toggleRoutineSkip: vi.fn(),
        regeneratePlan: vi.fn(),
      };
      vi.doMock('@/lib/context/app-context', () => ({
        useAirQuality: () => airQualityValue,
        usePlanner: () => plannerValue,
        useApp: () => ({
          ...airQualityValue,
          ...plannerValue,
        }),
      }));

      const { default: DashboardPage } = await import('@/app/page');
      render(<DashboardPage />);
      expect(
        screen.getByRole('heading', { level: 1, name: 'BreatheWise Air Quality Dashboard' })
      ).toBeDefined();
    });
  });
});

describe('CQ-05 Context Split & Render Isolation', () => {
  afterEach(() => {
    vi.doUnmock('@/lib/context/app-context');
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it('isolates useAirQuality and usePlanner subscribers across updates while throwing outside AppProvider', async () => {
    const { AppProvider, useAirQuality, usePlanner } = await import('@/lib/context/app-context');

    function MissingAqiConsumer() {
      useAirQuality();
      return null;
    }

    function MissingPlannerConsumer() {
      usePlanner();
      return null;
    }

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<MissingAqiConsumer />)).toThrow(
      'useAirQuality must be used within an AppProvider'
    );
    expect(() => render(<MissingPlannerConsumer />)).toThrow(
      'usePlanner must be used within an AppProvider'
    );
    errorSpy.mockRestore();

    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify(createMockAirQualityData()), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    );

    let aqiCommits = 0;
    let plannerCommits = 0;

    function AqiOnlyConsumer() {
      const { activeStandard, setActiveStandard, isLoadingAqi } = useAirQuality();
      useEffect(() => {
        aqiCommits += 1;
      });
      return (
        <button
          type="button"
          data-testid="switch-standard-btn"
          onClick={() => setActiveStandard(activeStandard === 'CPCB' ? 'US_EPA' : 'CPCB')}
        >
          {isLoadingAqi ? 'loading' : activeStandard}
        </button>
      );
    }

    function PlannerOnlyConsumer() {
      const { dailyPlan, toggleRoutineComplete } = usePlanner();
      useEffect(() => {
        plannerCommits += 1;
      });
      const firstItem = dailyPlan?.items[0];
      return (
        <button
          type="button"
          data-testid="toggle-first-routine"
          disabled={!firstItem}
          onClick={() => {
            if (firstItem) toggleRoutineComplete(firstItem.id);
          }}
        >
          {firstItem?.completed ? 'done' : 'pending'}
        </button>
      );
    }

    render(
      <AppProvider>
        <AqiOnlyConsumer />
        <PlannerOnlyConsumer />
      </AppProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('switch-standard-btn').textContent).toBe('CPCB');
      expect(screen.getByTestId('toggle-first-routine').hasAttribute('disabled')).toBe(false);
    });

    const aqiBeforeRoutineToggle = aqiCommits;
    const plannerBeforeRoutineToggle = plannerCommits;

    act(() => {
      fireEvent.click(screen.getByTestId('toggle-first-routine'));
    });

    expect(screen.getByTestId('toggle-first-routine').textContent).toBe('done');
    expect(plannerCommits).toBeGreaterThan(plannerBeforeRoutineToggle);
    expect(aqiCommits).toBe(aqiBeforeRoutineToggle);

    const aqiBeforeStandardSwitch = aqiCommits;
    const plannerBeforeStandardSwitch = plannerCommits;

    act(() => {
      fireEvent.click(screen.getByTestId('switch-standard-btn'));
    });

    expect(screen.getByTestId('switch-standard-btn').textContent).toBe('US_EPA');
    expect(aqiCommits).toBeGreaterThan(aqiBeforeStandardSwitch);
    expect(plannerCommits).toBe(plannerBeforeStandardSwitch);
  });
});
