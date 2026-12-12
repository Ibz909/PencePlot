import { z } from 'zod';
import type { InsightExplanation } from '../../../../src/shared/finance/insightExplanation';
import { isGrounded, multiplesGrounded, readsAsAdvice, readsAsJudgement } from '../guards';
import type { AiProvider, AiReply } from '../provider';
import { AiUnavailableError } from '../provider';
import { BASE_RULES, quoteAsData, runStructured } from '../run';

/** What the model is given: the app's own sentences and what the item was compared with. */
export interface ExplainFacts {
  /** The "Worth a look" item, as the app words it. */
  item: string;
  facts: string[];
  comparedWith: { title: string; rows: { label: string; value: string }[] };
}

const SentencesSchema = z.object({
  sentences: z.array(z.string().trim().min(1).max(240)).min(1).max(3),
});

const PROMPT = [
  BASE_RULES,
  'Explain in 2 or 3 short, plain-English sentences why the app picked out this item from one person’s fictional spending.',
  'Say what it was compared with and how it differs. Use only the facts given. Every amount, percentage and multiple you write (like £67.00, 20% or 1.9×) must appear in the facts exactly as given. Do not calculate new figures.',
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
 * valid JSON, no advice or judgement, and no figure that isn't one of the
 * facts. Any failure falls back to the app's own sentences.
 */
export async function generateExplanation(
  provider: AiProvider | null,
  item: string,
  explanation: InsightExplanation,
): Promise<ExplainResult> {
  const fallback = (reason: string): ExplainResult => ({
    source: 'fallback',
    sentences: explanation.sentences,
    fallbackReason: reason,
  });
  if (!provider) return fallback('not-configured');
  const facts: ExplainFacts = {
    item,
    facts: explanation.sentences,
    comparedWith: explanation.comparedWith,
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
    if (
      !isGrounded(text, explanation.figures) ||
      !multiplesGrounded(text, explanation.figures.multiples)
    ) {
      return { ...fallback('ungrounded'), reply };
    }
    return { source: 'ai', sentences: value.sentences, reply };
  } catch (error) {
    if (error instanceof AiUnavailableError) return fallback(error.reason);
    throw error;
  }
}
