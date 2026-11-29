'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AirQualityData, AQIStandard } from '@/types/air-quality';
import { PRESET_LOCATIONS, PresetLocation } from '@/lib/air-quality/service';
import { getAQIColor, getStandardBreakdownEntry } from '@/lib/air-quality/standards';
import { ArrowLeftRight, AlertCircle, Loader2, MapPin } from 'lucide-react';

interface LocationComparisonProps {
  currentData: AirQualityData;
  activeStandard: AQIStandard;
}

function getIndexForStandard(
  data: AirQualityData,
  standard: AQIStandard
): { aqi: number | null; category: string } {
  const entry = getStandardBreakdownEntry(data.current, standard);
  return { aqi: entry.aqi, category: entry.category };
}

async function fetchCityComparisonData(
  preset: PresetLocation,
  signal: AbortSignal
): Promise<AirQualityData> {
  const url = `/api/air-quality?lat=${preset.latitude}&lon=${preset.longitude}&name=${encodeURIComponent(
    preset.name
  )}&country=${encodeURIComponent(preset.country)}`;
  const res = await fetch(url, { signal });
  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new Error(errJson.error ?? `HTTP ${res.status}`);
  }
  return (await res.json()) as AirQualityData;
}

function buildHotspotSummary(
  currentName: string,
  primaryAqi: number | null,
  comparedData: AirQualityData | null,
  comparedAqi: number | null
): string | null {
  if (!comparedData) return null;
  if (primaryAqi === null || comparedAqi === null) {
    return 'Direct numerical comparison unavailable because one location lacks sufficient index data.';
  }
  const diff = primaryAqi - comparedAqi;
  if (diff === 0) {
    return `Both ${currentName} and ${comparedData.location.name} currently record equal index levels (${primaryAqi}).`;
  }
  const hotspotName = diff > 0 ? currentName : comparedData.location.name;
  const lowerName = diff > 0 ? comparedData.location.name : currentName;
  return `Hotspot Alert: ${hotspotName} is ${Math.abs(diff)} index points higher than ${lowerName}. ${lowerName} shows comparatively lower modeled citywide air pollution right now (regional CAMS estimate, not street-level sensors).`;
}

function LocationSnapshotCard({
  title,
  category,
  badgeClass,
  textClass,
  aqi,
  dominantPollutant,
  pinClassName,
}: Readonly<{
  title: string;
  category: string;
  badgeClass: string;
  textClass: string;
  aqi: number | null;
  dominantPollutant: string | null;
  pinClassName: string;
}>) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-900">
          <MapPin className={`h-3.5 w-3.5 ${pinClassName}`} aria-hidden="true" />
          {title}
        </span>
        <span className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold ${badgeClass}`}>
          {category}
        </span>
      </div>
      <div className="mt-3 flex items-baseline justify-between">
        <span className={`text-3xl font-black ${textClass}`}>{aqi ?? 'N/A'}</span>
        <span className="text-xs text-slate-700">
          Dominant: <strong>{dominantPollutant ?? 'Unavailable'}</strong>
        </span>
      </div>
    </div>
  );
}

async function executeCityComparison(params: {
  selectedPreset: PresetLocation | undefined;
  abortRef: React.RefObject<AbortController | null>;
  setIsLoading: React.Dispatch<React.SetStateAction<boolean>>;
  setErrorText: React.Dispatch<React.SetStateAction<string | null>>;
  setComparedData: React.Dispatch<React.SetStateAction<AirQualityData | null>>;
}): Promise<void> {
  const { selectedPreset, abortRef, setIsLoading, setErrorText, setComparedData } = params;
  if (!selectedPreset) return;
  abortRef.current?.abort();
  const controller = new AbortController();
  abortRef.current = controller;

  setIsLoading(true);
  setErrorText(null);
  try {
    const data = await fetchCityComparisonData(selectedPreset, controller.signal);
    if (!controller.signal.aborted) {
      setComparedData(data);
    }
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === 'AbortError') return;
    setErrorText(
      err instanceof Error ? err.message : 'Unable to fetch comparison air quality right now.'
    );
  } finally {
    if (abortRef.current === controller) {
      setIsLoading(false);
    }
  }
}

function useCityComparison(candidates: PresetLocation[]) {
  const [selectedCityName, setSelectedCityName] = useState<string>(candidates[0]?.name ?? 'Mumbai');
  const [comparedData, setComparedData] = useState<AirQualityData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const controllerRef = abortRef;
    return () => {
      controllerRef.current?.abort();
    };
  }, []);

  const selectedPreset: PresetLocation | undefined =
    candidates.find((c) => c.name === selectedCityName) ?? candidates[0];

  const handleCompare = async () => {
    await executeCityComparison({
      selectedPreset,
      abortRef,
      setIsLoading,
      setErrorText,
      setComparedData,
    });
  };

  return {
    selectedPreset,
    setSelectedCityName,
    comparedData,
    isLoading,
    errorText,
    handleCompare,
  };
}

function formatComparisonStatusMessage(params: {
  isLoading: boolean;
  errorText: string | null;
  primaryName: string;
  primaryAqi: number | null;
  comparedData: AirQualityData | null;
  comparedAqi: number | null;
  selectedCityName: string | undefined;
}): string {
  if (params.isLoading) {
    return `Comparing ${params.primaryName} with ${params.selectedCityName ?? 'selected city'}...`;
  }
  if (params.errorText || !params.comparedData) {
    return '';
  }
  return `Comparison updated: ${params.primaryName} AQI ${params.primaryAqi ?? 'unavailable'} versus ${params.comparedData.location.name} AQI ${params.comparedAqi ?? 'unavailable'}.`;
}

function ComparedCityPanel({
  comparedData,
  comparedMetrics,
  comparedColor,
}: Readonly<{
  comparedData: AirQualityData | null;
  comparedMetrics: { aqi: number | null; category: string } | null;
  comparedColor: ReturnType<typeof getAQIColor> | null;
}>) {
  if (comparedData && comparedMetrics && comparedColor) {
    return (
      <LocationSnapshotCard
        title={comparedData.location.name}
        category={comparedMetrics.category}
        badgeClass={comparedColor.badgeClass}
        textClass={comparedColor.textClass}
        aqi={comparedMetrics.aqi}
        dominantPollutant={comparedData.current.dominantPollutant}
        pinClassName="text-slate-700"
      />
    );
  }
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50/50 p-4 text-center text-xs text-slate-600">
      <span>
        Select a city above and click &ldquo;Compare Cities&rdquo; to inspect side-by-side pollutant
        conditions.
      </span>
    </div>
  );
}

/**
 * Location Comparison & Hotspot Identification Card.
 * Fetches genuine Copernicus/Open-Meteo data on demand for a user-selected comparison city,
 * enabling users to identify pollution hotspots, dominant pollutant differences,
 * and locations with comparatively lower estimated pollution exposure.
 */
export function LocationComparison({
  currentData,
  activeStandard,
}: Readonly<LocationComparisonProps>) {
  const candidates = useMemo(
    () =>
      PRESET_LOCATIONS.filter(
        (loc) => loc.name.toLowerCase() !== currentData.location.name.toLowerCase()
      ),
    [currentData.location.name]
  );

  const { selectedPreset, setSelectedCityName, comparedData, isLoading, errorText, handleCompare } =
    useCityComparison(candidates);

  const primaryMetrics = getIndexForStandard(currentData, activeStandard);
  const primaryColor = getAQIColor(primaryMetrics.category);

  const comparedMetrics = comparedData ? getIndexForStandard(comparedData, activeStandard) : null;
  const comparedColor = comparedMetrics ? getAQIColor(comparedMetrics.category) : null;

  const hotspotSummary = useMemo(
    () =>
      buildHotspotSummary(
        currentData.location.name,
        primaryMetrics.aqi,
        comparedData,
        comparedMetrics?.aqi ?? null
      ),
    [comparedData, comparedMetrics?.aqi, primaryMetrics.aqi, currentData.location.name]
  );

  const comparisonStatusMessage = useMemo(
    () =>
      formatComparisonStatusMessage({
        isLoading,
        errorText,
        primaryName: currentData.location.name,
        primaryAqi: primaryMetrics.aqi,
        comparedData,
        comparedAqi: comparedMetrics?.aqi ?? null,
        selectedCityName: selectedPreset?.name,
      }),
    [
      comparedData,
      comparedMetrics?.aqi,
      currentData.location.name,
      errorText,
      isLoading,
      primaryMetrics.aqi,
      selectedPreset?.name,
    ]
  );

  return (
    <section
      aria-labelledby="location-comparison-heading"
      className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm"
    >
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {comparisonStatusMessage}
      </div>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-4">
        <div>
          <h2
            id="location-comparison-heading"
            className="text-base font-bold text-slate-900 flex items-center gap-2"
          >
            <ArrowLeftRight className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            City Hotspot Comparison
          </h2>
          <p className="text-xs text-slate-600">
            Compare {currentData.location.name} against another city using modeled CAMS readings to
            identify regional hotspots and dominant pollutants.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="compare-city-select" className="sr-only">
            Choose city to compare with {currentData.location.name}
          </label>
          <select
            id="compare-city-select"
            value={selectedPreset?.name ?? ''}
            onChange={(e) => setSelectedCityName(e.target.value)}
            className="rounded-xl border border-slate-500 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:ring-offset-1"
          >
            {candidates.map((city) => (
              <option key={city.name} value={city.name}>
                {city.name}, {city.country}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              void handleCompare();
            }}
            disabled={isLoading || !selectedPreset}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2 disabled:opacity-60"
          >
            {isLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
            Compare Cities
          </button>
        </div>
      </div>

      {errorText ? (
        <div
          role="alert"
          className="mt-4 flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-700" aria-hidden="true" />
          <span>{errorText}</span>
        </div>
      ) : null}

      <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
        <LocationSnapshotCard
          title={`${currentData.location.name} (Selected)`}
          category={primaryMetrics.category}
          badgeClass={primaryColor.badgeClass}
          textClass={primaryColor.textClass}
          aqi={primaryMetrics.aqi}
          dominantPollutant={currentData.current.dominantPollutant}
          pinClassName="text-emerald-700"
        />

        <ComparedCityPanel
          comparedData={comparedData}
          comparedMetrics={comparedMetrics}
          comparedColor={comparedColor}
        />
      </div>

      {hotspotSummary ? (
        <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-3 text-xs font-medium text-emerald-950">
          {hotspotSummary}
        </div>
      ) : null}
    </section>
  );
}
