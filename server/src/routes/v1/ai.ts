import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import {
  ASK_HISTORY_ANSWER_MAX_LENGTH,
  ASK_HISTORY_MAX_TURNS,
  ASK_QUESTION_MAX_LENGTH,
} from '../../../../src/shared/api/contracts';
import { CATEGORY_DEFINITIONS, getCategoryDefinition } from '../../../../src/shared/categories';
import { generateDemoData } from '../../../../src/shared/demo/demoData';
import { explainInsight } from '../../../../src/shared/finance/insightExplanation';
import { worthALook } from '../../../../src/shared/finance/insights';
import { DESCRIPTION_MAX_LENGTH, MERCHANT_MAX_LENGTH } from '../../../../src/models/transaction';
import { todayIsoDate } from '../../../../src/utils/dates';
import { ask } from '../../ai/assistant/ask';
import { lookupContext } from '../../ai/assistant/lookups';
import type { AiProvider } from '../../ai/provider';
import type { SavedAnswer } from '../../ai/savedAnswers';
import { readAnswer, saveAnswer } from '../../ai/savedAnswers';
import { AiUnavailableError } from '../../ai/provider';
import { handleAiFailure, recordAi, selectProvider } from '../../ai/select';
import { categorise } from '../../ai/tasks/categorise';
import { generateExplanation } from '../../ai/tasks/explain';
import { generateInsights, insightFacts } from '../../ai/tasks/insights';
import { PARSE_TEXT_MAX_LENGTH, parseTransaction } from '../../ai/tasks/parseTransaction';
import type { AppEnv } from '../../env';
import { demoMonth, MonthQuerySchema } from '../../lib/demoMonth';
import { ApiError } from '../../lib/errors';
import type { KvStore } from '../../lib/kv';
import { ErrorSchema, errorResponses } from '../../schemas';
import { storeFor } from '../../store/storeFor';

const NOT_ADVICE = 'Not financial advice.';

const unavailableResponse = {
  503: {
    description:
      'AI unavailable (not configured, timed out, daily allowance used, or failed checks)',
    content: { 'application/json': { schema: ErrorSchema } },
  },
} as const;

const InsightsSchema = z
  .object({
    dataset: z.literal('synthetic-demo'),
    month: z.string(),
    source: z.enum(['ai', 'fallback']),
    model: z.string().nullable(),
    sentences: z.array(z.string()),
    notice: z.string(),
    fallbackReason: z.string().nullable(),
  })
  .openapi('DemoInsights');

const insightsRoute = createRoute({
  method: 'get',
  path: '/ai/insights',
  summary: 'AI summary of a demo month',
  description:
    'Two or three sentences about one month of the server’s synthetic demo. The model sees only figures calculated by the finance engine; any reply that adds figures, compares them the wrong way, gives advice or fails validation is replaced by a plain summary of the same facts (source "fallback").',
  request: { query: MonthQuerySchema },
  responses: {
    200: {
      description: 'The summary',
      content: { 'application/json': { schema: InsightsSchema } },
    },
    ...errorResponses,
  },
});

/** A "Worth a look" item's ID: what it is and which month or demo transaction. */
const ITEM_ID =
  /^(unusual:[a-z0-9-]{1,80}|pace:\d{4}-(0[1-9]|1[0-2])|change:\d{4}-(0[1-9]|1[0-2]):[a-z_]{1,40})$/;

const ExplainQuerySchema = MonthQuerySchema.extend({
  item: z
    .string()
    .max(140)
    .regex(ITEM_ID, 'Not a "Worth a look" item')
    .openapi({ param: { name: 'item', in: 'query' }, example: 'unusual:demo-2026-11-shopping' }),
});

const ExplanationSchema = z
  .object({
    dataset: z.literal('synthetic-demo'),
    month: z.string(),
    item: z.string(),
    source: z.enum(['ai', 'fallback']),
    model: z.string().nullable(),
    sentences: z.array(z.string()),
    notice: z.string(),
    fallbackReason: z.string().nullable(),
  })
  .openapi('DemoExplanation');

const explainRoute = createRoute({
  method: 'get',
  path: '/ai/explain',
  summary: 'Why a "Worth a look" item was picked out (demo)',
  description:
    'Two or three sentences on why one "Worth a look" item in the server’s synthetic demo stands out. The server works the item out again from its own copy of the demo; the model sees only the app’s own sentences about what happened, and the app adds how it decides. Any reply that adds figures, compares them the wrong way, judges or advises is replaced by those sentences (source "fallback"). 404 when the item isn’t in that month of the original demo.',
  request: { query: ExplainQuerySchema },
  responses: {
    200: {
      description: 'The explanation',
      content: { 'application/json': { schema: ExplanationSchema } },
    },
    404: {
      description: 'Not one of that month’s items in the original demo',
      content: { 'application/json': { schema: ErrorSchema } },
    },
    ...errorResponses,
  },
});

const ParseBodySchema = z
  .object({ text: z.string().trim().min(1).max(PARSE_TEXT_MAX_LENGTH) })
  .openapi('ParseTransactionRequest');

const DraftSchema = z.object({
  type: z.enum(['expense', 'income']),
  amountPence: z.number().int(),
  description: z.string(),
  merchant: z.string().optional(),
  categoryId: z.string(),
  date: z.string(),
});

const ParseResponseSchema = z
  .object({
    understood: z.boolean(),
    draft: DraftSchema.nullable(),
    categorySource: z.enum(['rule', 'ai']).nullable(),
    model: z.string(),
    notice: z.string(),
  })
  .openapi('ParsedTransaction');

const parseRoute = createRoute({
  method: 'post',
  path: '/ai/parse-transaction',
  summary: 'Draft a transaction from a sentence (demo)',
  description: `Turns up to ${String(PARSE_TEXT_MAX_LENGTH)} characters, like "coffee at Pret £3.40 yesterday", into a draft for the user to check. Nothing is saved. For demo mode only: don't send real personal details.`,
  request: {
    body: { content: { 'application/json': { schema: ParseBodySchema } }, required: true },
  },
  responses: {
    200: {
      description: 'A draft, or understood: false',
      content: { 'application/json': { schema: ParseResponseSchema } },
    },
    ...errorResponses,
    ...unavailableResponse,
  },
});

const CategoriseBodySchema = z
  .object({
    type: z.enum(['expense', 'income']),
    description: z.string().trim().min(1).max(DESCRIPTION_MAX_LENGTH),
    merchant: z.string().trim().min(1).max(MERCHANT_MAX_LENGTH).optional(),
  })
  .openapi('CategoriseRequest');

const CategoryIdSchema = z.enum(CATEGORY_DEFINITIONS.map((c) => c.id) as [string, ...string[]]);

const CategoriseResponseSchema = z
  .object({
    categoryId: CategoryIdSchema,
    label: z.string(),
    source: z.enum(['rule', 'ai']),
    model: z.string().nullable(),
  })
  .openapi('CategorySuggestion');

const categoriseRoute = createRoute({
  method: 'post',
  path: '/ai/categorise',
  summary: 'Suggest a category (demo)',
  description:
    'Local rules answer first, with no model call (source "rule"). The model is asked only when none match.',
  request: {
    body: { content: { 'application/json': { schema: CategoriseBodySchema } }, required: true },
  },
  responses: {
    200: {
      description: 'The suggestion',
      content: { 'application/json': { schema: CategoriseResponseSchema } },
    },
    ...errorResponses,
    ...unavailableResponse,
  },
});

const TurnSchema = z.object({
  question: z.string().trim().min(1).max(ASK_QUESTION_MAX_LENGTH),
  answer: z.string().trim().min(1).max(ASK_HISTORY_ANSWER_MAX_LENGTH),
});

const AskBodySchema = z
  .object({
    question: z.string().trim().min(1).max(ASK_QUESTION_MAX_LENGTH),
    history: z.array(TurnSchema).max(ASK_HISTORY_MAX_TURNS).optional(),
  })
  .openapi('AskRequest');

const LookupSchema = z
  .object({
    tool: z.string(),
    title: z.string(),
    rows: z.array(z.object({ label: z.string(), value: z.string() })),
  })
  .openapi('LookupResult');

const AskResponseSchema = z
  .object({
    dataset: z.literal('synthetic-demo'),
    kind: z.enum(['answer', 'refusal', 'clarification']),
    source: z.enum(['ai', 'fallback', 'rule']),
    model: z.string().nullable(),
    sentences: z.array(z.string()),
    lookups: z.array(LookupSchema),
    notice: z.string(),
    fallbackReason: z.string().nullable(),
  })
  .openapi('AskAnswer');

const askRoute = createRoute({
  method: 'post',
  path: '/ai/ask',
  summary: 'Ask about the demo data',
  description: `Answers a question (up to ${String(ASK_QUESTION_MAX_LENGTH)} characters) about the server’s synthetic demo. The model chooses up to three read-only lookups from a fixed list; the app runs them and returns their results, and the model describes only those. Advice questions are refused without calling a model. Up to ${String(ASK_HISTORY_MAX_TURNS)} earlier turns may be sent for follow-up questions; nothing is stored.`,
  request: {
    body: { content: { 'application/json': { schema: AskBodySchema } }, required: true },
  },
  responses: {
    200: {
      description: 'An answer, a refusal or a question back',
      content: { 'application/json': { schema: AskResponseSchema } },
    },
    ...errorResponses,
    ...unavailableResponse,
  },
});

function askNotice(source: 'ai' | 'fallback' | 'rule', hasLookups: boolean): string {
  if (source === 'ai') return `AI-generated from fictional data. ${NOT_ADVICE}`;
  return hasLookups ? `Calculated from fictional data. ${NOT_ADVICE}` : NOT_ADVICE;
}

function modelName(c: Context<AppEnv>, provider: AiProvider | null): string {
  if (!provider) return 'none';
  return provider.name === 'workers-ai' ? c.var.config.aiModel : provider.name;
}

const aiWords = (saved: SavedAnswer) => ({
  source: 'ai' as const,
  model: saved.model,
  sentences: saved.sentences,
  notice: `AI-generated from fictional data. ${NOT_ADVICE}`,
  fallbackReason: null,
});

export function aiRoutes(
  now: () => Date,
  injected: AiProvider | null | undefined,
  /** Keeps saved answers when there is no STORE binding (development only). */
  memoryKv: KvStore,
) {
  /**
   * An answer already written today for the same model and question, checked
   * before any of the demo is generated. Only with AI available, so that
   * switching it off switches off its words too.
   */
  const saved = async (c: Context<AppEnv>, provider: AiProvider | null, about: string) => {
    const kv = storeFor(c) ?? memoryKv;
    const model = modelName(c, provider);
    const key = `answer:${todayIsoDate(now())}:${model}:${about}`;
    const answer = provider ? await readAnswer(kv, key) : null;
    if (answer) recordAi(c, { task: about.split(':')[0] ?? about, model, outcome: 'saved' });
    return { answer, save: (value: SavedAnswer) => saveAnswer(kv, key, value) };
  };

  return new OpenAPIHono<AppEnv>()
    .openapi(insightsRoute, async (c) => {
      const time = now();
      const month = demoMonth(c.req.valid('query').month, time);
      const provider = selectProvider(c, injected);
      const { answer, save } = await saved(c, provider, `insights:${month}`);
      if (answer) {
        return c.json({ dataset: 'synthetic-demo' as const, month, ...aiWords(answer) }, 200);
      }
      const { facts, figures } = insightFacts(
        generateDemoData(time).transactions,
        month,
        todayIsoDate(time),
      );
      const started = Date.now();
      const result = await generateInsights(provider, facts, figures);
      recordAi(
        c,
        {
          task: 'insights',
          model: result.reply?.model ?? modelName(c, provider),
          outcome: result.source === 'ai' ? 'ok' : 'fallback',
          ...(result.fallbackReason ? { reason: result.fallbackReason } : {}),
          latencyMs: Date.now() - started,
        },
        result.reply,
      );
      const ai = result.source === 'ai';
      if (ai && result.reply) {
        await save({ model: result.reply.model, sentences: result.sentences });
      }
      return c.json(
        {
          dataset: 'synthetic-demo' as const,
          month,
          source: result.source,
          model: ai ? (result.reply?.model ?? null) : null,
          sentences: result.sentences,
          notice: ai
            ? `AI-generated from fictional data. ${NOT_ADVICE}`
            : `Calculated from fictional data. ${NOT_ADVICE}`,
          fallbackReason: result.fallbackReason ?? null,
        },
        200,
      );
    })
    .openapi(explainRoute, async (c) => {
      const time = now();
      const query = c.req.valid('query');
      const month = demoMonth(query.month, time);
      const provider = selectProvider(c, injected);
      const { answer, save } = await saved(c, provider, `explain:${month}:${query.item}`);
      if (answer) {
        return c.json(
          { dataset: 'synthetic-demo' as const, month, item: query.item, ...aiWords(answer) },
          200,
        );
      }
      const today = todayIsoDate(time);
      const { transactions } = generateDemoData(time);
      const item = worthALook(transactions, month, today).find((i) => i.id === query.item);
      if (!item) {
        throw new ApiError(404, 'NOT_FOUND', 'That item isn’t in this month of the demo.');
      }
      const explanation = explainInsight(transactions, item, today);
      const started = Date.now();
      const result = await generateExplanation(provider, explanation);
      recordAi(
        c,
        {
          task: 'explain',
          model: result.reply?.model ?? modelName(c, provider),
          outcome: result.source === 'ai' ? 'ok' : 'fallback',
          ...(result.fallbackReason ? { reason: result.fallbackReason } : {}),
          latencyMs: Date.now() - started,
        },
        result.reply,
      );
      const ai = result.source === 'ai';
      if (ai && result.reply) {
        await save({ model: result.reply.model, sentences: result.sentences });
      }
      return c.json(
        {
          dataset: 'synthetic-demo' as const,
          month,
          item: item.id,
          source: result.source,
          model: ai ? (result.reply?.model ?? null) : null,
          sentences: result.sentences,
          notice: ai
            ? `AI-generated from fictional data. ${NOT_ADVICE}`
            : `Calculated from fictional data. ${NOT_ADVICE}`,
          fallbackReason: result.fallbackReason ?? null,
        },
        200,
      );
    })
    .openapi(parseRoute, async (c) => {
      const provider = selectProvider(c, injected);
      const model = modelName(c, provider);
      const started = Date.now();
      try {
        if (!provider) throw new AiUnavailableError('not-configured');
        const result = await parseTransaction(
          provider,
          c.req.valid('json').text,
          todayIsoDate(now()),
        );
        recordAi(
          c,
          {
            task: 'parse-transaction',
            model: result.reply.model,
            outcome: result.draft ? 'ok' : 'not-understood',
            latencyMs: Date.now() - started,
          },
          result.reply,
        );
        return c.json(
          {
            understood: result.draft !== null,
            draft: result.draft,
            categorySource: result.draft ? result.categorySource : null,
            model: result.reply.model,
            notice: 'Check every field before saving. Nothing is saved until you do.',
          },
          200,
        );
      } catch (error) {
        return handleAiFailure(c, error, 'parse-transaction', model, started);
      }
    })
    .openapi(categoriseRoute, async (c) => {
      const provider = selectProvider(c, injected);
      const model = modelName(c, provider);
      const started = Date.now();
      try {
        const result = await categorise(provider, c.req.valid('json'));
        const reply = result.source === 'ai' ? result.reply : undefined;
        recordAi(
          c,
          {
            task: 'categorise',
            model: reply?.model ?? 'rule',
            outcome: 'ok',
            latencyMs: Date.now() - started,
          },
          reply,
        );
        return c.json(
          {
            categoryId: result.categoryId,
            label: getCategoryDefinition(result.categoryId)?.label ?? result.categoryId,
            source: result.source,
            model: reply?.model ?? null,
          },
          200,
        );
      } catch (error) {
        return handleAiFailure(c, error, 'categorise', model, started);
      }
    })
    .openapi(askRoute, async (c) => {
      const provider = selectProvider(c, injected);
      const model = modelName(c, provider);
      const started = Date.now();
      try {
        if (!provider) throw new AiUnavailableError('not-configured');
        const { question, history = [] } = c.req.valid('json');
        const time = now();
        const result = await ask(
          provider,
          question,
          history,
          lookupContext(generateDemoData(time), time),
        );
        // Never the question or answer text: only what happened.
        recordAi(
          c,
          {
            task: 'ask',
            model: result.reply?.model ?? 'rule',
            outcome: result.source === 'fallback' ? 'fallback' : 'ok',
            ...(result.fallbackReason ? { reason: result.fallbackReason } : {}),
            latencyMs: Date.now() - started,
          },
          result.reply,
        );
        return c.json(
          {
            dataset: 'synthetic-demo' as const,
            kind: result.kind,
            source: result.source,
            model: result.source === 'ai' ? (result.reply?.model ?? null) : null,
            sentences: result.sentences,
            lookups: result.lookups,
            notice: askNotice(result.source, result.lookups.length > 0),
            fallbackReason: result.fallbackReason ?? null,
          },
          200,
        );
      } catch (error) {
        return handleAiFailure(c, error, 'ask', model, started);
      }
    });
}
