import React, { useEffect, useRef, useState } from 'react';
import { GeocodingResult } from '@/types/air-quality';
import { fetchLocationSuggestions, isAbortError } from '@/lib/api/client';

export function getLocationOptionId(item: GeocodingResult): string {
  return `location-option-${item.id}`;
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
    const foundResults = await fetchLocationSuggestions(ctx.trimmedQuery, ctx.controller.signal);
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

export function useDebouncedCitySearch(query: string) {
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

export function handleComboboxKeyDown(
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
    const selectedSuggestion = activeIndex >= 0 ? searchResults[activeIndex] : undefined;
    if (isSuggestionsOpen && selectedSuggestion) {
      event.preventDefault();
      onSelectResult(selectedSuggestion);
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
