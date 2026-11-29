'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from 'react';
import { DEFAULT_PLANNER_PROFILE, generateDailyPlan } from '@/lib/planner/generator';
import { DailyPlan, UserPlannerProfile } from '@/types/planner';
import { plannerProfileSchema } from '@/lib/validation/api-schemas';
import {
  readValidatedStorage,
  routineProgressSchema,
  writeSafeStorage,
} from '@/lib/storage/safe-storage';
import { getLocalDateKey } from '@/lib/impact/calculator';
import { CONTEXT_STORAGE_KEYS, useAirQuality } from './air-quality-context';

export interface PlannerContextType {
  profile: UserPlannerProfile;
  updateProfile: (updates: Partial<UserPlannerProfile>) => void;
  dailyPlan: DailyPlan | null;
  toggleRoutineComplete: (itemId: string) => void;
  toggleRoutineSkip: (itemId: string) => void;
  regeneratePlan: () => void;
}

export const PlannerContext = createContext<PlannerContextType | undefined>(undefined);

function applyTodayProgress(plan: DailyPlan): DailyPlan {
  const todayKey = getLocalDateKey();
  const saved = readValidatedStorage(CONTEXT_STORAGE_KEYS.ROUTINE_PROGRESS, routineProgressSchema, {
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
  writeSafeStorage(CONTEXT_STORAGE_KEYS.ROUTINE_PROGRESS, {
    date: getLocalDateKey(),
    completedIds: plan.items.filter((i) => i.completed).map((i) => i.id),
    skippedIds: plan.items.filter((i) => i.skipped).map((i) => i.id),
  });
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

/**
 * Provides personalized profile settings and daily routine schedule state.
 */
export function PlannerProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const { airQuality } = useAirQuality();
  const [profile, setProfile] = useState<UserPlannerProfile>(DEFAULT_PLANNER_PROFILE);
  const [dailyPlan, setDailyPlan] = useState<DailyPlan | null>(null);
  const [, startTransition] = useTransition();

  const profileRef = useRef<UserPlannerProfile>(profile);
  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  // Hydrate persisted profile once on mount (runs before parent AirQualityProvider mount effect).
  useEffect(() => {
    const validatedProfile = readValidatedStorage(
      CONTEXT_STORAGE_KEYS.PROFILE,
      plannerProfileSchema,
      DEFAULT_PLANNER_PROFILE
    );
    profileRef.current = validatedProfile;
    setProfile(validatedProfile);
  }, []);

  // Recompute the adaptive routine whenever live AQI data updates without triggering AQI fetches on profile edits.
  useEffect(() => {
    if (!airQuality) return;
    startTransition(() => {
      const generated = generateDailyPlan(profileRef.current, airQuality);
      setDailyPlan(applyTodayProgress(generated));
    });
  }, [airQuality]);

  const updateProfile = useCallback(
    (updates: Partial<UserPlannerProfile>) => {
      const updated = { ...profileRef.current, ...updates };
      profileRef.current = updated;
      setProfile(updated);
      writeSafeStorage(CONTEXT_STORAGE_KEYS.PROFILE, updated);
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

  const value = useMemo<PlannerContextType>(
    () => ({
      profile,
      updateProfile,
      dailyPlan,
      toggleRoutineComplete,
      toggleRoutineSkip,
      regeneratePlan,
    }),
    [profile, updateProfile, dailyPlan, toggleRoutineComplete, toggleRoutineSkip, regeneratePlan]
  );

  return <PlannerContext.Provider value={value}>{children}</PlannerContext.Provider>;
}

/**
 * Subscribes only to user planner profile and daily routine schedule state.
 */
export function usePlanner(): PlannerContextType {
  const context = useContext(PlannerContext);
  if (!context) {
    throw new Error('usePlanner must be used within an AppProvider');
  }
  return context;
}
