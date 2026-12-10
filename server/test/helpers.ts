import { createApp } from '../src/app';
import type { AppOptions, Bindings } from '../src/env';
import type { RequestLog } from '../src/lib/logger';

/** 15 November 2026, midday UTC. */
export const NOW = new Date('2026-11-15T12:00:00.000Z');

export const ENV: Bindings = {
  ENVIRONMENT: 'development',
  ALLOWED_ORIGINS: 'https://ibz909.github.io,http://localhost:5173',
  // A test value, not a secret: tests sign and verify webhooks with it.
  WEBHOOK_SIGNING_SECRET: 'test-only-webhook-signing-value',
};

/** A fresh app per test, with a fixed clock and captured logs. */
export function setup(options: AppOptions = {}) {
  const logs: RequestLog[] = [];
  const app = createApp({
    now: () => NOW,
    logger: (entry) => {
      logs.push(entry);
    },
    ...options,
  });
  return {
    app,
    logs,
    call: (path: string, init?: RequestInit, env: Bindings = ENV) => app.request(path, init, env),
  };
}

export interface ErrorJson {
  error: {
    code: string;
    message: string;
    requestId: string;
    details?: { path: string; message: string }[];
  };
}
