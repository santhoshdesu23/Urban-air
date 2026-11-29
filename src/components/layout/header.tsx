'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Wind, MapPin, RefreshCw, Menu, X, Sparkles } from 'lucide-react';
import { useAirQuality } from '@/lib/context/app-context';
import { LocationModal } from '../features/location/location-modal';
import type { AQIStandard } from '@/types/air-quality';

const NAV_LINKS: Array<{ href: string; label: string; highlight?: boolean }> = [
  { href: '/', label: 'Overview' },
  { href: '/planner', label: 'Daily Planner' },
  { href: '/indoor-air', label: 'Indoor Air' },
  { href: '/sustainable-choices', label: 'Sustainable Choices' },
  { href: '/impact', label: 'Impact Tracker' },
  { href: '/community', label: 'Community' },
  { href: '/assistant', label: 'AI Assistant', highlight: true },
];

const HEADER_STANDARDS: Array<{
  key: AQIStandard;
  label: string;
  title: string;
  visibilityClass?: string;
}> = [
  {
    key: 'CPCB',
    label: 'CPCB (India)',
    title: 'Indian Central Pollution Control Board (CPCB) Standard',
  },
  {
    key: 'US_EPA',
    label: 'US EPA',
    title: 'United States EPA AQI Standard',
  },
  {
    key: 'EUROPEAN',
    label: 'EAQI',
    title: 'European Air Quality Index (EAQI)',
    visibilityClass: 'hidden sm:inline-flex items-center',
  },
];

function StandardSelectorBar({
  activeStandard,
  onSelect,
}: Readonly<{
  activeStandard: AQIStandard;
  onSelect: (std: AQIStandard) => void;
}>) {
  return (
    <div
      className="flex flex-wrap items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs"
      role="group"
      aria-label="Select air quality standard"
    >
      {HEADER_STANDARDS.map(({ key, label, title, visibilityClass }) => {
        const isActive = activeStandard === key;
        return (
          <button
            key={key}
            type="button"
            onClick={() => onSelect(key)}
            aria-pressed={isActive}
            className={`${visibilityClass ?? 'inline-flex items-center'} min-h-[32px] rounded-md px-2.5 py-1.5 font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1 ${
              isActive
                ? 'bg-white text-emerald-800 shadow-sm'
                : 'text-slate-700 hover:text-slate-900'
            }`}
            title={title}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

function MobileNavDrawer({
  pathname,
  onNavigate,
}: Readonly<{
  pathname: string;
  onNavigate: () => void;
}>) {
  return (
    <div
      id="mobile-navigation-drawer"
      className="xl:hidden border-t border-slate-200 bg-white px-4 py-3 shadow-lg"
    >
      <nav className="flex flex-col gap-1.5" aria-label="Mobile Navigation">
        {NAV_LINKS.map((link) => {
          const isActive = pathname === link.href;
          return (
            <Link
              key={link.href}
              href={link.href}
              onClick={onNavigate}
              aria-current={isActive ? 'page' : undefined}
              className={`flex min-h-[40px] items-center justify-between rounded-lg px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1 ${
                isActive
                  ? 'bg-emerald-50 text-emerald-800 font-semibold'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span className="flex items-center gap-2">
                {link.highlight ? (
                  <Sparkles className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                ) : null}
                {link.label}
              </span>
              {isActive ? (
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" aria-hidden="true" />
              ) : null}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

function HeaderTopBanner() {
  return (
    <div className="bg-slate-900 px-3 py-1 text-[11px] text-slate-300 sm:px-4 sm:py-1.5 sm:text-xs">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-0.5">
        <div className="flex items-center gap-2">
          <span
            className="inline-flex h-2 w-2 shrink-0 rounded-full bg-emerald-400 motion-safe:animate-pulse"
            aria-hidden="true"
          />
          <span className="font-medium text-slate-100">Modeled Atmospheric Intelligence</span>
          <span className="hidden sm:inline text-slate-300">
            | Copernicus CAMS &amp; Open-Meteo
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden sm:inline text-[11px] text-slate-300">
            Model-Based Dispersion
          </span>
          <span className="rounded bg-emerald-950 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300 border border-emerald-700">
            Vercel Serverless
          </span>
        </div>
      </div>
    </div>
  );
}

function DesktopNav({ pathname }: Readonly<{ pathname: string }>) {
  return (
    <nav
      className="hidden xl:flex flex-wrap items-center gap-0.5 2xl:gap-1"
      aria-label="Main Navigation"
    >
      {NAV_LINKS.map((link) => {
        const isActive = pathname === link.href;
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={isActive ? 'page' : undefined}
            className={`whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1 2xl:px-2.5 ${
              isActive
                ? 'bg-emerald-50 text-emerald-800 font-semibold'
                : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950'
            } ${link.highlight ? 'text-emerald-800 flex items-center gap-1' : ''}`}
          >
            {link.highlight ? (
              <Sparkles className="h-3 w-3 text-emerald-600" aria-hidden="true" />
            ) : null}
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}

function useStickyHeaderScrollOffset(headerRef: React.RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const headerEl = headerRef.current;
    if (!headerEl || typeof document === 'undefined') {
      return;
    }

    let lastAppliedPx = -1;
    const syncHeaderOffset = () => {
      const measuredHeight = headerEl.getBoundingClientRect().height;
      if (!Number.isFinite(measuredHeight) || measuredHeight <= 0) {
        return;
      }
      const nextPx = Math.ceil(measuredHeight) + 8;
      if (nextPx === lastAppliedPx) {
        return;
      }
      lastAppliedPx = nextPx;
      document.documentElement.style.setProperty('--header-sticky-height', `${nextPx}px`);
    };

    syncHeaderOffset();

    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(syncHeaderOffset);
    observer?.observe(headerEl);
    globalThis.addEventListener('resize', syncHeaderOffset);

    return () => {
      observer?.disconnect();
      globalThis.removeEventListener('resize', syncHeaderOffset);
      document.documentElement.style.removeProperty('--header-sticky-height');
    };
  }, [headerRef]);
}

function useHeaderRefreshAnnouncement(params: {
  locationName: string;
  isLoadingAqi: boolean;
  aqiError: string | null;
  refreshAqi: () => Promise<void>;
}) {
  const { locationName, isLoadingAqi, aqiError, refreshAqi } = params;
  const [refreshAnnouncement, setRefreshAnnouncement] = useState('');
  const refreshPhaseRef = useRef<'idle' | 'requested' | 'loading'>('idle');

  useEffect(() => {
    if (refreshPhaseRef.current === 'requested' && isLoadingAqi) {
      refreshPhaseRef.current = 'loading';
      return;
    }
    if (refreshPhaseRef.current !== 'loading' || isLoadingAqi) {
      return;
    }
    refreshPhaseRef.current = 'idle';
    setRefreshAnnouncement(
      aqiError
        ? `Unable to refresh air quality data for ${locationName}.`
        : `Air quality data updated for ${locationName}.`
    );
  }, [aqiError, locationName, isLoadingAqi]);

  const handleManualRefresh = () => {
    refreshPhaseRef.current = 'requested';
    setRefreshAnnouncement(`Refreshing air quality data for ${locationName}...`);
    void refreshAqi();
  };

  return { refreshAnnouncement, handleManualRefresh };
}

function useMobileMenuEscape(
  isMobileMenuOpen: boolean,
  onClose: () => void,
  toggleRef: React.RefObject<HTMLButtonElement | null>
): void {
  useEffect(() => {
    if (!isMobileMenuOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onClose();
      toggleRef.current?.focus();
    };

    globalThis.addEventListener('keydown', handleKeyDown);
    return () => globalThis.removeEventListener('keydown', handleKeyDown);
  }, [isMobileMenuOpen, onClose, toggleRef]);
}

export function Header() {
  const pathname = usePathname();
  const { currentLocation, isLoadingAqi, aqiError, refreshAqi, activeStandard, setActiveStandard } =
    useAirQuality();

  const [locationModalPathname, setLocationModalPathname] = useState<string | null>(null);
  const [mobileMenuPathname, setMobileMenuPathname] = useState<string | null>(null);
  const mobileMenuToggleRef = useRef<HTMLButtonElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);

  const isMobileMenuOpen = mobileMenuPathname === pathname;
  const isLocationModalOpen = locationModalPathname === pathname;

  useStickyHeaderScrollOffset(headerRef);
  const { refreshAnnouncement, handleManualRefresh } = useHeaderRefreshAnnouncement({
    locationName: currentLocation.name,
    isLoadingAqi,
    aqiError,
    refreshAqi,
  });
  useMobileMenuEscape(isMobileMenuOpen, () => setMobileMenuPathname(null), mobileMenuToggleRef);

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-40 w-full border-b border-slate-200 bg-white/95 backdrop-blur-md"
    >
      {/* Top Banner: Verification & Source notice */}
      <HeaderTopBanner />

      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-6 xl:py-2.5">
        {/* Brand Logo */}
        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-4 xl:gap-3">
          <Link
            href="/"
            className="group flex shrink-0 items-center gap-2 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1"
            aria-label="BreatheWise Home"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-700 to-teal-800 text-white shadow-sm transition group-hover:scale-105 sm:h-9 sm:w-9 xl:h-10 xl:w-10">
              <Wind className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
            </div>
            <div>
              <span className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl">
                BreatheWise
              </span>
              <span className="hidden 2xl:block text-[11px] font-medium text-slate-600 -mt-1">
                Urban Air Quality Assistant
              </span>
            </div>
          </Link>

          {/* Location Selector Button */}
          <button
            type="button"
            onClick={() => setLocationModalPathname(pathname)}
            className="flex min-h-[36px] max-w-full shrink-0 items-center gap-1.5 rounded-full border border-slate-400 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-800 shadow-sm transition hover:bg-slate-100 hover:border-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1 sm:gap-2 sm:px-3"
          >
            <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
            <span className="sr-only">Current location: </span>
            <span className="max-w-[100px] truncate sm:max-w-[150px] xl:max-w-[120px]">
              {currentLocation.name}
            </span>
            <span className="text-slate-500" aria-hidden="true">
              ·
            </span>
            <span className="sr-only">, </span>
            <span className="text-[11px] text-slate-700">{currentLocation.country}</span>
            <span className="sr-only">, </span>
            <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] text-emerald-900">
              Change
            </span>
            <span className="sr-only"> location</span>
          </button>
        </div>

        {/* Desktop Navigation Links */}
        <DesktopNav pathname={pathname} />

        {/* Right Action Tools: Standard Selector & Refresh */}
        <div className="flex flex-wrap items-center gap-2">
          <StandardSelectorBar activeStandard={activeStandard} onSelect={setActiveStandard} />

          {/* Refresh Button */}
          <button
            type="button"
            onClick={handleManualRefresh}
            disabled={isLoadingAqi}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-400 bg-white text-slate-800 shadow-sm transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1 disabled:opacity-50"
            aria-label="Refresh air quality data"
            title="Refresh air quality data"
          >
            <RefreshCw
              className={`h-4 w-4 ${isLoadingAqi ? 'motion-safe:animate-spin text-emerald-700' : ''}`}
              aria-hidden="true"
            />
          </button>
          <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
            {refreshAnnouncement}
          </div>

          {/* Mobile Menu Toggle */}
          <button
            ref={mobileMenuToggleRef}
            type="button"
            onClick={() => setMobileMenuPathname(isMobileMenuOpen ? null : pathname)}
            className="xl:hidden flex h-9 w-9 items-center justify-center rounded-lg border border-slate-400 bg-white text-slate-800 shadow-sm hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1"
            aria-label={isMobileMenuOpen ? 'Close Navigation Menu' : 'Open Navigation Menu'}
            aria-expanded={isMobileMenuOpen}
            aria-controls="mobile-navigation-drawer"
          >
            {isMobileMenuOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Mobile Drawer Menu */}
      {isMobileMenuOpen ? (
        <MobileNavDrawer pathname={pathname} onNavigate={() => setMobileMenuPathname(null)} />
      ) : null}

      {/* Location Modal */}
      {isLocationModalOpen ? (
        <LocationModal onClose={() => setLocationModalPathname(null)} />
      ) : null}
    </header>
  );
}
