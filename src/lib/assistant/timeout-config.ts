// Centralized AI Request Timeout & Budget Settings
export const DEFAULT_PER_ATTEMPT_TIMEOUT_MS = 4500;
export const DEFAULT_MAX_ROUTE_AI_BUDGET_MS = 10000;
export const MAX_PER_ATTEMPT_TIMEOUT_MS = 15000;
export const MAX_ROUTE_AI_BUDGET_MS = 30000;

function parseBoundedTimeout(
  rawValue: string | undefined,
  defaultMs: number,
  maxMs: number
): number {
  const parsed = Number(rawValue);
  if (Number.isNaN(parsed) || !Number.isFinite(parsed) || parsed <= 0) {
    return defaultMs;
  }
  return Math.min(parsed, maxMs);
}

export function getTimeoutSettings(): { perAttemptTimeoutMs: number; maxRouteBudgetMs: number } {
  return {
    perAttemptTimeoutMs: parseBoundedTimeout(
      process.env.AI_ATTEMPT_TIMEOUT_MS,
      DEFAULT_PER_ATTEMPT_TIMEOUT_MS,
      MAX_PER_ATTEMPT_TIMEOUT_MS
    ),
    maxRouteBudgetMs: parseBoundedTimeout(
      process.env.AI_ROUTE_TIMEOUT_MS,
      DEFAULT_MAX_ROUTE_AI_BUDGET_MS,
      MAX_ROUTE_AI_BUDGET_MS
    ),
  };
}
