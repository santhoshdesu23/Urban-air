'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  aggregateWeeklyImpactLog,
  calculateAvoidedEmissions,
  createImpactLogEntry,
  getPersonalExposureExplanation,
  ImpactLogEntry,
} from '@/lib/impact/calculator';
import {
  readValidatedStorage,
  storedImpactLogSchema,
  writeSafeStorage,
} from '@/lib/storage/safe-storage';
import { TransportImpactCalculationInput } from '@/types/impact';
import { useApp } from '@/lib/context/app-context';
import { useAccessibleDialog, useIsClient } from '@/hooks/use-accessible-dialog';
import {
  AlertTriangle,
  Calculator,
  ShieldCheck,
  TrendingDown,
  BarChart3,
  Calendar,
  PlusCircle,
  Trash2,
  Table2,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';

const IMPACT_LOG_STORAGE_KEY = 'breathewise_impact_log';

function getExposureShieldSummary(
  isAqiBackedPlan: boolean,
  isExposureCompleted: boolean,
  exposureHours: number | null,
  completedRoutineSteps: number,
  totalRoutineSteps: number,
  unavailableExplanation: string
): { headlineValue: string; headlineUnit: string; bodyText: string } {
  if (!isAqiBackedPlan || exposureHours === null) {
    return {
      headlineValue: 'N/A',
      headlineUnit: 'Data unavailable',
      bodyText: unavailableExplanation,
    };
  }
  if (!isExposureCompleted) {
    return {
      headlineValue: '0',
      headlineUnit: 'Planned only',
      bodyText: `Planned schedule timing (~${exposureHours} est. hrs based on modeled AQI) is not counted until you mark steps completed in Daily Planner.`,
    };
  }
  return {
    headlineValue: `~${exposureHours}`,
    headlineUnit: 'est. hrs today',
    bodyText: `Estimated schedule timing across ${completedRoutineSteps}/${totalRoutineSteps} checked steps (modeled estimate, not a measured dose reduction).`,
  };
}

function parseNumericDraft(
  rawValue: string,
  options: Readonly<{ min: number; max: number; integer?: boolean; unitLabel: string }>
): { valid: boolean; value: number; error: string | null } {
  const trimmed = rawValue.trim();
  const rangeText = `between ${options.min} and ${options.max} ${options.unitLabel}`;
  if (!trimmed) {
    return { valid: false, value: options.min, error: `Enter a value ${rangeText}.` };
  }

  const pattern = options.integer ? /^\d+$/ : /^\d+(?:\.\d+)?$/;
  if (!pattern.test(trimmed)) {
    const noun = options.integer ? 'whole numbers' : 'numbers';
    return { valid: false, value: options.min, error: `Use ${noun} ${rangeText}.` };
  }

  const parsed = options.integer ? Number.parseInt(trimmed, 10) : Number.parseFloat(trimmed);
  if (!Number.isFinite(parsed) || parsed < options.min || parsed > options.max) {
    return { valid: false, value: options.min, error: `Value must be ${rangeText}.` };
  }

  return { valid: true, value: parsed, error: null };
}

function ClearImpactHistoryDialogContent({
  entryCount,
  onCancel,
  onConfirm,
}: Readonly<{
  entryCount: number;
  onCancel: () => void;
  onConfirm: () => void;
}>) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  useAccessibleDialog({ dialogRef, initialFocusRef: cancelButtonRef, onClose: onCancel });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="clear-history-dialog-title"
      aria-describedby="clear-history-dialog-desc"
    >
      <div
        ref={dialogRef}
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
      >
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-rose-100 p-2 text-rose-700 shrink-0">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h3 id="clear-history-dialog-title" className="text-base font-bold text-slate-900">
              Clear Saved Impact History?
            </h3>
            <p
              id="clear-history-dialog-desc"
              className="mt-1.5 text-xs leading-relaxed text-slate-700"
            >
              This will permanently remove all {entryCount} saved commute estimate{' '}
              {entryCount === 1 ? 'entry' : 'entries'} from your local browser storage. This action
              cannot be undone.
            </p>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            ref={cancelButtonRef}
            type="button"
            onClick={onCancel}
            className="min-h-[36px] rounded-xl border border-slate-400 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="min-h-[36px] rounded-xl bg-rose-700 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-rose-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-700 focus-visible:ring-offset-1"
          >
            Confirm Clear History
          </button>
        </div>
      </div>
    </div>
  );
}

function ClearImpactHistoryDialog({
  entryCount,
  onCancel,
  onConfirm,
}: Readonly<{
  entryCount: number;
  onCancel: () => void;
  onConfirm: () => void;
}>) {
  const isClient = useIsClient();
  if (!isClient) {
    return null;
  }
  return createPortal(
    <ClearImpactHistoryDialogContent
      entryCount={entryCount}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />,
    document.body
  );
}

function deriveExposureMetrics(
  dailyPlan: ReturnType<typeof useApp>['dailyPlan'],
  airQuality: ReturnType<typeof useApp>['airQuality']
) {
  const completedRoutineSteps = dailyPlan?.items.filter((item) => item.completed).length ?? 0;
  const totalRoutineSteps = dailyPlan?.items.length ?? 0;
  const exposureHours = dailyPlan?.exposureHoursAvoided ?? null;
  const currentAqi = airQuality?.current.aqi ?? null;
  const exposureMeta = getPersonalExposureExplanation(exposureHours, currentAqi);
  const isAqiBackedPlan = exposureMeta.isAvailable && exposureHours !== null && currentAqi !== null;
  const isExposureCompleted = isAqiBackedPlan && completedRoutineSteps > 0;

  return {
    exposureHours,
    isExposureCompleted,
    exposureSummary: getExposureShieldSummary(
      isAqiBackedPlan,
      isExposureCompleted,
      exposureHours,
      completedRoutineSteps,
      totalRoutineSteps,
      exposureMeta.explanation
    ),
  };
}

function ImpactSummaryGrid({
  exposureSummary,
  avoidedKgCO2e,
  distanceKmTotal,
  totalWeeklyCo2,
  totalWeeklyExposure,
  hasAnyLoggedEntries,
  impactLogCount,
}: Readonly<{
  exposureSummary: { headlineValue: string; headlineUnit: string; bodyText: string };
  avoidedKgCO2e: number;
  distanceKmTotal: number;
  totalWeeklyCo2: number;
  totalWeeklyExposure: number;
  hasAnyLoggedEntries: boolean;
  impactLogCount: number;
}>) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      {/* Exposure Avoided */}
      <div className="rounded-3xl border border-teal-200 bg-teal-50/50 p-6 shadow-xs">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-teal-900">
            Personal Exposure Shield (Estimate)
          </span>
          <ShieldCheck className="h-5 w-5 text-teal-700" aria-hidden="true" />
        </div>
        <div className="mt-4 flex items-baseline gap-2">
          <span className="text-4xl font-black text-slate-900">
            {exposureSummary.headlineValue}
          </span>
          <span className="text-sm font-semibold text-slate-700">
            {exposureSummary.headlineUnit}
          </span>
        </div>
        <p className="mt-2 text-xs text-slate-700 leading-snug">{exposureSummary.bodyText}</p>
      </div>

      {/* Emissions Avoided */}
      <div className="rounded-3xl border border-emerald-200 bg-emerald-50/50 p-6 shadow-xs">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-emerald-900">
            Estimated CO₂e Avoided
          </span>
          <TrendingDown className="h-5 w-5 text-emerald-700" aria-hidden="true" />
        </div>
        <div className="mt-4 flex items-baseline gap-2">
          <span className="text-4xl font-black text-slate-900">{avoidedKgCO2e}</span>
          <span className="text-sm font-semibold text-slate-700">kg CO₂e</span>
        </div>
        <p className="mt-2 text-xs text-slate-700 leading-snug">
          Across {distanceKmTotal} km via comparatively lower-emission transit.
        </p>
      </div>

      {/* Weekly Cumulative (Real Logged Entries Only) */}
      <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-xs">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
            7-Day Logged Estimates
          </span>
          <Calendar className="h-5 w-5 text-slate-600" aria-hidden="true" />
        </div>
        <div className="mt-4 flex items-baseline gap-2">
          <span className="text-4xl font-black text-slate-900">{totalWeeklyCo2.toFixed(1)}</span>
          <span className="text-sm font-semibold text-slate-700">kg CO₂e (est.)</span>
        </div>
        <p className="mt-2 text-xs text-slate-700 leading-snug">
          {hasAnyLoggedEntries
            ? `Recorded across ${impactLogCount} logged commute estimate entries (~${totalWeeklyExposure.toFixed(1)} est. routine hrs from checked steps).`
            : 'No commute estimates logged yet this week. Use the calculator below to log today’s estimate.'}
        </p>
      </div>
    </div>
  );
}

function ValidatedNumberField({
  inputRef,
  id,
  errorId,
  label,
  value,
  error,
  min,
  max,
  inputMode,
  unitSuffix,
  onChange,
  onBlur,
}: Readonly<{
  inputRef: React.RefObject<HTMLInputElement | null>;
  id: string;
  errorId: string;
  label: string;
  value: string;
  error: string | null;
  min: number;
  max: number;
  inputMode: 'decimal' | 'numeric';
  unitSuffix?: string;
  onChange: (val: string) => void;
  onBlur: () => void;
}>) {
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-bold text-slate-800">
        {label}
      </label>
      <div className="mt-1 flex items-center gap-2">
        <input
          ref={inputRef}
          id={id}
          type="number"
          inputMode={inputMode}
          min={min}
          max={max}
          value={value}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          className="w-full rounded-xl border border-slate-500 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:ring-offset-1"
        />
        {unitSuffix ? (
          <span className="text-xs text-slate-700 font-semibold">{unitSuffix}</span>
        ) : null}
      </div>
      {error ? (
        <p id={errorId} role="alert" className="mt-1 text-xs font-medium text-rose-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function WeeklyImpactSection({
  historyHeadingRef,
  weeklyData,
  impactLogCount,
  hasAnyLoggedEntries,
  totalWeeklyCo2,
  totalWeeklyExposure,
  showWeeklyTable,
  onToggleTable,
  onRequestClear,
}: Readonly<{
  historyHeadingRef: React.RefObject<HTMLHeadingElement | null>;
  weeklyData: ReturnType<typeof aggregateWeeklyImpactLog>;
  impactLogCount: number;
  hasAnyLoggedEntries: boolean;
  totalWeeklyCo2: number;
  totalWeeklyExposure: number;
  showWeeklyTable: boolean;
  onToggleTable: () => void;
  onRequestClear: () => void;
}>) {
  return (
    <section
      aria-labelledby="history-heading"
      className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-8"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-4">
        <div>
          <h2
            id="history-heading"
            ref={historyHeadingRef}
            tabIndex={-1}
            className="text-base font-bold text-slate-900 flex items-center gap-2 focus:outline-none"
          >
            <BarChart3 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            7-Day Logged Savings &amp; Exposure Shield
          </h2>
          <p className="text-xs text-slate-600">
            Aggregated strictly from locally logged user commute estimates (exposure hours counted
            only when routine steps are marked complete).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleTable}
            aria-expanded={showWeeklyTable}
            aria-controls="weekly-impact-table"
            className="inline-flex min-h-[32px] items-center gap-1.5 rounded-xl border border-slate-500 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1"
          >
            <Table2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
            {showWeeklyTable ? 'Hide Table' : 'View Data Table'}
          </button>

          {impactLogCount > 0 ? (
            <button
              type="button"
              onClick={onRequestClear}
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-900 hover:bg-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-700 focus-visible:ring-offset-1"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Clear History
            </button>
          ) : null}
        </div>
      </div>

      <p id="weekly-impact-chart-summary" className="mt-3 text-xs text-slate-700">
        Series guide: Emerald bars show Estimated CO2e Avoided (kg); blue bars show Estimated
        Exposure Timing (hours) across the last 7 days ({totalWeeklyCo2.toFixed(1)} kg CO2e and{' '}
        {totalWeeklyExposure.toFixed(1)} hours logged).
      </p>

      <div
        className="mt-4 h-64 w-full"
        role="img"
        aria-describedby="weekly-impact-chart-summary"
        aria-label={`Weekly bar chart comparing ${totalWeeklyCo2.toFixed(1)} kg CO2e avoided and ${totalWeeklyExposure.toFixed(1)} estimated exposure timing hours across ${impactLogCount} logged entries.`}
      >
        {hasAnyLoggedEntries ? (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={weeklyData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
              <XAxis
                dataKey="day"
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 11, fill: '#475569' }}
              />
              <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#475569' }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
              <Bar
                dataKey="co2e"
                name="Est. CO2e Avoided (kg)"
                fill="#047857"
                radius={[6, 6, 0, 0]}
              />
              <Bar
                dataKey="exposure"
                name="Est. Exposure Timing (hrs)"
                fill="#1d4ed8"
                radius={[6, 6, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center text-xs text-slate-600">
            <BarChart3 className="h-6 w-6 text-slate-500 mb-2" aria-hidden="true" />
            <p className="font-semibold text-slate-800">No commute savings logged yet this week</p>
            <p className="mt-1 max-w-md">
              Click &ldquo;Log Today&apos;s Commute Savings&rdquo; above to record real daily
              progress locally without any simulated placeholder data.
            </p>
          </div>
        )}
      </div>

      {showWeeklyTable ? (
        <div
          id="weekly-impact-table"
          className="mt-4 overflow-x-auto rounded-2xl border border-slate-200"
        >
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <caption className="sr-only">
              Trailing 7-day logged CO2e and routine timing estimate summary
            </caption>
            <thead className="bg-slate-50 text-slate-700">
              <tr>
                <th scope="col" className="px-3 py-2 font-bold">
                  Day
                </th>
                <th scope="col" className="px-3 py-2 font-bold">
                  Date
                </th>
                <th scope="col" className="px-3 py-2 font-bold">
                  Logged Entries
                </th>
                <th scope="col" className="px-3 py-2 font-bold">
                  Est. CO₂e Avoided (kg)
                </th>
                <th scope="col" className="px-3 py-2 font-bold">
                  Est. Exposure Timing (hrs)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white text-slate-800">
              {weeklyData.map((row) => (
                <tr key={row.date} className="hover:bg-slate-50">
                  <td className="px-3 py-2 font-semibold">{row.day}</td>
                  <td className="px-3 py-2">{row.date}</td>
                  <td className="px-3 py-2">{row.entriesCount}</td>
                  <td className="px-3 py-2">{row.co2e}</td>
                  <td className="px-3 py-2">{row.exposure}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}

export function ImpactView() {
  const { airQuality, dailyPlan, currentLocation } = useApp();

  const [calcInput, setCalcInput] = useState<TransportImpactCalculationInput>({
    baselineMode: 'petrol_car',
    alternativeMode: 'metro',
    distanceKm: 15,
    tripsCount: 10,
  });
  const [distanceDraft, setDistanceDraft] = useState('15');
  const [tripsDraft, setTripsDraft] = useState('10');
  const [distanceError, setDistanceError] = useState<string | null>(null);
  const [tripsError, setTripsError] = useState<string | null>(null);

  const [impactLog, setImpactLog] = useState<ImpactLogEntry[]>([]);
  const [showWeeklyTable, setShowWeeklyTable] = useState(false);
  const [isClearDialogOpen, setIsClearDialogOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  const distanceInputRef = useRef<HTMLInputElement>(null);
  const tripsInputRef = useRef<HTMLInputElement>(null);
  const historyHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const saved = readValidatedStorage(IMPACT_LOG_STORAGE_KEY, storedImpactLogSchema, []);
    setImpactLog(saved);
  }, []);

  const calculationResult = useMemo(() => calculateAvoidedEmissions(calcInput), [calcInput]);
  const { exposureHours, isExposureCompleted, exposureSummary } = useMemo(
    () => deriveExposureMetrics(dailyPlan, airQuality),
    [dailyPlan, airQuality]
  );

  const weeklyData = useMemo(() => aggregateWeeklyImpactLog(impactLog), [impactLog]);
  const totalWeeklyCo2 = useMemo(
    () => weeklyData.reduce((acc, curr) => acc + curr.co2e, 0),
    [weeklyData]
  );
  const totalWeeklyExposure = useMemo(
    () => weeklyData.reduce((acc, curr) => acc + curr.exposure, 0),
    [weeklyData]
  );
  const hasAnyLoggedEntries = useMemo(
    () => weeklyData.some((d) => d.entriesCount > 0),
    [weeklyData]
  );

  const handleLogImpact = () => {
    const distCheck = parseNumericDraft(distanceDraft, { min: 1, max: 150, unitLabel: 'km' });
    const tripsCheck = parseNumericDraft(tripsDraft, {
      min: 1,
      max: 100,
      integer: true,
      unitLabel: 'trips',
    });

    setDistanceError(distCheck.error);
    setTripsError(tripsCheck.error);

    if (!distCheck.valid) {
      distanceInputRef.current?.focus();
      setStatusMessage('Enter a valid trip distance between 1 and 150 km before logging.');
      return;
    }
    if (!tripsCheck.valid) {
      tripsInputRef.current?.focus();
      setStatusMessage('Enter a valid number of trips between 1 and 100 before logging.');
      return;
    }

    const validatedInput: TransportImpactCalculationInput = {
      ...calcInput,
      distanceKm: distCheck.value,
      tripsCount: tripsCheck.value,
    };
    setCalcInput(validatedInput);
    setDistanceDraft(String(distCheck.value));
    setTripsDraft(String(tripsCheck.value));

    const entry = createImpactLogEntry(
      validatedInput,
      isExposureCompleted ? exposureHours : 0,
      currentLocation.name
    );
    const updated = [entry, ...impactLog].slice(0, 60);
    setImpactLog(updated);
    writeSafeStorage(IMPACT_LOG_STORAGE_KEY, updated);
    setStatusMessage(
      `Logged ${entry.avoidedKgCO2e} kg CO2e avoided estimate for ${currentLocation.name}.`
    );
  };

  const handleConfirmClearLog = () => {
    setImpactLog([]);
    writeSafeStorage(IMPACT_LOG_STORAGE_KEY, []);
    setIsClearDialogOpen(false);
    setStatusMessage('Cleared all locally stored impact log entries.');
    void Promise.resolve().then(() => {
      historyHeadingRef.current?.focus();
    });
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">
          Direct Impact &amp; Measurement Tracker
        </h1>
        <p className="mt-1 text-sm text-slate-600 max-w-3xl leading-relaxed">
          Transparent, verifiable calculations separating personal exposure mitigation and avoided
          vehicular emissions. All 7-day progress reflects only actions you explicitly log on this
          device.
        </p>
      </div>

      <ImpactSummaryGrid
        exposureSummary={exposureSummary}
        avoidedKgCO2e={calculationResult.avoidedKgCO2e}
        distanceKmTotal={calculationResult.distanceKmTotal}
        totalWeeklyCo2={totalWeeklyCo2}
        totalWeeklyExposure={totalWeeklyExposure}
        hasAnyLoggedEntries={hasAnyLoggedEntries}
        impactLogCount={impactLog.length}
      />

      {/* Transparent Avoided Emissions Engine */}
      <section
        aria-labelledby="calculator-heading"
        className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-8"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2">
            <div className="rounded-xl bg-emerald-100 p-2 text-emerald-800">
              <Calculator className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="calculator-heading" className="text-lg font-bold text-slate-900">
                Transparent Avoided Emissions Engine
              </h2>
              <p className="text-xs text-slate-600">
                Compute tailpipe emissions avoided with disclosed mathematical formulas and
                DEFRA/ARAI factors.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogImpact}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
          >
            <PlusCircle className="h-4 w-4" aria-hidden="true" />
            Log Today&apos;s Commute Savings
          </button>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-5 space-y-4">
            <div>
              <label
                htmlFor="baseline-mode-select"
                className="block text-xs font-bold text-slate-800"
              >
                Baseline Commute Mode (Replaced)
              </label>
              <select
                id="baseline-mode-select"
                value={calcInput.baselineMode}
                onChange={(e) =>
                  setCalcInput({
                    ...calcInput,
                    baselineMode: e.target.value as TransportImpactCalculationInput['baselineMode'],
                  })
                }
                className="mt-1 w-full rounded-xl border border-slate-500 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:ring-offset-1"
              >
                <option value="petrol_car">Petrol Passenger Car (0.170 kg CO2e/km)</option>
                <option value="diesel_car">Diesel Passenger Car (0.165 kg CO2e/km)</option>
                <option value="two_wheeler">Solo Two-Wheeler 125cc (0.045 kg CO2e/km)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="alternative-mode-select"
                className="block text-xs font-bold text-slate-800"
              >
                Cleaner Alternative Chosen
              </label>
              <select
                id="alternative-mode-select"
                value={calcInput.alternativeMode}
                onChange={(e) =>
                  setCalcInput({
                    ...calcInput,
                    alternativeMode: e.target
                      .value as TransportImpactCalculationInput['alternativeMode'],
                  })
                }
                className="mt-1 w-full rounded-xl border border-slate-500 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:ring-offset-1"
              >
                <option value="metro">Electric Metro Rail (0.018 kg CO2e/pkm)</option>
                <option value="bus">Public City Bus (0.035 kg CO2e/pkm)</option>
                <option value="carpool_2p">2-Person Carpooling (0.085 kg CO2e/km)</option>
                <option value="bicycle">Bicycle (0.000 kg CO2e/km)</option>
                <option value="walking">Walking (0.000 kg CO2e/km)</option>
                <option value="wfh">Work / Study from Home (0.000 kg CO2e/km)</option>
              </select>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <ValidatedNumberField
                inputRef={distanceInputRef}
                id="trip-distance-input"
                errorId="trip-distance-error"
                label="Trip Distance (km)"
                value={distanceDraft}
                error={distanceError}
                min={1}
                max={150}
                inputMode="decimal"
                unitSuffix="km"
                onChange={(next) => {
                  setDistanceDraft(next);
                  const check = parseNumericDraft(next, { min: 1, max: 150, unitLabel: 'km' });
                  if (check.valid) {
                    setDistanceError(null);
                    setCalcInput((prev) => ({ ...prev, distanceKm: check.value }));
                  }
                }}
                onBlur={() => {
                  const check = parseNumericDraft(distanceDraft, {
                    min: 1,
                    max: 150,
                    unitLabel: 'km',
                  });
                  setDistanceError(check.error);
                  if (check.valid) {
                    setDistanceDraft(String(check.value));
                    setCalcInput((prev) => ({ ...prev, distanceKm: check.value }));
                  }
                }}
              />

              <ValidatedNumberField
                inputRef={tripsInputRef}
                id="trip-count-input"
                errorId="trip-count-error"
                label="Number of Trips"
                value={tripsDraft}
                error={tripsError}
                min={1}
                max={100}
                inputMode="numeric"
                onChange={(next) => {
                  setTripsDraft(next);
                  const check = parseNumericDraft(next, {
                    min: 1,
                    max: 100,
                    integer: true,
                    unitLabel: 'trips',
                  });
                  if (check.valid) {
                    setTripsError(null);
                    setCalcInput((prev) => ({ ...prev, tripsCount: check.value }));
                  }
                }}
                onBlur={() => {
                  const check = parseNumericDraft(tripsDraft, {
                    min: 1,
                    max: 100,
                    integer: true,
                    unitLabel: 'trips',
                  });
                  setTripsError(check.error);
                  if (check.valid) {
                    setTripsDraft(String(check.value));
                    setCalcInput((prev) => ({ ...prev, tripsCount: check.value }));
                  }
                }}
              />
            </div>
          </div>

          <div className="lg:col-span-7 flex flex-col justify-between rounded-2xl bg-slate-50 p-6 border border-slate-200/80">
            <div>
              <div className="flex items-center justify-between border-b border-slate-200/80 pb-3">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Emissions Avoidance Output
                </span>
                <span className="rounded-full bg-emerald-100 px-3 py-0.5 text-xs font-black text-emerald-900">
                  {calculationResult.avoidedKgCO2e} kg CO₂e Avoided
                </span>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-4 text-xs">
                <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3">
                  <span className="text-slate-700">Baseline Carbon:</span>
                  <div className="text-lg font-bold text-rose-900">
                    {calculationResult.baselineEmissionsKg} kg CO₂e
                  </div>
                </div>

                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
                  <span className="text-slate-700">Clean Alternative:</span>
                  <div className="text-lg font-bold text-emerald-900">
                    {calculationResult.alternativeEmissionsKg} kg CO₂e
                  </div>
                </div>
              </div>

              <div className="mt-4 rounded-xl bg-white p-3 border border-slate-200 text-xs">
                <span className="font-bold text-slate-800 block">Calculation Formula:</span>
                <code className="text-[11px] text-emerald-900 break-all">
                  {calculationResult.formula}
                </code>
              </div>
            </div>

            <div className="mt-4 space-y-1 text-[11px] text-slate-600 border-t border-slate-200 pt-3">
              <div>
                <strong className="text-slate-800">Official Data Source:</strong>{' '}
                {calculationResult.sourceCitation}
              </div>
              <div>
                <strong className="text-slate-800">Assumptions:</strong>{' '}
                {calculationResult.assumptions[0]}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Dedicated Impact Status Region */}
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {statusMessage}
      </div>

      <WeeklyImpactSection
        historyHeadingRef={historyHeadingRef}
        weeklyData={weeklyData}
        impactLogCount={impactLog.length}
        hasAnyLoggedEntries={hasAnyLoggedEntries}
        totalWeeklyCo2={totalWeeklyCo2}
        totalWeeklyExposure={totalWeeklyExposure}
        showWeeklyTable={showWeeklyTable}
        onToggleTable={() => setShowWeeklyTable((prev) => !prev)}
        onRequestClear={() => setIsClearDialogOpen(true)}
      />

      {isClearDialogOpen ? (
        <ClearImpactHistoryDialog
          entryCount={impactLog.length}
          onCancel={() => setIsClearDialogOpen(false)}
          onConfirm={handleConfirmClearLog}
        />
      ) : null}
    </div>
  );
}
