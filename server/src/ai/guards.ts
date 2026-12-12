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

export type Direction = 'more' | 'less';

/** Words that say one figure is more than, or less than, another. "Up" and "down" count only beside a figure or a comparison, so "made up 51%" doesn't. */
const COMPARING: Record<Direction, RegExp> = {
  more: /\b(?:more|higher|highest|greater|above|exceed(?:s|ed|ing)?|ahead|ris(?:e|es|en|ing)|rose|increas(?:e|es|ed|ing)|gr(?:ew|own|owth)|climb(?:s|ed)?|jump(?:s|ed)?)\b|(?<!\b(?:made|make|makes|making)\s)\bup (?:by |on |from |against )?(?:£|\d|last|the (?:month|usual)|usual|[A-Z])/,
  less: /\b(?:less|lower|lowest|fewer|smaller|below|fall(?:s|en|ing)?|fell|drop(?:s|ped|ping)?|decreas(?:e|es|ed|ing)|declin(?:e|es|ed|ing)|reduc(?:e|es|ed|ing|tion))\b|\bbehind (?:the )?(?:usual|schedule|pace)\b|[\d%] behind\b|\bdown (?:by |on |from |against )?(?:£|\d|last|the (?:month|usual)|usual|[A-Z])/,
};

/** Which directions the text claims. */
export function directionsClaimed(text: string): Direction[] {
  return (['more', 'less'] as const).filter((d) => COMPARING[d].test(text));
}

/** A comparison the app worked out, and the words or figures that show a sentence is about it. */
export interface Comparison {
  direction: Direction;
  mentions: readonly string[];
}

/**
 * True when every "more", "fell" or "lower" in a sentence goes the same way
 * as a comparison the app worked out and the sentence mentions. Real figures
 * can still be compared wrongly ("£45.00, lower than £36.00"), which
 * checking the figures alone doesn't catch. It can't tell which of two
 * comparisons in one sentence a word belongs to.
 */
export function comparisonsGrounded(
  sentences: readonly string[],
  comparisons: readonly Comparison[],
): boolean {
  return sentences.every((sentence) => {
    const known = comparisons.filter((c) => c.mentions.some((m) => sentence.includes(m)));
    return directionsClaimed(sentence).every((d) => known.some((c) => c.direction === d));
  });
}

const COUNT_COMPARED =
  /\bfewer\b|\b(?:more|extra|additional) (?:[\w&’'-]+ ){0,2}(?:payments|purchases|transactions|orders|trips|visits)\b/i;

/** "Fewer clothes purchases": a claim about how many, not how much. Wrong wherever the model isn't given counts. */
export function comparesCounts(text: string): boolean {
  return COUNT_COMPARED.test(text);
}

const MULTIPLE = /(\d+(?:\.\d+)?)\s?(?:×|x\b|times\b)/gi;

export function multiplesMentioned(text: string): number[] {
  return [...text.matchAll(MULTIPLE)].map(([, value = '0']) => Number(value));
}

/**
 * True when every "1.9×" or "1.9 times" in the text is one of the
 * given multiples, so "3× your usual" can't be invented either.
 */
export function multiplesGrounded(text: string, multiples: readonly number[]): boolean {
  return multiplesMentioned(text).every((value) =>
    multiples.some((m) => Math.abs(m - value) < 0.05),
  );
}
