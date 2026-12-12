import { z } from 'zod';
import type { KvStore } from '../lib/kv';
import { getJson } from '../lib/kv';

/** Keys include the date, so an answer is only ever reused on the day it was written. */
const TTL_SECONDS = 24 * 60 * 60;

const SavedSchema = z.object({ model: z.string(), sentences: z.array(z.string()).min(1) });
export type SavedAnswer = z.infer<typeof SavedSchema>;

/**
 * AI answers about the demo that every visitor would get, kept for the day.
 * Only for routes whose input is the server's own fictional data: anything
 * a visitor typed is never stored.
 */
export async function readAnswer(kv: KvStore, key: string): Promise<SavedAnswer | null> {
  const parsed = SavedSchema.safeParse(await getJson<unknown>(kv, key));
  return parsed.success ? parsed.data : null;
}

export function saveAnswer(kv: KvStore, key: string, answer: SavedAnswer): Promise<void> {
  return kv.put(key, JSON.stringify(answer), { expirationTtl: TTL_SECONDS });
}
