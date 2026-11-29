'use client';

import React, { useContext, useMemo } from 'react';
import {
  AirQualityContext,
  AirQualityContextType,
  AirQualityProvider,
} from './air-quality-context';
import { PlannerContext, PlannerContextType, PlannerProvider } from './planner-context';

export { useAirQuality } from './air-quality-context';
export type { AirQualityContextType } from './air-quality-context';
export { usePlanner } from './planner-context';
export type { PlannerContextType } from './planner-context';

export interface AppContextType extends AirQualityContextType, PlannerContextType {}

/**
 * Root application provider composing focused `AirQualityProvider` and `PlannerProvider`
 * boundaries so AQI/standard updates do not re-render planner-only consumers and vice versa.
 */
export function AppProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <AirQualityProvider>
      <PlannerProvider>{children}</PlannerProvider>
    </AirQualityProvider>
  );
}

/**
 * Compatibility facade combining `useAirQuality()` and `usePlanner()`.
 * Prefer `useAirQuality()` or `usePlanner()` directly in focused components for render isolation.
 */
export function useApp(): AppContextType {
  const airQualityContext = useContext(AirQualityContext);
  const plannerContext = useContext(PlannerContext);

  if (!airQualityContext || !plannerContext) {
    throw new Error('useApp must be used within an AppProvider');
  }

  return useMemo<AppContextType>(
    () => ({
      ...airQualityContext,
      ...plannerContext,
    }),
    [airQualityContext, plannerContext]
  );
}
