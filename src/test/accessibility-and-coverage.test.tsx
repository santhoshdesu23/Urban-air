import React, { useRef, useState } from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { AppProvider, useApp } from '@/lib/context/app-context';
import { useAccessibleDialog } from '@/hooks/use-accessible-dialog';
import { usePrefersReducedMotion } from '@/hooks/use-prefers-reduced-motion';
import { AqiCard } from '@/components/features/air-quality/aqi-card';
import { HourlyChart } from '@/components/features/air-quality/hourly-chart';
import { DailyOutlook } from '@/components/features/air-quality/daily-outlook';
import { LocationComparison } from '@/components/features/air-quality/location-comparison';
import { ProfileModal } from '@/components/features/planner/profile-modal';
import { LocationModal } from '@/components/features/location/location-modal';
import { RoutineTimeline } from '@/components/features/planner/routine-timeline';
import { AssistantView } from '@/components/features/assistant/assistant-view';
import { IndoorView } from '@/components/features/indoor/indoor-view';
import { CommunityView } from '@/components/features/community/community-view';
import { SustainabilityView } from '@/components/features/sustainability/sustainability-view';
import { ImpactView } from '@/components/features/impact/impact-view';
import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';
import DashboardPage from '@/app/page';
import PlannerPage from '@/app/planner/page';
import AssistantPage, { metadata as assistantMeta } from '@/app/assistant/page';
import CommunityPage, { metadata as communityMeta } from '@/app/community/page';
import ImpactPage, { metadata as impactMeta } from '@/app/impact/page';
import IndoorAirPage, { metadata as indoorMeta } from '@/app/indoor-air/page';
import SustainableChoicesPage, { metadata as sustainMeta } from '@/app/sustainable-choices/page';
import RouteError from '@/app/error';
import NotFound from '@/app/not-found';
import { DEFAULT_PLANNER_PROFILE, generateDailyPlan } from '@/lib/planner/generator';
import { getLocalDateKey } from '@/lib/impact/calculator';
import { AirQualityData, DailyOutlookPoint } from '@/types/air-quality';
import { createMockAirQualityData } from '@/test/fixtures/air-quality';

let mockPathname = '/';

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
}));

const BASE_AQI_DATA: AirQualityData = createMockAirQualityData();

function createJsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function expectNoAxeViolations(container: HTMLElement): Promise<void> {
  const results = await axe.run(container);
  expect(results.violations).toEqual([]);
}

describe('Accessibility Fixes & Dialog Isolation (A-1 to A-8, T-7)', () => {
  beforeEach(() => {
    localStorage.clear();
    mockPathname = '/';
    vi.restoreAllMocks();
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    document.body.style.overflow = '';
  });

  it('A-1: portals ProfileModal to document.body, marks main inert, traps Tab, and restores focus on Escape', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(createJsonResponse(BASE_AQI_DATA));

    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <AppProvider>
          <main data-testid="main-shell">
            <button type="button" onClick={() => setOpen(true)}>
              Open Profile
            </button>
            {open ? <ProfileModal onClose={() => setOpen(false)} /> : null}
          </main>
        </AppProvider>
      );
    }

    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Open Profile' });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = await screen.findByRole('dialog');
    const mainEl = screen.getByTestId('main-shell');
    expect(mainEl.contains(dialog)).toBe(false);
    expect(document.body.contains(dialog)).toBe(true);
    expect(document.body.style.overflow).toBe('hidden');
    // AppProvider wrapper in body is marked inert
    expect(mainEl.parentElement?.hasAttribute('inert')).toBe(true);

    // A-6: Budget grid uses responsive grid-cols-1 sm:grid-cols-3
    const moderateTierBtn = screen.getByRole('button', { name: /Moderate/i });
    expect(moderateTierBtn.parentElement?.className).toContain('grid-cols-1');
    expect(moderateTierBtn.parentElement?.className).toContain('sm:grid-cols-3');

    // Tab wrap from Save button back to first focusable inside dialog
    const saveBtn = screen.getByRole('button', { name: /Save & Update Routine/i });
    saveBtn.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(dialog.contains(document.activeElement)).toBe(true);

    // Escape closes modal, removes inertness/scroll lock, and restores trigger focus
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(mainEl.parentElement?.hasAttribute('inert')).toBe(false);
    expect(document.body.style.overflow).toBe('');
    expect(document.activeElement).toBe(trigger);
  });

  it('A-1 & T-7: handles nested/stacked dialogs safely with reference-counted scroll lock and Escape order', () => {
    function StackedDialog({
      label,
      onClose,
      hasFocusables = true,
      children,
    }: Readonly<{
      label: string;
      onClose: () => void;
      hasFocusables?: boolean;
      children?: React.ReactNode;
    }>) {
      const ref = useRef<HTMLDivElement>(null);
      useAccessibleDialog({ dialogRef: ref, onClose });
      return (
        <div ref={ref} role="dialog" aria-label={label}>
          {hasFocusables ? <button type="button">{label} Action</button> : <span>No buttons</span>}
          {children}
        </div>
      );
    }

    function StackHarness() {
      const [firstOpen, setFirstOpen] = useState(true);
      const [secondOpen, setSecondOpen] = useState(true);
      return (
        <>
          <div data-testid="bg-content">Background</div>
          {firstOpen ? (
            <StackedDialog label="Outer Dialog" onClose={() => setFirstOpen(false)} />
          ) : null}
          {secondOpen ? (
            <StackedDialog label="Inner Dialog" onClose={() => setSecondOpen(false)} />
          ) : null}
        </>
      );
    }

    render(<StackHarness />);
    expect(document.body.style.overflow).toBe('hidden');
    expect(screen.getByRole('dialog', { name: 'Inner Dialog' })).toBeDefined();

    // First Escape closes only the topmost Inner Dialog; scroll lock remains active
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Inner Dialog' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Outer Dialog' })).toBeDefined();
    expect(document.body.style.overflow).toBe('hidden');

    // Second Escape closes Outer Dialog; scroll lock is released
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Outer Dialog' })).toBeNull();
    expect(document.body.style.overflow).toBe('');

    // Zero-focusable-elements dialog handles Tab without throwing
    const onCloseZero = vi.fn();
    render(<StackedDialog label="Empty Dialog" hasFocusables={false} onClose={onCloseZero} />);
    fireEvent.keyDown(document, { key: 'Tab' });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCloseZero).toHaveBeenCalledTimes(1);
  });

  it('A-1: portals ClearImpactHistoryDialog outside main and marks main inert', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(createJsonResponse(BASE_AQI_DATA));
    localStorage.setItem(
      'breathewise_impact_log',
      JSON.stringify([
        {
          id: '1',
          date: '2026-11-29',
          baselineMode: 'petrol_car',
          alternativeMode: 'metro',
          distanceKm: 10,
          tripsCount: 2,
          avoidedKgCO2e: 3.04,
          exposureHoursAvoided: 1.5,
          locationName: 'New Delhi',
        },
      ])
    );

    render(
      <AppProvider>
        <main data-testid="impact-main">
          <ImpactView />
        </main>
      </AppProvider>
    );

    const clearBtn = await screen.findByRole('button', { name: /Clear History/i });
    fireEvent.click(clearBtn);

    const dialog = await screen.findByRole('dialog');
    const mainEl = screen.getByTestId('impact-main');
    expect(mainEl.contains(dialog)).toBe(false);
    expect(mainEl.parentElement?.hasAttribute('inert')).toBe(true);

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(mainEl.parentElement?.hasAttribute('inert')).toBe(false);
  });

  it('A-2, A-7, A-8: verifies AssistantContextBanner wrapping, CommunityView focus ring, and Footer touch target classes', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(createJsonResponse(BASE_AQI_DATA));

    const { container: assistContainer } = render(
      <AppProvider>
        <AssistantView />
      </AppProvider>
    );
    const contextLabel = await screen.findByText(/Active Atmospheric Context:/i);
    expect(contextLabel.parentElement?.className).toContain('flex-wrap');
    expect(assistContainer.firstChild).toBeTruthy();

    render(<CommunityView />);
    const stepButton = screen.getByRole('button', { name: /Day 1:/i });
    expect(stepButton.className).toContain('focus-visible:ring-emerald-700');
    expect(stepButton.className).toContain('focus-visible:ring-offset-1');

    render(<Footer />);
    const dashboardLink = screen.getByRole('link', { name: 'Air Quality Dashboard' });
    expect(dashboardLink.className).toContain('inline-flex');
    expect(dashboardLink.className).toContain('min-h-[44px]');
    expect(dashboardLink.className).toContain('items-center');
  });

  it('A-3: announces LocationComparison loading and completion without duplicate error announcements', async () => {
    let resolveCompare!: (res: Response) => void;
    const comparePromise = new Promise<Response>((resolve) => {
      resolveCompare = resolve;
    });
    vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(comparePromise);

    const comparedCity: AirQualityData = {
      ...BASE_AQI_DATA,
      location: { ...BASE_AQI_DATA.location, name: 'Mumbai', latitude: 19.076, longitude: 72.8777 },
      current: {
        ...BASE_AQI_DATA.current,
        aqi: 82,
        category: 'Satisfactory',
        standardBreakdown: {
          ...BASE_AQI_DATA.current.standardBreakdown,
          cpcb: { aqi: 82, category: 'Satisfactory', isSufficientData: true },
        },
      },
    };

    render(<LocationComparison currentData={BASE_AQI_DATA} activeStandard="CPCB" />);
    const statusRegion = screen.getByRole('status');
    expect(statusRegion.getAttribute('aria-live')).toBe('polite');

    fireEvent.click(screen.getByRole('button', { name: /Compare Cities/i }));
    expect(statusRegion.textContent).toContain('Comparing New Delhi with');

    resolveCompare(createJsonResponse(comparedCity));
    await waitFor(() => {
      expect(statusRegion.textContent).toContain(
        'Comparison updated: New Delhi AQI 185 versus Mumbai AQI 82.'
      );
    });
    expect(screen.queryByRole('alert')).toBeNull();

    // Error state announces once via role="alert" and clears role="status"
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(createJsonResponse({ error: 'Down' }, 502));
    fireEvent.click(screen.getByRole('button', { name: /Compare Cities/i }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Down');
    expect(statusRegion.textContent).toBe('');
  });

  it('A-5: announces manual AQI refresh completion/failure in Header and routine re-sync in RoutineTimeline', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(createJsonResponse(BASE_AQI_DATA))
      .mockResolvedValueOnce(createJsonResponse(BASE_AQI_DATA))
      .mockResolvedValueOnce(createJsonResponse({ error: 'Upstream error' }, 502));

    render(
      <AppProvider>
        <Header />
      </AppProvider>
    );
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));

    const refreshBtn = screen.getByRole('button', { name: 'Refresh air quality data' });
    fireEvent.click(refreshBtn);
    await waitFor(() => {
      expect(screen.getByText(/Air quality data updated for New Delhi\./i)).toBeDefined();
    });

    fireEvent.click(refreshBtn);
    await waitFor(() => {
      expect(screen.getByText(/Unable to refresh air quality data for New Delhi\./i)).toBeDefined();
    });

    const plan = generateDailyPlan(DEFAULT_PLANNER_PROFILE, BASE_AQI_DATA);
    const onRegenerate = vi.fn();
    render(
      <RoutineTimeline
        plan={plan}
        onToggleComplete={vi.fn()}
        onToggleSkip={vi.fn()}
        onOpenProfile={vi.fn()}
        onRegenerate={onRegenerate}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Re-sync with AQI/i }));
    expect(onRegenerate).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Daily routine re-synced with AQI 185/i)).toBeDefined();
  });
});

describe('DailyOutlook & AppProvider Coverage (T-1, A-4, T-7)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('T-1 & A-4: renders 5-day DailyOutlook, handles empty/N/A/unavailable, and wraps long window text', () => {
    const { container: emptyContainer } = render(<DailyOutlook daily={[]} />);
    expect(emptyContainer.firstChild).toBeNull();

    const longBestWindow =
      '13:00 - 16:00 (AQI ~48, cleanest midday dispersion window across corridor)';
    const longPeakWindow = '07:00 - 10:00 (AQI ~310, severe inversion peak near arterial junction)';

    const days: DailyOutlookPoint[] = [
      {
        date: '2026-11-29',
        dayOfWeek: 'Sun',
        minAqi: 42,
        maxAqi: 120,
        avgAqi: 78,
        category: 'Satisfactory',
        dominantPollutant: 'PM2.5',
        highRiskPeriod: longPeakWindow,
        bestActivityWindow: longBestWindow,
        isAvailable: true,
        validHoursCount: 24,
        nativeModelSampleCount: 24,
      },
      {
        date: '2026-11-30',
        dayOfWeek: 'Mon',
        minAqi: null,
        maxAqi: null,
        avgAqi: null,
        category: 'Insufficient Data',
        dominantPollutant: null,
        highRiskPeriod: 'Forecast unavailable',
        bestActivityWindow: 'Forecast unavailable',
        isAvailable: false,
      },
      {
        date: '2026-12-01',
        dayOfWeek: 'Tue',
        minAqi: 60,
        maxAqi: 140,
        avgAqi: 95,
        category: 'Satisfactory',
        dominantPollutant: 'PM10',
        highRiskPeriod: '08:00 (AQI ~140)',
        bestActivityWindow: '14:00 (AQI ~60)',
        isAvailable: true,
        validHoursCount: 18,
      },
      {
        date: '2026-12-02',
        dayOfWeek: 'Wed',
        minAqi: 80,
        maxAqi: 170,
        avgAqi: 125,
        category: 'Moderate',
        dominantPollutant: 'PM2.5',
        highRiskPeriod: '09:00 (AQI ~170)',
        bestActivityWindow: '15:00 (AQI ~80)',
        isAvailable: true,
      },
      {
        date: '2026-12-03',
        dayOfWeek: 'Thu',
        minAqi: 90,
        maxAqi: 190,
        avgAqi: 140,
        category: 'Moderate',
        dominantPollutant: 'NO2',
        highRiskPeriod: '19:00 (AQI ~190)',
        bestActivityWindow: '13:00 (AQI ~90)',
        isAvailable: true,
      },
    ];

    render(<DailyOutlook daily={days} />);
    expect(screen.getByText(/5-Day Atmospheric Outlook/i)).toBeDefined();
    expect(screen.getByText('N/A')).toBeDefined();
    expect(screen.getByText('Data unavailable')).toBeDefined();
    expect(screen.getByText(/Based on 24 forecast hours/i)).toBeDefined();
    expect(screen.getByText(/24 native model steps/i)).toBeDefined();

    const bestEl = screen.getByText(longBestWindow);
    const peakEl = screen.getByText(longPeakWindow);
    expect(bestEl.className).not.toContain('truncate');
    expect(peakEl.className).not.toContain('truncate');
  });

  it('T-7: throws when useApp is called outside AppProvider and covers detectUserLocation permission flows', async () => {
    function BadConsumer() {
      useApp();
      return null;
    }
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<BadConsumer />)).toThrow('useApp must be used within an AppProvider');
    errSpy.mockRestore();

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(createJsonResponse(BASE_AQI_DATA));
    let ctxRef!: ReturnType<typeof useApp>;
    function Probe() {
      ctxRef = useApp();
      return <span>{ctxRef.currentLocation.name}</span>;
    }

    render(
      <AppProvider>
        <Probe />
      </AppProvider>
    );
    await waitFor(() => expect(ctxRef.airQuality).not.toBeNull());

    // Geolocation unavailable
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: undefined,
    });
    expect(await ctxRef.detectUserLocation()).toBe(false);

    // Geolocation permission denied
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (_ok: PositionCallback, err: PositionErrorCallback) =>
          err({
            code: 1,
            PERMISSION_DENIED: 1,
            POSITION_UNAVAILABLE: 2,
            TIMEOUT: 3,
            message: 'Denied',
          }),
      },
    });
    expect(await ctxRef.detectUserLocation()).toBe(false);

    // Geolocation success
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (ok: PositionCallback) =>
          ok({ coords: { latitude: 19.076, longitude: 72.8777 } } as GeolocationPosition),
      },
    });
    expect(await ctxRef.detectUserLocation()).toBe(true);
  });
});

function createUnmountAbortFetchMock() {
  let compareSignal: AbortSignal | undefined;
  let assistantSignal: AbortSignal | undefined;

  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.includes('/api/air-quality') && url.includes('lat=19.076')) {
      compareSignal = init?.signal ?? undefined;
      return new Promise<Response>(() => {});
    }
    if (url.includes('/api/assistant')) {
      assistantSignal = init?.signal ?? undefined;
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    }
    return Promise.resolve(createJsonResponse(BASE_AQI_DATA));
  });

  return {
    getCompareSignal: () => compareSignal,
    getAssistantSignal: () => assistantSignal,
  };
}

describe('Interactive Feature Views, Route Pages & Automated axe-core Audits (T-8, T-9, Phase 4)', () => {
  beforeEach(() => {
    localStorage.clear();
    mockPathname = '/';
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('T-8: covers AssistantView HTTP 429/500/503 alerts, empty-submit guard, starter prompt, and null AQI greeting', async () => {
    const nullAqiData: AirQualityData = {
      ...BASE_AQI_DATA,
      current: {
        ...BASE_AQI_DATA.current,
        aqi: null,
        category: 'Insufficient Data',
        dominantPollutant: null,
        standardBreakdown: {
          ...BASE_AQI_DATA.current.standardBreakdown,
          cpcb: { aqi: null, category: 'Insufficient Data', isSufficientData: false },
        },
      },
    };
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(createJsonResponse(nullAqiData))
      .mockResolvedValueOnce(createJsonResponse({ error: 'Rate limited' }, 429))
      .mockResolvedValueOnce(createJsonResponse({ error: 'Server error' }, 500));

    render(
      <AppProvider>
        <AssistantView />
      </AppProvider>
    );

    expect(await screen.findByText(/Current AQI: Data unavailable/i)).toBeDefined();

    const input = screen.getByRole('textbox');
    const sendBtn = screen.getByRole('button', { name: /Send question/i });

    // Empty/whitespace submit guard does not trigger POST
    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.submit(input.closest('form')!);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Starter prompt triggers POST and shows HTTP 429 alert
    const starterBtn = screen.getByRole('button', { name: /Is it safe to go running today\?/i });
    fireEvent.click(starterBtn);
    const alert429 = await screen.findByRole('alert');
    expect(alert429.textContent).toContain('Rate limited');

    // Second submit triggers HTTP 500 alert
    fireEvent.change(input, { target: { value: 'How should I ventilate tonight?' } });
    fireEvent.click(sendBtn);
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Server error');
    });
  });

  it('aborts in-flight requests on unmount for LocationComparison and AssistantView without error alerts', async () => {
    const { getCompareSignal, getAssistantSignal } = createUnmountAbortFetchMock();

    const { unmount: unmountCompare } = render(
      <LocationComparison currentData={BASE_AQI_DATA} activeStandard="CPCB" />
    );
    fireEvent.click(screen.getByRole('button', { name: /Compare Cities/i }));
    expect(getCompareSignal()?.aborted).toBe(false);
    unmountCompare();
    expect(getCompareSignal()?.aborted).toBe(true);

    const { unmount: unmountAssist } = render(
      <AppProvider>
        <AssistantView />
      </AppProvider>
    );
    const input = await screen.findByRole('textbox');
    fireEvent.change(input, { target: { value: 'Is outdoor exercise safe?' } });
    fireEvent.click(screen.getByRole('button', { name: /Send question/i }));
    expect(getAssistantSignal()?.aborted).toBe(false);
    unmountAssist();
    expect(getAssistantSignal()?.aborted).toBe(true);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('T-8: covers IndoorView, CommunityView, SustainabilityView, and RoutineTimeline interactions', () => {
    render(<IndoorView />);
    const progressBefore = screen.getByRole('progressbar', {
      name: /Indoor checklist completion/i,
    });
    expect(progressBefore.getAttribute('aria-valuenow')).toBe('0');
    const firstCheck = screen.getAllByRole('button', { pressed: false })[0];
    if (!firstCheck) throw new Error('Expected unchecked button');
    fireEvent.click(firstCheck);
    expect(
      Number(
        screen
          .getByRole('progressbar', { name: /Indoor checklist completion/i })
          .getAttribute('aria-valuenow')
      )
    ).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('tab', { name: /Ventilation/i }));
    expect(screen.getByRole('tabpanel')).toBeDefined();

    render(<CommunityView />);
    const day1 = screen.getByRole('button', { name: /Day 1:/i });
    expect(day1.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(day1);
    expect(day1.getAttribute('aria-pressed')).toBe('true');

    render(<SustainabilityView />);
    fireEvent.click(screen.getByRole('button', { name: /Clean Transportation/i }));
    expect(
      screen.getByText(/Switching Solo Car Commute to Urban Metro \/ Rapid Bus/i)
    ).toBeDefined();
  });

  it('T-9: renders all 5 secondary route pages and verifies exported metadata', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(createJsonResponse(BASE_AQI_DATA));

    expect(assistantMeta.title).toContain('Assistant');
    expect(communityMeta.title).toContain('Community');
    expect(impactMeta.title).toContain('Impact');
    expect(indoorMeta.title).toContain('Indoor');
    expect(sustainMeta.title).toContain('Sustainable');

    for (const Page of [
      AssistantPage,
      CommunityPage,
      ImpactPage,
      IndoorAirPage,
      SustainableChoicesPage,
    ]) {
      const { container, unmount } = render(
        <AppProvider>
          <Page />
        </AppProvider>
      );
      await waitFor(() => {
        expect(within(container).getByRole('heading', { level: 1 })).toBeDefined();
      });
      unmount();
    }
  });

  it('Phase 4: passes automated axe-core WCAG checks across all primary rendered views', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(createJsonResponse(BASE_AQI_DATA));
    const plan = generateDailyPlan(DEFAULT_PLANNER_PROFILE, BASE_AQI_DATA);

    const views = [
      <AppProvider key="header">
        <Header />
      </AppProvider>,
      <Footer key="footer" />,
      <LocationComparison key="compare" currentData={BASE_AQI_DATA} activeStandard="CPCB" />,
      <IndoorView key="indoor" />,
      <CommunityView key="community" />,
      <SustainabilityView key="sustain" />,
      <RoutineTimeline
        key="routine"
        plan={plan}
        onToggleComplete={vi.fn()}
        onToggleSkip={vi.fn()}
        onOpenProfile={vi.fn()}
        onRegenerate={vi.fn()}
      />,
      <AppProvider key="assistant">
        <AssistantView />
      </AppProvider>,
    ];

    for (const view of views) {
      const { container, unmount } = render(view);
      await expectNoAxeViolations(container);
      unmount();
    }
  });
});

describe('Phase A Regression Verification (A9-A10)', () => {
  beforeEach(() => {
    localStorage.clear();
    mockPathname = '/';
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    document.body.style.overflow = '';
  });

  it('A-9: synchronizes profile edits during an in-flight AQI fetch without render-time ref mutation or stale closures', async () => {
    let resolveFetch!: (res: Response) => void;
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        })
    );

    let ctxRef!: ReturnType<typeof useApp>;
    function Probe() {
      ctxRef = useApp();
      return (
        <div>
          <span data-testid="profile-transport">{ctxRef.profile.transport}</span>
          <span data-testid="plan-steps">{ctxRef.dailyPlan?.items.length ?? 0}</span>
          <span data-testid="plan-commute-desc">
            {ctxRef.dailyPlan?.items
              .map((item) => `${item.title}:${item.environmentalBenefit}`)
              .join('|') ?? ''}
          </span>
        </div>
      );
    }

    render(
      <AppProvider>
        <Probe />
      </AppProvider>
    );

    // Update profile while the initial AQI fetch is still pending
    act(() => {
      ctxRef.updateProfile({ transport: 'wfh', typicalCommuteMinutes: 45 });
    });

    await waitFor(() => expect(screen.getByTestId('profile-transport').textContent).toBe('wfh'));

    act(() => {
      resolveFetch(createJsonResponse(BASE_AQI_DATA));
    });

    await waitFor(() =>
      expect(Number(screen.getByTestId('plan-steps').textContent)).toBeGreaterThan(0)
    );
    expect(ctxRef.profile.transport).toBe('wfh');
    expect(screen.getByTestId('plan-commute-desc').textContent).toContain(
      'Zero Commute Shield & Carbon Savings'
    );
    expect(screen.getByTestId('plan-commute-desc').textContent).toContain('18.0 kg CO2e');
  });

  it('A-10: renders accessible RouteError and NotFound pages without exposing internal error details', async () => {
    const resetFn = vi.fn();
    const secretErr = Object.assign(new Error('SECRET_INTERNAL_STACK_TOKEN_123'), {
      digest: 'digest-xyz',
    });

    const errRender = render(<RouteError error={secretErr} reset={resetFn} />);
    const alertBox = screen.getByRole('alert');
    expect(alertBox).toBeDefined();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('Something went wrong');
    expect(document.body.textContent).not.toContain('SECRET_INTERNAL_STACK_TOKEN_123');
    const retryBtn = screen.getByRole('button', { name: /Try again/i });
    fireEvent.click(retryBtn);
    expect(resetFn).toHaveBeenCalledTimes(1);
    await expectNoAxeViolations(errRender.container);
    errRender.unmount();

    const notFoundRender = render(<NotFound />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('Page Not Found');
    expect(
      notFoundRender.getByRole('link', { name: /Return to Dashboard/i }).getAttribute('href')
    ).toBe('/');
    await expectNoAxeViolations(notFoundRender.container);
    notFoundRender.unmount();
  });
});

function installResponsiveChartRectSpy() {
  return vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement
  ) {
    if (this.classList.contains('recharts-responsive-container')) {
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        right: 640,
        bottom: 256,
        width: 640,
        height: 256,
        toJSON: () => ({}),
      };
    }
    return {
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      width: 0,
      height: 0,
      toJSON: () => ({}),
    };
  });
}

describe('Phase B Chart Accessibility Regression Verification (B1-B2)', () => {
  beforeEach(() => {
    localStorage.clear();
    mockPathname = '/';
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    document.body.style.overflow = '';
  });

  it('B-1 & B-2: respects prefers-reduced-motion in charts, hides decorative Recharts SVG, and uses h2 heading in AqiCard', async () => {
    let reducedMotion = true;
    const listeners = new Set<(ev: MediaQueryListEvent) => void>();
    const addListenerSpy = vi.fn((_ev: string, cb: (ev: MediaQueryListEvent) => void) => {
      listeners.add(cb);
    });
    const removeListenerSpy = vi.fn((_ev: string, cb: (ev: MediaQueryListEvent) => void) => {
      listeners.delete(cb);
    });

    Object.defineProperty(globalThis, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('prefers-reduced-motion') ? reducedMotion : false,
        media: query,
        onchange: null,
        addEventListener: addListenerSpy,
        removeEventListener: removeListenerSpy,
        dispatchEvent: vi.fn(),
      })),
    });

    const rectSpy = installResponsiveChartRectSpy();

    function MotionProbe() {
      const prefersReduced = usePrefersReducedMotion();
      return <span data-testid="motion-state">{prefersReduced ? 'reduced' : 'normal'}</span>;
    }

    try {
      // B-1 hook behavior: SSR/initial + live matchMedia change + cleanup
      const probeView = render(<MotionProbe />);
      expect(screen.getByTestId('motion-state').textContent).toBe('reduced');
      expect(addListenerSpy).toHaveBeenCalled();

      act(() => {
        reducedMotion = false;
        listeners.forEach((cb) => cb({ matches: false } as MediaQueryListEvent));
      });
      expect(screen.getByTestId('motion-state').textContent).toBe('normal');

      probeView.unmount();
      expect(removeListenerSpy).toHaveBeenCalled();

      // Switch back to reduced motion and verify HourlyChart + ImpactView SVG rendering & axe checks
      reducedMotion = true;
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(createJsonResponse(BASE_AQI_DATA));
      localStorage.setItem(
        'breathewise_impact_log',
        JSON.stringify([
          {
            id: 'log-1',
            date: new Date().toISOString().slice(0, 10),
            baselineMode: 'petrol_car',
            alternativeMode: 'metro',
            distanceKm: 10,
            tripsCount: 2,
            avoidedKgCO2e: 3.04,
            exposureHoursAvoided: 1.5,
            locationName: 'New Delhi',
          },
        ])
      );

      const baseNow = Date.now();
      const dynamicHourly = Array.from({ length: 4 }, (_, index) => {
        const epochMs = baseNow + (index + 1) * 3_600_000;
        const iso = new Date(epochMs).toISOString();
        return {
          time: iso,
          timeEpochMs: epochMs,
          hourFormatted: `${String((index + 10) % 24).padStart(2, '0')}:00`,
          cpcbAqi: 120 + index * 20,
          usAqi: 110 + index * 15,
          europeanAqi: 3,
          pm25: 65 + index * 10,
          pm10: 110 + index * 15,
          no2: 32,
          so2: 10,
          co: 1.1,
          o3: 44,
          dominantPollutant: 'PM2.5' as const,
          isFavorableForOutdoor: false,
          isSufficientData: true,
        };
      });

      const hourlyView = render(
        <HourlyChart
          hourly={dynamicHourly}
          bestWindow={BASE_AQI_DATA.forecast.bestOutdoorWindow}
          highestRisk={BASE_AQI_DATA.forecast.highestRiskPeriod}
        />
      );

      await waitFor(() => {
        expect(hourlyView.container.querySelector('.recharts-surface')).not.toBeNull();
      });

      const hourlyChartWrapper = hourlyView.getByRole('img', {
        name: /Showing .* forecast intervals/i,
      });
      const hourlySvg = hourlyChartWrapper.querySelector('svg.recharts-surface');
      expect(hourlySvg).not.toBeNull();
      expect(hourlySvg?.closest('[aria-hidden="true"]')).not.toBeNull();
      expect(hourlyChartWrapper.querySelector('[tabindex="0"]')).toBeNull();
      // With reduced-motion + isAnimationActive={false}, path curve renders immediately without JS clip animation
      expect(hourlyView.container.querySelector('.recharts-area-curve')).not.toBeNull();
      await expectNoAxeViolations(hourlyView.container);

      // Toggle dynamically to normal motion (no errors, retains aria semantics)
      act(() => {
        reducedMotion = false;
        listeners.forEach((cb) => cb({ matches: false } as MediaQueryListEvent));
      });
      expect(hourlyChartWrapper.getAttribute('aria-label')).toContain('CPCB NAQI scale');
      hourlyView.unmount();

      // Verify ImpactView BarChart under reduced motion
      reducedMotion = true;
      const impactView = render(
        <AppProvider>
          <ImpactView />
        </AppProvider>
      );
      await waitFor(() => {
        expect(impactView.container.querySelector('.recharts-surface')).not.toBeNull();
      });
      const impactChartWrapper = impactView.getByRole('img', {
        name: /Weekly bar chart comparing/i,
      });
      expect(impactChartWrapper.getAttribute('aria-describedby')).toBe(
        'weekly-impact-chart-summary'
      );
      const impactSvg = impactChartWrapper.querySelector('svg.recharts-surface');
      expect(impactSvg?.closest('[aria-hidden="true"]')).not.toBeNull();
      expect(impactChartWrapper.querySelector('[tabindex="0"]')).toBeNull();
      await expectNoAxeViolations(impactView.container);
      impactView.unmount();

      // B-2: AqiCard heading uses semantic <h2> referenced by article aria-labelledby
      const aqiView = render(
        <AqiCard data={BASE_AQI_DATA} activeStandard="CPCB" onStandardChange={vi.fn()} />
      );
      const article = aqiView.getByRole('article');
      expect(article.getAttribute('aria-labelledby')).toBe('aqi-heading');
      const aqiHeading = aqiView.getByRole('heading', { level: 2, name: /Air Quality Index:/i });
      expect(aqiHeading.id).toBe('aqi-heading');
      await expectNoAxeViolations(aqiView.container);
      aqiView.unmount();
    } finally {
      rectSpy.mockRestore();
      delete (globalThis as { matchMedia?: unknown }).matchMedia;
    }
  });
});

describe('Phase B Dialog Focus Visibility (B3)', () => {
  beforeEach(() => {
    localStorage.clear();
    mockPathname = '/';
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    document.body.style.overflow = '';
  });

  it('B-3: filters focusables using getClientRects, preserves fixed controls, and excludes hidden or disabled elements', async () => {
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (
      this: HTMLElement
    ) {
      if (this.hasAttribute('hidden') || this.style.display === 'none') {
        return [] as unknown as DOMRectList;
      }
      return [
        { x: 0, y: 0, width: 100, height: 32, top: 0, left: 0, right: 100, bottom: 32 },
      ] as unknown as DOMRectList;
    });

    function FixedAndHiddenDialog({ onClose }: Readonly<{ onClose: () => void }>) {
      const dialogRef = useRef<HTMLDivElement>(null);
      useAccessibleDialog({ dialogRef, onClose });
      return (
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label="Dialog Visibility Test"
          className="fixed inset-0"
        >
          <button type="button" style={{ display: 'none' }}>
            Hidden Display None
          </button>
          <button type="button" style={{ visibility: 'hidden' }}>
            Hidden Visibility
          </button>
          <button type="button" disabled>
            Disabled Control
          </button>
          <button type="button" style={{ position: 'fixed' }}>
            Fixed First Visible
          </button>
          <button type="button">Last Visible</button>
        </div>
      );
    }

    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Open Visibility Dialog
          </button>
          {open ? <FixedAndHiddenDialog onClose={() => setOpen(false)} /> : null}
        </div>
      );
    }

    try {
      render(<Harness />);
      const trigger = screen.getByRole('button', { name: 'Open Visibility Dialog' });
      trigger.focus();
      fireEvent.click(trigger);

      const firstVisible = screen.getByRole('button', { name: 'Fixed First Visible' });
      const lastVisible = screen.getByRole('button', { name: 'Last Visible' });

      // Simulate offsetParent === null for position:fixed in browsers
      Object.defineProperty(firstVisible, 'offsetParent', { configurable: true, value: null });
      Object.defineProperty(lastVisible, 'offsetParent', { configurable: true, value: null });

      // Initial focus skipped display:none / visibility:hidden / disabled buttons
      expect(document.activeElement).toBe(firstVisible);

      // Shift+Tab from first visible wraps directly to last visible
      fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(lastVisible);

      // Tab from last visible wraps back to fixed first visible (even with offsetParent === null)
      fireEvent.keyDown(document, { key: 'Tab' });
      expect(document.activeElement).toBe(firstVisible);

      fireEvent.keyDown(document, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(document.activeElement).toBe(trigger);
    } finally {
      rectSpy.mockRestore();
    }
  });
});

interface CityDeferredFetch {
  signal: AbortSignal | null | undefined;
  resolve: (res: Response) => void;
  reject: (err: unknown) => void;
}

function createCityDeferredFetchMock() {
  const pendingByCity = new Map<string, CityDeferredFetch[]>();
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const params = new URL(url, 'http://localhost:3000').searchParams;
    const name = params.get('name') ?? '';
    if (name === 'New Delhi') {
      return Promise.resolve(createJsonResponse(BASE_AQI_DATA));
    }
    return new Promise<Response>((resolve, reject) => {
      const list = pendingByCity.get(name) ?? [];
      list.push({ signal: init?.signal, resolve, reject });
      pendingByCity.set(name, list);
    });
  });
  return pendingByCity;
}

function installGeolocationErrorStub(errCode: 2 | 3) {
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition: (_ok: PositionCallback, err: PositionErrorCallback) =>
        err({
          code: errCode,
          PERMISSION_DENIED: 1,
          POSITION_UNAVAILABLE: 2,
          TIMEOUT: 3,
          message: errCode === 2 ? 'Position unavailable' : 'Timed out',
        }),
    },
  });
}

describe('Phase C1: AppProvider Rapid Location Switching', () => {
  beforeEach(() => {
    localStorage.clear();
    mockPathname = '/';
    vi.restoreAllMocks();
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    document.body.style.overflow = '';
  });

  it('C-1: handles rapid location switching with AbortController cancellation and ignores late stale responses', async () => {
    const pendingByCity = createCityDeferredFetchMock();

    let ctxRef!: ReturnType<typeof useApp>;
    function Probe() {
      ctxRef = useApp();
      return (
        <div>
          <span data-testid="loc-name">{ctxRef.airQuality?.location.name ?? 'none'}</span>
          <span data-testid="loc-aqi">{ctxRef.airQuality?.current.aqi ?? 'null'}</span>
          <span data-testid="loc-err">{ctxRef.aqiError ?? ''}</span>
          <span data-testid="loc-loading">{ctxRef.isLoadingAqi ? 'loading' : 'idle'}</span>
        </div>
      );
    }

    render(
      <AppProvider>
        <Probe />
      </AppProvider>
    );

    await waitFor(() => expect(screen.getByTestId('loc-name').textContent).toBe('New Delhi'));

    const locA = { name: 'Mumbai', latitude: 19.076, longitude: 72.8777, country: 'India' };
    const locB = { name: 'Bengaluru', latitude: 12.9716, longitude: 77.5946, country: 'India' };

    let promiseA!: Promise<void>;
    let promiseB!: Promise<void>;
    act(() => {
      promiseA = ctxRef.selectLocation(locA);
    });
    const reqA = pendingByCity.get('Mumbai')?.[0];
    expect(reqA).toBeDefined();
    expect(reqA?.signal?.aborted).toBe(false);

    act(() => {
      promiseB = ctxRef.selectLocation(locB);
    });
    expect(reqA?.signal?.aborted).toBe(true);

    const reqB = pendingByCity.get('Bengaluru')?.[0];
    expect(reqB).toBeDefined();
    expect(reqB?.signal?.aborted).toBe(false);

    const dataB = createMockAirQualityData({
      location: { name: 'Bengaluru', country: 'India', latitude: 12.9716, longitude: 77.5946 },
      current: { ...BASE_AQI_DATA.current, aqi: 62, category: 'Satisfactory' },
    });
    await act(async () => {
      reqB?.resolve(createJsonResponse(dataB));
      await promiseB;
    });

    expect(screen.getByTestId('loc-name').textContent).toBe('Bengaluru');
    expect(screen.getByTestId('loc-aqi').textContent).toBe('62');

    const staleDataA = createMockAirQualityData({
      location: { name: 'Mumbai', country: 'India', latitude: 19.076, longitude: 72.8777 },
      current: { ...BASE_AQI_DATA.current, aqi: 299, category: 'Poor' },
    });
    await act(async () => {
      reqA?.resolve(createJsonResponse(staleDataA));
      await promiseA;
    });

    expect(screen.getByTestId('loc-name').textContent).toBe('Bengaluru');
    expect(screen.getByTestId('loc-aqi').textContent).toBe('62');
    expect(screen.getByTestId('loc-err').textContent).toBe('');
    expect(screen.getByTestId('loc-loading').textContent).toBe('idle');

    const locC = { name: 'Chennai', latitude: 13.0827, longitude: 80.2707, country: 'India' };
    let promiseC!: Promise<void>;
    let promiseD!: Promise<void>;
    act(() => {
      promiseC = ctxRef.selectLocation(locC);
    });
    const reqC = pendingByCity.get('Chennai')?.[0];
    act(() => {
      promiseD = ctxRef.selectLocation(locB);
    });
    expect(reqC?.signal?.aborted).toBe(true);
    await act(async () => {
      reqC?.reject(new DOMException('The operation was aborted.', 'AbortError'));
      pendingByCity.get('Bengaluru')?.[1]?.resolve(createJsonResponse(dataB));
      await Promise.all([promiseC, promiseD]);
    });
    expect(screen.getByTestId('loc-err').textContent).toBe('');
  });
});

describe('Phase C2: AppProvider Persistence & Geolocation Error Handling', () => {
  beforeEach(() => {
    localStorage.clear();
    mockPathname = '/';
    vi.restoreAllMocks();
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    document.body.style.overflow = '';
  });

  it('C-2: verifies routine skip/complete mutual exclusion, localStorage persistence, stale-date reset, profile regeneration, and geolocation errors', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(createJsonResponse(BASE_AQI_DATA))
    );
    const todayKey = getLocalDateKey();

    // Seed yesterday's stale routine progress -> applyTodayProgress must reset flags to false
    localStorage.setItem(
      'breathewise_routine_progress',
      JSON.stringify({
        date: '1999-12-31',
        completedIds: ['routine-early-morning'],
        skippedIds: ['routine-afternoon'],
      })
    );

    let ctxRef!: ReturnType<typeof useApp>;
    function Probe() {
      ctxRef = useApp();
      return (
        <div>
          <span data-testid="early-completed">
            {String(ctxRef.dailyPlan?.items[0]?.completed ?? false)}
          </span>
          <span data-testid="early-skipped">
            {String(ctxRef.dailyPlan?.items[0]?.skipped ?? false)}
          </span>
          <span data-testid="afternoon-skipped">
            {String(
              ctxRef.dailyPlan?.items.find((i) => i.id === 'routine-afternoon')?.skipped ?? false
            )}
          </span>
          <span data-testid="plan-summary">{ctxRef.dailyPlan?.overallSummary ?? ''}</span>
          <span data-testid="perm-status">{ctxRef.locationPermissionStatus}</span>
          <span data-testid="perm-error">{ctxRef.aqiError ?? ''}</span>
        </div>
      );
    }

    const firstRender = render(
      <AppProvider>
        <Probe />
      </AppProvider>
    );

    await waitFor(() =>
      expect(screen.getByTestId('plan-summary').textContent).toContain('New Delhi')
    );
    expect(screen.getByTestId('early-completed').textContent).toBe('false');
    expect(screen.getByTestId('afternoon-skipped').textContent).toBe('false');

    // Toggle complete -> toggle skip -> verify mutual exclusion and persistence
    act(() => {
      ctxRef.toggleRoutineComplete('routine-early-morning');
    });
    expect(screen.getByTestId('early-completed').textContent).toBe('true');
    expect(screen.getByTestId('early-skipped').textContent).toBe('false');

    act(() => {
      ctxRef.toggleRoutineSkip('routine-early-morning');
    });
    expect(screen.getByTestId('early-completed').textContent).toBe('false');
    expect(screen.getByTestId('early-skipped').textContent).toBe('true');

    const persistedProgress = JSON.parse(
      localStorage.getItem('breathewise_routine_progress') ?? '{}'
    );
    expect(persistedProgress.date).toBe(todayKey);
    expect(persistedProgress.completedIds).toEqual([]);
    expect(persistedProgress.skippedIds).toEqual(['routine-early-morning']);

    // Switching back from skip -> complete restores completed:true, skipped:false
    act(() => {
      ctxRef.toggleRoutineComplete('routine-early-morning');
    });
    expect(screen.getByTestId('early-completed').textContent).toBe('true');
    expect(screen.getByTestId('early-skipped').textContent).toBe('false');

    // updateProfile regenerates dailyPlan, persists profile, and preserves today's progress
    act(() => {
      ctxRef.updateProfile({ lifestyle: 'senior', hasAirPurifier: false });
    });
    const persistedProfile = JSON.parse(localStorage.getItem('breathewise_user_profile') ?? '{}');
    expect(persistedProfile.lifestyle).toBe('senior');
    expect(persistedProfile.hasAirPurifier).toBe(false);
    expect(screen.getByTestId('plan-summary').textContent).toContain('senior');
    expect(screen.getByTestId('early-completed').textContent).toBe('true');

    // Geolocation POSITION_UNAVAILABLE (code 2) & TIMEOUT (code 3)
    for (const errCode of [2, 3] as const) {
      installGeolocationErrorStub(errCode);
      let ok = true;
      await act(async () => {
        ok = await ctxRef.detectUserLocation();
      });
      expect(ok).toBe(false);
      expect(screen.getByTestId('perm-status').textContent).toBe('unavailable');
      expect(screen.getByTestId('perm-error').textContent).toContain(
        'Location unavailable or timed out'
      );
    }

    firstRender.unmount();

    // Remounting on the same day restores persisted completion state
    render(
      <AppProvider>
        <Probe />
      </AppProvider>
    );
    await waitFor(() =>
      expect(screen.getByTestId('plan-summary').textContent).toContain('New Delhi')
    );
    expect(screen.getByTestId('early-completed').textContent).toBe('true');
  });
});

describe('Phase C3: Extended Automated axe-core Audit', () => {
  beforeEach(() => {
    localStorage.clear();
    mockPathname = '/';
    vi.restoreAllMocks();
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    document.body.style.overflow = '';
  });

  it('C-3: passes automated axe-core WCAG checks on DashboardPage, PlannerPage, ImpactView, and all 3 portaled dialogs', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(createJsonResponse(BASE_AQI_DATA))
    );
    localStorage.setItem(
      'breathewise_impact_log',
      JSON.stringify([
        {
          id: 'log-axe',
          date: getLocalDateKey(),
          baselineMode: 'petrol_car',
          alternativeMode: 'metro',
          distanceKm: 10,
          tripsCount: 2,
          avoidedKgCO2e: 3.04,
          exposureHoursAvoided: 1.5,
          locationName: 'New Delhi',
        },
      ])
    );

    // DashboardPage
    const dashboard = render(
      <AppProvider>
        <DashboardPage />
      </AppProvider>
    );
    await waitFor(() => {
      expect(dashboard.getByRole('article')).toBeDefined();
    });
    await expectNoAxeViolations(dashboard.container);
    dashboard.unmount();

    // PlannerPage
    const planner = render(
      <AppProvider>
        <PlannerPage />
      </AppProvider>
    );
    await waitFor(() => {
      expect(planner.getByRole('heading', { level: 1, name: /Routine Planner/i })).toBeDefined();
    });
    await expectNoAxeViolations(planner.container);
    planner.unmount();

    // ImpactView + ClearImpactHistoryDialog
    const impact = render(
      <AppProvider>
        <ImpactView />
      </AppProvider>
    );
    const clearBtn = await impact.findByRole('button', { name: /Clear History/i });
    await expectNoAxeViolations(impact.container);

    clearBtn.focus();
    fireEvent.click(clearBtn);
    const clearDialog = await screen.findByRole('dialog');
    expect(clearDialog.contains(document.activeElement)).toBe(true);
    await expectNoAxeViolations(clearDialog);
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(clearBtn);
    impact.unmount();

    // LocationModal
    function LocationModalHarness() {
      const [open, setOpen] = useState(false);
      return (
        <AppProvider>
          <button type="button" onClick={() => setOpen(true)}>
            Open Loc Modal Axe
          </button>
          {open ? <LocationModal onClose={() => setOpen(false)} /> : null}
        </AppProvider>
      );
    }
    const locHarness = render(<LocationModalHarness />);
    const openLocBtn = screen.getByRole('button', { name: 'Open Loc Modal Axe' });
    openLocBtn.focus();
    fireEvent.click(openLocBtn);
    const locDialog = await screen.findByRole('dialog', { name: /Select Your Location/i });
    expect(document.activeElement).toBe(screen.getByLabelText(/Search city or locality/i));
    await expectNoAxeViolations(locDialog);
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(openLocBtn);
    locHarness.unmount();

    // ProfileModal
    function ProfileModalHarness() {
      const [open, setOpen] = useState(false);
      return (
        <AppProvider>
          <button type="button" onClick={() => setOpen(true)}>
            Open Profile Modal Axe
          </button>
          {open ? <ProfileModal onClose={() => setOpen(false)} /> : null}
        </AppProvider>
      );
    }
    const profHarness = render(<ProfileModalHarness />);
    const openProfBtn = screen.getByRole('button', { name: 'Open Profile Modal Axe' });
    openProfBtn.focus();
    fireEvent.click(openProfBtn);
    const profDialog = await screen.findByRole('dialog', {
      name: /Personalize Your Routine Planner/i,
    });
    expect(profDialog.contains(document.activeElement)).toBe(true);
    await expectNoAxeViolations(profDialog);
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(openProfBtn);
    profHarness.unmount();
  });
});
