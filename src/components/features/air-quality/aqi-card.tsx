'use client';

import React from 'react';
import { ShieldAlert, Info, Clock, Radio, Flame, AlertTriangle, HelpCircle } from 'lucide-react';
import { AirQualityData, AQIStandard } from '@/types/air-quality';
import {
  getAQIColor,
  getStandardAdvisory,
  getStandardHealthImplication,
  STANDARDS_INFO,
} from '@/lib/air-quality/standards';

interface AqiCardProps {
  data: AirQualityData;
  activeStandard: AQIStandard;
  onStandardChange: (std: AQIStandard) => void;
}

function resolveStandardDisplayMetrics(
  current: AirQualityData['current'],
  activeStandard: AQIStandard
): { displayAqi: number | null; displayCategory: string; isAvailable: boolean } {
  if (activeStandard === 'US_EPA') {
    return {
      displayAqi: current.standardBreakdown.usEpa.aqi,
      displayCategory: current.standardBreakdown.usEpa.category,
      isAvailable: Boolean(current.standardBreakdown.usEpa.isAvailable),
    };
  }
  if (activeStandard === 'EUROPEAN') {
    return {
      displayAqi: current.standardBreakdown.european.aqi,
      displayCategory: current.standardBreakdown.european.category,
      isAvailable: Boolean(current.standardBreakdown.european.isAvailable),
    };
  }
  const cpcbAqi = current.standardBreakdown.cpcb.aqi;
  return {
    displayAqi: cpcbAqi,
    displayCategory: current.standardBreakdown.cpcb.category,
    isAvailable: Boolean(current.standardBreakdown.cpcb.isSufficientData && cpcbAqi !== null),
  };
}

function resolveModelOriginText(data: AirQualityData, current: AirQualityData['current']): string {
  if (data.modelMeta?.domain === 'cams_global') {
    return 'Global CAMS model estimate · ~45 km grid · 3-hour native resolution · Hourly interpolated forecast';
  }
  if (data.modelMeta?.domain === 'cams_europe') {
    return 'European CAMS model estimate · ~11 km grid · 1-hour native resolution';
  }
  if (current.sourceLabel && current.sourceLabel.length > 0) {
    return current.sourceLabel;
  }
  return data.isModelEstimate ? 'Model-Based Dispersion (CAMS)' : 'Official Monitoring Station';
}

function firstNonEmpty(...values: Array<string | undefined>): string {
  for (const v of values) {
    if (v && v.trim().length > 0) return v;
  }
  return '';
}

function formatUpdatedTime(timestamp: string): string {
  const updatedDate = new Date(timestamp);
  return Number.isNaN(updatedDate.getTime())
    ? 'Recent'
    : updatedDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatStandardComparisonValue(
  entry: Readonly<{ aqi: number | null; category: string }>,
  unavailableText: string
): string {
  return entry.aqi === null ? unavailableText : `${entry.aqi} (${entry.category})`;
}

function AqiTopMetaBar({
  location,
  provenanceTooltip,
  originLabel,
  isStale,
  updatedTimeStr,
  modelAgeMinutes,
}: Readonly<{
  location: AirQualityData['location'];
  provenanceTooltip: string;
  originLabel: string;
  isStale?: boolean;
  updatedTimeStr: string;
  modelAgeMinutes?: number;
}>) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 text-xs text-slate-600">
      <div className="flex items-center gap-2">
        <span className="flex items-center gap-1 font-semibold text-slate-900">
          <Radio
            className="h-3.5 w-3.5 text-emerald-700 motion-safe:animate-pulse"
            aria-hidden="true"
          />
          {location.name}
        </span>
        <span aria-hidden="true">·</span>
        <span>{location.country}</span>
        <span className="hidden sm:inline">
          ({location.latitude.toFixed(2)}°N, {location.longitude.toFixed(2)}°E)
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span
          className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 border border-slate-200"
          title={provenanceTooltip}
        >
          <Info className="h-3 w-3 text-slate-600" aria-hidden="true" />
          {originLabel}
        </span>

        {isStale ? (
          <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-900 border border-amber-300">
            <AlertTriangle className="h-3 w-3 text-amber-700" aria-hidden="true" />
            Stale Data
          </span>
        ) : null}

        <span className="flex items-center gap-1 text-[11px] text-slate-600">
          <Clock className="h-3 w-3" aria-hidden="true" />
          Valid: {updatedTimeStr}
          {modelAgeMinutes !== undefined && modelAgeMinutes > 0 ? (
            <span className="text-slate-600">({modelAgeMinutes}m ago)</span>
          ) : null}
        </span>
      </div>
    </div>
  );
}

function StandardUnavailableNotice({
  isAvailable,
  activeStandard,
  standardFullName,
}: Readonly<{
  isAvailable: boolean;
  activeStandard: AQIStandard;
  standardFullName: string;
}>) {
  if (isAvailable) {
    return null;
  }

  const message =
    activeStandard === 'CPCB'
      ? 'Insufficient pollutant data to calculate CPCB AQI (requires at least 3 valid pollutants including PM2.5 or PM10 with adequate hourly coverage).'
      : `Data unavailable for ${standardFullName}.`;

  return (
    <div
      role="status"
      className="mt-2 text-xs font-medium text-amber-900 bg-amber-50 rounded-lg p-2.5 border border-amber-300"
    >
      {message}
    </div>
  );
}

function StandardCompareBar({
  breakdown,
  activeStandard,
  onStandardChange,
}: Readonly<{
  breakdown: AirQualityData['current']['standardBreakdown'];
  activeStandard: AQIStandard;
  onStandardChange: (std: AQIStandard) => void;
}>) {
  const options: ReadonlyArray<{
    id: AQIStandard;
    label: string;
    entry: Readonly<{ aqi: number | null; category: string }>;
    unavailableText: string;
  }> = [
    {
      id: 'CPCB',
      label: 'CPCB (India)',
      entry: breakdown.cpcb,
      unavailableText: 'Insufficient data',
    },
    {
      id: 'US_EPA',
      label: 'US EPA',
      entry: breakdown.usEpa,
      unavailableText: 'Data unavailable',
    },
    {
      id: 'EUROPEAN',
      label: 'EAQI',
      entry: breakdown.european,
      unavailableText: 'Data unavailable',
    },
  ];

  return (
    <div
      className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200/80 pt-3 text-[11px]"
      role="group"
      aria-label="Compare values across air quality standards"
    >
      <span className="font-semibold text-slate-600">Cross-Standard Values:</span>
      {options.map((opt) => {
        const isSelected = activeStandard === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onStandardChange(opt.id)}
            aria-pressed={isSelected}
            className={`min-h-[32px] rounded-md px-3 py-1.5 font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1 ${
              isSelected
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-800 border border-slate-300 hover:bg-slate-100'
            }`}
          >
            {opt.label}: {formatStandardComparisonValue(opt.entry, opt.unavailableText)}
          </button>
        );
      })}
    </div>
  );
}

export function AqiCard({ data, activeStandard, onStandardChange }: Readonly<AqiCardProps>) {
  const current = data.current;
  const standardMeta = STANDARDS_INFO[activeStandard];
  const { displayAqi, displayCategory, isAvailable } = resolveStandardDisplayMetrics(
    current,
    activeStandard
  );

  const colorInfo = getAQIColor(displayCategory);
  const advisoryText = getStandardAdvisory(
    activeStandard,
    displayCategory,
    current.dominantPollutant,
    current.cautiousAdvisory
  );
  const healthImplicationText = getStandardHealthImplication(
    activeStandard,
    displayCategory,
    current.healthImplication
  );

  const updatedTimeStr = formatUpdatedTime(data.timestamp);
  const provenanceTooltip = firstNonEmpty(
    data.modelMeta?.provenanceNote,
    current.sourceLabel,
    data.provider.modelInfo
  );
  const originLabel = resolveModelOriginText(data, current);
  const resolvedDisplayValue = isAvailable && displayAqi !== null ? displayAqi : null;

  return (
    <article
      className="relative overflow-hidden rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm transition-all sm:p-8"
      aria-labelledby="aqi-heading"
    >
      <div
        className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full opacity-10 blur-3xl"
        style={{ backgroundColor: colorInfo.hex }}
        aria-hidden="true"
      />

      <AqiTopMetaBar
        location={data.location}
        provenanceTooltip={provenanceTooltip}
        originLabel={originLabel}
        isStale={data.isStale}
        updatedTimeStr={updatedTimeStr}
        modelAgeMinutes={data.modelAgeMinutes}
      />

      {/* Main AQI Section: 3-Second Comprehension */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center">
        {/* Left Col: AQI Display & Category */}
        <div className="lg:col-span-5 flex flex-col justify-center">
          <div className="flex items-baseline gap-4">
            <span
              id="aqi-heading"
              className={`text-6xl font-black tracking-tight sm:text-7xl font-sans ${colorInfo.textClass}`}
              aria-label={
                resolvedDisplayValue === null
                  ? 'Air Quality Index unavailable'
                  : `Air Quality Index: ${resolvedDisplayValue}`
              }
            >
              {resolvedDisplayValue ?? 'N/A'}
            </span>
            <div className="flex flex-col">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Index Value
              </span>
              <span className="text-xs font-semibold text-slate-700">
                {activeStandard === 'EUROPEAN' ? 'Scale 1 to 6' : 'Scale 0 to 500'}
              </span>
            </div>
          </div>

          {/* Category Banner with Color & Accessible Text Label */}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <span
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-sm font-bold border shadow-xs ${colorInfo.badgeClass}`}
            >
              {isAvailable ? (
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              ) : (
                <HelpCircle className="h-4 w-4" aria-hidden="true" />
              )}
              Category: {displayCategory}
            </span>

            <span className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-800 border border-slate-200">
              <Flame className="h-3.5 w-3.5 text-orange-700" aria-hidden="true" />
              Dominant: {current.dominantPollutant ?? 'Data unavailable'}
            </span>
          </div>

          <StandardUnavailableNotice
            isAvailable={isAvailable}
            activeStandard={activeStandard}
            standardFullName={standardMeta.fullName}
          />

          <div className="mt-3 text-[11px] text-slate-600">
            Standard Displayed:{' '}
            <strong className="text-slate-900 font-semibold">{standardMeta.fullName}</strong>
            {activeStandard === 'CPCB' && Boolean(current.averagingSummary) ? (
              <p className="mt-1 text-[11px] text-slate-600">{current.averagingSummary}</p>
            ) : null}
          </div>
        </div>

        {/* Right Col: Standard-Aligned Health Advisory */}
        <div className="lg:col-span-7 flex flex-col justify-center rounded-2xl bg-slate-50/80 p-5 border border-slate-200/80">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
            <ShieldAlert className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            Immediate Action Advisory ({standardMeta.standard.replace('_', ' ')})
          </div>
          <p className="mt-2 text-sm font-medium leading-relaxed text-slate-900">{advisoryText}</p>

          <div className="mt-3 border-t border-slate-200/80 pt-3 text-xs text-slate-700">
            <span className="font-semibold text-slate-900">Health Impact:</span>{' '}
            {healthImplicationText}
          </div>

          <StandardCompareBar
            breakdown={current.standardBreakdown}
            activeStandard={activeStandard}
            onStandardChange={onStandardChange}
          />
        </div>
      </div>

      {/* Grounded Summary Footer */}
      <div className="mt-6 rounded-xl bg-emerald-50/70 border border-emerald-200 px-4 py-3 text-xs text-emerald-950">
        <span className="font-bold">Atmospheric Summary: </span>
        {data.summaryText}
      </div>
    </article>
  );
}
