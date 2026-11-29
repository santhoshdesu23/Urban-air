import React from 'react';
import type { AQIStandard } from '@/types/air-quality';
import type { AssistantMessage } from '@/types/assistant';
import { CheckCircle2, AlertTriangle, Send } from 'lucide-react';

function toUniqueKeyedItems(
  items: readonly string[],
  prefix: string
): ReadonlyArray<{ key: string; value: string }> {
  const seen = new Map<string, number>();
  return items.map((value) => {
    const count = (seen.get(value) ?? 0) + 1;
    seen.set(value, count);
    return { key: `${prefix}-${value}#${count}`, value };
  });
}

export function AssistantMessageCard({ msg }: Readonly<{ msg: AssistantMessage }>) {
  if (msg.role === 'user') {
    return (
      <article className="flex flex-col items-end">
        <h2 className="sr-only">Your question</h2>
        <div className="max-w-xl rounded-3xl rounded-tr-sm bg-emerald-700 px-5 py-3 text-xs font-semibold text-white shadow-xs">
          {msg.content}
        </div>
      </article>
    );
  }

  const structured = msg.structuredResponse;
  const providerLabel =
    msg.providerNotice ??
    (msg.isDeterministicFallback
      ? 'Grounded via BreatheWise Deterministic Environmental Intelligence Engine'
      : 'Live Generative AI Response via Vercel AI SDK');

  return (
    <article className="flex flex-col items-start">
      <h2 className="sr-only">BreatheWise Advisor response</h2>
      <div className="w-full max-w-3xl rounded-3xl rounded-tl-sm border border-slate-200/80 bg-white p-6 shadow-xs sm:p-7">
        {/* Assistant Disclosure Notice */}
        {msg.isDeterministicFallback !== undefined || Boolean(msg.providerNotice) ? (
          <div className="mb-4 rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-700 flex items-center justify-between">
            <span>{providerLabel}</span>
            {structured?.confidence ? (
              <span className="font-semibold text-emerald-900">
                Confidence: {structured.confidence}
              </span>
            ) : null}
          </div>
        ) : null}

        {/* Summary */}
        <p className="text-sm font-bold leading-relaxed text-slate-900">{msg.content}</p>

        {/* Structured Content Breakdown */}
        {structured ? (
          <div className="mt-5 space-y-4 text-xs">
            {/* AQI Context */}
            <div className="rounded-xl bg-slate-50 p-3 text-slate-600 border border-slate-200/50">
              <strong className="text-slate-800 font-semibold block">Atmospheric Context:</strong>
              {structured.aqiContext}
            </div>

            {/* Recommended Actions */}
            <div>
              <strong className="text-slate-800 font-bold block mb-1.5 uppercase text-[11px] tracking-wider">
                Recommended Action Steps:
              </strong>
              <ul className="space-y-1.5">
                {toUniqueKeyedItems(structured.recommendedActions, `${msg.id}-act`).map((entry) => (
                  <li key={entry.key} className="flex items-start gap-2 text-slate-800">
                    <CheckCircle2
                      className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>{entry.value}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Reasons */}
            <div>
              <strong className="text-slate-800 font-bold block mb-1.5 uppercase text-[11px] tracking-wider">
                Why It Is Recommended:
              </strong>
              <ul className="space-y-1 list-disc pl-4 text-slate-600">
                {toUniqueKeyedItems(structured.reasons, `${msg.id}-rsn`).map((entry) => (
                  <li key={entry.key}>{entry.value}</li>
                ))}
              </ul>
            </div>

            {/* Impacts Grid */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-teal-200/80 bg-teal-50/40 p-3">
                <strong className="text-teal-900 font-bold block text-[11px] uppercase tracking-wider">
                  Personal Exposure Impact
                </strong>
                <p className="mt-1 text-teal-950">{structured.personalImpact}</p>
              </div>
              <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/40 p-3">
                <strong className="text-emerald-900 font-bold block text-[11px] uppercase tracking-wider">
                  Environmental Footprint Impact
                </strong>
                <p className="mt-1 text-emerald-950">{structured.environmentalImpact}</p>
              </div>
            </div>

            {/* Sources & Safety Caveats */}
            <div className="border-t border-slate-100 pt-3 text-[11px] space-y-1 text-slate-600">
              <div>
                <strong className="text-slate-800">Guideline Sources:</strong>{' '}
                {structured.sources.join(' · ')}
              </div>
              <div className="text-amber-900 flex items-start gap-1">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{structured.safetyCaveats[0]}</span>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </article>
  );
}

export function AssistantContextBanner({
  locationName,
  activeStandard,
  aqi,
  category,
  dominantPollutant,
}: Readonly<{
  locationName: string;
  activeStandard: AQIStandard;
  aqi: number | null | undefined;
  category: string | undefined;
  dominantPollutant: string | null | undefined;
}>) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-slate-900">Active Atmospheric Context:</span>
        <span className="rounded-md bg-white px-2 py-0.5 font-bold text-emerald-800 border border-slate-200">
          {locationName}
        </span>
        <span className="rounded-md bg-white px-2 py-0.5 font-bold text-slate-800 border border-slate-200">
          {activeStandard.replace('_', ' ')} AQI: {aqi ?? 'Unavailable'} (
          {category ?? 'Unavailable'})
        </span>
        <span className="rounded-md bg-white px-2 py-0.5 font-bold text-slate-800 border border-slate-200">
          Dominant: {dominantPollutant ?? 'Unavailable'}
        </span>
      </div>

      <span className="text-[11px] text-slate-600">
        Strict schema validation with Zod · Never fabricates readings
      </span>
    </div>
  );
}

export function AssistantComposer({
  inputMessage,
  isLoading,
  onChange,
  onSubmit,
}: Readonly<{
  inputMessage: string;
  isLoading: boolean;
  onChange: (val: string) => void;
  onSubmit: () => void;
}>) {
  const canSubmit = inputMessage.trim().length > 0 && !isLoading;

  return (
    <div className="sticky bottom-4 z-20">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!canSubmit) return;
          onSubmit();
        }}
        className="flex items-center gap-2 rounded-2xl border border-slate-500 bg-white p-2 shadow-lg focus-within:border-emerald-700 focus-within:ring-2 focus-within:ring-emerald-700 focus-within:ring-offset-1"
      >
        <label htmlFor="assistant-query-input" className="sr-only">
          Ask a question about today&apos;s air quality or outdoor routines
        </label>
        <input
          id="assistant-query-input"
          type="text"
          value={inputMessage}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Ask BreatheWise about today's air, running, masks, window ventilation..."
          maxLength={1000}
          className="w-full bg-transparent px-3 text-xs text-slate-900 placeholder:text-slate-500 focus:outline-none sm:text-sm"
        />
        <button
          type="submit"
          aria-disabled={!canSubmit}
          aria-busy={isLoading}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-xs transition hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1 aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
          aria-label={isLoading ? 'Sending question, please wait' : 'Send question'}
        >
          <Send className="h-4 w-4" aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}
