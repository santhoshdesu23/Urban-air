import 'server-only';
import {
  ENDPOINT_RATE_LIMITS,
  ProtectedEndpoint,
  RateLimitCheckResult,
  buildRateLimitHeaders,
  makeFailClosedResult,
  makeRateLimitedResult,
} from './rate-limit-config';

/**
 * Maximum number of concurrent rate-limit identity buckets kept in the local
 * development / offline fallback store. Prevents unbounded memory growth without
 * evicting active identities or allowing identity-rotation limit resets.
 */
export const MAX_LOCAL_MEMORY_STORE_ENTRIES = 1000;
const LOCAL_MEMORY_CLEANUP_INTERVAL_OPS = 64;

interface MemoryWindowEntry {
  timestamps: number[];
  expiresAt: number;
}

const localMemoryStore = new Map<string, MemoryWindowEntry>();
let localMemoryOperationCount = 0;

/**
 * Returns the current number of entries held in the local fallback store.
 */
export function getLocalMemoryStoreSize(): number {
  return localMemoryStore.size;
}

function pruneExpiredLocalMemoryEntries(now: number): void {
  for (const [entryKey, entry] of localMemoryStore.entries()) {
    if (entry.expiresAt <= now || entry.timestamps.length === 0) {
      localMemoryStore.delete(entryKey);
    }
  }
}

/**
 * Clears local memory rate-limit entries either for a specific endpoint prefix or globally.
 */
export function resetLocalMemoryRateLimit(endpoint?: ProtectedEndpoint): void {
  if (endpoint) {
    const config = ENDPOINT_RATE_LIMITS[endpoint];
    for (const key of localMemoryStore.keys()) {
      if (key.startsWith(config.prefix)) {
        localMemoryStore.delete(key);
      }
    }
    return;
  }
  localMemoryStore.clear();
  localMemoryOperationCount = 0;
}

/**
 * Fallback sliding-window implementation for local development and offline unit tests.
 */
export function checkLocalMemoryRateLimit(
  endpoint: ProtectedEndpoint,
  pseudonymousId: string
): RateLimitCheckResult {
  const config = ENDPOINT_RATE_LIMITS[endpoint];
  const key = `${config.prefix}:${pseudonymousId}`;
  const now = Date.now();
  const windowStart = now - config.windowMs;

  localMemoryOperationCount += 1;
  if (localMemoryOperationCount >= LOCAL_MEMORY_CLEANUP_INTERVAL_OPS) {
    localMemoryOperationCount = 0;
    pruneExpiredLocalMemoryEntries(now);
  }

  let entry = localMemoryStore.get(key);
  if (!entry) {
    if (localMemoryStore.size >= MAX_LOCAL_MEMORY_STORE_ENTRIES) {
      pruneExpiredLocalMemoryEntries(now);
    }
    if (localMemoryStore.size >= MAX_LOCAL_MEMORY_STORE_ENTRIES) {
      // Never evict active identities; fail closed for new identities when full.
      return makeFailClosedResult(config, 'local_memory_capacity_exhausted', false);
    }
    entry = { timestamps: [], expiresAt: now + config.windowMs };
    localMemoryStore.set(key, entry);
  }

  entry.timestamps = entry.timestamps.filter((ts) => ts > windowStart);

  const isAllowed = entry.timestamps.length < config.limit;
  if (isAllowed) {
    entry.timestamps.push(now);
  }
  const latestTimestamp = entry.timestamps.at(-1) ?? now;
  entry.expiresAt = latestTimestamp + config.windowMs;

  const remaining = Math.max(0, config.limit - entry.timestamps.length);
  const oldestTimestamp = entry.timestamps[0] ?? now;
  const resetMs = oldestTimestamp + config.windowMs;
  const retryAfterSeconds = Math.max(1, Math.ceil((resetMs - now) / 1000));

  if (!isAllowed) {
    return makeRateLimitedResult({
      config,
      limit: config.limit,
      resetMs,
      retryAfterSeconds,
      isDistributed: false,
      reason: 'memory_rate_limited',
    });
  }

  return {
    success: true,
    status: 200,
    limit: config.limit,
    remaining,
    reset: resetMs,
    retryAfterSeconds: 0,
    headers: buildRateLimitHeaders(config.limit, remaining, resetMs),
    isDistributed: false,
  };
}
