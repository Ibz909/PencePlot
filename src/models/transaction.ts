import { z } from 'zod';
import { getCategory } from '../constants/categories';
import { TRANSFER_CATEGORY_ID } from '../shared/categories';
import {
  idSchema,
  isoDateSchema,
  isoDateTimeSchema,
  penceSchema,
  transactionTypeSchema,
} from './primitives';

export const DESCRIPTION_MAX_LENGTH = 100;
export const MERCHANT_MAX_LENGTH = 60;

/**
 * What a transaction is, beyond money in or out. Absent means an ordinary
 * income or expense. A refund is money back for an earlier purchase, filed
 * under that purchase's expense category. A transfer moves money between
 * your own accounts. (Added in schema version 5.)
 */
export const TRANSACTION_KINDS = ['refund', 'transfer'] as const;
export const transactionKindSchema = z.enum(TRANSACTION_KINDS);
export type TransactionKind = z.infer<typeof transactionKindSchema>;
export const NOTES_MAX_LENGTH = 500;

/** Where an imported transaction came from. Only the simulated bank so far. */
export const transactionSourceSchema = z.object({
  provider: z.literal('simulated-bank'),
  transactionId: z.string().min(1).max(64),
});
export type TransactionSource = z.infer<typeof transactionSourceSchema>;

/** Fields the user controls. Shared by the form and the stored record. */
const editableFields = z.object({
  type: transactionTypeSchema,
  amountPence: penceSchema,
  categoryId: z.string().min(1, 'Choose a category').max(100),
  description: z
    .string()
    .trim()
    .min(1, 'Enter a description')
    .max(DESCRIPTION_MAX_LENGTH, `Keep the description under ${DESCRIPTION_MAX_LENGTH} characters`),
  date: isoDateSchema,
  /** Where the money went or came from, e.g. "Tesco". Optional. */
  merchant: z
    .string()
    .trim()
    .min(1, 'Enter a merchant or leave it blank')
    .max(MERCHANT_MAX_LENGTH, `Keep the merchant under ${MERCHANT_MAX_LENGTH} characters`)
    .optional(),
  kind: transactionKindSchema.optional(),
  notes: z
    .string()
    .trim()
    .max(NOTES_MAX_LENGTH, `Keep notes under ${NOTES_MAX_LENGTH} characters`)
    .optional(),
});

/**
 * The category must exist and suit the transaction: a transfer uses the
 * Transfer category, a refund is money in under an expense category, and
 * anything else needs a category of its own type.
 */
function checkCategory(
  value: { type: 'income' | 'expense'; categoryId: string; kind?: TransactionKind | undefined },
  ctx: z.RefinementCtx,
): void {
  if (value.categoryId === '') return; // already reported by the field's own rule
  const category = getCategory(value.categoryId);
  if (value.kind === 'transfer') {
    if (value.categoryId !== TRANSFER_CATEGORY_ID) {
      ctx.addIssue({
        code: 'custom',
        path: ['categoryId'],
        message: 'Transfers use the Transfer category',
      });
    }
  } else if (!category) {
    ctx.addIssue({ code: 'custom', path: ['categoryId'], message: 'Choose a category' });
  } else if (value.kind === 'refund') {
    if (value.type !== 'income') {
      ctx.addIssue({ code: 'custom', path: ['type'], message: 'A refund is money coming in' });
    }
    if (category.type !== 'expense') {
      ctx.addIssue({
        code: 'custom',
        path: ['categoryId'],
        message: 'Choose the spending category this refund is for',
      });
    }
  } else if (category.type !== value.type) {
    ctx.addIssue({
      code: 'custom',
      path: ['categoryId'],
      message: `Choose an ${value.type} category`,
    });
  }
}

/** What a create/edit form submits: no IDs, timestamps or system flags. */
export const transactionDraftSchema = editableFields.superRefine(checkCategory);
export type TransactionDraft = z.infer<typeof transactionDraftSchema>;

/** A complete, stored transaction. */
export const transactionSchema = editableFields
  .extend({
    id: idSchema,
    createdAt: isoDateTimeSchema,
    updatedAt: isoDateTimeSchema,
    /** Set when generated from a recurring schedule (Phase 3). */
    recurringScheduleId: idSchema.optional(),
    /** Fictional sample data; "Clear demo data" removes only these. */
    isDemo: z.boolean(),
    /**
     * The bank transaction this was imported from, so a repeated sync never
     * adds it twice. Set by the app, never by the form. (Schema version 7.)
     */
    source: transactionSourceSchema.optional(),
  })
  .superRefine(checkCategory);
export type Transaction = z.infer<typeof transactionSchema>;
