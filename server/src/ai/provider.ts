/** One message to a chat model. */
export interface AiMessage {
  role: 'system' | 'user';
  content: string;
}

/** The AI tasks the API performs. Each has its own prompt and output schema. */
export type AiTask =
  'insights' | 'explain' | 'parse-transaction' | 'categorise' | 'ask-plan' | 'ask-answer';

export interface AiRequest {
  task: AiTask;
  messages: AiMessage[];
  /** The JSON Schema the reply must follow (also checked with Zod afterwards). */
  jsonSchema: Record<string, unknown>;
  maxOutputTokens: number;
  /**
   * The structured input behind the prompt. Real providers ignore it: it
   * exists so the mock can reply sensibly without parsing prompts.
   */
  input: unknown;
}

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface AiReply {
  /** The model's raw text; parsed and validated by the caller, never trusted. */
  text: string;
  model: string;
  /** Present only when the provider reports it. */
  usage?: AiUsage;
}

/**
 * Anything that can answer an AiRequest. The Workers AI provider calls
 * Cloudflare; the mock answers locally, so tests never use the free allowance.
 * Implementations throw AiUnavailableError when they can't answer.
 */
export interface AiProvider {
  readonly name: string;
  generate(request: AiRequest): Promise<AiReply>;
}

export type UnavailableReason =
  | 'not-configured'
  | 'timeout'
  /** The day's allowance is used up, for everyone. */
  | 'quota'
  /** This visitor has reached their own daily limit. */
  | 'visitor-quota'
  | 'invalid-output'
  | 'error';

export class AiUnavailableError extends Error {
  constructor(readonly reason: UnavailableReason) {
    super(`AI unavailable: ${reason}`);
    this.name = 'AiUnavailableError';
  }
}
