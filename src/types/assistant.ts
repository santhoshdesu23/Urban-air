export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: string;
  structuredResponse?: AssistantStructuredResponse;
  isDeterministicFallback?: boolean;
  providerNotice?: string;
}

export interface AssistantStructuredResponse {
  summary: string;
  aqiContext: string;
  recommendedActions: string[];
  reasons: string[];
  personalImpact: string;
  environmentalImpact: string;
  confidence: 'High' | 'Moderate' | 'Low';
  sources: string[];
  safetyCaveats: string[];
}

export interface AssistantChatRequest {
  message: string;
  locationName: string;
  lat?: number;
  lon?: number;
  /** Server-authoritative AQI populated internally by backend services; never accepted from client */
  currentAqi?: number | null;
  /** Server-authoritative dominant pollutant populated internally by backend services; never accepted from client */
  dominantPollutant?: string | null;
  activeStandard: string;
  lifestyle?: string;
  transport?: string;
  hasSensitiveMembers?: boolean;
}
