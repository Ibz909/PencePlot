import { STORAGE_KEYS } from '../constants/storageKeys';
import { createBankSessionStore } from '../features/bank/bankSession';
import { createLocalStorageRepository } from '../services/storage/localStorageRepository';
import { createLocalModeStore } from '../services/storage/modeStore';

/**
 * The same stores the app builds for itself, over the test browser's real
 * localStorage and sessionStorage, for tests about what is actually kept.
 * Pass the result to renderRoute.
 */
export function browserStores() {
  return {
    repository: createLocalStorageRepository(),
    demoRepository: createLocalStorageRepository({
      key: STORAGE_KEYS.demo,
      backupPrefix: STORAGE_KEYS.demoBackupPrefix,
    }),
    modeStore: createLocalModeStore(),
    bankSessions: createBankSessionStore(),
  };
}

/** Every key in a Storage, sorted. */
export function keysIn(storage: Storage): string[] {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key !== null) keys.push(key);
  }
  return keys.sort();
}
