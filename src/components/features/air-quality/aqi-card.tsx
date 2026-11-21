'use client';

import React from 'react';
import { ShieldAlert, Info, Clock, Radio, Flame, AlertTriangle, HelpCircle } from 'lucide-react';
import { AirQualityData, AQIStandard } from '@/types/air-quality';
import { getAQIColor, STANDARDS_INFO } from '@/lib/air-quality/standards';

interface AqiCardProps {
  data: AirQualityData;
  activeStandard: AQIStandard;
  onStandardChange: (std: AQIStandard) => void;
}

export function AqiCard({ data, activeStandard, onStandardChange }: AqiCardProps) {
  const current = data.current;
  const standardMeta = STANDARDS_INFO[activeStandard];

  // Pick index and category based on active standard safely
  let displayAqi: number | null = current.aqi;
  let displayCategory: string = current.category;
  let isAvailable = true;

  if (activeStandard === 'US_EPA') {
    displayAqi = current.standardBreakdown.usEpa.aqi;
    displayCategory = current.standardBreakdown.usEpa.category;
    isAvailable = Boolean(current.standardBreakdown.usEpa.isAvailable);
  } else if (activeStandard === 'EUROPEAN') {
    displayAqi = current.standardBreakdown.european.aqi;
    displayCategory = current.standardBreakdown.european.category;
    isAvailable = Boolean(current.standardBreakdown.european.isAvailable);
  } else {
    displayAqi = current.standardBreakdown.cpcb.aqi;
    displayCategory = current.standardBreakdown.cpcb.category;
    isAvailable = Boolean(current.standardBreakdown.cpcb.isSufficientData && displayAqi !== null);
  }

  const colorInfo = getAQIColor(displayCategory);

  // Last updated format
  const updatedDate = new Date(data.timestamp);
  const updatedTimeStr = !isNaN(updatedDate.getTime())
    ? updatedDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : 'Recent';

  return (
    <article
      className="relative overflow-hidden rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm transition-all sm:p-8"
      aria-labelledby="aqi-heading"
    >
      {/* Decorative subtle backdrop gradient based on AQI category */}
      <div
        className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full opacity-10 blur-3xl"
        style={{ backgroundColor: colorInfo.hex }}
        aria-hidden="true"
      />

      {/* Top Meta Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 text-xs text-slate-500">
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-1 font-semibold text-slate-900">
            <Radio className="h-3.5 w-3.5 text-emerald-600 animate-pulse" />
            {data.location.name}
          </span>
          <span>·</span>
          <span>{data.location.country}</span>
          <span className="hidden sm:inline">
            ({data.location.latitude.toFixed(2)}°N, {data.location.longitude.toFixed(2)}°E)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Measured vs Model estimate badge with exact domain provenance */}
          <span
            className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 border border-slate-200"
            title={data.modelMeta?.provenanceNote || current.sourceLabel || data.provider.modelInfo}
          >
            <Info className="h-3 w-3 text-slate-500" />
            {data.modelMeta?.domain === 'cams_global'
              ? 'Global CAMS model estimate · ~45 km grid · 3-hour native resolution · Hourly interpolated forecast'
              : data.modelMeta?.domain === 'cams_europe'
                ? 'European CAMS model estimate · ~11 km grid · 1-hour native resolution'
                : current.sourceLabel ||
                  (data.isModelEstimate
                    ? 'Model-Based Dispersion (CAMS)'
                    : 'Official Monitoring Station')}
          </span>

          {data.isStale && (
            <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800 border border-amber-200">
              <AlertTriangle className="h-3 w-3 text-amber-600" />
              Stale Data
            </span>
          )}

          <span className="flex items-center gap-1 text-[11px] text-slate-400">
            <Clock className="h-3 w-3" />
            Valid: {updatedTimeStr}
            {data.modelAgeMinutes !== undefined && data.modelAgeMinutes > 0 && (
              <span className="text-slate-400">({data.modelAgeMinutes}m ago)</span>
            )}
          </span>
        </div>
      </div>

      {/* Main AQI Section: 3-Second Comprehension */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center">
        {/* Left Col: Giant AQI Display & Category */}
        <div className="lg:col-span-5 flex flex-col justify-center">
          <div className="flex items-baseline gap-4">
            <span
              id="aqi-heading"
              className="text-6xl font-black tracking-tight sm:text-7xl font-sans"
              style={{ color: colorInfo.hex }}
              aria-label={
                isAvailable && displayAqi !== null
                  ? `Air Quality Index: ${displayAqi}`
                  : 'Air Quality Index unavailable'
              }
            >
              {isAvailable && displayAqi !== null ? displayAqi : 'N/A'}
            </span>
            <div className="flex flex-col">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Index Value
              </span>
              <span className="text-xs font-semibold text-slate-600">
                {activeStandard === 'EUROPEAN' ? 'Scale 1 to 6' : 'Scale 0 to 500'}
              </span>
            </div>
          </div>

          {/* Category Banner with Color & Accessible Text Label */}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <span
              className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-sm font-bold border shadow-xs"
              style={{
                backgroundColor: `${colorInfo.hex}15`,
                color: colorInfo.hex,
                borderColor: `${colorInfo.hex}40`,
              }}
            >
              {isAvailable ? (
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              ) : (
                <HelpCircle className="h-4 w-4" aria-hidden="true" />
              )}
              Category: {displayCategory}
            </span>

            {/* Dominant Pollutant Chip */}
            <span className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-800 border border-slate-200">
              <Flame className="h-3.5 w-3.5 text-orange-600" />
              Dominant: {current.dominantPollutant ? current.dominantPollutant : 'Data unavailable'}
            </span>
          </div>

          {/* Data Availability Warning if insufficient */}
          {!isAvailable && (
            <div className="mt-2 text-xs font-medium text-amber-800 bg-amber-50 rounded-lg p-2 border border-amber-200">
              {activeStandard === 'CPCB'
                ? 'Insufficient pollutant data to calculate CPCB AQI (requires at least 3 valid pollutants including PM2.5 or PM10 with adequate hourly coverage).'
                : 'Data unavailable for selected standard'}
            </div>
          )}

          {/* Standard Indicator */}
          <div className="mt-3 text-[11px] text-slate-500">
            Standard Displayed:{' '}
            <strong className="text-slate-800 font-semibold">{standardMeta.fullName}</strong>
            {activeStandard === 'CPCB' && current.averagingSummary && (
              <p className="mt-1 text-[10px] text-slate-400">{current.averagingSummary}</p>
            )}
          </div>
        </div>

        {/* Right Col: Health Advisory & Meaningful Explanation */}
        <div className="lg:col-span-7 flex flex-col justify-center rounded-2xl bg-slate-50/80 p-5 border border-slate-200/60">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600">
            <ShieldAlert className="h-4 w-4 text-emerald-700" />
            Immediate Action Advisory
          </div>
          <p className="mt-2 text-sm font-medium leading-relaxed text-slate-800">
            {current.cautiousAdvisory}
          </p>

          <div className="mt-3 border-t border-slate-200/60 pt-3 text-xs text-slate-600">
            <span className="font-semibold text-slate-700">Health Impact:</span>{' '}
            {current.healthImplication}
          </div>

          {/* Standard Compare Bar */}
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200/60 pt-3 text-[11px]">
            <span className="font-semibold text-slate-500">Cross-Standard Values:</span>
            <button
              type="button"
              onClick={() => onStandardChange('CPCB')}
              className={`rounded-md px-2 py-0.5 font-medium transition ${
                activeStandard === 'CPCB'
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              CPCB (India):{' '}
              {current.standardBreakdown.cpcb.aqi !== null
                ? `${current.standardBreakdown.cpcb.aqi} (${current.standardBreakdown.cpcb.category})`
                : 'Insufficient data'}
            </button>
            <button
              type="button"
              onClick={() => onStandardChange('US_EPA')}
              className={`rounded-md px-2 py-0.5 font-medium transition ${
                activeStandard === 'US_EPA'
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              US EPA:{' '}
              {current.standardBreakdown.usEpa.aqi !== null
                ? `${current.standardBreakdown.usEpa.aqi} (${current.standardBreakdown.usEpa.category})`
                : 'Data unavailable'}
            </button>
            <button
              type="button"
              onClick={() => onStandardChange('EUROPEAN')}
              className={`rounded-md px-2 py-0.5 font-medium transition ${
                activeStandard === 'EUROPEAN'
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              EAQI:{' '}
              {current.standardBreakdown.european.aqi !== null
                ? `${current.standardBreakdown.european.aqi} (${current.standardBreakdown.european.category})`
                : 'Data unavailable'}
            </button>
          </div>
        </div>
      </div>

      {/* Grounded Summary Footer */}
      <div className="mt-6 rounded-xl bg-emerald-50/60 border border-emerald-100 px-4 py-3 text-xs text-emerald-900">
        <span className="font-bold text-emerald-950">Atmospheric Summary: </span>
        {data.summaryText}
      </div>
    </article>
  );
}
