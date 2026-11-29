'use client';

import React, { useMemo, useState } from 'react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from 'recharts';
import { HourlyForecastPoint } from '@/types/air-quality';
import { AlertTriangle, TrendingUp, Sun, HelpCircle, Table2 } from 'lucide-react';
import { usePrefersReducedMotion } from '@/hooks/use-prefers-reduced-motion';

interface HourlyChartProps {
  hourly: HourlyForecastPoint[];
  bestWindow: {
    start: string;
    end: string;
    aqi: number;
    recommendation: string;
  } | null;
  highestRisk: {
    start: string;
    end: string;
    aqi: number;
    pollutant?: string | null;
    warning: string;
  } | null;
}

interface ChartDatum {
  timeKey: string;
  time: string;
  cpcbAqi: number | null;
  pm25: number | null;
  pm10: number | null;
  dominant: string | null;
  isOutdoorOk: boolean | null;
  isNativeModelStep?: boolean;
  isInterpolated?: boolean;
}

function getOutdoorStatusMeta(
  isOutdoorOk: boolean | null,
  unavailableText: string
): { label: string; colorClass: string } {
  if (isOutdoorOk === true) {
    return { label: 'Favorable', colorClass: 'text-emerald-800' };
  }
  if (isOutdoorOk === false) {
    return { label: 'Elevated Risk', colorClass: 'text-rose-800' };
  }
  return { label: unavailableText, colorClass: 'text-slate-600' };
}

function CustomTooltip({
  active,
  payload,
  label,
}: Readonly<{
  active?: boolean;
  payload?: Array<{ payload: ChartDatum }>;
  label?: string;
}>) {
  const firstEntry = payload?.[0];
  if (!active || !firstEntry) return null;

  const data = firstEntry.payload;
  const aqiDisplay = data.cpcbAqi ?? 'Forecast unavailable';
  const statusMeta = getOutdoorStatusMeta(data.isOutdoorOk, 'Data unavailable');

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-md text-xs">
      <div className="font-bold text-slate-900 border-b border-slate-100 pb-1 flex justify-between gap-4">
        <span>Time: {label}</span>
        <span className={`font-semibold ${statusMeta.colorClass}`}>{statusMeta.label}</span>
      </div>
      <div className="mt-2 space-y-1">
        <div className="flex justify-between gap-4">
          <span className="text-slate-600">CPCB AQI:</span>
          <strong className="text-slate-900">{aqiDisplay}</strong>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-slate-600">PM2.5:</span>
          <span>{data.pm25 === null ? 'N/A' : `${data.pm25} µg/m³`}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-slate-600">PM10:</span>
          <span>{data.pm10 === null ? 'N/A' : `${data.pm10} µg/m³`}</span>
        </div>
        <div className="flex justify-between gap-4 text-[11px] pt-1 border-t border-slate-100 text-slate-600">
          <span>Dominant: {data.dominant ?? 'N/A'}</span>
          <span>{data.isNativeModelStep ? 'Native 3h Step' : 'Interpolated Hour'}</span>
        </div>
      </div>
    </div>
  );
}

function selectHourlyForecastSlice(
  hourly: HourlyForecastPoint[],
  forecastHorizon: 24 | 48
): ChartDatum[] {
  const firstPoint = hourly[0];
  const firstPtEpoch =
    firstPoint && typeof firstPoint.timeEpochMs === 'number' ? firstPoint.timeEpochMs : null;
  const horizonMs = forecastHorizon * 3600000;

  const filteredPoints =
    firstPtEpoch === null
      ? hourly.slice(0, forecastHorizon)
      : hourly.filter((pt) =>
          typeof pt.timeEpochMs === 'number'
            ? pt.timeEpochMs >= firstPtEpoch && pt.timeEpochMs <= firstPtEpoch + horizonMs
            : true
        );

  return filteredPoints.map((pt) => ({
    timeKey: pt.time,
    time: pt.hourFormatted,
    cpcbAqi: pt.cpcbAqi,
    pm25: pt.pm25,
    pm10: pt.pm10,
    dominant: pt.dominantPollutant,
    isOutdoorOk: pt.isFavorableForOutdoor,
    isNativeModelStep: pt.isNativeModelStep,
    isInterpolated: pt.isInterpolated,
  }));
}

function ForecastRiskCallouts({
  bestWindow,
  highestRisk,
}: Readonly<{
  bestWindow: HourlyChartProps['bestWindow'];
  highestRisk: HourlyChartProps['highestRisk'];
}>) {
  return (
    <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
      {bestWindow ? (
        <div className="flex items-start gap-3 rounded-2xl bg-emerald-50/70 border border-emerald-200/80 p-3.5">
          <div className="rounded-xl bg-emerald-100 p-2 text-emerald-800">
            <Sun className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-900">
              Optimal Outdoor Window ({bestWindow.start} - {bestWindow.end})
            </span>
            <p className="text-xs text-emerald-950 mt-0.5 leading-snug">
              {bestWindow.recommendation} (Est. AQI: ~{bestWindow.aqi})
            </p>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-2xl bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-600">
          <HelpCircle className="h-4 w-4 text-slate-500 shrink-0" aria-hidden="true" />
          <span>Optimal outdoor window unavailable due to insufficient forecast data.</span>
        </div>
      )}

      {highestRisk ? (
        <div className="flex items-start gap-3 rounded-2xl bg-rose-50/70 border border-rose-200/80 p-3.5">
          <div className="rounded-xl bg-rose-100 p-2 text-rose-800">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-rose-900">
              Peak Hazard Window ({highestRisk.start} - {highestRisk.end})
            </span>
            <p className="text-xs text-rose-950 mt-0.5 leading-snug">
              {highestRisk.warning} (Est. AQI: ~{highestRisk.aqi})
            </p>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-2xl bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-600">
          <HelpCircle className="h-4 w-4 text-slate-500 shrink-0" aria-hidden="true" />
          <span>Peak hazard window unavailable due to insufficient forecast data.</span>
        </div>
      )}
    </div>
  );
}

function HourlyForecastTable({
  displayData,
}: Readonly<{
  displayData: ReturnType<typeof selectHourlyForecastSlice>;
}>) {
  return (
    <div
      id="hourly-forecast-table"
      className="mt-5 max-h-72 overflow-auto rounded-2xl border border-slate-200"
    >
      <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
        <caption className="sr-only">
          Hourly CPCB AQI and particulate concentration forecast table
        </caption>
        <thead className="sticky top-0 bg-slate-50 text-slate-700">
          <tr>
            <th scope="col" className="px-3 py-2 font-bold">
              Time
            </th>
            <th scope="col" className="px-3 py-2 font-bold">
              CPCB AQI
            </th>
            <th scope="col" className="px-3 py-2 font-bold">
              PM2.5 (µg/m³)
            </th>
            <th scope="col" className="px-3 py-2 font-bold">
              PM10 (µg/m³)
            </th>
            <th scope="col" className="px-3 py-2 font-bold">
              Dominant
            </th>
            <th scope="col" className="px-3 py-2 font-bold">
              Outdoor Status
            </th>
            <th scope="col" className="px-3 py-2 font-bold">
              Model Resolution
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 bg-white text-slate-800">
          {displayData.length === 0 ? (
            <tr>
              <td colSpan={7} className="px-3 py-6 text-center text-slate-600">
                No hourly forecast entries are available for this horizon right now.
              </td>
            </tr>
          ) : (
            displayData.map((row) => (
              <tr key={row.timeKey} className="hover:bg-slate-50">
                <td className="px-3 py-2 font-semibold">{row.time}</td>
                <td className="px-3 py-2">{row.cpcbAqi ?? 'Unavailable'}</td>
                <td className="px-3 py-2">{row.pm25 ?? 'N/A'}</td>
                <td className="px-3 py-2">{row.pm10 ?? 'N/A'}</td>
                <td className="px-3 py-2">{row.dominant ?? 'N/A'}</td>
                <td className="px-3 py-2">
                  {getOutdoorStatusMeta(row.isOutdoorOk, 'Unavailable').label}
                </td>
                <td className="px-3 py-2">
                  {row.isNativeModelStep ? 'Native 3h Step' : 'Interpolated Hour'}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export function HourlyChart({ hourly, bestWindow, highestRisk }: Readonly<HourlyChartProps>) {
  const [forecastHorizon, setForecastHorizon] = useState<24 | 48>(24);
  const [showDataTable, setShowDataTable] = useState(false);
  const prefersReducedMotion = usePrefersReducedMotion();

  const { displayData, maxAqi, hasAnyValidPoints } = useMemo(() => {
    const mapped = selectHourlyForecastSlice(hourly ?? [], forecastHorizon);
    const validAqis = mapped
      .map((d) => d.cpcbAqi)
      .filter((v): v is number => v !== null && !Number.isNaN(v));

    return {
      displayData: mapped,
      maxAqi: validAqis.length > 0 ? Math.max(...validAqis, 150) : 200,
      hasAnyValidPoints: validAqis.length > 0,
    };
  }, [hourly, forecastHorizon]);

  const accessibleSummary = useMemo(() => {
    const parts = [
      `Showing ${displayData.length} forecast intervals over ${forecastHorizon}h (CPCB NAQI scale).`,
    ];
    if (bestWindow) {
      parts.push(
        `Optimal outdoor window: ${bestWindow.start} to ${bestWindow.end} (Est. AQI ~${bestWindow.aqi}).`
      );
    }
    if (highestRisk) {
      parts.push(
        `Peak hazard window: ${highestRisk.start} to ${highestRisk.end} (Est. AQI ~${highestRisk.aqi}).`
      );
    }
    return parts.join(' ');
  }, [displayData.length, forecastHorizon, bestWindow, highestRisk]);

  return (
    <section
      aria-labelledby="hourly-forecast-heading"
      className="mt-8 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-4">
        <div>
          <h2
            id="hourly-forecast-heading"
            className="text-base font-bold text-slate-900 flex items-center gap-2"
          >
            <TrendingUp className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            Atmospheric Hourly Forecast & Risk Trend (CPCB Scale)
          </h2>
          <p className="text-xs text-slate-600">
            Continuously modelled hourly dispersion data from Copernicus CAMS. Gaps represent
            unavailable forecast hours.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* 24h vs 48h Toggle */}
          <div
            className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs"
            role="group"
            aria-label="Forecast time horizon"
          >
            <button
              type="button"
              onClick={() => setForecastHorizon(24)}
              aria-pressed={forecastHorizon === 24}
              className={`min-h-[32px] rounded-lg px-3 py-1.5 font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1 ${
                forecastHorizon === 24
                  ? 'bg-white text-emerald-800 shadow-xs'
                  : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              Next 24 Hours
            </button>
            <button
              type="button"
              onClick={() => setForecastHorizon(48)}
              aria-pressed={forecastHorizon === 48}
              className={`min-h-[32px] rounded-lg px-3 py-1.5 font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1 ${
                forecastHorizon === 48
                  ? 'bg-white text-emerald-800 shadow-xs'
                  : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              48 Hours
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowDataTable((prev) => !prev)}
            aria-expanded={showDataTable}
            aria-controls="hourly-forecast-table"
            className="inline-flex min-h-[32px] items-center gap-1.5 rounded-xl border border-slate-500 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1"
          >
            <Table2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
            {showDataTable ? 'Hide Data Table' : 'View Data Table'}
          </button>
        </div>
      </div>

      {/* Screen-reader friendly summary */}
      <p className="sr-only">{accessibleSummary}</p>

      {/* Strategic Risk Callouts */}
      <ForecastRiskCallouts bestWindow={bestWindow} highestRisk={highestRisk} />

      {/* Chart Visualizer */}
      <div className="mt-6 h-64 w-full" role="img" aria-label={accessibleSummary}>
        {hasAnyValidPoints ? (
          <div className="h-full w-full" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={displayData}
                accessibilityLayer={false}
                margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="aqiGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#047857" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#047857" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis
                  dataKey="time"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 11, fill: '#475569' }}
                  interval="preserveStartEnd"
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 11, fill: '#475569' }}
                  domain={[0, Math.ceil(maxAqi * 1.15)]}
                />
                <Tooltip content={<CustomTooltip />} />
                <ReferenceLine
                  y={100}
                  stroke="#3f6212"
                  strokeDasharray="4 4"
                  label={{
                    value: 'CPCB Satisfactory (100)',
                    position: 'insideTopRight',
                    fill: '#3f6212',
                    fontSize: 10,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="cpcbAqi"
                  stroke="#047857"
                  strokeWidth={2.5}
                  fillOpacity={1}
                  fill="url(#aqiGradient)"
                  connectNulls={false}
                  isAnimationActive={!prefersReducedMotion}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center rounded-2xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-600 p-6">
            <HelpCircle className="h-6 w-6 text-slate-500 mb-2" aria-hidden="true" />
            <span className="font-semibold text-slate-800">Forecast unavailable</span>
            <span>
              Insufficient pollutant readings in the atmospheric forecast to plot hourly trend.
            </span>
          </div>
        )}
      </div>

      {/* Expandable Accessible Data Table */}
      {showDataTable ? <HourlyForecastTable displayData={displayData} /> : null}
    </section>
  );
}
