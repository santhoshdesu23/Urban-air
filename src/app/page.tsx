'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useAirQuality, usePlanner } from '@/lib/context/app-context';
import { AqiCard } from '@/components/features/air-quality/aqi-card';
import { PollutantGrid } from '@/components/features/air-quality/pollutant-grid';
import { HourlyChart } from '@/components/features/air-quality/hourly-chart';
import { DailyOutlook } from '@/components/features/air-quality/daily-outlook';
import { LocationComparison } from '@/components/features/air-quality/location-comparison';
import { RoutineTimeline } from '@/components/features/planner/routine-timeline';
import { ProfileModal } from '@/components/features/planner/profile-modal';
import { Sparkles, ArrowRight, Home, TrendingDown, Loader2, AlertCircle } from 'lucide-react';

function DashboardRoutineSection() {
  const { dailyPlan, profile, toggleRoutineComplete, toggleRoutineSkip, regeneratePlan } =
    usePlanner();
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);

  return (
    <>
      <section aria-labelledby="daily-routine-teaser-heading" className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 id="daily-routine-teaser-heading" className="text-lg font-bold text-slate-900">
              Personalized Air-Conscious Routine
            </h2>
            <p className="text-xs text-slate-600">
              Tailored for your {profile.lifestyle.replace('_', ' ')} lifestyle and{' '}
              {profile.transport.replace('_', ' ')} commute.
            </p>
          </div>
          <Link
            href="/planner"
            className="flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-bold text-emerald-800 hover:text-emerald-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1"
          >
            Full Planner <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>

        <RoutineTimeline
          plan={dailyPlan}
          onToggleComplete={toggleRoutineComplete}
          onToggleSkip={toggleRoutineSkip}
          onOpenProfile={() => setIsProfileModalOpen(true)}
          onRegenerate={regeneratePlan}
        />
      </section>

      {isProfileModalOpen ? <ProfileModal onClose={() => setIsProfileModalOpen(false)} /> : null}
    </>
  );
}

export default function DashboardPage() {
  const { airQuality, isLoadingAqi, aqiError, activeStandard, setActiveStandard } = useAirQuality();

  if (isLoadingAqi && !airQuality) {
    return (
      <div
        role="status"
        className="flex min-h-[50vh] flex-col items-center justify-center text-center"
      >
        <Loader2
          className="h-10 w-10 motion-safe:animate-spin text-emerald-700"
          aria-hidden="true"
        />
        <h1 className="mt-4 text-base font-bold text-slate-800">
          Retrieving Copernicus Atmospheric Data...
        </h1>
        <p className="mt-1 text-xs text-slate-600">
          Calculating CPCB and international pollutant sub-indices for your location.
        </p>
      </div>
    );
  }

  if (aqiError && !airQuality) {
    return (
      <div
        role="alert"
        className="rounded-3xl border border-rose-300 bg-rose-50/80 p-8 text-center"
      >
        <AlertCircle className="mx-auto h-8 w-8 text-rose-700" aria-hidden="true" />
        <h1 className="mt-2 text-base font-bold text-rose-900">
          Unable to Retrieve Live Air Quality Data
        </h1>
        <p className="mt-1 text-xs text-rose-800">{aqiError}</p>
        <p className="mt-3 text-xs text-slate-700">
          Please check your network connection or choose another city from the location selector.
        </p>
      </div>
    );
  }

  if (!airQuality) {
    return (
      <div className="py-12 text-center">
        <h1 className="text-xl font-bold text-slate-900">BreatheWise Air Quality Dashboard</h1>
      </div>
    );
  }

  return (
    <div className="space-y-10">
      <h1 className="sr-only">
        Air Quality Overview for {airQuality.location.name}, {airQuality.location.country}
      </h1>
      {/* 1. Main AQI Overview (Module A) */}
      <AqiCard
        data={airQuality}
        activeStandard={activeStandard}
        onStandardChange={setActiveStandard}
      />

      {/* 2. Pollutant Breakdown Grid */}
      <PollutantGrid
        pollutants={airQuality.current.pollutants}
        dominantPollutant={airQuality.current.dominantPollutant}
      />

      {/* 3. Hourly Forecast & Risk Trend */}
      <HourlyChart
        hourly={airQuality.forecast.hourly}
        bestWindow={airQuality.forecast.bestOutdoorWindow}
        highestRisk={airQuality.forecast.highestRiskPeriod}
      />

      {/* 4. 5-Day Outlook */}
      <DailyOutlook daily={airQuality.forecast.daily} />

      {/* 5. Regional Hotspot & City Comparison */}
      <LocationComparison currentData={airQuality} activeStandard={activeStandard} />

      {/* 6. Personalized Daily Routine Teaser (Module B) */}
      <DashboardRoutineSection />

      {/* 6. Quick Cross-Module Action Cards (Indoor, Impact, AI Assistant) */}
      <section aria-labelledby="explore-modules-heading">
        <h2 id="explore-modules-heading" className="sr-only">
          Explore BreatheWise Tools
        </h2>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {/* Indoor Air Intelligence Card */}
          <Link
            href="/indoor-air"
            className="group flex flex-col justify-between rounded-3xl border border-slate-300 bg-white p-6 shadow-xs transition hover:border-emerald-700 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
          >
            <div>
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-teal-50 text-teal-800 group-hover:bg-teal-700 group-hover:text-white transition">
                <Home className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-sm font-bold text-slate-900 group-hover:text-emerald-900 transition">
                Indoor Air Sanctuary
              </h3>
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                Interactive HEPA filtration sizing, smart ventilation flushes, and zero-cost habits
                to keep indoor air clean.
              </p>
            </div>
            <span className="mt-4 inline-flex items-center gap-1 text-xs font-bold text-teal-800">
              Open Indoor Guide{' '}
              <ArrowRight
                className="h-3.5 w-3.5 group-hover:translate-x-1 transition"
                aria-hidden="true"
              />
            </span>
          </Link>

          {/* Avoided Emissions & Impact */}
          <Link
            href="/impact"
            className="group flex flex-col justify-between rounded-3xl border border-slate-300 bg-white p-6 shadow-xs transition hover:border-emerald-700 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
          >
            <div>
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-800 group-hover:bg-emerald-700 group-hover:text-white transition">
                <TrendingDown className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-sm font-bold text-slate-900 group-hover:text-emerald-900 transition">
                Direct Impact Engine
              </h3>
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                Calculate kilograms of CO₂e avoided from cleaner transit with transparent
                mathematical formulas and DEFRA factors.
              </p>
            </div>
            <span className="mt-4 inline-flex items-center gap-1 text-xs font-bold text-emerald-800">
              View Impact Engine{' '}
              <ArrowRight
                className="h-3.5 w-3.5 group-hover:translate-x-1 transition"
                aria-hidden="true"
              />
            </span>
          </Link>

          {/* GenAI Assistant Entry Point */}
          <Link
            href="/assistant"
            className="group flex flex-col justify-between rounded-3xl border border-emerald-300 bg-gradient-to-br from-emerald-50/50 to-teal-50/50 p-6 shadow-xs transition hover:border-emerald-700 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
          >
            <div>
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-700 text-white shadow-xs">
                <Sparkles className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-sm font-bold text-slate-900 group-hover:text-emerald-900 transition">
                GenAI Environmental Advisor
              </h3>
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                Ask questions on running safely, opening windows, and protecting vulnerable children
                during severe winter smog.
              </p>
            </div>
            <span className="mt-4 inline-flex items-center gap-1 text-xs font-bold text-emerald-800">
              Chat with Advisor{' '}
              <ArrowRight
                className="h-3.5 w-3.5 group-hover:translate-x-1 transition"
                aria-hidden="true"
              />
            </span>
          </Link>
        </div>
      </section>
    </div>
  );
}
