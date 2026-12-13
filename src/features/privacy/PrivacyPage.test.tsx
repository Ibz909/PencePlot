import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SESSION_KEYS, STORAGE_KEYS } from '../../constants/storageKeys';
import { fakeAiClient } from '../../test/fakeAiClient';
import { renderRoute } from '../../test/renderRoute';
import { STORED_ITEMS } from './storedItems';

function section(name: string) {
  return within(screen.getByRole('region', { name }));
}

describe('Privacy page', () => {
  it('has its own title and sections', () => {
    renderRoute('/privacy');
    expect(screen.getByRole('heading', { level: 1, name: 'Privacy' })).toBeVisible();
    expect(document.title).toBe('Privacy · PencePlot | Personal Finance');
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual([
      'Your own data',
      'What this browser stores',
      'What demo mode sends',
      'About AI answers',
      'Hosting',
      'Your choices',
    ]);
  });

  it('lists every key the app stores', () => {
    renderRoute('/privacy');
    const stored = section('What this browser stores');
    for (const item of STORED_ITEMS) {
      expect(stored.getByText(item.key)).toBeVisible();
    }
    expect(stored.getAllByRole('listitem')).toHaveLength(STORED_ITEMS.length);
  });

  it('says nothing is sent when this copy has no server', () => {
    renderRoute('/privacy');
    expect(
      section('What demo mode sends').getByText(/isn’t connected to a server, so it sends nothing/),
    ).toBeVisible();
  });

  it('says the demo features are available when it has a server', () => {
    renderRoute('/privacy', { aiClient: fakeAiClient() });
    expect(section('What demo mode sends').getByText(/is connected to its server/)).toBeVisible();
  });

  it('names every demo feature that sends something, and what the server keeps', () => {
    renderRoute('/privacy', { aiClient: fakeAiClient() });
    const sends = section('What demo mode sends');
    for (const feature of ['Month in brief', 'Why?', 'Describe it', 'Ask', 'The simulated bank']) {
      expect(sends.getByText(feature, { selector: 'strong' })).toBeVisible();
    }
    expect(sends.getByText(/sends the month and which item you asked about/)).toBeVisible();
    expect(sends.getByText(/saves them for 24 hours/)).toBeVisible();
    expect(sends.getByText(/Nothing you type is saved/)).toBeVisible();
    expect(sends.getByText(/random value that changes every day/)).toBeVisible();
    expect(
      sends.getByText(/deleted within about an hour after the day ends \(UTC\)/),
    ).toBeVisible();
  });

  it('links back to Settings', async () => {
    const { user } = renderRoute('/privacy');
    await user.click(section('Your choices').getByRole('link', { name: 'Settings' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  });

  it('is reached from the sidebar and from Settings → About', async () => {
    const { user } = renderRoute('/settings');
    const [sidebarLink] = screen.getAllByRole('link', { name: 'How data is handled' });
    expect(sidebarLink).toHaveAttribute('href', '/privacy');
    await user.click(section('About').getByRole('link', { name: 'How data is handled' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Privacy' })).toBeVisible();
  });
});

describe('STORED_ITEMS', () => {
  it('describes every storage key the app defines', () => {
    const listed = STORED_ITEMS.map((item) => item.key.replace(/…$/, ''));
    expect([...listed].sort()).toEqual(
      [...Object.values(STORAGE_KEYS), ...Object.values(SESSION_KEYS)].sort(),
    );
  });

  it('puts each key in the storage it is really kept in', () => {
    const sessionKeys: readonly string[] = Object.values(SESSION_KEYS);
    for (const item of STORED_ITEMS) {
      expect(item.storage, item.key).toBe(sessionKeys.includes(item.key) ? 'session' : 'local');
    }
  });
});
