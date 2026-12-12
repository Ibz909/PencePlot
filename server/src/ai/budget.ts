import type { DemoStoreApi } from '../store/types';
import type { AiModelId } from './models';
import { neuronsFor } from './models';
import type { AiProvider, AiRequest } from './provider';
import { AiUnavailableError } from './provider';

/** Deliberately low (English is nearer 4), so prompts are over-counted, not under. */
const CHARS_PER_TOKEN = 3;

/** The most a call could reasonably cost: its whole prompt and the longest reply allowed. */
export function neuronEstimate(model: AiModelId, request: AiRequest): number {
  const prompt =
    request.messages.reduce((sum, m) => sum + m.content.length, 0) +
    JSON.stringify(request.jsonSchema).length;
  return neuronsFor(model, Math.ceil(prompt / CHARS_PER_TOKEN), request.maxOutputTokens);
}

/**
 * Wraps a provider for one request so it stays within the daily cap and the
 * visitor's daily limit. Each call's worst case is reserved first and
 * corrected from the reported usage afterwards. A call that fails or times
 * out keeps its reservation, as the model may still have done the work.
 */
export function withBudget(
  provider: AiProvider,
  { store, visitor, model }: { store: DemoStoreApi; visitor: string; model: AiModelId },
): AiProvider {
  let counted = false;
  return {
    name: provider.name,
    async generate(request) {
      const reserved = neuronEstimate(model, request);
      const start = await store.startAi(visitor, reserved, !counted);
      if (!start.ok) throw new AiUnavailableError(start.reason);
      counted = true;
      const reply = await provider.generate(request);
      if (reply.usage) {
        const used = neuronsFor(model, reply.usage.inputTokens, reply.usage.outputTokens);
        // The answer is good even if the correction fails; the reservation just stays.
        await store.settleAi(start.day, used - reserved).catch(() => undefined);
      }
      return reply;
    },
  };
}
