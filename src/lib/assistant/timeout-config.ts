// Centralized AI Request Timeout & Budget Settings
export const DEFAULT_PER_ATTEMPT_TIMEOUT_MS = 4500;
export const DEFAULT_MAX_ROUTE_AI_BUDGET_MS = 10000;

export function getTimeoutSettings(): { perAttemptTimeoutMs: number; maxRouteBudgetMs: number } {
  const envAttempt = Number(process.env.AI_ATTEMPT_TIMEOUT_MS);
  const perAttemptTimeoutMs =
    !isNaN(envAttempt) && isFinite(envAttempt) && envAttempt > 0
      ? envAttempt
      : DEFAULT_PER_ATTEMPT_TIMEOUT_MS;

  const envBudget = Number(process.env.AI_ROUTE_TIMEOUT_MS);
  const maxRouteBudgetMs =
    !isNaN(envBudget) && isFinite(envBudget) && envBudget > 0
      ? envBudget
      : DEFAULT_MAX_ROUTE_AI_BUDGET_MS;

  return { perAttemptTimeoutMs, maxRouteBudgetMs };
}
