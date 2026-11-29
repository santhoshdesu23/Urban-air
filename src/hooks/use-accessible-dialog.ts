'use client';

import { useEffect, useSyncExternalStore, RefObject } from 'react';

const emptySubscribe = () => () => {};

/**
 * Returns `true` on the client after hydration and `false` during SSR
 * without triggering hydration mismatches.
 */
export function useIsClient(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface UseAccessibleDialogOptions {
  dialogRef: RefObject<HTMLElement | null>;
  initialFocusRef?: RefObject<HTMLElement | null>;
  onClose: () => void;
}

function isNotExplicitlyHiddenOrDisabled(el: HTMLElement): boolean {
  if (el.matches(':disabled') || el.closest('[hidden], [inert], [aria-hidden="true"]') !== null) {
    return false;
  }
  if (typeof globalThis !== 'undefined' && typeof globalThis.getComputedStyle === 'function') {
    const style = globalThis.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') {
      return false;
    }
  }
  return true;
}

function isFocusableElementVisible(el: HTMLElement): boolean {
  if (el === document.activeElement) {
    return true;
  }
  if (!isNotExplicitlyHiddenOrDisabled(el)) {
    return false;
  }
  return el.getClientRects().length > 0;
}

function focusInitialDialogElement(
  dialogEl: HTMLElement | null,
  initialFocusRef?: RefObject<HTMLElement | null>
): void {
  if (initialFocusRef?.current && isFocusableElementVisible(initialFocusRef.current)) {
    initialFocusRef.current.focus();
    return;
  }
  if (!dialogEl) {
    return;
  }
  const candidates = Array.from(dialogEl.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  const initialFallback =
    initialFocusRef?.current && isNotExplicitlyHiddenOrDisabled(initialFocusRef.current)
      ? initialFocusRef.current
      : undefined;
  const firstVisible =
    candidates.find(isFocusableElementVisible) ??
    initialFallback ??
    candidates.find(isNotExplicitlyHiddenOrDisabled);
  firstVisible?.focus();
}

function handleDialogTabKey(event: KeyboardEvent, dialogEl: HTMLElement | null): void {
  if (!dialogEl) {
    return;
  }
  const focusables = Array.from(dialogEl.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    isFocusableElementVisible
  );

  if (focusables.length === 0) {
    event.preventDefault();
    return;
  }

  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (!first || !last) {
    event.preventDefault();
    return;
  }

  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

let activeDialogLockCount = 0;
let savedBodyOverflow = '';
const activeDialogStack: HTMLElement[] = [];

function acquireBodyScrollLock(): () => void {
  if (typeof document === 'undefined') {
    return () => {};
  }
  if (activeDialogLockCount === 0) {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  activeDialogLockCount += 1;

  return () => {
    activeDialogLockCount = Math.max(0, activeDialogLockCount - 1);
    if (activeDialogLockCount === 0) {
      document.body.style.overflow = savedBodyOverflow;
    }
  };
}

function shouldMarkSiblingInert(child: Element, modalBoundary: HTMLElement): child is HTMLElement {
  if (!(child instanceof HTMLElement)) return false;
  const tag = child.tagName;
  if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NEXTJS-PORTAL') return false;
  if (child === modalBoundary || child.contains(modalBoundary)) return false;
  return !child.hasAttribute('inert');
}

function acquireBackgroundInertness(dialogEl: HTMLElement | null): () => void {
  if (typeof document === 'undefined' || !dialogEl) {
    return () => {};
  }
  const modalBoundary = dialogEl.closest<HTMLElement>('[role="dialog"]') ?? dialogEl;
  const affected: HTMLElement[] = [];

  for (const child of Array.from(document.body.children)) {
    if (!shouldMarkSiblingInert(child, modalBoundary)) continue;
    child.setAttribute('inert', '');
    affected.push(child);
  }

  return () => {
    for (const el of affected) {
      el.removeAttribute('inert');
    }
  };
}

function removeFromDialogStack(dialogEl: HTMLElement | null): void {
  if (!dialogEl) {
    return;
  }
  const idx = activeDialogStack.lastIndexOf(dialogEl);
  if (idx !== -1) {
    activeDialogStack.splice(idx, 1);
  }
}

function createDialogKeyDownHandler(
  dialogEl: HTMLElement | null,
  onClose: () => void
): (event: KeyboardEvent) => void {
  return (event: KeyboardEvent) => {
    if (event.defaultPrevented) {
      return;
    }
    if (dialogEl && activeDialogStack.at(-1) !== dialogEl) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === 'Tab') {
      handleDialogTabKey(event, dialogEl);
    }
  };
}

/**
 * Provides WCAG 2.2 AA accessible dialog behavior:
 * - Saves trigger focus on mount and restores it on unmount.
 * - Moves initial keyboard focus into the dialog.
 * - Locks body scroll and marks underlying body siblings inert while open.
 * - Closes cleanly on Escape.
 * - Traps Tab / Shift+Tab cycling within the dialog.
 */
export function useAccessibleDialog({
  dialogRef,
  initialFocusRef,
  onClose,
}: Readonly<UseAccessibleDialogOptions>): void {
  useEffect(() => {
    const dialogEl = dialogRef.current;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (dialogEl) {
      activeDialogStack.push(dialogEl);
    }
    const releaseInertness = acquireBackgroundInertness(dialogEl);
    const releaseScrollLock = acquireBodyScrollLock();

    focusInitialDialogElement(dialogEl, initialFocusRef);

    const handleKeyDown = createDialogKeyDownHandler(dialogEl, onClose);
    globalThis.addEventListener('keydown', handleKeyDown);
    return () => {
      globalThis.removeEventListener('keydown', handleKeyDown);
      removeFromDialogStack(dialogEl);
      releaseInertness();
      releaseScrollLock();
      previouslyFocused?.focus();
    };
  }, [dialogRef, initialFocusRef, onClose]);
}
