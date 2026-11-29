'use client';

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useTransition,
  useCallback,
  useRef,
  useMemo,
} from 'react';
import { AirQualityData, AQIStandard } from '@/types/air-quality';
import { DEFAULT_PLANNER_PROFILE, generateDailyPlan } from '@/lib/planner/generator';
import { DailyPlan, UserPlannerProfile } from '@/types/planner';
import { PRESET_LOCATIONS, PresetLocation } from '@/lib/air-quality/service';
import { plannerProfileSchema } from '@/lib/validation/api-schemas';
import {
  readValidatedStorage,
  routineProgressSchema,
  storedLocationSchema,
  storedStandardSchema,
  writeSafeStorage,
} from '@/lib/storage/safe-storage';
import { getLocalDateKey } from '@/lib/impact/calculator';

interface AppContextType {
  // Location & Air Quality
  currentLocation: PresetLocation;
  airQuality: AirQualityData | null;
  isLoadingAqi: boolean;
  aqiError: string | null;
  activeStandard: AQIStandard;
  setActiveStandard: (std: AQIStandard) => void;
  selectLocation: (loc: PresetLocation) => Promise<void>;
  detectUserLocation: () => Promise<boolean>;
  locationPermissionStatus: 'prompt' | 'granted' | 'denied' | 'unavailable';

  // Planner
  profile: UserPlannerProfile;
  updateProfile: (updates: Partial<UserPlannerProfile>) => void;
  dailyPlan: DailyPlan | null;
  toggleRoutineComplete: (itemId: string) => void;
  toggleRoutineSkip: (itemId: string) => void;
  regeneratePlan: () => void;

  // Global Refresh
  refreshAqi: () => Promise<void>;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

const STORAGE_KEYS = {
  PROFILE: 'breathewise_user_profile',
  STANDARD: 'breathewise_aqi_standard',
  LOCATION: 'breathewise_selected_location',
  ROUTINE_PROGRESS: 'breathewise_routine_progress',
};

function applyTodayProgress(plan: DailyPlan): DailyPlan {
  const todayKey = getLocalDateKey();
  const saved = readValidatedStorage(STORAGE_KEYS.ROUTINE_PROGRESS, routineProgressSchema, {
    date: todayKey,
    completedIds: [],
    skippedIds: [],
  });

  if (saved.date !== todayKey) {
    return plan;
  }

  const completedSet = new Set(saved.completedIds);
  const skippedSet = new Set(saved.skippedIds);
  return {
    ...plan,
    items: plan.items.map((item) => ({
      ...item,
      completed: completedSet.has(item.id),
      skipped: !completedSet.has(item.id) && skippedSet.has(item.id),
    })),
  };
}

function saveTodayProgress(plan: DailyPlan): void {
  writeSafeStorage(STORAGE_KEYS.ROUTINE_PROGRESS, {
    date: getLocalDateKey(),
    completedIds: plan.items.filter((i) => i.completed).map((i) => i.id),
    skippedIds: plan.items.filter((i) => i.skipped).map((i) => i.id),
  });
}

async function fetchLocationAirQualityData(
  loc: PresetLocation,
  signal: AbortSignal
): Promise<AirQualityData> {
  const url = `/api/air-quality?lat=${loc.latitude}&lon=${loc.longitude}&name=${encodeURIComponent(
    loc.name
  )}&country=${encodeURIComponent(loc.country)}`;

  const res = await fetch(url, { signal });
  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new Error(errJson.error ?? `HTTP ${res.status}`);
  }

  return (await res.json()) as AirQualityData;
}

function togglePlanItemState(
  prev: DailyPlan | null,
  itemId: string,
  mode: 'completed' | 'skipped'
): DailyPlan | null {
  if (!prev) return prev;
  const next: DailyPlan = {
    ...prev,
    items: prev.items.map((it) => {
      if (it.id !== itemId) return it;
      return mode === 'completed'
        ? { ...it, completed: !it.completed, skipped: false }
        : { ...it, skipped: !it.skipped, completed: false };
    }),
  };
  saveTodayProgress(next);
  return next;
}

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

function abortActiveFetch(controllerRef: React.RefObject<AbortController | null>): void {
  controllerRef.current?.abort();
}

async function runLocationAqiFetch(params: {
  loc: PresetLocation;
  activeControllerRef: React.RefObject<AbortController | null>;
  profileRef: React.RefObject<UserPlannerProfile>;
  startTransition: React.TransitionStartFunction;
  setIsLoadingAqi: React.Dispatch<React.SetStateAction<boolean>>;
  setAqiError: React.Dispatch<React.SetStateAction<string | null>>;
  setAirQuality: React.Dispatch<React.SetStateAction<AirQualityData | null>>;
  setDailyPlan: React.Dispatch<React.SetStateAction<DailyPlan | null>>;
}): Promise<void> {
  const {
    loc,
    activeControllerRef,
    profileRef,
    startTransition,
    setIsLoadingAqi,
    setAqiError,
    setAirQuality,
    setDailyPlan,
  } = params;

  activeControllerRef.current?.abort();
  const controller = new AbortController();
  activeControllerRef.current = controller;

  setIsLoadingAqi(true);
  setAqiError(null);

  try {
    const data = await fetchLocationAirQualityData(loc, controller.signal);
    if (controller.signal.aborted) return;

    setAirQuality(data);
    startTransition(() => {
      const generated = generateDailyPlan(profileRef.current, data);
      setDailyPlan(applyTodayProgress(generated));
    });
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === 'AbortError') {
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
  writeSafeStorage(STORAGE_KEYS.LOCATION, loc);
  await fetchAqiForLocation(loc);
  return true;
}

export function AppProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const [currentLocation, setCurrentLocation] = useState<PresetLocation>(PRESET_LOCATIONS[0]);
  const [airQuality, setAirQuality] = useState<AirQualityData | null>(null);
  const [isLoadingAqi, setIsLoadingAqi] = useState<boolean>(true);
  const [aqiError, setAqiError] = useState<string | null>(null);
  const [activeStandard, setActiveStandardState] = useState<AQIStandard>('CPCB');
  const [locationPermissionStatus, setLocationPermissionStatus] = useState<
    'prompt' | 'granted' | 'denied' | 'unavailable'
  >('prompt');

  const [profile, setProfile] = useState<UserPlannerProfile>(DEFAULT_PLANNER_PROFILE);
  const [dailyPlan, setDailyPlan] = useState<DailyPlan | null>(null);
  const [, startTransition] = useTransition();

  // Decouple profile reads inside async fetch to avoid redundant re-fetches on profile edits
  const profileRef = useRef<UserPlannerProfile>(profile);
  profileRef.current = profile;

  const activeFetchControllerRef = useRef<AbortController | null>(null);

  const fetchAqiForLocation = useCallback(async (loc: PresetLocation) => {
    await runLocationAqiFetch({
      loc,
      activeControllerRef: activeFetchControllerRef,
      profileRef,
      startTransition,
      setIsLoadingAqi,
      setAqiError,
      setAirQuality,
      setDailyPlan,
    });
  }, []);

  const setActiveStandard = useCallback((std: AQIStandard) => {
    setActiveStandardState(std);
    writeSafeStorage(STORAGE_KEYS.STANDARD, std);
  }, []);

  // Load initial settings once on client mount with Zod schema validation
  useEffect(() => {
    const validatedProfile = readValidatedStorage(
      STORAGE_KEYS.PROFILE,
      plannerProfileSchema,
      DEFAULT_PLANNER_PROFILE
    );
    profileRef.current = validatedProfile;
    setProfile(validatedProfile);

    const validatedStandard = readValidatedStorage(
      STORAGE_KEYS.STANDARD,
      storedStandardSchema,
      'CPCB'
    );
    setActiveStandardState(validatedStandard);

    const validatedLocation = readValidatedStorage(
      STORAGE_KEYS.LOCATION,
      storedLocationSchema,
      PRESET_LOCATIONS[0]
    );
    setCurrentLocation(validatedLocation);
    void fetchAqiForLocation(validatedLocation);

    return () => {
      abortActiveFetch(activeFetchControllerRef);
    };
  }, [fetchAqiForLocation]);

  const selectLocation = useCallback(
    async (loc: PresetLocation) => {
      setCurrentLocation(loc);
      writeSafeStorage(STORAGE_KEYS.LOCATION, loc);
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

  const updateProfile = useCallback(
    (updates: Partial<UserPlannerProfile>) => {
      const updated = { ...profileRef.current, ...updates };
      profileRef.current = updated;
      setProfile(updated);
      writeSafeStorage(STORAGE_KEYS.PROFILE, updated);
      if (airQuality) {
        const newPlan = applyTodayProgress(generateDailyPlan(updated, airQuality));
        setDailyPlan(newPlan);
      }
    },
    [airQuality]
  );

  const toggleRoutineComplete = useCallback((itemId: string) => {
    setDailyPlan((prev) => togglePlanItemState(prev, itemId, 'completed'));
  }, []);

  const toggleRoutineSkip = useCallback((itemId: string) => {
    setDailyPlan((prev) => togglePlanItemState(prev, itemId, 'skipped'));
  }, []);

  const regeneratePlan = useCallback(() => {
    if (!airQuality) return;
    const newPlan = applyTodayProgress(generateDailyPlan(profileRef.current, airQuality));
    setDailyPlan(newPlan);
  }, [airQuality]);

  const refreshAqi = useCallback(async () => {
    await fetchAqiForLocation(currentLocation);
  }, [currentLocation, fetchAqiForLocation]);

  const contextValue = useMemo<AppContextType>(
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
      profile,
      updateProfile,
      dailyPlan,
      toggleRoutineComplete,
      toggleRoutineSkip,
      regeneratePlan,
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
      profile,
      updateProfile,
      dailyPlan,
      toggleRoutineComplete,
      toggleRoutineSkip,
      regeneratePlan,
      refreshAqi,
    ]
  );

  return <AppContext.Provider value={contextValue}>{children}</AppContext.Provider>;
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
}
