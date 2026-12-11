import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createEmptyAppData } from '../../models/appData';
import { createMemoryRepository } from '../../services/storage/memoryRepository';
import { generateDemoData } from '../../shared/demo/demoData';
import { makeTransaction } from '../../test/fixtures';
import { renderRoute, TEST_NOW } from '../../test/renderRoute';

const DEMO = generateDemoData(TEST_NOW);

const myTransaction = makeTransaction({
  id: 'mine-1',
  description: 'My real purchase',
  date: '2026-11-10',
  isDemo: false,
});

function myRepository() {
  return createMemoryRepository({ ...createEmptyAppData(), transactions: [myTransaction] });
}

function demoSection() {
  return screen.getByRole('region', { name: 'Demo mode' });
}

function banner() {
  return screen.queryByRole('region', { name: 'Demo mode notice' });
}

function nav() {
  return screen.getByRole('navigation', { name: 'Primary' });
}

describe('Turning on demo mode', () => {
  it('can start from Settings, and keeps your data untouched', async () => {
    const repository = myRepository();
    const before = structuredClone(repository.saved);
    const demoRepository = createMemoryRepository();
    const { user } = renderRoute('/settings', { repository, demoRepository });
    expect(demoSection()).toHaveTextContent('Demo mode is off');

    await user.click(within(demoSection()).getByRole('button', { name: 'Turn on demo mode' }));

    expect(demoSection()).toHaveTextContent('Demo mode is on');
    expect(within(demoSection()).getByRole('button', { name: 'Switch to my data' })).toHaveFocus();
    expect(demoRepository.saved?.budgets).toHaveLength(DEMO.budgets.length);
    expect(demoRepository.saved?.savingsGoals).toHaveLength(DEMO.savingsGoals.length);
    expect(repository.saved).toEqual(before);
  });

  it('can start from the Overview welcome, with real-looking figures and no Demo tags', async () => {
    const { user } = renderRoute('/');

    await user.click(screen.getByRole('button', { name: 'Explore with demo data' }));

    expect(screen.getByText('Income', { selector: 'dt' }).parentElement).not.toHaveTextContent(
      '£0.00',
    );
    const recent = screen.getByRole('region', { name: 'Recent activity' });
    const rows = within(recent).getAllByRole('row').slice(1);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row).not.toHaveTextContent('· Demo');
  });

  it('keeps what you change in the demo, in the demo only', async () => {
    const repository = myRepository();
    const before = structuredClone(repository.saved);
    const demoRepository = createMemoryRepository(DEMO);
    const { user } = renderRoute('/recurring', { repository, demoRepository, mode: 'demo' });

    await user.click(screen.getByRole('button', { name: 'Actions for Video streaming' }));
    await user.click(screen.getByRole('menuitem', { name: 'Resume' }));

    const streaming = demoRepository.saved?.recurringSchedules.find(
      (s) => s.description === 'Video streaming',
    );
    expect(streaming?.paused).toBe(false);
    expect(repository.saved).toEqual(before);
  });
});

describe('The demo banner', () => {
  it('shows on every page in demo mode, Settings included', async () => {
    const { user } = renderRoute('/', { mode: 'demo' });
    expect(banner()).toHaveTextContent('You’re exploring PencePlot with fictional data.');

    await user.click(within(nav()).getByRole('link', { name: 'Transactions' }));
    expect(banner()).toBeInTheDocument();
    await user.click(within(nav()).getByRole('link', { name: 'Settings' }));
    expect(banner()).toBeInTheDocument();
  });

  it('is absent with your own data', () => {
    renderRoute('/transactions', { repository: myRepository() });
    expect(banner()).not.toBeInTheDocument();
  });

  it('switches back to your data in one step', async () => {
    const { user, modeStore } = renderRoute('/transactions', {
      repository: myRepository(),
      mode: 'demo',
    });

    await user.click(screen.getByRole('button', { name: 'Switch to my data' }));

    expect(modeStore.read()).toBe('personal');
    expect(banner()).not.toBeInTheDocument();
    // The button has gone with the banner, so focus moves to the page content.
    expect(document.getElementById('main-content')).toHaveFocus();
    expect(screen.getByText('My real purchase')).toBeInTheDocument();
  });
});

describe('Settings in demo mode', () => {
  it('replaces backup, restore, import and reset with a pointer to your own data', () => {
    renderRoute('/settings', { mode: 'demo' });

    const yourData = screen.getByRole('region', { name: 'Your data' });
    expect(yourData).toHaveTextContent(
      'Switch to your own data to back up, restore, import or reset it.',
    );
    expect(screen.queryByRole('button', { name: 'Download backup' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Reset all data/ })).not.toBeInTheDocument();
  });

  it('offers backup and reset again with your own data', () => {
    renderRoute('/settings', { repository: myRepository() });

    expect(screen.getByRole('button', { name: 'Download backup' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Reset all data/ })).toBeInTheDocument();
    expect(
      within(demoSection()).queryByRole('button', { name: 'Reset demo data' }),
    ).not.toBeInTheDocument();
  });
});

describe('Resetting the demo', () => {
  function editedDemo() {
    return createMemoryRepository({
      ...DEMO,
      transactions: [
        ...DEMO.transactions,
        makeTransaction({ id: 'added-in-demo', description: 'Added in the demo' }),
      ],
    });
  }

  it('asks first, and Cancel changes nothing', async () => {
    const demoRepository = editedDemo();
    const { user } = renderRoute('/settings', { demoRepository, mode: 'demo' });

    await user.click(within(demoSection()).getByRole('button', { name: 'Reset demo data' }));
    const confirm = screen.getByRole('dialog', { name: 'Reset demo data?' });
    expect(confirm).toHaveAccessibleDescription(
      'Your changes to the demo are replaced with fresh fictional data. Your own data is not affected.',
    );
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }));

    expect(demoRepository.saved?.transactions).toHaveLength(DEMO.transactions.length + 1);
  });

  it('replaces the demo with fresh data, leaving your own alone', async () => {
    const repository = myRepository();
    const before = structuredClone(repository.saved);
    const demoRepository = editedDemo();
    const { user } = renderRoute('/settings', { repository, demoRepository, mode: 'demo' });

    await user.click(within(demoSection()).getByRole('button', { name: 'Reset demo data' }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Reset demo data' }),
    );

    expect(demoRepository.saved?.transactions).toEqual(DEMO.transactions);
    expect(repository.saved).toEqual(before);
    expect(screen.getByRole('status', { name: 'Notifications' })).toHaveTextContent(
      'Demo data reset',
    );
  });
});
