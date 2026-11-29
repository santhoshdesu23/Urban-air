'use client';

import React, { useRef, useState } from 'react';
import { MapPin, X } from 'lucide-react';
import { useAirQuality } from '@/lib/context/app-context';
import { PresetLocation } from '@/lib/air-quality/service';
import { GeocodingResult } from '@/types/air-quality';
import { useAccessibleDialog } from '@/hooks/use-accessible-dialog';
import { ClientPortal } from '@/components/ui/client-portal';
import {
  getLocationOptionId,
  handleComboboxKeyDown,
  useDebouncedCitySearch,
} from '@/components/features/location/use-location-search';
import {
  GeolocationDetectSection,
  LocationSearchCombobox,
  PresetCitiesGrid,
} from '@/components/features/location/location-search-combobox';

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

function LocationModalDialog({ onClose }: Readonly<{ onClose: () => void }>) {
  const { currentLocation, selectLocation, detectUserLocation, locationPermissionStatus } =
    useAirQuality();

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

  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useAccessibleDialog({ dialogRef, initialFocusRef: inputRef, onClose });

  const isSuggestionsOpen = searchResults.length > 0 && !suggestionsDismissed;
  const activeSuggestion =
    isSuggestionsOpen && activeIndex >= 0 ? searchResults[activeIndex] : undefined;
  const activeOptionId = activeSuggestion ? getLocationOptionId(activeSuggestion) : undefined;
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
    <dialog
      ref={dialogRef}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      aria-modal="true"
      aria-labelledby="location-modal-title"
      open
    >
      <div className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-2xl bg-white p-4 shadow-2xl transition-all sm:p-6">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-3 top-3 inline-flex h-11 w-11 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1"
          aria-label="Close location selector"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>

        <div className="flex items-center gap-2 pr-12">
          <MapPin className="h-5 w-5 text-emerald-700" aria-hidden="true" />
          <h2 id="location-modal-title" className="text-lg font-bold text-slate-900">
            Select Your Location
          </h2>
        </div>
        <p className="mt-1 pr-12 text-xs text-slate-600">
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
    </dialog>
  );
}

export function LocationModal({ onClose }: Readonly<{ onClose: () => void }>) {
  return (
    <ClientPortal>
      <LocationModalDialog onClose={onClose} />
    </ClientPortal>
  );
}
