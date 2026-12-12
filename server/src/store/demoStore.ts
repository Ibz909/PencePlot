import { DurableObject } from 'cloudflare:workers';
import type { KvStore } from '../lib/kv';
import type { StoreCore } from './core';
import { createStoreCore } from './core';
import type { DemoStoreApi, MinuteLimit } from './types';

const PURGE_INTERVAL_MS = 60 * 60 * 1000;

/**
 * The Durable Object that hosts the store. The Worker uses a single one
 * ("demo"), so every count is exact, and even running all day it stays
 * inside the free daily allowance. Once anything that expires is written,
 * an hourly alarm deletes what has expired until nothing is left.
 */
export class DemoStore extends DurableObject implements DemoStoreApi {
  readonly #core: StoreCore;

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env);
    this.#core = createStoreCore(ctx.storage.sql);
  }

  hit(limit: MinuteLimit, visitor: string) {
    return this.#core.hit(limit, visitor);
  }

  async countToday(action: string, visitor: string, limit: number) {
    await this.#schedulePurge();
    return this.#core.countToday(action, visitor, limit);
  }

  async startAi(visitor: string, neurons: number, countRequest: boolean) {
    await this.#schedulePurge();
    return this.#core.startAi(visitor, neurons, countRequest);
  }

  settleAi(day: string, difference: number) {
    return this.#core.settleAi(day, difference);
  }

  get(key: string) {
    return this.#core.get(key);
  }

  async put(key: string, value: string, options?: Parameters<KvStore['put']>[2]) {
    await this.#schedulePurge();
    return this.#core.put(key, value, options);
  }

  delete(key: string) {
    return this.#core.delete(key);
  }

  override async alarm() {
    if (this.#core.purge()) await this.ctx.storage.setAlarm(Date.now() + PURGE_INTERVAL_MS);
  }

  async #schedulePurge() {
    if ((await this.ctx.storage.getAlarm()) === null) {
      await this.ctx.storage.setAlarm(Date.now() + PURGE_INTERVAL_MS);
    }
  }
}
