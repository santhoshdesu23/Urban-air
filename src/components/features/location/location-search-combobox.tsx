import React from 'react';
import { PRESET_LOCATIONS, PresetLocation } from '@/lib/air-quality/service';
import { GeocodingResult } from '@/types/air-quality';
import { Search, Navigation, Check, Loader2, AlertCircle } from 'lucide-react';
import { getLocationOptionId } from '@/components/features/location/use-location-search';

export function SearchResultsDropdown({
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

export function PresetCitiesGrid({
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

export function LocationSearchCombobox({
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
            className="absolute right-3.5 top-3 h-4 w-4 motion-safe:animate-spin text-emerald-600"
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

export function GeolocationDetectSection({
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
          <Loader2
            className="h-4 w-4 motion-safe:animate-spin text-emerald-700"
            aria-hidden="true"
          />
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
          <AlertCircle className="h-4 w-4 shrink-0 text-amber-800 mt-0.5" aria-hidden="true" />
          <span>{geolocationFeedback}</span>
        </p>
      ) : null}
    </div>
  );
}
