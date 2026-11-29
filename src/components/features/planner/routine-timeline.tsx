'use client';

import React, { useState } from 'react';
import { DailyPlan, DailyRoutineItem } from '@/types/planner';
import {
  CheckCircle,
  Circle,
  Clock,
  Shield,
  Leaf,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  RotateCcw,
} from 'lucide-react';

interface RoutineTimelineProps {
  plan: DailyPlan | null;
  onToggleComplete: (id: string) => void;
  onToggleSkip: (id: string) => void;
  onOpenProfile: () => void;
  onRegenerate: () => void;
}

function getRoutineCardContainerClass(completed: boolean, skipped: boolean): string {
  if (completed) {
    return 'border-emerald-300 bg-emerald-50/30';
  }
  if (skipped) {
    return 'border-dashed border-slate-500 bg-slate-100';
  }
  return 'border-slate-200/80 bg-white hover:border-slate-300';
}

function RoutineStepCard({
  item,
  isExpanded,
  onToggleComplete,
  onToggleSkip,
  onToggleExpand,
}: Readonly<{
  item: DailyRoutineItem;
  isExpanded: boolean;
  onToggleComplete: (id: string) => void;
  onToggleSkip: (id: string) => void;
  onToggleExpand: (id: string) => void;
}>) {
  return (
    <div
      className={`relative flex items-start gap-3 rounded-3xl border p-4 shadow-xs transition sm:gap-6 sm:p-5 ${getRoutineCardContainerClass(
        item.completed,
        item.skipped
      )}`}
    >
      {/* Step Marker Button */}
      <button
        type="button"
        onClick={() => onToggleComplete(item.id)}
        className={`relative z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-full border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1 ${
          item.completed
            ? 'border-emerald-700 bg-emerald-700 text-white'
            : 'border-slate-500 bg-white text-slate-700 hover:border-emerald-700 hover:text-emerald-800'
        }`}
        aria-label={`Mark ${item.title} as ${item.completed ? 'incomplete' : 'complete'}`}
      >
        {item.completed ? (
          <CheckCircle className="h-5 w-5" aria-hidden="true" />
        ) : (
          <Circle className="h-4 w-4" aria-hidden="true" />
        )}
      </button>

      {/* Main Card Content */}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-emerald-900 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
              {item.phaseTitle}
            </span>
            <span className="text-xs font-semibold text-slate-700">{item.timeSlot}</span>
            {item.skipped ? (
              <span className="rounded-md border border-slate-400 bg-slate-200 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-900">
                Skipped
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-slate-100 border border-slate-300 px-2 py-0.5 text-[10px] font-semibold text-slate-800">
              {item.estimatedCost}
            </span>
            <span className="rounded-md bg-slate-100 border border-slate-300 px-2 py-0.5 text-[10px] font-semibold text-slate-800">
              {item.difficulty}
            </span>
            <button
              type="button"
              onClick={() => onToggleSkip(item.id)}
              aria-pressed={item.skipped}
              className="min-h-[44px] sm:min-h-[32px] rounded-md border border-slate-500 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1"
            >
              {item.skipped ? 'Unskip' : 'Skip'}
            </button>
          </div>
        </div>

        {/* Title & Action */}
        <h3
          className={`mt-2 text-sm font-bold ${
            item.skipped ? 'text-slate-800 line-through' : 'text-slate-900'
          }`}
        >
          {item.title}
        </h3>
        <p className="mt-1 text-xs font-medium leading-relaxed text-slate-800">
          {item.recommendedAction}
        </p>

        {/* Expandable Reasons & Alternatives */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-slate-700">
            <strong className="text-slate-900">Reason:</strong> {item.reason}
          </span>

          <button
            type="button"
            onClick={() => onToggleExpand(item.id)}
            aria-expanded={isExpanded}
            className="flex min-h-[44px] sm:min-h-[32px] items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:text-emerald-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1"
          >
            {isExpanded ? (
              <>
                Less details <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              </>
            ) : (
              <>
                More details &amp; alternatives{' '}
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              </>
            )}
          </button>
        </div>

        {isExpanded ? (
          <div className="mt-3 rounded-2xl bg-slate-50 p-4 border border-slate-200/60 text-xs space-y-2">
            <div>
              <span className="font-semibold text-slate-800">AQI Context:</span>{' '}
              <span className="text-slate-600">{item.aqiContext}</span>
            </div>
            <div>
              <span className="font-semibold text-emerald-800">Personal Benefit:</span>{' '}
              <span className="text-slate-600">{item.personalBenefit}</span>
            </div>
            {item.environmentalBenefit ? (
              <div className="flex items-start gap-1">
                <Leaf className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <span className="font-semibold text-slate-800">Environmental Benefit:</span>{' '}
                  <span className="text-slate-600">{item.environmentalBenefit}</span>
                </div>
              </div>
            ) : null}

            {item.alternatives.length > 0 ? (
              <div className="pt-2 border-t border-slate-200">
                <span className="font-semibold text-slate-800">
                  Can&apos;t follow this recommendation? Try these alternatives:
                </span>
                <ul className="mt-1 list-disc pl-4 space-y-1 text-slate-600">
                  {item.alternatives.map((alt) => (
                    <li key={`${item.id}-alt-${alt}`}>{alt}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function RoutineTimeline({
  plan,
  onToggleComplete,
  onToggleSkip,
  onOpenProfile,
  onRegenerate,
}: Readonly<RoutineTimelineProps>) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [syncAnnouncement, setSyncAnnouncement] = useState('');

  if (!plan) {
    return (
      <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center text-slate-600">
        <Clock className="mx-auto h-8 w-8 text-slate-500" aria-hidden="true" />
        <p className="mt-2 text-sm font-semibold">Generating your personalized routine...</p>
      </div>
    );
  }

  const completedCount = plan.items.filter((i) => i.completed).length;
  const progressPercent =
    plan.items.length > 0 ? Math.round((completedCount / plan.items.length) * 100) : 0;
  const hasAvailableExposureEstimate =
    plan.aqiAtGeneration !== null &&
    plan.exposureHoursAvoided !== null &&
    Number.isFinite(plan.exposureHoursAvoided);

  const handleRegenerateClick = () => {
    onRegenerate();
    if (plan.aqiAtGeneration === null) {
      setSyncAnnouncement(
        'Routine re-synced using fallback guidance because live AQI data is unavailable.'
      );
      return;
    }
    setSyncAnnouncement(
      `Daily routine re-synced with AQI ${plan.aqiAtGeneration} (${plan.aqiCategoryAtGeneration}).`
    );
  };

  return (
    <div className="space-y-6">
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {syncAnnouncement}
      </div>
      {/* Top Banner / Controls */}
      <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-xs">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                Live Dynamic Routine
              </span>
              <span className="text-xs font-medium text-slate-700">
                Grounded in AQI:{' '}
                {plan.aqiAtGeneration === null
                  ? 'Data unavailable'
                  : `${plan.aqiAtGeneration} (${plan.aqiCategoryAtGeneration})`}
              </span>
            </div>
            <h2 className="mt-1 text-lg font-bold text-slate-900">
              Today&apos;s Air-Conscious Daily Schedule
            </h2>
            <p className="text-xs text-slate-600 max-w-2xl mt-1 leading-relaxed">
              {plan.overallSummary}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenProfile}
              className="flex items-center gap-1.5 rounded-xl border border-slate-500 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" /> Edit
              Preferences
            </button>
            <button
              type="button"
              onClick={handleRegenerateClick}
              className="flex items-center gap-1.5 rounded-xl border border-emerald-400 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-900 transition hover:bg-emerald-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Re-sync with AQI
            </button>
          </div>
        </div>

        {/* Progress & Exposure Shield Meter */}
        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 border-t border-slate-100 pt-4">
          <div>
            <div className="flex justify-between text-xs font-semibold text-slate-800">
              <span>Daily Routine Completion</span>
              <span>
                {completedCount} of {plan.items.length} completed ({progressPercent}%)
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Daily routine completion"
              aria-valuenow={progressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full border border-slate-400 bg-slate-100"
            >
              <div
                className="h-full rounded-full bg-emerald-700 transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          {hasAvailableExposureEstimate ? (
            <div className="flex items-center gap-3 rounded-2xl bg-teal-50/60 border border-teal-100 p-2.5">
              <div className="rounded-xl bg-teal-100 p-2 text-teal-800">
                <Shield className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-teal-800">
                  Estimated Exposure Timing Potential
                </div>
                <div className="text-xs text-teal-950 font-medium">
                  ~{plan.exposureHoursAvoided} est. hrs lower-exposure schedule if steps followed (
                  {completedCount}/{plan.items.length} completed; not a measured reduction).
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3 rounded-2xl bg-slate-50 border border-slate-200 p-2.5">
              <div className="rounded-xl bg-slate-200 p-2 text-slate-700">
                <Shield className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                  Personal Exposure Shield
                </div>
                <div className="text-xs text-slate-700 font-medium">
                  Unavailable — valid ambient AQI data is required to estimate routine exposure
                  timing.
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Routine Timeline Items */}
      <div className="relative space-y-4 before:absolute before:inset-0 before:left-[38px] before:h-full before:w-0.5 before:bg-slate-200 sm:before:left-[42px]">
        {plan.items.map((item) => (
          <RoutineStepCard
            key={item.id}
            item={item}
            isExpanded={expandedId === item.id}
            onToggleComplete={onToggleComplete}
            onToggleSkip={onToggleSkip}
            onToggleExpand={(id) => setExpandedId((prev) => (prev === id ? null : id))}
          />
        ))}
      </div>
    </div>
  );
}
