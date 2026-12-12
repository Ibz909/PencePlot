import { z } from 'zod';

/**
 * The shapes of the API Worker's AI responses, as the browser app reads
 * them. The Worker's own tests check its responses against these, so the
 * two sides can't drift apart unnoticed.
 */

export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string(),
    reason: z.string().optional(),
  }),
});

export const DemoInsightsSchema = z.object({
  dataset: z.literal('synthetic-demo'),
  month: z.string(),
  source: z.enum(['ai', 'fallback']),
  model: z.string().nullable(),
  sentences: z.array(z.string()).min(1).max(3),
  notice: z.string(),
  fallbackReason: z.string().nullable(),
});
export type DemoInsights = z.infer<typeof DemoInsightsSchema>;

/** Why a "Worth a look" item in the demo stands out (GET /api/v1/ai/explain). */
export const DemoExplanationSchema = z.object({
  dataset: z.literal('synthetic-demo'),
  month: z.string(),
  item: z.string(),
  source: z.enum(['ai', 'fallback']),
  model: z.string().nullable(),
  sentences: z.array(z.string()).min(1).max(4),
  notice: z.string(),
  fallbackReason: z.string().nullable(),
});
export type DemoExplanation = z.infer<typeof DemoExplanationSchema>;

export const TransactionDraftSchema = z.object({
  type: z.enum(['expense', 'income']),
  amountPence: z.number().int().positive(),
  description: z.string().min(1),
  merchant: z.string().optional(),
  categoryId: z.string(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export type TransactionDraftFromText = z.infer<typeof TransactionDraftSchema>;

export const ParsedTransactionSchema = z.object({
  understood: z.boolean(),
  draft: TransactionDraftSchema.nullable(),
  categorySource: z.enum(['rule', 'ai']).nullable(),
  model: z.string(),
  notice: z.string(),
});
export type ParsedTransaction = z.infer<typeof ParsedTransactionSchema>;

/** The most text the parse route accepts. */
export const PARSE_TEXT_MAX_LENGTH = 300;

/** The longest question the assistant accepts. */
export const ASK_QUESTION_MAX_LENGTH = 300;
/** Earlier question/answer pairs sent for context; answers are cut to this length by the client. */
export const ASK_HISTORY_MAX_TURNS = 3;
export const ASK_HISTORY_ANSWER_MAX_LENGTH = 300;
/** How long the browser waits for an answer: asking makes two model calls, so it gets longer than other requests. */
export const ASK_TIMEOUT_MS = 45_000;

export const AskTurnSchema = z.object({
  question: z.string().trim().min(1).max(ASK_QUESTION_MAX_LENGTH),
  answer: z.string().trim().min(1).max(ASK_HISTORY_ANSWER_MAX_LENGTH),
});
export type AskTurn = z.infer<typeof AskTurnSchema>;

export const AskRequestSchema = z.object({
  question: z.string().trim().min(1).max(ASK_QUESTION_MAX_LENGTH),
  history: z.array(AskTurnSchema).max(ASK_HISTORY_MAX_TURNS).optional(),
});
export type AskRequest = z.infer<typeof AskRequestSchema>;

/** One calculated lookup, ready to show as a small table. */
export const LookupResultSchema = z.object({
  tool: z.string(),
  title: z.string(),
  rows: z.array(z.object({ label: z.string(), value: z.string() })),
});
export type LookupResult = z.infer<typeof LookupResultSchema>;

export const AskAnswerSchema = z.object({
  dataset: z.literal('synthetic-demo'),
  /** An answer from lookups, a refusal (advice or off-topic), or a question back. */
  kind: z.enum(['answer', 'refusal', 'clarification']),
  /** "rule" when the app answered without calling a model. */
  source: z.enum(['ai', 'fallback', 'rule']),
  model: z.string().nullable(),
  sentences: z.array(z.string()).min(1).max(4),
  lookups: z.array(LookupResultSchema).max(3),
  notice: z.string(),
  fallbackReason: z.string().nullable(),
});
export type AskAnswer = z.infer<typeof AskAnswerSchema>;

// ---------------------------------------------------------------- simulated bank (Phase 5)

/** One account at the simulated bank. Fictional; amounts in pence. */
export const BankAccountSchema = z.object({
  accountId: z.string(),
  name: z.string(),
  type: z.enum(['current', 'savings']),
  /** The last four digits of a fictional account number. */
  mask: z.string().regex(/^\d{4}$/),
  currency: z.literal('GBP'),
  /** Posted transactions only. */
  balancePence: z.number().int(),
  /** Including pending transactions. */
  availablePence: z.number().int(),
});
export type BankAccount = z.infer<typeof BankAccountSchema>;

/** A transaction as the bank reports it: positive money in, negative money out. */
export const BankTransactionSchema = z.object({
  transactionId: z.string(),
  accountId: z.string(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amountPence: z.number().int(),
  description: z.string(),
  merchant: z.string().nullable(),
  pending: z.boolean(),
  /** Money moved between the holder's own accounts, not spent or earned. */
  isTransfer: z.boolean(),
});
export type BankTransaction = z.infer<typeof BankTransactionSchema>;

export const BankLinkSchema = z.object({
  dataset: z.literal('simulated-bank'),
  linkId: z.string(),
  /** Grants access to this connection: keep it like a password. */
  accessToken: z.string(),
  institution: z.string(),
  expiresAt: z.string(),
  accounts: z.array(BankAccountSchema),
});
export type BankLink = z.infer<typeof BankLinkSchema>;

export const BankAccountsSchema = z.object({
  dataset: z.literal('simulated-bank'),
  accounts: z.array(BankAccountSchema),
});

export const BankSyncSchema = z.object({
  dataset: z.literal('simulated-bank'),
  added: z.array(BankTransactionSchema),
  modified: z.array(BankTransactionSchema),
  removed: z.array(z.string()),
  /** Send this back on the next sync to receive only what changed. */
  nextCursor: z.string(),
});
export type BankSync = z.infer<typeof BankSyncSchema>;

export const BankEventSchema = z.object({
  eventId: z.string(),
  type: z.literal('TRANSACTIONS_AVAILABLE'),
  linkId: z.string(),
  createdAt: z.string(),
  newTransactions: z.number().int().min(0),
});
export type BankEvent = z.infer<typeof BankEventSchema>;

export const BankEventsSchema = z.object({
  dataset: z.literal('simulated-bank'),
  events: z.array(BankEventSchema),
});
