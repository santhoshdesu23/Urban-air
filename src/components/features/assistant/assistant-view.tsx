'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '@/lib/context/app-context';
import type { AirQualityData, AQIStandard } from '@/types/air-quality';
import type { AssistantMessage } from '@/types/assistant';
import { getStandardBreakdownEntry } from '@/lib/air-quality/standards';
import { AssistantClientRequest, fetchAssistantAdvice, isAbortError } from '@/lib/api/client';
import {
  AssistantComposer,
  AssistantContextBanner,
  AssistantMessageCard,
} from '@/components/features/assistant/assistant-message-card';
import { Sparkles, Loader2, AlertTriangle } from 'lucide-react';

const STARTER_PROMPTS = [
  'Is it safe to go running today?',
  'Should I open my windows right now?',
  'How should I travel to work/college today?',
  'What should my family do during severe smog?',
  'How can I improve indoor air without purchasing an expensive purifier?',
  'What does PM2.5 mean?',
  'Why is my city’s air quality becoming worse in winter?',
] as const;

function resolveStandardMetrics(
  airQuality: AirQualityData | null,
  activeStandard: AQIStandard
): { aqi: number | null; category: string } | null {
  if (!airQuality) return null;
  const entry = getStandardBreakdownEntry(airQuality.current, activeStandard);
  return { aqi: entry.aqi, category: entry.category };
}

function createInitialAssistantMessage(params: {
  locationName: string;
  metrics: { aqi: number | null; category: string } | null;
  retrievedAt: string | undefined;
  activeStandard: AQIStandard;
  isLoadingAqi: boolean;
}): AssistantMessage {
  const { locationName, metrics, retrievedAt, activeStandard, isLoadingAqi } = params;
  const contextText =
    isLoadingAqi && !metrics
      ? `Synchronizing with the latest Copernicus CAMS modeled air-quality estimates for ${locationName} (${activeStandard} standard)...`
      : `I have synchronized with the latest Copernicus CAMS modeled air-quality estimates for ${locationName} (Current AQI: ${
          metrics?.aqi ?? 'Data unavailable'
        }, ${metrics?.category ?? 'Unavailable'}, ${activeStandard} standard).`;

  return {
    id: 'welcome-msg',
    role: 'assistant',
    content: `Hello! I am your BreatheWise Environmental Intelligence Advisor. ${contextText} Ask me anything about exposure mitigation, outdoor activity timing, indoor air purification, or sustainable commuting!`,
    createdAt: retrievedAt ?? 'initial-welcome',
  };
}

async function submitAssistantQuery(params: {
  candidateQuery: string;
  isSubmittingRef: React.RefObject<boolean>;
  abortControllerRef: React.RefObject<AbortController | null>;
  payloadContext: Omit<AssistantClientRequest, 'message'>;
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
    const data = await fetchAssistantAdvice(
      {
        message: textToSend,
        ...payloadContext,
      },
      controller.signal
    );
    if (controller.signal.aborted || abortControllerRef.current !== controller) {
      return;
    }

    const summary = data.structuredResponse.summary;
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
    if (isAbortError(err) || controller.signal.aborted) {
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

  const standardMetrics = useMemo(
    () => resolveStandardMetrics(airQuality, activeStandard),
    [airQuality, activeStandard]
  );

  const welcomeMessage = useMemo(
    () =>
      createInitialAssistantMessage({
        locationName: currentLocation.name,
        metrics: standardMetrics,
        retrievedAt: airQuality?.retrievedAt,
        activeStandard,
        isLoadingAqi,
      }),
    [currentLocation.name, standardMetrics, airQuality?.retrievedAt, activeStandard, isLoadingAqi]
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
        activeStandard={activeStandard}
        aqi={standardMetrics?.aqi}
        category={standardMetrics?.category}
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

      {/* Conversation History Thread */}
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
          <Loader2
            className="h-4 w-4 motion-safe:animate-spin text-emerald-700"
            aria-hidden="true"
          />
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
