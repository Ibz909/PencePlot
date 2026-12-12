import type { Context } from 'hono';
import type { AppEnv } from '../env';
import type { DemoStoreApi } from './types';

/**
 * The store for this request, or null in development without the binding
 * (production refuses to start without one; see parseConfig). The hint asks
 * Cloudflare to keep it in western Europe, near the app's UK visitors.
 */
export function storeFor(c: Context<AppEnv>): DemoStoreApi | null {
  return c.env.STORE?.getByName('demo', { locationHint: 'weur' }) ?? null;
}
