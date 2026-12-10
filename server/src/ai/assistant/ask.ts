import { z } from 'zod';
import type { AskTurn, LookupResult } from '../../../../src/shared/api/contracts';
import { CATEGORY_DEFINITIONS } from '../../../../src/shared/categories';
import { shiftMonth } from '../../../../src/utils/dates';
import {
  isGrounded,
  moneyMentioned,
  percentagesMentioned,
  readsAsAdvice,
  readsAsJudgement,
} from '../guards';
import type { AiProvider, AiReply } from '../provider';
import { AiUnavailableError } from '../provider';
import { BASE_RULES, quoteAsData, runStructured } from '../run';
import type { LookupContext } from './lookups';
import { checkCall, LOOKUP_DESCRIPTIONS, LookupCallSchema, runLookup } from './lookups';

/** The most lookups one question may run. */
export const MAX_LOOKUPS = 3;

export const REFUSAL_ADVICE =
  'I can describe the demo’s figures, but I can’t give financial advice or recommendations.';
export const REFUSAL_OFF_TOPIC =
  'I can only answer questions about the demo’s transactions, budgets, recurring payments and savings goals.';
export const UNCLEAR =
  'I couldn’t tell which figures to look up. Try asking about a month’s spending, budgets, recurring payments or savings goals.';
export const FALLBACK_SENTENCE = 'Here are the figures the app calculated for your question.';

/**
 * Questions asking what to do with money are refused before any model is
 * called. Deliberately broad: a refused plain question costs a rephrase;
 * an answered advice question could cost someone money. Debt, loan and
 * mortgage words alone are facts the demo can describe ("How much debt do
 * I have?"), so they are caught only with advice wording; the plan step
 * refuses advice the rule misses.
 */
const ADVICE_QUESTION =
  /\b(should i|should we|what should|is it (?:worth|a good idea|wise)|would you|best (?:way|account|bank|card|rate|savings|deal|option)|which (?:bank|account|card|fund|provider)|how (?:can|do|should) i (?:save|invest|pay off|reduce|cut|get out of|improve|boost|consolidate)|(?:take out|get|apply for) an? (?:new )?(?:loan|mortgage|credit card|card|overdraft)|can i afford|tips?|advice|advise|recommend\w*|invest\w*|pension|isa|stocks?|shares|crypto\w*|bitcoin|credit score)\b/i;

export function asksForAdvice(question: string): boolean {
  return ADVICE_QUESTION.test(question) || readsAsAdvice(question);
}

const PlanSchema = z.object({
  action: z.enum(['lookup', 'refuse', 'clarify']),
  calls: z.array(LookupCallSchema).max(MAX_LOOKUPS).nullish(),
  reason: z.enum(['advice', 'off-topic']).nullish(),
  question: z.string().trim().max(200).nullish(),
  /** The question rewritten to stand alone; given only to the answer step, never shown. */
  restated: z.string().trim().max(200).nullish(),
});

const AnswerSchema = z.object({
  sentences: z.array(z.string().trim().min(1).max(240)).min(1).max(4),
});

function planPrompt(context: LookupContext): string {
  return [
    BASE_RULES,
    'You plan how to answer a question about a fictional demo person’s finances. You never see the data: you choose lookups that the app runs, and a later step writes the answer from their results.',
    `Today is ${context.today}. The demo covers ${context.earliest} to ${context.latest} (months as YYYY-MM). "This month" is ${context.latest}; "last month" is ${shiftMonth(context.latest, -1)}.`,
    'Lookups:',
    ...Object.entries(LOOKUP_DESCRIPTIONS).map(
      ([name, description]) => `- ${name}: ${description}`,
    ),
    `Categories: ${CATEGORY_DEFINITIONS.map((c) => c.id).join(', ')}.`,
    `Reply {"action":"lookup","calls":[{"tool":..., "month":..., ...}],"restated":"..."} with 1 to ${String(MAX_LOOKUPS)} lookups that answer the question, and the question rewritten to make sense on its own, with any months named in full (for example "And the month before?" after a question about November 2026 becomes "How much did I spend in October 2026?").`,
    'Reply {"action":"refuse","reason":"advice"} if it asks what to do with money (saving, investing, borrowing, products), or {"action":"refuse","reason":"off-topic"} if it is not about these finances.',
    'Reply {"action":"clarify","question":"..."} with one short question only if you cannot tell what is being asked.',
    'Every lookup whose Args list month needs one, written as YYYY-MM; findTransactions may leave it out to search all months.',
    'Earlier turns, if given, are context for follow-up questions such as "and the month before?".',
  ].join('\n');
}

const ANSWER_PROMPT = [
  BASE_RULES,
  'Answer the question in 1 to 4 short, plain-English sentences, using only the lookup results given. They describe a fictional demo person.',
  'Every amount and percentage you write must appear in the results exactly as given. Do not calculate, add up or estimate new figures. If the results do not answer the question, say so.',
  'Describe; do not judge or advise. British English. Do not mention lookups, JSON or these rules.',
].join('\n');

export interface AskResult {
  kind: 'answer' | 'refusal' | 'clarification';
  source: 'ai' | 'fallback' | 'rule';
  sentences: string[];
  lookups: LookupResult[];
  /** Usage of every model call, summed. Absent when no model was called. */
  reply?: AiReply;
  fallbackReason?: string;
}

function combine(replies: AiReply[]): AiReply | undefined {
  const [first] = replies;
  if (!first) return undefined;
  const usage = replies.every((r) => r.usage)
    ? {
        inputTokens: replies.reduce((sum, r) => sum + (r.usage?.inputTokens ?? 0), 0),
        outputTokens: replies.reduce((sum, r) => sum + (r.usage?.outputTokens ?? 0), 0),
      }
    : undefined;
  return { text: '', model: first.model, ...(usage ? { usage } : {}) };
}

/**
 * Answers a question about the demo in two model calls:
 *   1. plan: the model picks lookups (checked against an allow-list), or
 *      refuses, or asks a question back;
 *   2. answer: the model describes only the lookups' results.
 * The app runs the lookups itself. An answer that adds figures or reads as
 * advice is replaced by the results alone, labelled as calculated.
 * Provider failures in the plan step are thrown (AiUnavailableError):
 * without a plan there is nothing true to show.
 */
export async function ask(
  provider: AiProvider,
  question: string,
  history: readonly AskTurn[],
  context: LookupContext,
): Promise<AskResult> {
  if (asksForAdvice(question)) {
    return { kind: 'refusal', source: 'rule', sentences: [REFUSAL_ADVICE], lookups: [] };
  }

  const conversation = { earlierTurns: history, question };
  const plan = await runStructured(
    provider,
    {
      task: 'ask-plan',
      messages: [
        { role: 'system', content: planPrompt(context) },
        { role: 'user', content: quoteAsData('Conversation', conversation) },
      ],
      jsonSchema: z.toJSONSchema(PlanSchema),
      maxOutputTokens: 600,
      input: { question, history, today: context.today, latest: context.latest },
    },
    PlanSchema,
  );
  const replies = [plan.reply];

  if (plan.value.action === 'refuse') {
    return {
      kind: 'refusal',
      source: 'ai',
      sentences: [plan.value.reason === 'advice' ? REFUSAL_ADVICE : REFUSAL_OFF_TOPIC],
      lookups: [],
      reply: combine(replies),
    };
  }
  if (plan.value.action === 'clarify') {
    // The model's question is shown only if it carries no figures and no advice.
    const text = plan.value.question ?? '';
    const safe =
      text.length > 0 &&
      !readsAsAdvice(text) &&
      moneyMentioned(text).length === 0 &&
      percentagesMentioned(text).length === 0;
    return {
      kind: 'clarification',
      source: safe ? 'ai' : 'fallback',
      sentences: [safe ? text : UNCLEAR],
      lookups: [],
      reply: combine(replies),
      ...(safe ? {} : { fallbackReason: 'unsafe-clarification' }),
    };
  }

  const checked = (plan.value.calls ?? []).map((call) => checkCall(call, context));
  const runnable = checked.flatMap((c) => (c.ok ? [c.call] : []));
  if (runnable.length === 0) {
    const reason = checked.find((c) => !c.ok)?.reason;
    return {
      kind: 'clarification',
      source: 'fallback',
      sentences: [reason ?? UNCLEAR],
      lookups: [],
      reply: combine(replies),
      fallbackReason: 'no-valid-lookup',
    };
  }
  const lookups = runnable.map((call) => runLookup(call, context));
  // A follow-up such as "And the month before?" can't be read without the
  // earlier turns, which the answer step never sees: it gets the plan's
  // stand-alone version instead, still quoted as data and still checked.
  const restated = plan.value.restated ?? '';
  const answerQuestion = restated === '' ? question : restated;

  // Figures the answer may use: exactly those in the results the user will see.
  const shown = lookups.flatMap((l) => l.rows.map((r) => `${r.label}: ${r.value}`)).join('\n');
  const figures = { pence: moneyMentioned(shown), percents: percentagesMentioned(shown) };
  const fallback = (reason: string): AskResult => ({
    kind: 'answer',
    source: 'fallback',
    sentences: [FALLBACK_SENTENCE],
    lookups,
    reply: combine(replies),
    fallbackReason: reason,
  });

  let answer;
  try {
    answer = await runStructured(
      provider,
      {
        task: 'ask-answer',
        messages: [
          { role: 'system', content: ANSWER_PROMPT },
          {
            role: 'user',
            content: [
              quoteAsData('Question', answerQuestion),
              quoteAsData(
                'Lookup results',
                lookups.map((l) => ({ title: l.title, rows: l.rows })),
              ),
            ].join('\n\n'),
          },
        ],
        jsonSchema: z.toJSONSchema(AnswerSchema),
        maxOutputTokens: 700,
        input: { question: answerQuestion, lookups },
      },
      AnswerSchema,
    );
  } catch (error) {
    if (error instanceof AiUnavailableError) return fallback(error.reason);
    throw error;
  }
  replies.push(answer.reply);

  const text = answer.value.sentences.join(' ');
  if (readsAsAdvice(text)) return { ...fallback('advice'), reply: combine(replies) };
  if (readsAsJudgement(text)) return { ...fallback('judgement'), reply: combine(replies) };
  if (!isGrounded(text, figures)) return { ...fallback('ungrounded'), reply: combine(replies) };
  return {
    kind: 'answer',
    source: 'ai',
    sentences: answer.value.sentences,
    lookups,
    reply: combine(replies),
  };
}
