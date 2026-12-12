/** Why the AI's words weren't used, finishing "AI wasn't used because …". */
export const FALLBACK_REASONS: Record<string, string> = {
  advice: 'the AI’s answer read as advice',
  judgement: 'the AI’s answer made a judgement',
  ungrounded: 'the AI’s answer used figures it wasn’t given',
  comparison: 'the AI’s answer compared figures in a way the app couldn’t confirm',
  'invalid-output': 'the AI’s answer couldn’t be read',
  quota: 'it’s resting until tomorrow: today’s free allowance has been used',
  'visitor-quota': 'your network has reached today’s limit for AI requests',
  timeout: 'the AI took too long',
  'not-configured': 'AI isn’t available on the server',
  error: 'the AI couldn’t answer',
};
