/*
 * Every limit that keeps the public demo free and fair, in one place.
 * Counts are kept by the Durable Object store (store/core.ts) once
 * deployed, and in memory during development.
 */

/** Requests per visitor per minute, across all routes. */
export const RATE_LIMIT_PER_MINUTE = 60;
/** AI requests per visitor per minute, on top of the general limit. */
export const AI_RATE_LIMIT_PER_MINUTE = 10;
export const RATE_LIMIT_WINDOW_SECONDS = 60;

/**
 * Neurons the AI may use per UTC day. The free allowance is 10,000; past it
 * calls fail (nothing is billed). Stopping earlier keeps the failure ours to
 * explain, and leaves room for an estimate that was too low.
 */
export const DAILY_NEURON_CAP = 8_000;
/** Requests per visitor per UTC day that reach a model, so one visitor can't use up the day. */
export const VISITOR_AI_REQUESTS_PER_DAY = 40;
/** Simulated bank connections per visitor per UTC day: each one writes to the store. */
export const VISITOR_BANK_LINKS_PER_DAY = 20;
