import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import type { RequestLog } from '../src/lib/logger';
import { warmUp } from '../src/warmUp';
import { ENV } from './helpers';

describe('the warm-up', () => {
  it('runs every step: one that fails is skipped, and that path starts cold', async () => {
    expect(await warmUp(createApp({ logger: () => undefined }))).toEqual([]);
  });

  it('answers its practice requests successfully, under the app’s own settings', async () => {
    const logs: RequestLog[] = [];
    await warmUp(createApp({ logger: (entry) => logs.push(entry) }));
    expect(logs.map((l) => [l.path, l.status])).toEqual([
      ['/api/v1/health', 200],
      ['/api/v1/demo/summary', 200],
      ['/api/v1/ai/insights', 200],
    ]);
  });

  it('makes no network call, timer or random value, which Cloudflare forbids at start-up', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const timer = vi.spyOn(globalThis, 'setTimeout');
    const uuid = vi.spyOn(crypto, 'randomUUID');
    const random = vi.spyOn(crypto, 'getRandomValues');
    await warmUp(createApp({ logger: () => undefined, newRequestId: () => 'warm-up' }));
    for (const spy of [fetchSpy, timer, uuid, random]) {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
  });

  it('puts the real Response back, even when a step fails', async () => {
    const real = globalThis.Response;
    const broken = createApp({
      logger: () => {
        throw new Error('broken');
      },
    });
    expect(await warmUp(broken)).toContain('health');
    expect(globalThis.Response).toBe(real);

    const app = createApp({ logger: () => undefined });
    await warmUp(app);
    const response = await app.request('/api/v1/health', {}, ENV);
    expect(await response.json()).toMatchObject({ status: 'ok' });
  });
});

describe('the Worker’s entry point', () => {
  it('logs nothing while starting, then gives requests real IDs and logs them', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.doMock('cloudflare:workers', () => ({ DurableObject: Object }));
    const { default: app } = await import('../src/index');
    expect(log).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();

    const response = await app.request('/api/v1/health', {}, ENV);
    expect(response.headers.get('X-Request-Id')).toMatch(/^[0-9a-f-]{36}$/);
    expect(log).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });
});
