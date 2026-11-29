'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '@/lib/context/app-context';
import type { AirQualityData, AQIStandard } from '@/types/air-quality';
import { AssistantMessage } from '@/types/assistant';
import { getStandardBreakdownEntry } from '@/lib/air-quality/standards';
import { Sparkles, Send, Loader2, CheckCircle2, AlertTriangle } from 'lucide-react';

const STARTER_PROMPTS = [
  'Is it safe to go running today?',
  'Should I open my windows right now?',
  'How should I travel to work/college today?',
  'What should my family do during severe smog?',
  'How can I improve indoor air without purchasing an expensive purifier?',
  'What does PM2.5 mean?',
  'Why is my city’s air quality becoming worse in winter?',
];

interface AssistantRequestPayload {
  message: string;
  locationName: string;
  lat: number;
  lon: number;
  activeStandard: string;
  lifestyle: string;
  transport: string;
  hasSensitiveMembers: boolean;
}

async function fetchAssistantResponse(payload: AssistantRequestPayload, signal?: AbortSignal) {
  const res = await fetch('/api/assistant', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new Error(errJson.error ?? `HTTP error ${res.status}`);
  }

  return res.json();
}

function AssistantMessageCard({ msg }: Readonly<{ msg: AssistantMessage }>) {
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
                {structured.recommendedActions.map((action) => (
                  <li
                    key={`${msg.id}-act-${action}`}
                    className="flex items-start gap-2 text-slate-800"
                  >
                    <CheckCircle2
                      className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>{action}</span>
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
                {structured.reasons.map((r) => (
                  <li key={`${msg.id}-rsn-${r}`}>{r}</li>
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

function AssistantContextBanner({
  locationName,
  aqi,
  category,
  dominantPollutant,
}: Readonly<{
  locationName: string;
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
          AQI: {aqi ?? 'Unavailable'} ({category ?? 'Unavailable'})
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

function AssistantComposer({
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

function resolveStandardWelcomeMetrics(
  airQuality: AirQualityData | null,
  activeStandard: AQIStandard
): { aqi: number | null; category: string } | null {
  if (!airQuality) return null;
  const entry = getStandardBreakdownEntry(airQuality.current, activeStandard);
  return { aqi: entry.aqi, category: entry.category };
}

function createInitialAssistantMessage(params: {
  locationName: string;
  airQuality: AirQualityData | null;
  activeStandard: AQIStandard;
  isLoadingAqi: boolean;
}): AssistantMessage {
  const metrics = resolveStandardWelcomeMetrics(params.airQuality, params.activeStandard);
  const contextText =
    params.isLoadingAqi && !metrics
      ? `Synchronizing with the latest Copernicus CAMS modeled air-quality estimates for ${params.locationName} (${params.activeStandard} standard)...`
      : `I have synchronized with the latest Copernicus CAMS modeled air-quality estimates for ${
          params.locationName
        } (Current AQI: ${metrics?.aqi ?? 'Data unavailable'}, ${
          metrics?.category ?? 'Unavailable'
        }, ${params.activeStandard} standard).`;

  return {
    id: 'welcome-msg',
    role: 'assistant',
    content: `Hello! I am your BreatheWise Environmental Intelligence Advisor. ${contextText} Ask me anything about exposure mitigation, outdoor activity timing, indoor air purification, or sustainable commuting!`,
    createdAt: params.airQuality?.retrievedAt ?? 'initial-welcome',
  };
}

async function submitAssistantQuery(params: {
  candidateQuery: string;
  isSubmittingRef: React.RefObject<boolean>;
  abortControllerRef: React.RefObject<AbortController | null>;
  payloadContext: Omit<AssistantRequestPayload, 'message'>;
  setErrorText: React.Dispatch<React.SetStateAction<string | null>>;
  setMessages: React.Dispatch<React.SetStateAction<AssistantMessage[]>>;
  setInputMessage: React.Dispatch<React.SetStateAction<string>>;
  setIsLoading: React.Dispatch<React.SetStateAction<boolean>>;
  setAnnouncementText: React.Dispatch<React.SetStateAction<string>>;
}): Promise<void> {
  const {
    candidateQuery,
    isSubmittingRef,
    abortControllerRef,
    payloadContext,
    setErrorText,
    setMessages,
    setInputMessage,
    setIsLoading,
    setAnnouncementText,
  } = params;
  const textToSend = candidateQuery.trim();
  if (!textToSend || isSubmittingRef.current) return;

  abortControllerRef.current?.abort();
  const controller = new AbortController();
  abortControllerRef.current = controller;

  isSubmittingRef.current = true;
  setErrorText(null);
  const userMsg: AssistantMessage = {
    id: `usr-${Date.now()}`,
    role: 'user',
    content: textToSend,
    createdAt: new Date().toISOString(),
  };

  setMessages((prev) => [...prev, userMsg]);
  setInputMessage('');
  setIsLoading(true);

  try {
    const data = await fetchAssistantResponse(
      {
        message: textToSend,
        ...payloadContext,
      },
      controller.signal
    );
    if (controller.signal.aborted) {
      return;
    }

    const summary = data.structuredResponse?.summary ?? 'Analysis complete.';
    const assistantMsg: AssistantMessage = {
      id: `asst-${Date.now()}`,
      role: 'assistant',
      content: summary,
      createdAt: new Date().toISOString(),
      structuredResponse: data.structuredResponse,
      isDeterministicFallback: data.isDeterministicFallback,
      providerNotice: data.providerNotice,
    };

    setMessages((prev) => [...prev, assistantMsg]);
    setAnnouncementText(`BreatheWise Advisor response: ${summary}`);
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return;
    }
    console.error('Assistant error:', err);
    const msg =
      err instanceof Error ? err.message : 'Unable to generate advice right now. Please try again.';
    setErrorText(msg);
  } finally {
    if (abortControllerRef.current === controller) {
      isSubmittingRef.current = false;
      setIsLoading(false);
    }
  }
}

export function AssistantView() {
  const { currentLocation, airQuality, isLoadingAqi, activeStandard, profile } = useApp();

  const [inputMessage, setInputMessage] = useState('');
  const [conversationMessages, setConversationMessages] = useState<AssistantMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [announcementText, setAnnouncementText] = useState('');
  const isSubmittingRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const controllerRef = abortControllerRef;
    return () => {
      controllerRef.current?.abort();
    };
  }, []);

  const welcomeMessage = useMemo(
    () =>
      createInitialAssistantMessage({
        locationName: currentLocation.name,
        airQuality,
        activeStandard,
        isLoadingAqi,
      }),
    [currentLocation.name, airQuality, activeStandard, isLoadingAqi]
  );

  const displayedMessages = useMemo(
    () => [welcomeMessage, ...conversationMessages],
    [welcomeMessage, conversationMessages]
  );

  const handleSubmit = async (queryText?: string) => {
    const candidateQuery = queryText && queryText.trim().length > 0 ? queryText : inputMessage;
    await submitAssistantQuery({
      candidateQuery,
      isSubmittingRef,
      abortControllerRef,
      payloadContext: {
        locationName: currentLocation.name,
        lat: currentLocation.latitude,
        lon: currentLocation.longitude,
        activeStandard,
        lifestyle: profile.lifestyle,
        transport: profile.transport,
        hasSensitiveMembers: profile.hasSensitiveMembers,
      },
      setErrorText,
      setMessages: setConversationMessages,
      setInputMessage,
      setIsLoading,
      setAnnouncementText,
    });
  };

  return (
    <div className="space-y-6 pb-24 scroll-pb-28">
      {/* Header */}
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="rounded-xl bg-gradient-to-br from-emerald-700 to-teal-800 p-2 text-white">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">
              GenAI Environmental Air Advisor
            </h1>
            <p className="text-xs text-slate-600">
              Context-aware advisor grounded in Copernicus CAMS modeled estimates for{' '}
              {currentLocation.name}.
            </p>
          </div>
        </div>
      </div>

      {/* Context Badge Banner */}
      <AssistantContextBanner
        locationName={currentLocation.name}
        aqi={airQuality?.current.aqi}
        category={airQuality?.current.category}
        dominantPollutant={airQuality?.current.dominantPollutant}
      />

      {/* Suggested Starter Prompts */}
      <div>
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 block mb-2">
          Recommended Inquiries:
        </span>
        <div className="flex flex-wrap gap-2">
          {STARTER_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              aria-disabled={isLoading}
              aria-busy={isLoading}
              onClick={() => {
                if (isLoading) return;
                void handleSubmit(prompt);
              }}
              className="rounded-xl border border-slate-400 bg-white px-3 py-1.5 text-left text-xs font-medium text-slate-800 hover:border-emerald-700 hover:text-emerald-900 hover:bg-emerald-50/30 transition shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            >
              {prompt}
            </button>
          ))}
        </div>
      </div>

      {/* Dedicated Concise Screen-Reader Status Region */}
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {announcementText}
      </div>

      {/* Visible Conversation History (without wrapping entire history in aria-live) */}
      <section aria-label="Conversation history" className="space-y-4">
        {displayedMessages.map((msg) => (
          <AssistantMessageCard key={msg.id} msg={msg} />
        ))}
      </section>

      {isLoading ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-2xl bg-white border border-slate-300 p-4 text-xs text-slate-800 shadow-2xs"
        >
          <Loader2 className="h-4 w-4 animate-spin text-emerald-700" aria-hidden="true" />
          <span>Consulting atmospheric models and compiling validated advice...</span>
        </div>
      ) : null}

      {errorText ? (
        <div
          role="alert"
          className="rounded-2xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-900 flex items-center gap-2"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorText}</span>
        </div>
      ) : null}

      <AssistantComposer
        inputMessage={inputMessage}
        isLoading={isLoading}
        onChange={setInputMessage}
        onSubmit={() => {
          void handleSubmit();
        }}
      />
    </div>
  );
}
