/** Why the AI's words weren't used, finishing "AI wasn't used because …". */
export const FALLBACK_REASONS: Record<string, string> = {
  advice: 'the AI’s answer read as advice',
  judgement: 'the AI’s answer made a judgement',
  ungrounded: 'the AI’s answer used figures it wasn’t given',
  'invalid-output': 'the AI’s answer couldn’t be read',
  quota: 'today’s free AI allowance has been used',
  timeout: 'the AI took too long',
  'not-configured': 'AI isn’t set up on the server',
  error: 'the AI couldn’t answer',
};
