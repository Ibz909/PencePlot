import { screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../constants/storageKeys';
import { createEmptyAppData } from '../../models/appData';
import { createLocalStorageRepository } from '../../services/storage/localStorageRepository';
import { generateDemoData } from '../../shared/demo/demoData';
import { browserStores, keysIn } from '../../test/browserStorage';
import { makeGoal, makeTransaction } from '../../test/fixtures';
import { renderRoute, TEST_NOW } from '../../test/renderRoute';

/*
 * "Reset all data" promises to delete every record and every recovery copy,
 * and to keep the demo and the theme. This checks the browser's real
 * localStorage afterwards, key by key and value by value.
 */

const MARKER = 'Only-in-my-own-data 7Q';
const PERSONAL_BACKUP = `${STORAGE_KEYS.dataBackupPrefix}2026-11-01T09:00:00.000Z`;
const DEMO_BACKUP = `${STORAGE_KEYS.demoBackupPrefix}2026-11-02T09:00:00.000Z`;

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:test');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

function seedEverything() {
  const personal = createLocalStorageRepository().save({
    ...createEmptyAppData(),
    transactions: [makeTransaction({ description: MARKER, notes: MARKER })],
    savingsGoals: [makeGoal({ name: MARKER })],
  });
  if (!personal.ok) throw new Error(personal.error);
  localStorage.setItem(PERSONAL_BACKUP, `{"damaged": "${MARKER}"`);

  const demo = generateDemoData(TEST_NOW);
  const savedDemo = createLocalStorageRepository({ key: STORAGE_KEYS.demo }).save(demo);
  if (!savedDemo.ok) throw new Error(savedDemo.error);
  localStorage.setItem(DEMO_BACKUP, '{"damaged demo"');
  localStorage.setItem(STORAGE_KEYS.theme, 'dark');
  return { demo: localStorage.getItem(STORAGE_KEYS.demo) };
}

describe('Reset all data, in browser storage', () => {
  it('leaves no personal record or recovery copy, and keeps the demo and theme', async () => {
    const before = seedEverything();
    const { user } = renderRoute('/settings', browserStores());

    await user.click(screen.getByRole('button', { name: 'Reset all data' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Delete all data?' }));
    await user.type(dialog.getByLabelText('Confirm'), 'delete');
    await user.click(dialog.getByRole('button', { name: 'Delete all data' }));

    expect(keysIn(localStorage)).toEqual(
      [STORAGE_KEYS.data, STORAGE_KEYS.demo, DEMO_BACKUP, STORAGE_KEYS.theme].sort(),
    );
    const values = keysIn(localStorage).map((key) => localStorage.getItem(key) ?? '');
    expect(values.join('\n')).not.toContain(MARKER);

    const personal = createLocalStorageRepository().load();
    expect(personal.data).toEqual(createEmptyAppData());
    expect(localStorage.getItem(STORAGE_KEYS.demo)).toBe(before.demo);
    expect(localStorage.getItem(DEMO_BACKUP)).toBe('{"damaged demo"');
    expect(localStorage.getItem(STORAGE_KEYS.theme)).toBe('dark');
  });

  it('says what it keeps, in the same words as the privacy page', () => {
    renderRoute('/settings', browserStores());
    const description = screen.getByText(/Delete every transaction, budget/);
    expect(description).toHaveTextContent(/with any copies kept after a loading problem/);
    expect(description).toHaveTextContent(/The demo and your theme choice stay/);
  });
});
