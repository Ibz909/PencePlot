import { SESSION_KEYS, STORAGE_KEYS } from '../../constants/storageKeys';

/** One thing PencePlot keeps in this browser, described for the privacy page. */
export interface StoredItem {
  /** The storage key, or a key prefix ending in "…". */
  key: string;
  /** localStorage stays until removed; sessionStorage until the tab closes. */
  storage: 'local' | 'session';
  what: string;
  kept: string;
}

/**
 * Everything the app stores in the browser. The privacy page lists these,
 * so a new key must be added here too.
 */
export const STORED_ITEMS: readonly StoredItem[] = [
  {
    key: STORAGE_KEYS.data,
    storage: 'local',
    what: 'Your transactions, budgets, recurring items and savings goals',
    kept: 'Until you reset your data or clear this site’s data',
  },
  {
    key: `${STORAGE_KEYS.dataBackupPrefix}…`,
    storage: 'local',
    what: 'A copy of your data, made only if saved data couldn’t be read, so nothing is lost',
    kept: 'Until you reset your data or clear this site’s data',
  },
  {
    key: STORAGE_KEYS.demo,
    storage: 'local',
    what: 'The fictional demo data, kept apart from yours',
    kept: 'Until you clear this site’s data (resetting the demo replaces it)',
  },
  {
    key: `${STORAGE_KEYS.demoBackupPrefix}…`,
    storage: 'local',
    what: 'A copy of the demo data, made only if it couldn’t be read',
    kept: 'Until you clear this site’s data',
  },
  {
    key: STORAGE_KEYS.mode,
    storage: 'local',
    what: 'Whether your own data or the demo is showing',
    kept: 'Until you clear this site’s data',
  },
  {
    key: STORAGE_KEYS.theme,
    storage: 'local',
    what: 'Your light, dark or system theme choice',
    kept: 'Until you clear this site’s data',
  },
  {
    key: SESSION_KEYS.bank,
    storage: 'session',
    what: 'The demo’s connection to the simulated bank: a temporary access token and how far it has synced',
    kept: 'Until the tab closes, the connection ends or the demo is switched off. The token stops working after 24 hours',
  },
  {
    key: SESSION_KEYS.staleChunkReload,
    storage: 'session',
    what: 'When the app last reloaded itself after an update, so it never reloads in a loop',
    kept: 'Until the tab closes',
  },
];
