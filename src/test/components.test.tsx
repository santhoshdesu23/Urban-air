import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import RootLayout from '@/app/layout';
import DashboardPage from '@/app/page';
import PlannerPage from '@/app/planner/page';
import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';
import { AqiCard } from '@/components/features/air-quality/aqi-card';
import { PollutantGrid } from '@/components/features/air-quality/pollutant-grid';
import { HourlyChart } from '@/components/features/air-quality/hourly-chart';
import { LocationComparison } from '@/components/features/air-quality/location-comparison';
import { LocationModal } from '@/components/features/location/location-modal';
import { ImpactView } from '@/components/features/impact/impact-view';
import { RoutineTimeline } from '@/components/features/planner/routine-timeline';
import { IndoorView } from '@/components/features/indoor/indoor-view';
import { CommunityView } from '@/components/features/community/community-view';
import { SustainabilityView } from '@/components/features/sustainability/sustainability-view';
import { ProfileModal } from '@/components/features/planner/profile-modal';
import { AssistantView } from '@/components/features/assistant/assistant-view';
import { DEFAULT_PLANNER_PROFILE, generateDailyPlan } from '@/lib/planner/generator';
import { AppProvider, useApp } from '@/lib/context/app-context';
import { AirQualityData } from '@/types/air-quality';
import nextConfig from '../../next.config';

let mockPathname = '/';

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
}));

const mockData: AirQualityData = {
  location: {
    name: 'New Delhi',
    country: 'India',
    latitude: 28.61,
    longitude: 77.2,
  },
  timestamp: '2026-11-17T12:00:00Z',
  retrievedAt: '2026-11-17T12:05:00Z',
  isModelEstimate: true,
  provider: {
    name: 'Copernicus Atmospheric Service',
    attribution: 'CAMS & Open-Meteo',
    modelInfo: 'CAMS numerical dispersion model',
  },
  activeStandard: 'CPCB',
  current: {
    aqi: 285,
    category: 'Poor',
    colorHex: '#f97316',
    badgeVariant: 'poor',
    dominantPollutant: 'PM2.5',
    healthImplication: 'Breathing discomfort to most people on prolonged outdoor exposure.',
    cautiousAdvisory: 'High PM2.5 concentration. Consider moving intense workouts indoors.',
    isSufficientData: true,
    dataStatus: 'available',
    pollutants: {
      'PM2.5': {
        code: 'PM2.5',
        name: 'Fine Particulate Matter (PM2.5)',
        value: 115,
        unit: 'µg/m³',
        subIndex: 285,
        safeLimit: 60,
        standardName: 'CPCB',
        isAvailable: true,
      },
      PM10: {
        code: 'PM10',
        name: 'Coarse Particulate Matter (PM10)',
        value: 240,
        unit: 'µg/m³',
        subIndex: 193,
        safeLimit: 100,
        standardName: 'CPCB',
        isAvailable: true,
      },
      NO2: {
        code: 'NO2',
        name: 'Nitrogen Dioxide (NO2)',
        value: 45,
        unit: 'µg/m³',
        subIndex: 56,
        safeLimit: 80,
        standardName: 'CPCB',
        isAvailable: true,
      },
      SO2: {
        code: 'SO2',
        name: 'Sulphur Dioxide (SO2)',
        value: 12,
        unit: 'µg/m³',
        subIndex: 15,
        safeLimit: 80,
        standardName: 'CPCB',
        isAvailable: true,
      },
      CO: {
        code: 'CO',
        name: 'Carbon Monoxide (CO)',
        value: 1.4,
        unit: 'mg/m³',
        subIndex: 70,
        safeLimit: 2.0,
        standardName: 'CPCB',
        isAvailable: true,
      },
      O3: {
        code: 'O3',
        name: 'Ozone (O3)',
        value: 50,
        unit: 'µg/m³',
        subIndex: 50,
        safeLimit: 100,
        standardName: 'CPCB',
        isAvailable: true,
      },
    },
    standardBreakdown: {
      cpcb: { aqi: 285, category: 'Poor', isSufficientData: true },
      usEpa: { aqi: 220, category: 'Very Unhealthy', isAvailable: true },
      european: { aqi: 4, category: 'Poor', isAvailable: true },
    },
  },
  forecast: {
    hourly: [],
    daily: [],
    bestOutdoorWindow: null,
    highestRiskPeriod: null,
  },
  summaryText: 'Air quality in New Delhi is currently POOR.',
};

describe('Component Rendering & Accessibility', () => {
  it('renders AQI Card with index, category, dominant pollutant, and model estimate notice', () => {
    const handleStandardChange = vi.fn();
    render(
      <AqiCard data={mockData} activeStandard="CPCB" onStandardChange={handleStandardChange} />
    );

    expect(screen.getByText('285')).toBeDefined();
    expect(screen.getByText(/Category: Poor/i)).toBeDefined();
    expect(screen.getByText(/Dominant: PM2.5/i)).toBeDefined();
    expect(screen.getByText(/Model-Based Dispersion/i)).toBeDefined();
  });

  it('renders Pollutant Grid with all 6 core pollutants', () => {
    render(
      <PollutantGrid
        pollutants={mockData.current.pollutants}
        dominantPollutant={mockData.current.dominantPollutant}
      />
    );

    expect(screen.getByText('Modeled Pollutant Breakdown')).toBeDefined();
    expect(screen.getByText('PM2.5')).toBeDefined();
    expect(screen.getByText('PM10')).toBeDefined();
    expect(screen.getByText('NO2')).toBeDefined();
    expect(screen.getByText('SO2')).toBeDefined();
    expect(screen.getByText('CO')).toBeDefined();
    expect(screen.getByText('O3')).toBeDefined();
    expect(screen.getByText('Dominant')).toBeDefined();
  });

  it('renders "N/A" and "Insufficient pollutant data" in AQI card when data is insufficient', () => {
    const insufficientData: AirQualityData = {
      ...mockData,
      current: {
        ...mockData.current,
        aqi: null,
        category: 'Insufficient Data',
        isSufficientData: false,
        dataStatus: 'insufficient_data',
        dominantPollutant: null,
        standardBreakdown: {
          cpcb: { aqi: null, category: 'Insufficient Data', isSufficientData: false },
          usEpa: { aqi: null, category: 'Unavailable', isAvailable: false },
          european: { aqi: null, category: 'Unavailable', isAvailable: false },
        },
      },
    };

    render(<AqiCard data={insufficientData} activeStandard="CPCB" onStandardChange={vi.fn()} />);

    expect(screen.getByText('N/A')).toBeDefined();
    expect(screen.getByText(/Insufficient pollutant data to calculate CPCB AQI/i)).toBeDefined();
    expect(screen.getByText(/Dominant: Data unavailable/i)).toBeDefined();
  });

  it('renders "Data unavailable" in PollutantGrid when pollutant values are null', () => {
    const nullPollutants = {
      ...mockData.current.pollutants,
      'PM2.5': {
        ...mockData.current.pollutants['PM2.5'],
        value: null,
        subIndex: null,
        isAvailable: false,
      },
    };

    render(<PollutantGrid pollutants={nullPollutants} dominantPollutant={null} />);

    expect(screen.getByText('Data unavailable')).toBeDefined();
  });

  it('switches advisory and health implication text cleanly when US_EPA standard is active', () => {
    render(<AqiCard data={mockData} activeStandard="US_EPA" onStandardChange={vi.fn()} />);

    expect(screen.getByText('220')).toBeDefined();
    expect(screen.getByText(/Category: Very Unhealthy/i)).toBeDefined();
    expect(screen.getByText(/Immediate Action Advisory \(US EPA\)/i)).toBeDefined();
  });

  it('toggles accessible hourly forecast data table for screen readers', () => {
    const hourlySample: AirQualityData['forecast']['hourly'] = [
      {
        time: '2026-11-17T13:00:00Z',
        timeEpochMs: 1794920400000,
        hourFormatted: '13:00',
        cpcbAqi: 185,
        usAqi: 165,
        europeanAqi: 4,
        pm25: 85,
        pm10: 140,
        no2: 32,
        so2: 10,
        co: 1.1,
        o3: 45,
        dominantPollutant: 'PM2.5',
        isFavorableForOutdoor: false,
        isSufficientData: true,
        isNativeModelStep: false,
      },
    ];

    render(<HourlyChart hourly={hourlySample} bestWindow={null} highestRisk={null} />);

    expect(screen.queryByRole('table')).toBeNull();
    const toggleBtn = screen.getByRole('button', { name: /View Data Table/i });
    fireEvent.click(toggleBtn);

    expect(screen.getByRole('table')).toBeDefined();
    expect(screen.getByText('13:00')).toBeDefined();
    expect(screen.getByText('185')).toBeDefined();
  });

  it('renders LocationComparison and identifies pollution hotspot on user compare', async () => {
    const mumbaiComparison: AirQualityData = {
      ...mockData,
      location: { name: 'Mumbai', country: 'India', latitude: 19.076, longitude: 72.8777 },
      current: {
        ...mockData.current,
        aqi: 110,
        category: 'Moderate',
        dominantPollutant: 'PM10',
        standardBreakdown: {
          cpcb: { aqi: 110, category: 'Moderate', isSufficientData: true },
          usEpa: { aqi: 105, category: 'Unhealthy for Sensitive Groups', isAvailable: true },
          european: { aqi: 3, category: 'Moderate', isAvailable: true },
        },
      },
    };

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(mumbaiComparison), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    render(<LocationComparison currentData={mockData} activeStandard="CPCB" />);

    fireEvent.click(screen.getByRole('button', { name: /Compare Cities/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/Hotspot Alert: New Delhi is 175 index points higher than Mumbai/i)
      ).toBeDefined();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    fetchSpy.mockRestore();
  });

  it('renders ImpactView with empty weekly log, keeps uncompleted exposure at 0, and counts estimated hours only after routine completion', async () => {
    globalThis.localStorage.clear();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(mockData), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    function RoutineCompletionHarness() {
      const { dailyPlan, toggleRoutineComplete } = useApp();
      return (
        <>
          {dailyPlan && dailyPlan.items.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                const firstItem = dailyPlan.items[0];
                if (firstItem) toggleRoutineComplete(firstItem.id);
              }}
            >
              Complete First Step
            </button>
          ) : null}
          <ImpactView />
        </>
      );
    }

    render(
      <AppProvider>
        <RoutineCompletionHarness />
      </AppProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/No commute estimates logged yet this week/i)).toBeDefined();
      expect(screen.getByText(/Planned only/i)).toBeDefined();
    });

    fireEvent.click(screen.getByRole('button', { name: /Log Today's Commute Savings/i }));

    await waitFor(() => {
      expect(
        screen.getByText(
          /Recorded across 1 logged commute estimate entries \(~0\.0 est\. routine hrs/i
        )
      ).toBeDefined();
    });

    fireEvent.click(screen.getByRole('button', { name: /Complete First Step/i }));

    await waitFor(() => {
      expect(screen.getByText('est. hrs today')).toBeDefined();
    });

    fireEvent.click(screen.getByRole('button', { name: /Log Today's Commute Savings/i }));

    await waitFor(() => {
      expect(
        screen.getByText(
          /Recorded across 2 logged commute estimate entries \(~2\.5 est\. routine hrs/i
        )
      ).toBeDefined();
    });

    fetchSpy.mockRestore();
  });

  it('displays consistent unavailable exposure states in RoutineTimeline and ImpactView when AQI is null', async () => {
    globalThis.localStorage.clear();
    const unavailableAqiData: AirQualityData = {
      ...mockData,
      current: {
        ...mockData.current,
        aqi: null,
        category: 'Insufficient Data',
        isSufficientData: false,
        dataStatus: 'insufficient_data',
        dominantPollutant: null,
      },
    };
    const unavailablePlan = generateDailyPlan(DEFAULT_PLANNER_PROFILE, unavailableAqiData);

    expect(unavailablePlan.exposureHoursAvoided).toBeNull();

    render(
      <RoutineTimeline
        plan={unavailablePlan}
        onToggleComplete={vi.fn()}
        onToggleSkip={vi.fn()}
        onOpenProfile={vi.fn()}
        onRegenerate={vi.fn()}
      />
    );

    expect(screen.getByText(/Unavailable — valid ambient AQI data is required/i)).toBeDefined();
    expect(screen.queryByText(/hours shielded/i)).toBeNull();

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(unavailableAqiData), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    render(
      <AppProvider>
        <ImpactView />
      </AppProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('Data unavailable')).toBeDefined();
    });
    expect(screen.queryByText(/hours shielded/i)).toBeNull();

    fetchSpy.mockRestore();
  });

  it('supports arrow-key tab navigation in IndoorView and aria-pressed on CommunityView challenges', () => {
    render(<IndoorView />);

    const firstTab = screen.getByRole('tab', { name: /1\. Air Filtration/i });
    const secondTab = screen.getByRole('tab', { name: /2\. Smart Ventilation/i });

    expect(firstTab.getAttribute('aria-selected')).toBe('true');
    firstTab.focus();
    fireEvent.keyDown(firstTab, { key: 'ArrowRight' });

    expect(secondTab.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(secondTab);

    fireEvent.keyDown(secondTab, { key: 'ArrowLeft' });
    expect(firstTab.getAttribute('aria-selected')).toBe('true');

    render(<CommunityView />);
    const cards = screen
      .getAllByRole('button')
      .filter((btn) => btn.hasAttribute('aria-pressed') && btn.textContent?.includes('Steps'));
    expect(cards.length).toBeGreaterThanOrEqual(2);
    const [firstCard, secondCard] = cards;
    if (!firstCard || !secondCard) throw new Error('Expected two challenge cards');
    expect(firstCard.getAttribute('aria-pressed')).toBe('true');
    expect(secondCard.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(secondCard);
    expect(firstCard.getAttribute('aria-pressed')).toBe('false');
    expect(secondCard.getAttribute('aria-pressed')).toBe('true');
  });

  it('renders semantic fieldset/legend groups in ProfileModal and modeled provenance in AssistantView', async () => {
    globalThis.localStorage.clear();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(mockData), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const onClose = vi.fn();
    render(
      <AppProvider>
        <ProfileModal onClose={onClose} />
        <AssistantView />
      </AppProvider>
    );

    const groups = screen.getAllByRole('group');
    expect(groups.some((g) => g.tagName.toLowerCase() === 'fieldset')).toBe(true);
    expect(screen.getByText(/Copernicus CAMS modeled air-quality estimates/i)).toBeDefined();

    // Verify checkbox toggle, commute minutes update, and Save behavior
    const childrenCheckbox = screen.getByLabelText<HTMLInputElement>(/Children at Home/i);
    const initialChecked = childrenCheckbox.checked;
    fireEvent.click(childrenCheckbox);
    expect(childrenCheckbox.checked).toBe(!initialChecked);

    const commuteInput = screen.getByLabelText<HTMLInputElement>(/Commute \(mins\)/i);
    fireEvent.change(commuteInput, { target: { value: '45' } });
    fireEvent.click(screen.getByRole('button', { name: /Save & Update Routine/i }));
    expect(onClose).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalled();
    });
    fetchSpy.mockRestore();
  });
});

function createJsonFetchResponse(payload: unknown, status: number = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function getRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

function createAssistantSuccessPayload(summary: string) {
  return {
    structuredResponse: {
      summary,
      aqiContext: '285 AQI (CPCB)',
      recommendedActions: ['Wear an N95 mask outdoors.'],
      reasons: ['PM2.5 exceeds safe 24-hour guideline.'],
      personalImpact: 'Lowers fine particulate inhalation.',
      environmentalImpact: 'Minimal energy use.',
      confidence: 'High',
      sources: ['CPCB NAQI Guidelines'],
      safetyCaveats: ['Not a substitute for medical care.'],
    },
    isDeterministicFallback: true,
    providerNotice: 'Grounded via BreatheWise Deterministic Engine',
  };
}

function LocationModalHarness() {
  const [open, setOpen] = React.useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Change City Trigger
      </button>
      {open ? <LocationModal onClose={() => setOpen(false)} /> : null}
    </div>
  );
}

describe('WCAG 2.2 AA Contrast, Borders & Focus Visibility (Prompt 8.22)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    globalThis.localStorage.clear();
  });

  it('renders skipped routine cards with opaque high-contrast surface and explicit Skipped badge without opacity-60', () => {
    const plan = generateDailyPlan(DEFAULT_PLANNER_PROFILE, mockData);
    const firstPlanItem = plan.items[0];
    if (!firstPlanItem) throw new Error('Expected at least one plan item');
    firstPlanItem.skipped = true;

    const { container } = render(
      <RoutineTimeline
        plan={plan}
        onToggleComplete={vi.fn()}
        onToggleSkip={vi.fn()}
        onOpenProfile={vi.fn()}
        onRegenerate={vi.fn()}
      />
    );

    expect(container.querySelector('.opacity-60')).toBeNull();
    const skippedBadge = screen.getByText('Skipped');
    expect(skippedBadge).toBeDefined();
    const skippedCard = skippedBadge.closest('.border-dashed');
    expect(skippedCard).not.toBeNull();
    expect(skippedCard?.className).toContain('bg-slate-100');
    expect(skippedCard?.className).toContain('border-slate-500');
    expect(screen.getByRole('button', { name: 'Unskip' })).toBeDefined();
  });

  it('uses >=4.5:1 bg-emerald-700 primary CTA styling on PlannerPage', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(createJsonFetchResponse(mockData));

    render(
      <AppProvider>
        <PlannerPage />
      </AppProvider>
    );

    const editBtn = screen.getByRole('button', { name: /Edit Profile & Schedule/i });
    expect(editBtn.className).toContain('bg-emerald-700');
    expect(editBtn.className).toContain('text-white');
    expect(editBtn.className).not.toContain('bg-emerald-600');
    expect(editBtn.className).toContain('focus-visible:ring-emerald-700');

    await waitFor(() => {
      expect(screen.getByRole('progressbar', { name: /Daily routine completion/i })).toBeDefined();
    });
  });

  it('applies high-contrast borders, strong focus rings, and progressbar contrast across forms and trackers', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(createJsonFetchResponse(mockData));

    const { container } = render(
      <AppProvider>
        <ImpactView />
        <IndoorView />
        <LocationComparison currentData={mockData} activeStandard="CPCB" />
        <ProfileModal onClose={vi.fn()} />
        <LocationModal onClose={vi.fn()} />
      </AppProvider>
    );

    const controls = [
      screen.getByLabelText(/Baseline Commute Mode/i),
      screen.getByLabelText(/Trip Distance/i),
      screen.getByLabelText(/Choose city to compare/i),
      screen.getByLabelText(/^Lifestyle$/i),
      screen.getByLabelText(/Search city or locality/i),
    ];

    for (const control of controls) {
      expect(control.className).toContain('border-slate-500');
      expect(control.className).toContain('ring-emerald-700');
      expect(control.className).not.toContain('ring-emerald-600/20');
    }

    const indoorProgress = screen.getByRole('progressbar', {
      name: /Indoor checklist completion/i,
    });
    expect(indoorProgress.firstElementChild?.className).toContain('bg-emerald-700');
    expect(container.querySelector('.bg-emerald-500')).toBeNull();

    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalled();
    });
  });
});

describe('Heading Hierarchy & Community Semantics (Prompt 8.22)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    globalThis.localStorage.clear();
  });

  it('renders a single primary h1 on DashboardPage across loading, error, and loaded states', async () => {
    let resolveFetch!: (res: Response) => void;
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        })
    );

    render(
      <AppProvider>
        <DashboardPage />
      </AppProvider>
    );

    // Loading state
    expect(screen.getByRole('status')).toBeDefined();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(
      screen.getByRole('heading', { level: 1, name: /Retrieving Copernicus Atmospheric Data/i })
    ).toBeDefined();

    // Loaded state
    resolveFetch(createJsonFetchResponse(mockData));
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: /Air Quality Overview/i })
      ).toBeDefined();
    });
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('renders a single h1 with role="alert" on DashboardPage fetch failure and uses h2 columns in Footer', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      createJsonFetchResponse({ error: 'Upstream unavailable' }, 502)
    );

    render(
      <AppProvider>
        <DashboardPage />
        <Footer />
      </AppProvider>
    );

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeDefined();
    });
    expect(
      screen.getByRole('heading', { level: 1, name: /Unable to Retrieve Live Air Quality Data/i })
    ).toBeDefined();

    const footerHeadings = screen
      .getAllByRole('heading', { level: 2 })
      .map((h) => h.textContent?.trim());
    expect(footerHeadings).toEqual(
      expect.arrayContaining(['Platform Modules', 'Data & Standards', 'Health Disclaimer'])
    );
  });

  it('does not embed heading elements inside interactive challenge buttons in CommunityView', () => {
    render(<CommunityView />);

    const buttons = screen.getAllByRole('button');
    for (const btn of buttons) {
      expect(btn.querySelector('h1, h2, h3, h4, h5, h6')).toBeNull();
    }
    expect(
      screen.getByRole('heading', { level: 2, name: /Clean Air Community Challenges/i })
    ).toBeDefined();
  });
});

describe('AI Assistant Accessibility & Async Greeting Sync (Prompt 8.22)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    globalThis.localStorage.clear();
  });

  it('updates welcome greeting asynchronously without duplicating messages, uses concise live status, and labels speakers', async () => {
    let resolveAqi!: (res: Response) => void;
    let resolveAssistant!: (res: Response) => void;

    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = getRequestUrl(input);
      if (url.includes('/api/air-quality')) {
        return new Promise<Response>((resolve) => {
          resolveAqi = resolve;
        });
      }
      return new Promise<Response>((resolve) => {
        resolveAssistant = resolve;
      });
    });

    render(
      <AppProvider>
        <AssistantView />
      </AppProvider>
    );

    // 1. Initial synchronizing greeting while AQI request is pending
    expect(screen.getByText(/Synchronizing with the latest Copernicus CAMS/i)).toBeDefined();
    expect(screen.getAllByText(/Environmental Intelligence Advisor/i)).toHaveLength(1);

    // 2. Async AQI arrives -> updates welcome greeting cleanly without adding a duplicate card
    resolveAqi(createJsonFetchResponse(mockData));
    await waitFor(() => {
      expect(screen.getByText(/Current AQI: 285, Poor, CPCB standard/i)).toBeDefined();
    });
    expect(screen.getAllByText(/Environmental Intelligence Advisor/i)).toHaveLength(1);

    // 3. Conversation history wrapper does not wrap the full thread in aria-live
    const historySection = screen.getByRole('region', { name: /Conversation history/i });
    expect(historySection.getAttribute('aria-live')).toBeNull();

    // 4. Submit from focused Send button -> keeps focus (aria-disabled), guards duplicate requests
    const input = screen.getByLabelText(/Ask a question about today's air quality/i);
    fireEvent.change(input, { target: { value: 'Should I run outside?' } });
    const sendBtn = screen.getByRole('button', { name: /Send question/i });
    sendBtn.focus();
    fireEvent.click(sendBtn);

    const sendingBtn = screen.getByRole<HTMLButtonElement>('button', {
      name: /Sending question/i,
    });
    expect(document.activeElement).toBe(sendingBtn);
    expect(sendingBtn.getAttribute('aria-disabled')).toBe('true');
    expect(sendingBtn.getAttribute('aria-busy')).toBe('true');
    expect(sendingBtn.disabled).toBe(false);

    // Attempt duplicate click on Send and starter prompt while request is in flight
    fireEvent.click(sendingBtn);
    fireEvent.click(screen.getByRole('button', { name: /What does PM2\.5 mean\?/i }));
    const assistantCalls = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls.filter(
      (call) => getRequestUrl(call[0]).includes('/api/assistant')
    );
    expect(assistantCalls).toHaveLength(1);

    // 5. Response arrives -> speaker headings and concise status announcement appear
    resolveAssistant(
      createJsonFetchResponse(createAssistantSuccessPayload('Avoid outdoor running today.'))
    );

    await waitFor(() => {
      expect(screen.getByText('Avoid outdoor running today.')).toBeDefined();
    });
    expect(screen.getByRole('heading', { level: 2, name: 'Your question' })).toBeDefined();
    expect(
      screen.getAllByRole('heading', { level: 2, name: 'BreatheWise Advisor response' }).length
    ).toBeGreaterThanOrEqual(2);

    const liveStatus = screen.getAllByRole('status').find((el) => el.classList.contains('sr-only'));
    expect(liveStatus?.textContent).toBe(
      'BreatheWise Advisor response: Avoid outdoor running today.'
    );
  });
});

describe('LocationModal Mobile Scroll & Accessible Dialog Behavior (Prompt 8.22)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    globalThis.localStorage.clear();
  });

  it('constrains LocationModal height with single-container scroll, supports search dropdown, and restores focus on Escape', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = getRequestUrl(input);
      if (url.includes('/api/location/search')) {
        return Promise.resolve(
          createJsonFetchResponse({
            results: [
              {
                id: 1,
                name: 'Mumbai',
                admin1: 'Maharashtra',
                country: 'India',
                latitude: 19.07,
                longitude: 72.87,
              },
              {
                id: 2,
                name: 'Mumbra',
                admin1: 'Maharashtra',
                country: 'India',
                latitude: 19.17,
                longitude: 73.02,
              },
            ],
          })
        );
      }
      return Promise.resolve(createJsonFetchResponse(mockData));
    });

    const clientRectsSpy = spyVisibleClientRects();

    try {
      render(
        <AppProvider>
          <LocationModalHarness />
        </AppProvider>
      );

      const trigger = screen.getByRole('button', { name: 'Change City Trigger' });
      trigger.focus();
      fireEvent.click(trigger);

      const dialog = screen.getByRole('dialog');
      const scrollPanel = dialog.firstElementChild as HTMLElement;
      expect(scrollPanel.className).toContain('max-h-[90vh]');
      expect(scrollPanel.className).toContain('overflow-y-auto');

      const searchInput = screen.getByLabelText(/Search city or locality/i);
      expect(document.activeElement).toBe(searchInput);

      fireEvent.change(searchInput, { target: { value: 'Mum' } });
      await waitFor(() => {
        expect(screen.getByText('Mumbra')).toBeDefined();
      });

      const dropdown = screen.getByText('Mumbra').closest('div.mt-2');
      expect(dropdown?.className).not.toContain('overflow-y-auto');

      // Shift+Tab from first focusable element inside dialog wraps cleanly within modal
      const closeBtn = screen.getByRole('button', { name: /Close location selector/i });
      closeBtn.focus();
      fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
      expect(dialog.contains(document.activeElement)).toBe(true);

      // Escape closes modal and restores focus back to trigger button
      fireEvent.keyDown(document, { key: 'Escape' });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).toBeNull();
      });
      expect(document.activeElement).toBe(trigger);
    } finally {
      clientRectsSpy.mockRestore();
    }
  });
});

describe('Navigation, Target Size & Layout Obscuration (Prompt 8.23)', () => {
  afterEach(() => {
    mockPathname = '/';
    vi.restoreAllMocks();
    globalThis.localStorage.clear();
  });

  it('sets aria-current="page" on active desktop/mobile nav links and closes mobile drawer on Escape or route change', async () => {
    mockPathname = '/planner';
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(createJsonFetchResponse(mockData));

    const { rerender } = render(
      <AppProvider>
        <Header />
      </AppProvider>
    );

    const desktopPlannerLink = screen.getByRole('link', { name: 'Daily Planner' });
    expect(desktopPlannerLink.getAttribute('aria-current')).toBe('page');
    const desktopOverviewLink = screen.getByRole('link', { name: 'Overview' });
    expect(desktopOverviewLink.getAttribute('aria-current')).toBeNull();

    const toggleBtn = screen.getByRole('button', { name: 'Open Navigation Menu' });
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
    expect(toggleBtn.getAttribute('aria-controls')).toBe('mobile-navigation-drawer');
    expect(toggleBtn.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');

    fireEvent.click(toggleBtn);
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
    const drawer = document.getElementById('mobile-navigation-drawer');
    expect(drawer).not.toBeNull();

    const mobilePlannerLinks = screen.getAllByRole('link', { name: 'Daily Planner' });
    expect(mobilePlannerLinks.every((link) => link.getAttribute('aria-current') === 'page')).toBe(
      true
    );

    // Escape closes mobile drawer and returns focus to toggle button
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.getElementById('mobile-navigation-drawer')).toBeNull();
    expect(document.activeElement).toBe(toggleBtn);

    // Route change closes an open drawer automatically
    fireEvent.click(toggleBtn);
    expect(document.getElementById('mobile-navigation-drawer')).not.toBeNull();
    mockPathname = '/impact';
    rerender(
      <AppProvider>
        <Header />
      </AppProvider>
    );
    expect(document.getElementById('mobile-navigation-drawer')).toBeNull();

    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalled();
    });
  });

  it('enforces >=32px target heights, narrow-screen wrapping classes, focusable main skip-link target, and sticky composer clearance', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(createJsonFetchResponse(mockData));
    const plan = generateDailyPlan(DEFAULT_PLANNER_PROFILE, mockData);

    const layoutMarkup = renderToStaticMarkup(
      <RootLayout>
        <p>Sample page</p>
      </RootLayout>
    );
    expect(layoutMarkup).toContain('href="#main-content"');
    expect(layoutMarkup).toContain('id="main-content"');
    expect(layoutMarkup).toContain('tabindex="-1"');
    expect(layoutMarkup).toContain('scroll-mt-36');

    const { container } = render(
      <AppProvider>
        <Header />
        <AqiCard data={mockData} activeStandard="CPCB" onStandardChange={vi.fn()} />
        <RoutineTimeline
          plan={plan}
          onToggleComplete={vi.fn()}
          onToggleSkip={vi.fn()}
          onOpenProfile={vi.fn()}
          onRegenerate={vi.fn()}
        />
        <AssistantView />
      </AppProvider>
    );

    const stdButtons = screen.getAllByRole('button', { name: /CPCB \(India\)|US EPA|EAQI/i });
    expect(stdButtons.every((btn) => btn.className.includes('min-h-[32px]'))).toBe(true);

    const skipBtns = screen.getAllByRole('button', { name: /^(Skip|Unskip)$/ });
    expect(skipBtns[0]?.className).toContain('min-h-[32px]');

    const expandBtns = screen.getAllByRole('button', { name: /More details/i });
    expect(expandBtns[0]?.className).toContain('min-h-[32px]');

    const headerBar = container.querySelector('header .flex-wrap');
    expect(headerBar).not.toBeNull();

    const routineCardBody = container.querySelector('.min-w-0.flex-1');
    expect(routineCardBody).not.toBeNull();

    const assistantRoot = container.querySelector('.pb-24.scroll-pb-28');
    expect(assistantRoot).not.toBeNull();

    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalled();
    });
  });
});

describe('Location Combobox Keyboard UX, Geolocation Errors & Numeric Validation (Prompt 8.23)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    globalThis.localStorage.clear();
  });

  it('supports keyboard navigation, announcement, and suggestion-only Escape dismissal in LocationModal', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = getRequestUrl(input);
      if (url.includes('/api/location/search')) {
        return Promise.resolve(
          createJsonFetchResponse({
            results: [
              {
                id: 101,
                name: 'Pune',
                admin1: 'Maharashtra',
                country: 'India',
                latitude: 18.52,
                longitude: 73.85,
              },
              {
                id: 102,
                name: 'Puri',
                admin1: 'Odisha',
                country: 'India',
                latitude: 19.81,
                longitude: 85.83,
              },
            ],
          })
        );
      }
      return Promise.resolve(createJsonFetchResponse(mockData));
    });

    const onClose = vi.fn();
    render(
      <AppProvider>
        <LocationModal onClose={onClose} />
      </AppProvider>
    );

    const combobox = screen.getByRole('combobox', { name: /Search city or locality/i });
    fireEvent.change(combobox, { target: { value: 'Pu' } });

    await waitFor(() => {
      expect(screen.getByRole('listbox', { name: /Matching city locations/i })).toBeDefined();
    });
    expect(combobox.getAttribute('aria-expanded')).toBe('true');
    expect(combobox.getAttribute('aria-controls')).toBe('location-search-listbox');
    expect(
      screen.getByText(/2 matching locations available\. Use up and down arrows to choose\./i)
    ).toBeDefined();

    fireEvent.keyDown(combobox, { key: 'ArrowDown' });
    expect(combobox.getAttribute('aria-activedescendant')).toBe('location-option-101');
    fireEvent.keyDown(combobox, { key: 'End' });
    expect(combobox.getAttribute('aria-activedescendant')).toBe('location-option-102');
    fireEvent.keyDown(combobox, { key: 'Home' });
    expect(combobox.getAttribute('aria-activedescendant')).toBe('location-option-101');

    // Escape inside open combobox dismisses suggestions without closing the modal
    fireEvent.keyDown(combobox, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(combobox.getAttribute('aria-expanded')).toBe('false');
    expect(onClose).not.toHaveBeenCalled();

    // ArrowDown reopens suggestions and Enter selects the highlighted location
    fireEvent.keyDown(combobox, { key: 'ArrowDown' });
    expect(screen.getByRole('listbox')).toBeDefined();
    fireEvent.keyDown(combobox, { key: 'Enter' });

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('keeps LocationModal open and announces an alert when GPS geolocation permission is denied', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(createJsonFetchResponse(mockData));
    const originalGeolocation = navigator.geolocation;
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (_success: PositionCallback, error?: PositionErrorCallback | null) => {
          const deniedError: GeolocationPositionError = {
            code: 1,
            message: 'User denied Geolocation',
            PERMISSION_DENIED: 1,
            POSITION_UNAVAILABLE: 2,
            TIMEOUT: 3,
          };
          error?.(deniedError);
        },
      },
    });

    try {
      const onClose = vi.fn();
      render(
        <AppProvider>
          <LocationModal onClose={onClose} />
        </AppProvider>
      );

      fireEvent.click(screen.getByRole('button', { name: /Detect My Current Location via GPS/i }));

      await waitFor(() => {
        expect(
          screen.getByText(/Browser location permission was denied/i).closest('[role="alert"]')
        ).not.toBeNull();
      });
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Mumbai' })).toBeDefined();
    } finally {
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: originalGeolocation,
      });
    }
  });

  it('allows temporary empty numeric edits in ProfileModal and ImpactView while blocking invalid submits with accessible errors', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(createJsonFetchResponse(mockData));
    const onCloseProfile = vi.fn();

    render(
      <AppProvider>
        <ProfileModal onClose={onCloseProfile} />
        <ImpactView />
      </AppProvider>
    );

    const commuteInput = screen.getByLabelText<HTMLInputElement>(/Commute \(mins\)/i);
    fireEvent.change(commuteInput, { target: { value: '' } });
    expect(commuteInput.value).toBe('');
    const profileForm = commuteInput.closest('form');
    expect(profileForm).not.toBeNull();
    if (profileForm) fireEvent.submit(profileForm);

    expect(onCloseProfile).not.toHaveBeenCalled();
    expect(commuteInput.getAttribute('aria-invalid')).toBe('true');
    expect(commuteInput.getAttribute('aria-describedby')).toBe('profile-commute-error');
    expect(screen.getByText(/Enter a commute duration between 0 and 180 minutes/i)).toBeDefined();

    fireEvent.change(commuteInput, { target: { value: '45' } });
    if (profileForm) fireEvent.submit(profileForm);
    expect(onCloseProfile).toHaveBeenCalledTimes(1);

    const distanceInput = screen.getByLabelText<HTMLInputElement>(/Trip Distance/i);
    const tripsInput = screen.getByLabelText<HTMLInputElement>(/Number of Trips/i);
    fireEvent.change(distanceInput, { target: { value: '' } });
    expect(distanceInput.value).toBe('');
    fireEvent.blur(distanceInput);
    expect(distanceInput.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText(/Enter a value between 1 and 150 km/i)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Log Today's Commute Savings/i }));
    expect(screen.getByText(/No commute savings logged yet this week/i)).toBeDefined();

    fireEvent.change(distanceInput, { target: { value: '12' } });
    fireEvent.change(tripsInput, { target: { value: '2.5' } });
    fireEvent.blur(tripsInput);
    expect(tripsInput.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText(/Use whole numbers between 1 and 100 trips/i)).toBeDefined();

    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalled();
    });
  });
});

describe('Announcements, Confirmations, Decorative Icons & Chart Semantics (Prompt 8.23)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    globalThis.localStorage.clear();
  });

  it('announces CommunityView copy status and hides decorative emojis and icons across views', () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const { container } = render(
      <>
        <CommunityView />
        <IndoorView />
        <SustainabilityView />
      </>
    );

    const copyBtn = screen.getByRole('button', { name: /Copy Action Plan/i });
    fireEvent.click(copyBtn);

    // Verify SustainabilityView headings, cards, and category filtering
    expect(
      screen.getByRole('heading', { name: /Sustainable Alternatives & Low-Emission Routines/i })
    ).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /Clean Transportation/i }));
    expect(
      screen.getByText(/Switching Solo Car Commute to Urban Metro \/ Rapid Bus/i)
    ).toBeDefined();

    return waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
      expect(
        screen.getByText(/Copied 7-Day Cleaner Commute Challenge action plan to clipboard\./i)
      ).toBeDefined();
      const hiddenDecorativeSpans = container.querySelectorAll('span[aria-hidden="true"]');
      expect(hiddenDecorativeSpans.length).toBeGreaterThanOrEqual(6);
      const svgsWithoutHidden = Array.from(container.querySelectorAll('svg')).filter(
        (svg) => svg.getAttribute('aria-hidden') !== 'true'
      );
      expect(svgsWithoutHidden).toHaveLength(0);
    });
  });

  it('requires accessible confirmation before clearing ImpactView history and describes dual-series chart semantics', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(createJsonFetchResponse(mockData));

    const { container } = render(
      <AppProvider>
        <ImpactView />
      </AppProvider>
    );

    // Log one entry and verify status + chart series guide + data table columns
    fireEvent.click(screen.getByRole('button', { name: /Log Today's Commute Savings/i }));
    expect(screen.getByText(/Logged .* kg CO2e avoided estimate/i)).toBeDefined();
    expect(
      screen.getByText(
        /Emerald bars show Estimated CO2e Avoided \(kg\); blue bars show Estimated Exposure Timing/i
      )
    ).toBeDefined();
    expect(
      container.querySelector('[aria-describedby="weekly-impact-chart-summary"]')
    ).not.toBeNull();

    // Open Clear History confirmation, test Cancel restores focus without deleting
    const clearTrigger = screen.getByRole('button', { name: /Clear History/i });
    clearTrigger.focus();
    fireEvent.click(clearTrigger);
    expect(screen.getByRole('dialog', { name: /Clear Saved Impact History\?/i })).toBeDefined();
    const cancelBtn = screen.getByRole('button', { name: 'Cancel' });
    expect(document.activeElement).toBe(cancelBtn);

    fireEvent.click(cancelBtn);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(clearTrigger);
    expect(screen.queryByText(/No commute savings logged yet this week/i)).toBeNull();

    // Confirm deletion clears entries, announces outcome, and moves focus safely to history heading
    fireEvent.click(screen.getByRole('button', { name: /Clear History/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Clear History' }));
    expect(screen.getByText(/Cleared all locally stored impact log entries\./i)).toBeDefined();
    expect(screen.getByText(/No commute savings logged yet this week/i)).toBeDefined();
    await waitFor(() => {
      expect(document.activeElement?.id).toBe('history-heading');
    });
  });

  it('renders a semantic colSpan empty state row in HourlyForecastTable when hourly data is empty', () => {
    render(<HourlyChart hourly={[]} bestWindow={null} highestRisk={null} />);

    fireEvent.click(screen.getByRole('button', { name: /View Data Table/i }));
    const emptyCell = screen.getByText(
      /No hourly forecast entries are available for this horizon right now\./i
    );
    expect(emptyCell.tagName.toLowerCase()).toBe('td');
    expect(emptyCell.getAttribute('colspan')).toBe('7');
  });
});

interface PendingSearchRequest {
  url: string;
  signal: AbortSignal | null | undefined;
  resolve: (res: Response) => void;
  reject: (err: unknown) => void;
}

function createDomRect(width: number, height: number): DOMRect {
  return {
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    bottom: height,
    right: width,
    width,
    height,
    toJSON: () => ({}),
  };
}

function createDomRectList(rects: DOMRect[]): DOMRectList {
  const list: DOMRectList = Object.assign([...rects], {
    item: (index: number) => rects[index] ?? null,
  });
  return list;
}

function spyVisibleClientRects() {
  return vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (
    this: HTMLElement
  ) {
    if (this.hasAttribute('hidden') || this.style.display === 'none') {
      return createDomRectList([]);
    }
    return createDomRectList([createDomRect(100, 32)]);
  });
}

function mockDelayedLocationSearch(): PendingSearchRequest[] {
  const searchRequests: PendingSearchRequest[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = getRequestUrl(input);
    if (url.includes('/api/location/search')) {
      return new Promise<Response>((resolve, reject) => {
        searchRequests.push({ url, signal: init?.signal, resolve, reject });
      });
    }
    return Promise.resolve(createJsonFetchResponse(mockData));
  });
  return searchRequests;
}

describe('LocationModal Portal, Header Measurement, Focus Offsets & Redirects (Prompt 8.25)', () => {
  afterEach(() => {
    mockPathname = '/';
    document.body.style.overflow = '';
    vi.restoreAllMocks();
    globalThis.localStorage.clear();
  });

  it('portals LocationModal directly to document.body, locks body scroll, marks header inert, traps Tab, and restores everything on Escape', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(createJsonFetchResponse(mockData));
    document.body.style.overflow = 'auto';

    const clientRectsSpy = spyVisibleClientRects();

    try {
      const { container } = render(
        <AppProvider>
          <Header />
        </AppProvider>
      );

      const trigger = screen.getByRole('button', { name: /Current location:/i });
      trigger.focus();
      fireEvent.click(trigger);

      const dialog = screen.getByRole('dialog', { name: /Select Your Location/i });
      const headerEl = container.querySelector('header');
      expect(dialog.parentElement).toBe(document.body);
      expect(headerEl?.contains(dialog)).toBe(false);
      expect(dialog.className).toContain('fixed');
      expect(dialog.className).toContain('inset-0');
      expect(document.body.style.overflow).toBe('hidden');
      expect(container.hasAttribute('inert')).toBe(true);

      const closeBtn = screen.getByRole('button', { name: /Close location selector/i });
      closeBtn.focus();
      fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
      expect(dialog.contains(document.activeElement)).toBe(true);

      fireEvent.keyDown(document, { key: 'Escape' });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).toBeNull();
      });
      expect(document.body.style.overflow).toBe('auto');
      expect(container.hasAttribute('inert')).toBe(false);
      expect(document.activeElement).toBe(trigger);
    } finally {
      clientRectsSpy.mockRestore();
    }
  });

  it('measures sticky header height into --header-sticky-height, verifies offset focus rings, and provides /sustainability redirect', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(createJsonFetchResponse(mockData));
    const rectSpy = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        if (this.tagName === 'HEADER') {
          return createDomRect(320, 162);
        }
        return createDomRect(0, 0);
      });

    const { unmount } = render(
      <AppProvider>
        <Header />
        <LocationComparison currentData={mockData} activeStandard="CPCB" />
        <ImpactView />
      </AppProvider>
    );

    expect(document.documentElement.style.getPropertyValue('--header-sticky-height')).toBe('170px');

    const compareBtn = screen.getByRole('button', { name: /Compare Cities/i });
    const logBtn = screen.getByRole('button', { name: /Log Today's Commute Savings/i });
    expect(compareBtn.className).toContain('focus-visible:ring-emerald-700');
    expect(compareBtn.className).toContain('focus-visible:ring-offset-2');
    expect(logBtn.className).toContain('focus-visible:ring-emerald-700');
    expect(logBtn.className).toContain('focus-visible:ring-offset-2');

    unmount();
    expect(document.documentElement.style.getPropertyValue('--header-sticky-height')).toBe('');
    rectSpy.mockRestore();

    const redirects = await nextConfig.redirects?.();
    expect(redirects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: '/sustainability',
          destination: '/sustainable-choices',
          permanent: true,
        }),
      ])
    );
  });
});

describe('Location Search Stale-Response Race & Abort Handling (Prompt 8.25)', () => {
  afterEach(() => {
    document.body.style.overflow = '';
    vi.restoreAllMocks();
    globalThis.localStorage.clear();
  });

  it('aborts superseded queries and ignores late older responses so latest results always win', async () => {
    const searchRequests = mockDelayedLocationSearch();

    render(
      <AppProvider>
        <LocationModal onClose={vi.fn()} />
      </AppProvider>
    );

    const combobox = screen.getByRole('combobox', { name: /Search city or locality/i });
    fireEvent.change(combobox, { target: { value: 'Pu' } });
    await waitFor(() => {
      expect(searchRequests).toHaveLength(1);
    });

    // Replace query while request 1 is still pending
    fireEvent.change(combobox, { target: { value: 'De' } });
    expect(searchRequests[0]?.signal?.aborted).toBe(true);

    await waitFor(() => {
      expect(searchRequests).toHaveLength(2);
    });
    expect(searchRequests[1]?.url).toContain('q=De');

    // Newer request resolves first
    searchRequests[1]?.resolve(
      createJsonFetchResponse({
        results: [
          {
            id: 201,
            name: 'Delhi',
            admin1: 'Delhi',
            country: 'India',
            latitude: 28.61,
            longitude: 77.2,
          },
        ],
      })
    );
    await waitFor(() => {
      expect(screen.getByText('Delhi')).toBeDefined();
    });

    // Even if an older delayed promise settles afterwards, Pune must NOT overwrite Delhi
    searchRequests[0]?.resolve(
      createJsonFetchResponse({
        results: [
          {
            id: 101,
            name: 'Pune',
            admin1: 'Maharashtra',
            country: 'India',
            latitude: 18.52,
            longitude: 73.85,
          },
        ],
      })
    );
    await waitFor(() => {
      expect(screen.getByText('Delhi')).toBeDefined();
      expect(screen.queryByText('Pune')).toBeNull();
    });
  });

  it('aborts active search on unmount and clearing input without surfacing AbortError messages', async () => {
    const searchRequests = mockDelayedLocationSearch();

    const { unmount } = render(
      <AppProvider>
        <LocationModal onClose={vi.fn()} />
      </AppProvider>
    );

    const combobox = screen.getByRole('combobox', { name: /Search city or locality/i });
    fireEvent.change(combobox, { target: { value: 'Pun' } });
    await waitFor(() => {
      expect(searchRequests).toHaveLength(1);
    });

    // Clearing query aborts in-flight search cleanly with no error alert/status
    fireEvent.change(combobox, { target: { value: '' } });
    expect(searchRequests[0]?.signal?.aborted).toBe(true);
    expect(screen.queryByText(/Unable to search locations/i)).toBeNull();

    // Start another request then unmount before it finishes
    fireEvent.change(combobox, { target: { value: 'Pat' } });
    await waitFor(() => {
      expect(searchRequests).toHaveLength(2);
    });
    unmount();
    expect(searchRequests[1]?.signal?.aborted).toBe(true);
  });

  it('handles no results, failed requests, and successful city selection cleanly', async () => {
    const onClose = vi.fn();
    let mode: 'empty' | 'error' | 'ok' = 'empty';

    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = getRequestUrl(input);
      if (url.includes('/api/location/search')) {
        if (mode === 'error') {
          return Promise.resolve(createJsonFetchResponse({ error: 'Upstream fail' }, 502));
        }
        if (mode === 'empty') {
          return Promise.resolve(createJsonFetchResponse({ results: [] }));
        }
        return Promise.resolve(
          createJsonFetchResponse({
            results: [
              {
                id: 301,
                name: 'Patna',
                admin1: 'Bihar',
                country: 'India',
                latitude: 25.59,
                longitude: 85.13,
              },
            ],
          })
        );
      }
      return Promise.resolve(createJsonFetchResponse(mockData));
    });

    render(
      <AppProvider>
        <LocationModal onClose={onClose} />
      </AppProvider>
    );

    const combobox = screen.getByRole('combobox', { name: /Search city or locality/i });
    fireEvent.change(combobox, { target: { value: 'Xyz' } });
    await waitFor(() => {
      expect(screen.getAllByText(/No matching cities found/i).length).toBeGreaterThanOrEqual(1);
    });

    mode = 'error';
    fireEvent.change(combobox, { target: { value: 'Abc' } });
    await waitFor(() => {
      expect(screen.getByText(/Unable to search locations right now/i)).toBeDefined();
    });

    mode = 'ok';
    fireEvent.change(combobox, { target: { value: 'Patna' } });
    await waitFor(() => {
      expect(screen.getByRole('option', { name: /Patna/i })).toBeDefined();
    });
    fireEvent.click(screen.getByRole('option', { name: /Patna/i }));
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });
});
