/**
 * Checks on model text before anyone sees it. A failed check means the
 * text is replaced, never shown.
 */

/** Phrases that read as advice or recommendations. Deliberately broad. */
const ADVICE =
  /\b(you should|you could|you might want|we recommend|i recommend|recommend(?:ed|s|ation)?|advis(?:e|able)|consider (?:investing|switching|cutting|moving|buying|saving|reducing)|invest(?:ing|ment|ments)?|pension|isa|stocks?|shares|crypto(?:currency)?|financial advice)\b/i;

export function readsAsAdvice(text: string): boolean {
  return ADVICE.test(text);
}

/** Verdicts on someone's money: the assistant describes, it doesn't judge. "Over" alone is a budget status, so it's allowed. */
const JUDGEMENT =
  /\b(too (?:much|little|high|low)|a concern|concern(?:ing|ed)|worr(?:ying|ied|isome)|doing (?:well|badly|great|poorly)|(?:un)?healthy|well done|good job|impressive|(?:un)?wise|sensible|overspend(?:ing)?|(?:does|do) not (?:appear|seem) to be|(?:appears?|seems?) (?:to be )?(?:high|low|large|small|reasonable|fine|ok)|(?:large|big|small|significant) (?:expense|amount|cost)s?|reasonable|a lot)\b/i;

export function readsAsJudgement(text: string): boolean {
  return JUDGEMENT.test(text);
}

const MONEY = /£\s?(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d{1,2}))?/g;
const PERCENT = /(\d+(?:\.\d+)?)\s?%/g;

/** Every £ amount in the text, in pence. */
export function moneyMentioned(text: string): number[] {
  return [...text.matchAll(MONEY)].map(([, pounds = '0', pence = '']) => {
    return Number(pounds.replaceAll(',', '')) * 100 + Number(pence.padEnd(2, '0'));
  });
}

export function percentagesMentioned(text: string): number[] {
  return [...text.matchAll(PERCENT)].map(([, value = '0']) => Number(value));
}

/**
 * True when every amount and percentage in the text is one of the facts the
 * model was given. A percentage may be rounded to a whole number. This stops
 * a model presenting invented figures as if they were calculated.
 */
export function isGrounded(
  text: string,
  facts: { pence: readonly number[]; percents: readonly number[] },
): boolean {
  const pence = new Set(facts.pence.map(Math.abs));
  const percentOk = (value: number) =>
    facts.percents.some((p) => Math.abs(p - value) < 0.05 || Math.round(Math.abs(p)) === value);
  return (
    moneyMentioned(text).every((value) => pence.has(value)) &&
    percentagesMentioned(text).every(percentOk)
  );
}

const MULTIPLE = /(\d+(?:\.\d+)?)\s?(?:×|x\b|times\b)/gi;

/**
 * True when every "1.9×" or "1.9 times" in the text is one of the
 * given multiples, so "3× your usual" can't be invented either.
 */
export function multiplesGrounded(text: string, multiples: readonly number[]): boolean {
  return [...text.matchAll(MULTIPLE)].every(([, value = '']) =>
    multiples.some((m) => Math.abs(m - Number(value)) < 0.05),
  );
}
