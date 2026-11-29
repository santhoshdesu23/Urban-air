'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  aggregateWeeklyImpactLog,
  calculateAvoidedEmissions,
  createImpactLogEntry,
  ImpactLogEntry,
} from '@/lib/impact/calculator';
import {
  readValidatedStorage,
  storedImpactLogSchema,
  writeSafeStorage,
} from '@/lib/storage/safe-storage';
import { TransportImpactCalculationInput, TransportImpactCalculationResult } from '@/types/impact';
import { useApp } from '@/lib/context/app-context';
import { NumericDraftOptions, parseNumericDraft } from '@/lib/validation/numeric-draft';
import { Calculator, PlusCircle } from 'lucide-react';
import { ClearImpactHistoryDialog } from '@/components/features/impact/clear-history-dialog';
import {
  ALTERNATIVE_MODE_OPTIONS,
  BASELINE_MODE_OPTIONS,
  DISTANCE_DRAFT_OPTIONS,
  TRIPS_DRAFT_OPTIONS,
  parseAlternativeMode,
  parseBaselineMode,
} from '@/components/features/impact/impact-constants';
import {
  ImpactSummaryGrid,
  ValidatedNumberField,
  WeeklyImpactSection,
  deriveExposureMetrics,
} from '@/components/features/impact/impact-summary-cards';

const IMPACT_LOG_STORAGE_KEY = 'breathewise_impact_log';

function createDraftFieldHandlers(params: {
  draftValue: string;
  options: Readonly<NumericDraftOptions>;
  setDraft: React.Dispatch<React.SetStateAction<string>>;
  setError: React.Dispatch<React.SetStateAction<string | null>>;
  onValidValue: (value: number) => void;
}) {
  const { draftValue, options, setDraft, setError, onValidValue } = params;
  return {
    onChange: (next: string) => {
      setDraft(next);
      const check = parseNumericDraft(next, options);
      if (check.valid) {
        setError(null);
        onValidValue(check.value);
      }
    },
    onBlur: () => {
      const check = parseNumericDraft(draftValue, options);
      setError(check.error);
      if (check.valid) {
        setDraft(String(check.value));
        onValidValue(check.value);
      }
    },
  };
}

function EmissionsCalculationOutput({
  calculationResult,
}: Readonly<{ calculationResult: TransportImpactCalculationResult }>) {
  return (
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
    const distCheck = parseNumericDraft(distanceDraft, DISTANCE_DRAFT_OPTIONS);
    const tripsCheck = parseNumericDraft(tripsDraft, TRIPS_DRAFT_OPTIONS);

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

  const distanceHandlers = createDraftFieldHandlers({
    draftValue: distanceDraft,
    options: DISTANCE_DRAFT_OPTIONS,
    setDraft: setDistanceDraft,
    setError: setDistanceError,
    onValidValue: (value) => setCalcInput((prev) => ({ ...prev, distanceKm: value })),
  });
  const tripsHandlers = createDraftFieldHandlers({
    draftValue: tripsDraft,
    options: TRIPS_DRAFT_OPTIONS,
    setDraft: setTripsDraft,
    setError: setTripsError,
    onValidValue: (value) => setCalcInput((prev) => ({ ...prev, tripsCount: value })),
  });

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
                onChange={(e) => {
                  const parsedMode = parseBaselineMode(e.target.value);
                  if (parsedMode) {
                    setCalcInput((prev) => ({ ...prev, baselineMode: parsedMode }));
                  }
                }}
                className="mt-1 w-full rounded-xl border border-slate-500 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:ring-offset-1"
              >
                {BASELINE_MODE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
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
                onChange={(e) => {
                  const parsedMode = parseAlternativeMode(e.target.value);
                  if (parsedMode) {
                    setCalcInput((prev) => ({ ...prev, alternativeMode: parsedMode }));
                  }
                }}
                className="mt-1 w-full rounded-xl border border-slate-500 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:ring-offset-1"
              >
                {ALTERNATIVE_MODE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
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
                min={DISTANCE_DRAFT_OPTIONS.min}
                max={DISTANCE_DRAFT_OPTIONS.max}
                inputMode="decimal"
                unitSuffix="km"
                onChange={distanceHandlers.onChange}
                onBlur={distanceHandlers.onBlur}
              />

              <ValidatedNumberField
                inputRef={tripsInputRef}
                id="trip-count-input"
                errorId="trip-count-error"
                label="Number of Trips"
                value={tripsDraft}
                error={tripsError}
                min={TRIPS_DRAFT_OPTIONS.min}
                max={TRIPS_DRAFT_OPTIONS.max}
                inputMode="numeric"
                onChange={tripsHandlers.onChange}
                onBlur={tripsHandlers.onBlur}
              />
            </div>
          </div>

          <EmissionsCalculationOutput calculationResult={calculationResult} />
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
