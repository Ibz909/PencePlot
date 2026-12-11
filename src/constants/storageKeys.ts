/**
 * Every localStorage key the app uses, in one place.
 *
 * The theme key is duplicated in the inline script in index.html (which
 * runs before any bundled code); keep the two in sync.
 */
export const STORAGE_KEYS = {
  theme: 'finance-tracker:theme',
  /** All financial data, as a versioned envelope. */
  data: 'finance-tracker:data',
  /** Prefix for copies of unreadable data kept before it is replaced. */
  dataBackupPrefix: 'finance-tracker:data-backup:',
  /** The fictional demo dataset, kept apart so it never touches personal data. */
  demo: 'finance-tracker:demo',
  /** Prefix for copies of unreadable demo data. */
  demoBackupPrefix: 'finance-tracker:demo-backup:',
  /** Which data set is showing: "personal" (default) or "demo". */
  mode: 'finance-tracker:mode',
} as const;

/**
 * sessionStorage keys: kept only while the tab is open. The simulated
 * bank's access token lives here, never in localStorage.
 */
export const SESSION_KEYS = {
  /** The demo's connection to the simulated bank: token, expiry and sync cursor. */
  bank: 'finance-tracker:bank-session',
  /** When the app last reloaded itself after an update, so it never reloads in a loop. */
  staleChunkReload: 'finance-tracker:stale-chunk-reload-at',
} as const;
