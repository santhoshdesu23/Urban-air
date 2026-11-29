'use client';

import React from 'react';
import { aggregateWeeklyImpactLog, getPersonalExposureExplanation } from '@/lib/impact/calculator';
import { AirQualityData } from '@/types/air-quality';
import { DailyPlan } from '@/types/planner';
import { usePrefersReducedMotion } from '@/hooks/use-prefers-reduced-motion';
import { ShieldCheck, TrendingDown, BarChart3, Calendar, Trash2, Table2 } from 'lucide-react';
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

/**
 * Derives personal exposure shield display state from the current daily plan and AQI reading.
 */
export function deriveExposureMetrics(
  dailyPlan: DailyPlan | null,
  airQuality: AirQualityData | null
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

/**
 * Summary metric cards for personal exposure timing, estimated CO2e avoided, and 7-day logs.
 */
export function ImpactSummaryGrid({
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

/**
 * Accessible numeric input field with inline validation error messaging.
 */
export function ValidatedNumberField({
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

/**
 * 7-day logged savings bar chart, accessible data table toggle, and clear-history trigger.
 */
export function WeeklyImpactSection({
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
  const prefersReducedMotion = usePrefersReducedMotion();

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
          <div className="h-full w-full" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={weeklyData}
                accessibilityLayer={false}
                margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
              >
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
                  isAnimationActive={!prefersReducedMotion}
                />
                <Bar
                  dataKey="exposure"
                  name="Est. Exposure Timing (hrs)"
                  fill="#1d4ed8"
                  radius={[6, 6, 0, 0]}
                  isAnimationActive={!prefersReducedMotion}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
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
