'use client';

import Link from 'next/link';
import { AlertCircle, Home, RotateCcw } from 'lucide-react';

interface RouteErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function RouteError(props: Readonly<RouteErrorProps>) {
  const { reset } = props;

  return (
    <section
      aria-labelledby="route-error-heading"
      role="alert"
      className="mx-auto my-8 max-w-2xl rounded-3xl border border-rose-300 bg-rose-50/85 p-8 text-center shadow-sm"
    >
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100 text-rose-700">
        <AlertCircle className="h-6 w-6" aria-hidden="true" />
      </div>
      <h1 id="route-error-heading" className="mt-4 text-xl font-bold text-slate-900">
        Something went wrong while loading this view
      </h1>
      <p id="route-error-description" className="mt-2 text-sm text-slate-700">
        BreatheWise encountered an unexpected display error. Your saved preferences and air-quality
        settings remain intact.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => reset()}
          aria-describedby="route-error-description"
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          Try again
        </button>
        <Link
          href="/"
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
        >
          <Home className="h-4 w-4" aria-hidden="true" />
          Return to Dashboard
        </Link>
      </div>
    </section>
  );
}
