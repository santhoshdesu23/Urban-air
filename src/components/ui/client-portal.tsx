'use client';

import React from 'react';
import { createPortal } from 'react-dom';
import { useIsClient } from '@/hooks/use-accessible-dialog';

/**
 * Renders children into `document.body` only after client hydration.
 */
export function ClientPortal({ children }: Readonly<{ children: React.ReactNode }>) {
  const isClient = useIsClient();
  if (!isClient) {
    return null;
  }
  return createPortal(children, document.body);
}
