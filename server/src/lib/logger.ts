/**
 * One line of structured JSON per request. Deliberately minimal: no request
 * or response bodies, no query values, no headers and no IP addresses, so
 * logs can never hold personal or financial details.
 */
export interface RequestLog {
  requestId: string;
  method: string;
  /** The path only, never the query string. */
  path: string;
  status: number;
  durationMs: number;
  /** Set for unexpected errors: the error's name, never its message or stack. */
  error?: string;
  /** Set by AI routes: what was used and how it went. Never prompts or replies. */
  ai?: AiLog;
}

export interface AiLog {
  task: string;
  /** "rule" when a local rule answered and no model was called. */
  model: string;
  /** "saved" when an answer written earlier today was reused. */
  outcome: 'ok' | 'saved' | 'fallback' | 'unavailable' | 'not-understood';
  reason?: string;
  inputTokens?: number;
  outputTokens?: number;
  latencyMs?: number;
}

export type Logger = (entry: RequestLog) => void;

export const consoleLogger: Logger = (entry) => {
  console.log(JSON.stringify(entry));
};
