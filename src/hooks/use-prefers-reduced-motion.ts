'use client';

import { useSyncExternalStore } from 'react';

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

function subscribeReducedMotion(onStoreChange: () => void): () => void {
  if (typeof globalThis === 'undefined' || typeof globalThis.matchMedia !== 'function') {
    return () => {};
  }
  const mediaQuery = globalThis.matchMedia(REDUCED_MOTION_QUERY);
  if (typeof mediaQuery.addEventListener !== 'function') {
    return () => {};
  }
  mediaQuery.addEventListener('change', onStoreChange);
  return () => mediaQuery.removeEventListener('change', onStoreChange);
}

function getReducedMotionSnapshot(): boolean {
  if (typeof globalThis === 'undefined' || typeof globalThis.matchMedia !== 'function') {
    return false;
  }
  return globalThis.matchMedia(REDUCED_MOTION_QUERY).matches;
}

/**
 * Subscribes to `(prefers-reduced-motion: reduce)` with SSR fallback (`false`)
 * and automatic listener cleanup.
 */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, getReducedMotionSnapshot, () => false);
}
