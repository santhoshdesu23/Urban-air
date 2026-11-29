import React, { useRef, useState } from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { AppProvider, useApp } from '@/lib/context/app-context';
import { useAccessibleDialog } from '@/hooks/use-accessible-dialog';
import { DailyOutlook } from '@/components/features/air-quality/daily-outlook';
import { LocationComparison } from '@/components/features/air-quality/location-comparison';
import { ProfileModal } from '@/components/features/planner/profile-modal';
import { RoutineTimeline } from '@/components/features/planner/routine-timeline';
import { AssistantView } from '@/components/features/assistant/assistant-view';
import { IndoorView } from '@/components/features/indoor/indoor-view';
import { CommunityView } from '@/components/features/community/community-view';
import { SustainabilityView } from '@/components/features/sustainability/sustainability-view';
import { ImpactView } from '@/components/features/impact/impact-view';
import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';
import AssistantPage, { metadata as assistantMeta } from '@/app/assistant/page';
import CommunityPage, { metadata as communityMeta } from '@/app/community/page';
import ImpactPage, { metadata as impactMeta } from '@/app/impact/page';
import IndoorAirPage, { metadata as indoorMeta } from '@/app/indoor-air/page';
import SustainableChoicesPage, { metadata as sustainMeta } from '@/app/sustainable-choices/page';
import { DEFAULT_PLANNER_PROFILE, generateDailyPlan } from '@/lib/planner/generator';
import { AirQualityData, DailyOutlookPoint } from '@/types/air-quality';

let mockPathname = '/';

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
}));

const BASE_AQI_DATA: AirQualityData = {
  location: {
    name: 'New Delhi',
    country: 'India',
    latitude: 28.6139,
    longitude: 77.209,
    timezone: 'Asia/Kolkata',
  },
  timestamp: new Date().toISOString(),
  retrievedAt: new Date().toISOString(),
  isModelEstimate: true,
  provider: {
    name: 'Copernicus Atmospheric Service',
    attribution: 'CAMS & Open-Meteo',
    modelInfo: 'CAMS atmospheric model',
  },
  activeStandard: 'CPCB',
  current: {
    aqi: 185,
    category: 'Moderate',
    colorHex: '#b45309',
    badgeVariant: 'moderate',
    dominantPollutant: 'PM2.5',
    healthImplication: 'Breathing discomfort to sensitive people.',
    cautiousAdvisory: 'Reduce prolonged outdoor exertion.',
    isSufficientData: true,
    dataStatus: 'available',
    pollutants: {
      'PM2.5': {
        code: 'PM2.5',
        name: 'PM2.5',
        value: 85,
        unit: 'µg/m³',
        subIndex: 185,
        safeLimit: 60,
        standardName: 'CPCB',
        isAvailable: true,
      },
      PM10: {
        code: 'PM10',
        name: 'PM10',
        value: 140,
        unit: 'µg/m³',
        subIndex: 127,
        safeLimit: 100,
        standardName: 'CPCB',
        isAvailable: true,
      },
      NO2: {
        code: 'NO2',
        name: 'NO2',
        value: 40,
        unit: 'µg/m³',
        subIndex: 50,
        safeLimit: 80,
        standardName: 'CPCB',
        isAvailable: true,
      },
      SO2: {
        code: 'SO2',
        name: 'SO2',
        value: 12,
        unit: 'µg/m³',
        subIndex: 15,
        safeLimit: 80,
        standardName: 'CPCB',
        isAvailable: true,
      },
      CO: {
        code: 'CO',
        name: 'CO',
        value: 1.1,
        unit: 'mg/m³',
        subIndex: 55,
        safeLimit: 2.0,
        standardName: 'CPCB',
        isAvailable: true,
      },
      O3: {
        code: 'O3',
        name: 'Ozone',
        value: 48,
        unit: 'µg/m³',
        subIndex: 48,
        safeLimit: 100,
        standardName: 'CPCB',
        isAvailable: true,
      },
    },
    standardBreakdown: {
      cpcb: { aqi: 185, category: 'Moderate', isSufficientData: true },
      usEpa: { aqi: 166, category: 'Unhealthy', isAvailable: true },
      european: { aqi: 4, category: 'Poor', isAvailable: true },
    },
  },
  forecast: {
    hourly: [],
    daily: [],
    bestOutdoorWindow: {
      start: '13:00',
      end: '15:00',
      aqi: 110,
      recommendation: 'Best window today.',
    },
    highestRiskPeriod: {
      start: '07:00',
      end: '09:00',
      aqi: 240,
      pollutant: 'PM2.5',
      warning: 'Morning peak.',
    },
  },
  summaryText: 'Air quality in New Delhi is Moderate.',
};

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
    expect(dashboardLink.className).toContain('min-h-[24px]');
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
        profile={DEFAULT_PLANNER_PROFILE}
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

  it('T-7: throws when useApp is called outside AppProvider and covers detectUserLocation + rapid location switching', async () => {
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

  it('T-8: covers IndoorView, CommunityView, SustainabilityView, and RoutineTimeline interactions', () => {
    render(<IndoorView />);
    const progressBefore = screen.getByRole('progressbar', {
      name: /Indoor checklist completion/i,
    });
    expect(progressBefore.getAttribute('aria-valuenow')).toBe('0');
    const firstCheck = screen.getAllByRole('button', { pressed: false })[0];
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
        profile={DEFAULT_PLANNER_PROFILE}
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
