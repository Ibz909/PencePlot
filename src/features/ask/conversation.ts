import type { AskAnswer, AskTurn } from '../../shared/api/contracts';
import {
  ASK_HISTORY_ANSWER_MAX_LENGTH,
  ASK_HISTORY_MAX_TURNS,
  ASK_QUESTION_MAX_LENGTH,
} from '../../shared/api/contracts';

export const ASK_PANEL_ID = 'ask-panel';

export const SUGGESTED_QUESTIONS = [
  'How much did I spend this month?',
  'Which categories cost the most?',
  'How are my budgets doing?',
  'What’s coming up in recurring payments?',
  'How are my savings goals going?',
  'Compare this month with last month',
];

/** The counter appears once a question gets close to the limit. */
export const COUNTER_FROM = ASK_QUESTION_MAX_LENGTH - 50;

export type Turn = { id: number; question: string } & (
  | { status: 'pending' }
  | { status: 'done'; answer: AskAnswer }
  | { status: 'failed'; message: string }
);

/**
 * The last few answered turns, for follow-up questions such as "and the
 * month before?". Answers are cut to the length the server accepts.
 */
export function historyFrom(turns: readonly Turn[]): AskTurn[] {
  return turns
    .flatMap((t) => (t.status === 'done' ? [t] : []))
    .slice(-ASK_HISTORY_MAX_TURNS)
    .map((t) => {
      const answer = t.answer.sentences.join(' ');
      return {
        question: t.question,
        answer:
          answer.length > ASK_HISTORY_ANSWER_MAX_LENGTH
            ? `${answer.slice(0, ASK_HISTORY_ANSWER_MAX_LENGTH - 1)}…`
            : answer,
      };
    });
}
