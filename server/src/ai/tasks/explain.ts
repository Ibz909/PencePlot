import { z } from 'zod';
import type { InsightExplanation } from '../../../../src/shared/finance/insightExplanation';
import {
  directionsClaimed,
  isGrounded,
  moneyMentioned,
  multiplesGrounded,
  multiplesMentioned,
  percentagesMentioned,
  readsAsAdvice,
  readsAsJudgement,
} from '../guards';
import type { AiProvider, AiReply } from '../provider';
import { AiUnavailableError } from '../provider';
import { BASE_RULES, quoteAsData, runStructured } from '../run';

/**
 * What the model is given: the app's own sentences about what happened. The
 * app adds its rule and what "usual" means itself, and lists what the item
 * was compared with beside the answer, because the model garbled the first
 * and compared the second wrongly (12 Dec 2026 evaluation).
 */
export interface ExplainFacts {
  facts: string[];
}

const SentencesSchema = z.object({
  sentences: z.array(z.string().trim().min(1).max(240)).min(1).max(2),
});

const PROMPT = [
  BASE_RULES,
  'Explain in 1 or 2 short, plain-English sentences why the app picked out this item from one person’s fictional spending.',
  'Use only the facts given, and compare only what they compare. Every amount, percentage and multiple you write (like £67.00, 20% or 1.9×) must appear in the facts exactly as given. Do not calculate new figures or explain how the app decides.',
  'Describe; do not judge, reassure or advise. British English.',
].join('\n');

export interface ExplainResult {
  source: 'ai' | 'fallback';
  sentences: string[];
  reply?: AiReply;
  fallbackReason?: string;
}

/**
 * Asks the model to put an explanation into words, then checks the reply:
 * valid JSON, no advice or judgement, no figure that isn't one of the
 * facts, and no comparison that goes the other way. The app then adds its
 * rule in its own words. Any failure falls back to the app's own sentences.
 */
export async function generateExplanation(
  provider: AiProvider | null,
  explanation: InsightExplanation,
): Promise<ExplainResult> {
  const fallback = (reason: string): ExplainResult => ({
    source: 'fallback',
    sentences: explanation.sentences,
    fallbackReason: reason,
  });
  if (!provider) return fallback('not-configured');
  const facts: ExplainFacts = {
    facts: explanation.sentences.filter((s) => !explanation.method.includes(s)),
  };

  try {
    const { value, reply } = await runStructured(
      provider,
      {
        task: 'explain',
        messages: [
          { role: 'system', content: PROMPT },
          { role: 'user', content: quoteAsData('Facts', facts) },
        ],
        jsonSchema: z.toJSONSchema(SentencesSchema),
        maxOutputTokens: 600,
        input: facts,
      },
      SentencesSchema,
    );
    const text = value.sentences.join(' ');
    if (readsAsAdvice(text)) return { ...fallback('advice'), reply };
    if (readsAsJudgement(text)) return { ...fallback('judgement'), reply };
    const given = facts.facts.join(' ');
    if (
      !isGrounded(text, { pence: moneyMentioned(given), percents: percentagesMentioned(given) }) ||
      !multiplesGrounded(text, multiplesMentioned(given))
    ) {
      return { ...fallback('ungrounded'), reply };
    }
    if (directionsClaimed(text).some((d) => d !== explanation.direction)) {
      return { ...fallback('comparison'), reply };
    }
    return { source: 'ai', sentences: [...value.sentences, ...explanation.method], reply };
  } catch (error) {
    if (error instanceof AiUnavailableError) return fallback(error.reason);
    throw error;
  }
}
