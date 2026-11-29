'use client';

import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Search, MapPin, Navigation, X, Check, Loader2, AlertCircle } from 'lucide-react';
import { useApp } from '@/lib/context/app-context';
import { PRESET_LOCATIONS, PresetLocation } from '@/lib/air-quality/service';
import { GeocodingResult } from '@/types/air-quality';
import { useAccessibleDialog } from '@/hooks/use-accessible-dialog';

const emptySubscribe = () => () => {};

function useIsClient(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

async function fetchGeocodingResults(
  trimmedQuery: string,
  signal?: AbortSignal
): Promise<GeocodingResult[]> {
  const res = await fetch(`/api/location/search?q=${encodeURIComponent(trimmedQuery)}`, { signal });
  if (!res.ok) throw new Error('Search failed');
  const data = await res.json();
  return data.results ?? [];
}

function getLocationOptionId(item: GeocodingResult): string {
  return `location-option-${item.id}`;
}

function getGeolocationFeedbackMessage(
  status: 'prompt' | 'granted' | 'denied' | 'unavailable',
  detectError: string | null
): string | null {
  if (status === 'denied') {
    return 'Browser location permission was denied. Please enable location access to retry, or search/select a city below.';
  }
  if (status === 'unavailable') {
    return 'Unable to detect your location via GPS. You can retry or search/select a city below.';
  }
  return detectError;
}

function resolveNextComboboxIndex(
  key: string,
  currentIndex: number,
  resultCount: number
): number | null {
  if (resultCount <= 0) return null;
  if (key === 'ArrowDown') {
    return currentIndex < 0 ? 0 : (currentIndex + 1) % resultCount;
  }
  if (key === 'ArrowUp') {
    return currentIndex <= 0 ? resultCount - 1 : currentIndex - 1;
  }
  if (key === 'Home') return 0;
  if (key === 'End') return resultCount - 1;
  return null;
}

function SearchResultsDropdown({
  results,
  activeIndex,
  currentName,
  onSelect,
  onHighlight,
}: Readonly<{
  results: GeocodingResult[];
  activeIndex: number;
  currentName: string;
  onSelect: (item: GeocodingResult) => void;
  onHighlight: (index: number) => void;
}>) {
  return (
    <div
      id="location-search-listbox"
      role="listbox"
      aria-label="Matching city locations"
      className="mt-2 rounded-xl border border-slate-400 bg-white p-1 shadow-sm"
    >
      {results.map((item, index) => {
        const isHighlighted = index === activeIndex;
        const isCurrentCity = currentName === item.name;
        return (
          <button
            key={item.id}
            id={getLocationOptionId(item)}
            type="button"
            role="option"
            tabIndex={-1}
            aria-selected={isHighlighted}
            onMouseEnter={() => onHighlight(index)}
            onClick={() => onSelect(item)}
            className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1 ${
              isHighlighted ? 'bg-emerald-50 ring-1 ring-emerald-700' : 'hover:bg-slate-100'
            }`}
          >
            <div>
              <span className="font-semibold text-slate-900">{item.name}</span>
              {item.admin1 ? <span className="text-slate-600">, {item.admin1}</span> : null}
              <span className="ml-1 text-slate-600">({item.country})</span>
            </div>
            <span className="text-[11px] font-semibold text-emerald-800">
              {isCurrentCity ? 'Current city' : 'Select'}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function PresetCitiesGrid({
  currentName,
  onSelect,
}: Readonly<{
  currentName: string;
  onSelect: (preset: PresetLocation) => void;
}>) {
  return (
    <div className="mt-5">
      <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
        Common Major Cities
      </span>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {PRESET_LOCATIONS.map((preset) => {
          const isSelected = currentName === preset.name;
          return (
            <button
              key={preset.name}
              type="button"
              onClick={() => onSelect(preset)}
              className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1 ${
                isSelected
                  ? 'border-emerald-700 bg-emerald-50/70 font-semibold text-emerald-950 ring-1 ring-emerald-700'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50 hover:border-slate-500'
              }`}
            >
              <span className="truncate">{preset.name}</span>
              {isSelected ? (
                <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface SearchExecutionContext {
  trimmedQuery: string;
  controller: AbortController;
  requestId: number;
  latestRequestIdRef: React.RefObject<number>;
  isMountedRef: React.RefObject<boolean>;
  setIsSearching: React.Dispatch<React.SetStateAction<boolean>>;
  setSearchError: React.Dispatch<React.SetStateAction<string | null>>;
  setSuggestionsDismissed: React.Dispatch<React.SetStateAction<boolean>>;
  setSearchAnnouncement: React.Dispatch<React.SetStateAction<string>>;
  setSearchResults: React.Dispatch<React.SetStateAction<GeocodingResult[]>>;
  setActiveIndex: React.Dispatch<React.SetStateAction<number>>;
}

function isCurrentActiveRequest(ctx: SearchExecutionContext): boolean {
  return (
    ctx.isMountedRef.current &&
    !ctx.controller.signal.aborted &&
    ctx.requestId === ctx.latestRequestIdRef.current
  );
}

async function executeCitySearch(ctx: SearchExecutionContext): Promise<void> {
  if (!isCurrentActiveRequest(ctx)) return;

  ctx.setIsSearching(true);
  ctx.setSearchError(null);
  ctx.setSuggestionsDismissed(false);
  ctx.setSearchAnnouncement('Searching locations.');

  try {
    const foundResults = await fetchGeocodingResults(ctx.trimmedQuery, ctx.controller.signal);
    if (!isCurrentActiveRequest(ctx)) return;

    ctx.setSearchResults(foundResults);
    ctx.setActiveIndex(-1);
    if (foundResults.length === 0) {
      ctx.setSearchError('No matching cities found. Try another spelling or locality.');
      ctx.setSearchAnnouncement('No matching cities found.');
      return;
    }

    const plural = foundResults.length === 1 ? 'location' : 'locations';
    ctx.setSearchAnnouncement(
      `${foundResults.length} matching ${plural} available. Use up and down arrows to choose.`
    );
  } catch (error: unknown) {
    if (isAbortError(error) || !isCurrentActiveRequest(ctx)) return;
    ctx.setSearchResults([]);
    ctx.setActiveIndex(-1);
    ctx.setSearchError('Unable to search locations right now. Check internet connection.');
    ctx.setSearchAnnouncement('');
  } finally {
    if (isCurrentActiveRequest(ctx)) {
      ctx.setIsSearching(false);
    }
  }
}

function useDebouncedCitySearch(query: string) {
  const [searchResults, setSearchResults] = useState<GeocodingResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const [suggestionsDismissed, setSuggestionsDismissed] = useState(false);
  const [searchAnnouncement, setSearchAnnouncement] = useState('');

  const activeControllerRef = useRef<AbortController | null>(null);
  const latestRequestIdRef = useRef(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      latestRequestIdRef.current += 1;
      activeControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    activeControllerRef.current?.abort();
    activeControllerRef.current = null;
    latestRequestIdRef.current += 1;

    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setIsSearching(false);
      setSearchResults([]);
      setSearchError(null);
      setActiveIndex(-1);
      setSuggestionsDismissed(false);
      setSearchAnnouncement('');
      return;
    }

    const requestId = latestRequestIdRef.current;
    const controller = new AbortController();
    activeControllerRef.current = controller;

    const timer = setTimeout(() => {
      void executeCitySearch({
        trimmedQuery: trimmed,
        controller,
        requestId,
        latestRequestIdRef,
        isMountedRef,
        setIsSearching,
        setSearchError,
        setSuggestionsDismissed,
        setSearchAnnouncement,
        setSearchResults,
        setActiveIndex,
      });
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  return {
    searchResults,
    isSearching,
    searchError,
    activeIndex,
    setActiveIndex,
    suggestionsDismissed,
    setSuggestionsDismissed,
    searchAnnouncement,
  };
}

function handleComboboxKeyDown(
  event: React.KeyboardEvent<HTMLInputElement>,
  params: Readonly<{
    isSuggestionsOpen: boolean;
    activeIndex: number;
    searchResults: GeocodingResult[];
    setSuggestionsDismissed: React.Dispatch<React.SetStateAction<boolean>>;
    setActiveIndex: React.Dispatch<React.SetStateAction<number>>;
    onSelectResult: (item: GeocodingResult) => void;
  }>
): void {
  const {
    isSuggestionsOpen,
    activeIndex,
    searchResults,
    setSuggestionsDismissed,
    setActiveIndex,
    onSelectResult,
  } = params;

  if (event.key === 'Escape') {
    if (isSuggestionsOpen) {
      event.preventDefault();
      event.stopPropagation();
      setSuggestionsDismissed(true);
      setActiveIndex(-1);
    }
    return;
  }

  if (event.key === 'Enter') {
    if (isSuggestionsOpen && activeIndex >= 0 && activeIndex < searchResults.length) {
      event.preventDefault();
      onSelectResult(searchResults[activeIndex]);
    }
    return;
  }

  const nextIndex = resolveNextComboboxIndex(event.key, activeIndex, searchResults.length);
  if (nextIndex !== null) {
    event.preventDefault();
    setSuggestionsDismissed(false);
    setActiveIndex(nextIndex);
  }
}

function LocationSearchCombobox({
  inputRef,
  query,
  isSearching,
  isSuggestionsOpen,
  activeOptionId,
  activeIndex,
  searchResults,
  currentName,
  searchAnnouncement,
  searchError,
  onQueryChange,
  onKeyDown,
  onHighlight,
  onSelect,
}: Readonly<{
  inputRef: React.RefObject<HTMLInputElement | null>;
  query: string;
  isSearching: boolean;
  isSuggestionsOpen: boolean;
  activeOptionId: string | undefined;
  activeIndex: number;
  searchResults: GeocodingResult[];
  currentName: string;
  searchAnnouncement: string;
  searchError: string | null;
  onQueryChange: (val: string) => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  onHighlight: (index: number) => void;
  onSelect: (item: GeocodingResult) => void;
}>) {
  return (
    <>
      <div className="relative mt-4">
        <label htmlFor="location-search-input" className="sr-only">
          Search city or locality
        </label>
        <Search className="absolute left-3.5 top-3 h-4 w-4 text-slate-600" aria-hidden="true" />
        <input
          ref={inputRef}
          id="location-search-input"
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isSuggestionsOpen}
          aria-controls={isSuggestionsOpen ? 'location-search-listbox' : undefined}
          aria-activedescendant={activeOptionId}
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Search any global city or locality (e.g. Pune, Patna, Berlin)..."
          className="w-full rounded-xl border border-slate-500 bg-white py-2.5 pl-10 pr-10 text-sm text-slate-900 placeholder:text-slate-500 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:ring-offset-1"
        />
        {isSearching ? (
          <Loader2
            className="absolute right-3.5 top-3 h-4 w-4 animate-spin text-emerald-600"
            aria-hidden="true"
          />
        ) : null}
      </div>

      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {searchAnnouncement}
      </div>

      {isSuggestionsOpen ? (
        <SearchResultsDropdown
          results={searchResults}
          activeIndex={activeIndex}
          currentName={currentName}
          onHighlight={onHighlight}
          onSelect={onSelect}
        />
      ) : null}

      {searchError ? (
        <p className="mt-2 text-xs text-amber-800 flex items-center gap-1" role="status">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {searchError}
        </p>
      ) : null}
    </>
  );
}

function GeolocationDetectSection({
  isDetecting,
  geolocationFeedback,
  onDetect,
}: Readonly<{
  isDetecting: boolean;
  geolocationFeedback: string | null;
  onDetect: () => void;
}>) {
  return (
    <div className="mt-4">
      <button
        type="button"
        onClick={onDetect}
        disabled={isDetecting}
        className="flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50/70 px-4 py-2.5 text-sm font-semibold text-emerald-900 transition hover:bg-emerald-100/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1 disabled:opacity-60"
      >
        {isDetecting ? (
          <Loader2 className="h-4 w-4 animate-spin text-emerald-700" aria-hidden="true" />
        ) : (
          <Navigation className="h-4 w-4 text-emerald-700" aria-hidden="true" />
        )}
        Detect My Current Location via GPS
      </button>
      {geolocationFeedback ? (
        <p
          role="alert"
          className="mt-2 flex items-start gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{geolocationFeedback}</span>
        </p>
      ) : null}
    </div>
  );
}

function LocationModalDialog({ onClose }: Readonly<{ onClose: () => void }>) {
  const { currentLocation, selectLocation, detectUserLocation, locationPermissionStatus } =
    useApp();

  const [query, setQuery] = useState('');
  const [isDetecting, setIsDetecting] = useState(false);
  const [detectError, setDetectError] = useState<string | null>(null);
  const {
    searchResults,
    isSearching,
    searchError,
    activeIndex,
    setActiveIndex,
    suggestionsDismissed,
    setSuggestionsDismissed,
    searchAnnouncement,
  } = useDebouncedCitySearch(query);

  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useAccessibleDialog({ dialogRef, initialFocusRef: inputRef, onClose });

  const isSuggestionsOpen = searchResults.length > 0 && !suggestionsDismissed;
  const activeOptionId =
    isSuggestionsOpen && activeIndex >= 0 && activeIndex < searchResults.length
      ? getLocationOptionId(searchResults[activeIndex])
      : undefined;
  const geolocationFeedback = getGeolocationFeedbackMessage(locationPermissionStatus, detectError);

  const handleSelectPreset = async (preset: PresetLocation) => {
    await selectLocation(preset);
    onClose();
  };

  const handleSelectGeocoding = async (item: GeocodingResult) => {
    await selectLocation({
      name: item.name,
      admin1: item.admin1,
      country: item.country,
      latitude: item.latitude,
      longitude: item.longitude,
    });
    onClose();
  };

  const handleDetect = async () => {
    setIsDetecting(true);
    setDetectError(null);
    try {
      const detected = await detectUserLocation();
      if (detected === true) {
        onClose();
        return;
      }
      setDetectError(
        'Unable to determine your location automatically. Please retry or select your city manually.'
      );
    } catch {
      setDetectError(
        'Unable to access browser location right now. Please retry or select your city manually.'
      );
    } finally {
      setIsDetecting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="location-modal-title"
    >
      <div
        ref={dialogRef}
        className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-2xl bg-white p-4 shadow-2xl transition-all sm:p-6"
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1"
          aria-label="Close location selector"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>

        <div className="flex items-center gap-2 pr-10">
          <MapPin className="h-5 w-5 text-emerald-700" aria-hidden="true" />
          <h2 id="location-modal-title" className="text-lg font-bold text-slate-900">
            Select Your Location
          </h2>
        </div>
        <p className="mt-1 pr-10 text-xs text-slate-600">
          Choose your city to get Copernicus atmospheric air quality and tailored daily guidance.
        </p>

        <GeolocationDetectSection
          isDetecting={isDetecting}
          geolocationFeedback={geolocationFeedback}
          onDetect={() => {
            void handleDetect();
          }}
        />

        <LocationSearchCombobox
          inputRef={inputRef}
          query={query}
          isSearching={isSearching}
          isSuggestionsOpen={isSuggestionsOpen}
          activeOptionId={activeOptionId}
          activeIndex={activeIndex}
          searchResults={searchResults}
          currentName={currentLocation.name}
          searchAnnouncement={searchAnnouncement}
          searchError={searchError}
          onQueryChange={(nextQuery) => {
            setQuery(nextQuery);
            setSuggestionsDismissed(false);
            setActiveIndex(-1);
          }}
          onKeyDown={(event) =>
            handleComboboxKeyDown(event, {
              isSuggestionsOpen,
              activeIndex,
              searchResults,
              setSuggestionsDismissed,
              setActiveIndex,
              onSelectResult: (item) => {
                void handleSelectGeocoding(item);
              },
            })
          }
          onHighlight={setActiveIndex}
          onSelect={(item) => {
            void handleSelectGeocoding(item);
          }}
        />

        <PresetCitiesGrid
          currentName={currentLocation.name}
          onSelect={(preset) => {
            void handleSelectPreset(preset);
          }}
        />

        <div className="mt-6 border-t border-slate-100 pt-3 text-center text-[11px] text-slate-600">
          Air quality coordinates are routed directly through Copernicus CAMS atmospheric models.
        </div>
      </div>
    </div>
  );
}

export function LocationModal({ onClose }: Readonly<{ onClose: () => void }>) {
  const isClient = useIsClient();
  if (!isClient) {
    return null;
  }
  return createPortal(<LocationModalDialog onClose={onClose} />, document.body);
}
