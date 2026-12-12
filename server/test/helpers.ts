import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/app';
import type { AppOptions, Bindings } from '../src/env';
import type { RequestLog } from '../src/lib/logger';
import type { SqlRunner } from '../src/store/core';
import { createStoreCore } from '../src/store/core';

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

export const SITE = 'https://ibz909.github.io';

/** The store's real SQL, on an in-memory SQLite database instead of a Durable Object's. */
export function testStore(now: () => number = () => NOW.getTime()) {
  const database = new DatabaseSync(':memory:');
  const sql: SqlRunner = {
    exec(query, ...bindings) {
      const rows = database.prepare(query).all(...bindings) as Record<string, unknown>[];
      return { toArray: () => rows };
    },
  };
  return { store: createStoreCore(sql, now), sql };
}

/** The live settings, with a fresh store and requests from the site at one address. */
export function setupProduction(options: AppOptions = {}) {
  const { store, sql } = testStore();
  const { app, logs } = setup(options);
  const env: Bindings = {
    ...ENV,
    ENVIRONMENT: 'production',
    ALLOWED_ORIGINS: SITE,
    STORE: { getByName: () => store },
  };
  const call = (
    path: string,
    init: RequestInit = {},
    {
      ip = '203.0.113.9',
      origin = SITE,
      bindings = {},
    }: { ip?: string; origin?: string | null; bindings?: Bindings } = {},
  ) => {
    const headers = new Headers(init.headers);
    headers.set('cf-connecting-ip', ip);
    if (origin !== null) headers.set('Origin', origin);
    return app.request(path, { ...init, headers }, { ...env, ...bindings });
  };
  return { store, sql, logs, call, env };
}
