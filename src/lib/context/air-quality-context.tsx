'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AirQualityData, AQIStandard } from '@/types/air-quality';
import { PRESET_LOCATIONS, PresetLocation } from '@/lib/air-quality/service';
import {
  readValidatedStorage,
  storedLocationSchema,
  storedStandardSchema,
  writeSafeStorage,
} from '@/lib/storage/safe-storage';
import { fetchAirQualityForLocation, isAbortError } from '@/lib/api/client';

export const CONTEXT_STORAGE_KEYS = {
  PROFILE: 'breathewise_user_profile',
  STANDARD: 'breathewise_aqi_standard',
  LOCATION: 'breathewise_selected_location',
  ROUTINE_PROGRESS: 'breathewise_routine_progress',
} as const;

export interface AirQualityContextType {
  currentLocation: PresetLocation;
  airQuality: AirQualityData | null;
  isLoadingAqi: boolean;
  aqiError: string | null;
  activeStandard: AQIStandard;
  setActiveStandard: (std: AQIStandard) => void;
  selectLocation: (loc: PresetLocation) => Promise<void>;
  detectUserLocation: () => Promise<boolean>;
  locationPermissionStatus: 'prompt' | 'granted' | 'denied' | 'unavailable';
  refreshAqi: () => Promise<void>;
}

export const AirQualityContext = createContext<AirQualityContextType | undefined>(undefined);

function getCurrentGeolocationPosition(): Promise<
  { ok: true; coords: { latitude: number; longitude: number } } | { ok: false; denied: boolean }
> {
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          ok: true,
          coords: {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
          },
        });
      },
      (err) => {
        resolve({ ok: false, denied: err.code === err.PERMISSION_DENIED });
      },
      { timeout: 8000, enableHighAccuracy: false }
    );
  });
}

async function runLocationAqiFetch(params: {
  loc: PresetLocation;
  activeControllerRef: React.RefObject<AbortController | null>;
  setIsLoadingAqi: React.Dispatch<React.SetStateAction<boolean>>;
  setAqiError: React.Dispatch<React.SetStateAction<string | null>>;
  setAirQuality: React.Dispatch<React.SetStateAction<AirQualityData | null>>;
}): Promise<void> {
  const { loc, activeControllerRef, setIsLoadingAqi, setAqiError, setAirQuality } = params;

  activeControllerRef.current?.abort();
  const controller = new AbortController();
  activeControllerRef.current = controller;

  setIsLoadingAqi(true);
  setAqiError(null);

  try {
    const data = await fetchAirQualityForLocation(loc, controller.signal);
    if (controller.signal.aborted || activeControllerRef.current !== controller) return;
    setAirQuality(data);
  } catch (err: unknown) {
    if (isAbortError(err) || controller.signal.aborted) {
      return;
    }
    console.error('Error fetching AQI:', err);
    const msg =
      err instanceof Error
        ? err.message
        : 'Unable to retrieve air quality data right now. Please try again shortly.';
    setAqiError(msg);
  } finally {
    if (activeControllerRef.current === controller) {
      setIsLoadingAqi(false);
    }
  }
}

async function runBrowserGeolocationDetection(params: {
  setLocationPermissionStatus: React.Dispatch<
    React.SetStateAction<'prompt' | 'granted' | 'denied' | 'unavailable'>
  >;
  setIsLoadingAqi: React.Dispatch<React.SetStateAction<boolean>>;
  setAqiError: React.Dispatch<React.SetStateAction<string | null>>;
  setCurrentLocation: React.Dispatch<React.SetStateAction<PresetLocation>>;
  fetchAqiForLocation: (loc: PresetLocation) => Promise<void>;
}): Promise<boolean> {
  const {
    setLocationPermissionStatus,
    setIsLoadingAqi,
    setAqiError,
    setCurrentLocation,
    fetchAqiForLocation,
  } = params;

  if (typeof window === 'undefined' || !navigator.geolocation) {
    setLocationPermissionStatus('unavailable');
    setAqiError(
      'Browser geolocation is unavailable on this device. Please choose a city manually.'
    );
    return false;
  }

  setIsLoadingAqi(true);
  const result = await getCurrentGeolocationPosition();
  if (!result.ok) {
    setIsLoadingAqi(false);
    setLocationPermissionStatus(result.denied ? 'denied' : 'unavailable');
    setAqiError(
      result.denied
        ? 'Location permission denied. Please choose a city manually.'
        : 'Location unavailable or timed out. Please select your city manually.'
    );
    return false;
  }

  setLocationPermissionStatus('granted');
  const loc: PresetLocation = {
    name: 'My Detected Location',
    latitude: result.coords.latitude,
    longitude: result.coords.longitude,
    country: 'Current Area',
  };

  setCurrentLocation(loc);
  writeSafeStorage(CONTEXT_STORAGE_KEYS.LOCATION, loc);
  await fetchAqiForLocation(loc);
  return true;
}

/**
 * Provides air quality measurements, active location, geolocation, and AQI standard state.
 */
export function AirQualityProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const [currentLocation, setCurrentLocation] = useState<PresetLocation>(PRESET_LOCATIONS[0]);
  const [airQuality, setAirQuality] = useState<AirQualityData | null>(null);
  const [isLoadingAqi, setIsLoadingAqi] = useState<boolean>(true);
  const [aqiError, setAqiError] = useState<string | null>(null);
  const [activeStandard, setActiveStandardState] = useState<AQIStandard>('CPCB');
  const [locationPermissionStatus, setLocationPermissionStatus] = useState<
    'prompt' | 'granted' | 'denied' | 'unavailable'
  >('prompt');

  const activeFetchControllerRef = useRef<AbortController | null>(null);

  const fetchAqiForLocation = useCallback(async (loc: PresetLocation) => {
    await runLocationAqiFetch({
      loc,
      activeControllerRef: activeFetchControllerRef,
      setIsLoadingAqi,
      setAqiError,
      setAirQuality,
    });
  }, []);

  const setActiveStandard = useCallback((std: AQIStandard) => {
    setActiveStandardState(std);
    writeSafeStorage(CONTEXT_STORAGE_KEYS.STANDARD, std);
  }, []);

  useEffect(() => {
    const controllerRef = activeFetchControllerRef;
    const validatedStandard = readValidatedStorage(
      CONTEXT_STORAGE_KEYS.STANDARD,
      storedStandardSchema,
      'CPCB'
    );
    setActiveStandardState(validatedStandard);

    const validatedLocation = readValidatedStorage(
      CONTEXT_STORAGE_KEYS.LOCATION,
      storedLocationSchema,
      PRESET_LOCATIONS[0]
    );
    setCurrentLocation(validatedLocation);
    void fetchAqiForLocation(validatedLocation);

    return () => {
      controllerRef.current?.abort();
    };
  }, [fetchAqiForLocation]);

  const selectLocation = useCallback(
    async (loc: PresetLocation) => {
      setCurrentLocation(loc);
      writeSafeStorage(CONTEXT_STORAGE_KEYS.LOCATION, loc);
      await fetchAqiForLocation(loc);
    },
    [fetchAqiForLocation]
  );

  const detectUserLocation = useCallback(async (): Promise<boolean> => {
    return runBrowserGeolocationDetection({
      setLocationPermissionStatus,
      setIsLoadingAqi,
      setAqiError,
      setCurrentLocation,
      fetchAqiForLocation,
    });
  }, [fetchAqiForLocation]);

  const refreshAqi = useCallback(async () => {
    await fetchAqiForLocation(currentLocation);
  }, [currentLocation, fetchAqiForLocation]);

  const value = useMemo<AirQualityContextType>(
    () => ({
      currentLocation,
      airQuality,
      isLoadingAqi,
      aqiError,
      activeStandard,
      setActiveStandard,
      selectLocation,
      detectUserLocation,
      locationPermissionStatus,
      refreshAqi,
    }),
    [
      currentLocation,
      airQuality,
      isLoadingAqi,
      aqiError,
      activeStandard,
      setActiveStandard,
      selectLocation,
      detectUserLocation,
      locationPermissionStatus,
      refreshAqi,
    ]
  );

  return <AirQualityContext.Provider value={value}>{children}</AirQualityContext.Provider>;
}

/**
 * Subscribes only to location, AQI data, standard selection, and refresh controls.
 */
export function useAirQuality(): AirQualityContextType {
  const context = useContext(AirQualityContext);
  if (!context) {
    throw new Error('useAirQuality must be used within an AppProvider');
  }
  return context;
}
