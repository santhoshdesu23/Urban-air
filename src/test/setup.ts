import '@testing-library/jest-dom';
import { beforeEach } from 'vitest';
import { resetRateLimiter } from '@/lib/security/distributed-rate-limit';

// Strict Test Isolation:
// Ensure automated tests never accidentally invoke live Upstash Redis or AI provider APIs
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;
delete process.env.AI_GATEWAY_API_KEY;
delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
delete process.env.GOOGLE_GENERATIVE_AI_API_KEY_1;
delete process.env.GOOGLE_GENERATIVE_AI_API_KEY_2;
delete process.env.OPENAI_API_KEY;
delete process.env.OPENAI_API_KEY_1;
delete process.env.OPENAI_API_KEY_2;

// Set safe non-sensitive defaults for testing
process.env.RATE_LIMIT_HASH_SECRET = 'test-environment-dummy-hash-secret-32ch';

// Reset rate limiter state before every test to guarantee test isolation
beforeEach(() => {
  resetRateLimiter();
});

// JSDOM does not implement ResizeObserver (required by Recharts ResponsiveContainer in component tests)
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
