import Link from 'next/link';
import { Compass, Home, Wind } from 'lucide-react';

export default function NotFound() {
  return (
    <section
      aria-labelledby="not-found-heading"
      className="mx-auto my-8 max-w-2xl rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm"
    >
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
        <Compass className="h-6 w-6" aria-hidden="true" />
      </div>
      <p className="mt-4 text-xs font-bold uppercase tracking-wider text-emerald-700">Error 404</p>
      <h1 id="not-found-heading" className="mt-1 text-2xl font-bold text-slate-900">
        Page Not Found
      </h1>
      <p className="mt-2 text-sm text-slate-700">
        The BreatheWise view or route you requested could not be found. Check the web address or
        navigate back to live air-quality tracking.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Link
          href="/"
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
        >
          <Home className="h-4 w-4" aria-hidden="true" />
          Return to Dashboard
        </Link>
        <Link
          href="/assistant"
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
        >
          <Wind className="h-4 w-4" aria-hidden="true" />
          Ask Clean-Air Assistant
        </Link>
      </div>
    </section>
  );
}
