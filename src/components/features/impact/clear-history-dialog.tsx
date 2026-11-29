'use client';

import React, { useRef } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useAccessibleDialog } from '@/hooks/use-accessible-dialog';
import { ClientPortal } from '@/components/ui/client-portal';

function ClearImpactHistoryDialogContent({
  entryCount,
  onCancel,
  onConfirm,
}: Readonly<{
  entryCount: number;
  onCancel: () => void;
  onConfirm: () => void;
}>) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  useAccessibleDialog({ dialogRef, initialFocusRef: cancelButtonRef, onClose: onCancel });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="clear-history-dialog-title"
      aria-describedby="clear-history-dialog-desc"
    >
      <div
        ref={dialogRef}
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
      >
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-rose-100 p-2 text-rose-700 shrink-0">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h3 id="clear-history-dialog-title" className="text-base font-bold text-slate-900">
              Clear Saved Impact History?
            </h3>
            <p
              id="clear-history-dialog-desc"
              className="mt-1.5 text-xs leading-relaxed text-slate-700"
            >
              This will permanently remove all {entryCount} saved commute estimate{' '}
              {entryCount === 1 ? 'entry' : 'entries'} from your local browser storage. This action
              cannot be undone.
            </p>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            ref={cancelButtonRef}
            type="button"
            onClick={onCancel}
            className="min-h-[36px] rounded-xl border border-slate-400 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="min-h-[36px] rounded-xl bg-rose-700 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-rose-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-700 focus-visible:ring-offset-1"
          >
            Confirm Clear History
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Portaled confirmation dialog for clearing saved commute impact history entries.
 */
export function ClearImpactHistoryDialog({
  entryCount,
  onCancel,
  onConfirm,
}: Readonly<{
  entryCount: number;
  onCancel: () => void;
  onConfirm: () => void;
}>) {
  return (
    <ClientPortal>
      <ClearImpactHistoryDialogContent
        entryCount={entryCount}
        onCancel={onCancel}
        onConfirm={onConfirm}
      />
    </ClientPortal>
  );
}
