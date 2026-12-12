import { describe, expect, it } from 'vitest';
import { MAX_BODY_BYTES } from '../src/app';
import type { RateLimiter } from '../src/env';
import { createMemoryRateLimiter } from '../src/lib/memoryRateLimiter';
import { RATE_LIMIT_PER_MINUTE } from '../src/limits';
import type { ErrorJson } from './helpers';
import { ENV, NOW, setup } from './helpers';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('GET /api/v1/health', () => {
  it('reports the service is running, with the version and time', async () => {
    const { call } = setup();
    const response = await call('/api/v1/health');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: 'ok',
      version: '0.1.0',
      time: NOW.toISOString(),
    });
  });
});

describe('request IDs', () => {
  it('gives every response a fresh ID, ignoring one sent by the client', async () => {
    const { call, logs } = setup();
    const first = await call('/api/v1/health', { headers: { 'X-Request-Id': 'forged' } });
    const second = await call('/api/v1/health');

    const id = first.headers.get('X-Request-Id') ?? '';
    expect(id).toMatch(UUID);
    expect(second.headers.get('X-Request-Id')).not.toBe(id);
    expect(logs[0]?.requestId).toBe(id);
  });

  it('puts the same ID in an error body', async () => {
    const { call } = setup();
    const response = await call('/api/v1/nowhere');
    const body = await response.json<ErrorJson>();
    expect(body.error.requestId).toBe(response.headers.get('X-Request-Id'));
  });
});

describe('logging', () => {
  it('logs the path, never the query, and nothing about the client', async () => {
    const { call, logs } = setup();
    await call('/api/v1/demo/summary?month=2026-11', {
      headers: { 'cf-connecting-ip': '203.0.113.9' },
    });

    expect(logs).toHaveLength(1);
    expect(logs[0]).toEqual({
      requestId: expect.stringMatching(UUID) as unknown,
      method: 'GET',
      path: '/api/v1/demo/summary',
      status: 200,
      durationMs: expect.any(Number) as unknown,
    });
    expect(JSON.stringify(logs)).not.toContain('203.0.113.9');
    expect(JSON.stringify(logs)).not.toContain('2026-11');
  });
});

describe('the error envelope', () => {
  it('answers an unknown address with 404', async () => {
    const { call } = setup();
    const response = await call('/api/v1/nowhere');
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({
      error: { code: 'NOT_FOUND', message: 'There is nothing at this address.' },
    });
  });

  it('answers the wrong method with 405 and an Allow header', async () => {
    const { call } = setup();
    const response = await call('/api/v1/health', { method: 'DELETE' });
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toBe('GET');
    expect(await response.json()).toMatchObject({ error: { code: 'METHOD_NOT_ALLOWED' } });
  });

  it('refuses a body over 8 KB with 413', async () => {
    const { call } = setup();
    const response = await call('/api/v1/health', {
      method: 'POST',
      body: 'x'.repeat(MAX_BODY_BYTES + 1),
      headers: { 'Content-Type': 'text/plain' },
    });
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ error: { code: 'PAYLOAD_TOO_LARGE' } });
  });

  it('hides the details of an unexpected crash', async () => {
    const broken: RateLimiter = {
      limit: () => Promise.reject(new TypeError('secret internal detail')),
    };
    const { call, logs } = setup({ rateLimiter: broken });
    const response = await call('/api/v1/health');

    expect(response.status).toBe(500);
    const text = await response.text();
    expect(text).toContain('"code":"INTERNAL"');
    expect(text).not.toContain('secret internal detail');
    expect(logs[0]).toMatchObject({ status: 500, error: 'TypeError' });
  });
});

describe('configuration', () => {
  it.each([
    ['a missing environment', { ...ENV, ENVIRONMENT: undefined }],
    ['no allowed origins', { ...ENV, ALLOWED_ORIGINS: '' }],
    ['an origin with a path', { ...ENV, ALLOWED_ORIGINS: 'https://ibz909.github.io/PencePlot' }],
    ['plain http beyond localhost', { ...ENV, ALLOWED_ORIGINS: 'http://example.com' }],
  ])('refuses to serve with %s, without saying why', async (_case, env) => {
    const { call } = setup();
    const response = await call('/api/v1/health', undefined, env);
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({
      error: { code: 'CONFIG_INVALID', message: 'The server is not configured correctly.' },
    });
  });
});

describe('security headers', () => {
  it('sends a locked-down policy and no-store on every response', async () => {
    const { call } = setup();
    for (const path of ['/api/v1/health', '/api/v1/nowhere']) {
      const { headers } = await call(path);
      expect(headers.get('Content-Security-Policy')).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
      expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(headers.get('X-Frame-Options')).toBe('SAMEORIGIN');
      expect(headers.get('Referrer-Policy')).toBe('no-referrer');
      expect(headers.get('Strict-Transport-Security')).toContain('max-age=');
      expect(headers.get('Cache-Control')).toBe('no-store');
      expect(headers.get('X-Powered-By')).toBeNull();
    }
  });
});

describe('CORS', () => {
  it('lets the PencePlot site read responses', async () => {
    const { call } = setup();
    const response = await call('/api/v1/health', {
      headers: { Origin: 'https://ibz909.github.io' },
    });
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('https://ibz909.github.io');
    expect(response.headers.get('Access-Control-Expose-Headers')).toContain('X-Request-Id');
  });

  it('gives other sites no permission (it is not access control: the request still runs)', async () => {
    const { call } = setup();
    const response = await call('/api/v1/health', { headers: { Origin: 'https://evil.example' } });
    expect(response.status).toBe(200);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('answers a preflight from the site', async () => {
    const { call } = setup();
    const response = await call('/api/v1/health', {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:5173',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'Content-Type',
      },
    });
    expect(response.status).toBe(204);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173');
    expect(response.headers.get('Access-Control-Allow-Methods')).toContain('POST');
  });
});

describe('rate limiting', () => {
  it(`allows ${String(RATE_LIMIT_PER_MINUTE)} requests a minute per client, then answers 429`, async () => {
    let time = 0;
    const { call } = setup({
      rateLimiter: createMemoryRateLimiter({
        limit: RATE_LIMIT_PER_MINUTE,
        windowMs: 60_000,
        now: () => time,
      }),
    });
    const fromClient = { headers: { 'cf-connecting-ip': '203.0.113.9' } };

    for (let i = 0; i < RATE_LIMIT_PER_MINUTE; i++) {
      expect((await call('/api/v1/health', fromClient)).status).toBe(200);
    }
    const limited = await call('/api/v1/health', fromClient);
    expect(limited.status).toBe(429);
    expect(limited.headers.get('Retry-After')).toBe('60');
    expect(await limited.json()).toMatchObject({ error: { code: 'RATE_LIMITED' } });

    // Another client is unaffected, and the window resets.
    const other = await call('/api/v1/health', { headers: { 'cf-connecting-ip': '198.51.100.1' } });
    expect(other.status).toBe(200);
    time = 60_000;
    expect((await call('/api/v1/health', fromClient)).status).toBe(200);
  });

  it('never counts CORS preflights', async () => {
    const { call } = setup({ rateLimiter: { limit: () => Promise.resolve({ success: false }) } });
    const response = await call('/api/v1/health', {
      method: 'OPTIONS',
      headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Method': 'GET' },
    });
    expect(response.status).toBe(204);
  });
});
