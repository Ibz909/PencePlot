import { screen } from '@testing-library/react';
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

function demoSwitch() {
  return screen.getByRole('switch', { name: 'Demo mode' });
}

function notifications() {
  return screen.getByRole('status', { name: 'Notifications' });
}

function myRepository() {
  return createMemoryRepository({ ...createEmptyAppData(), transactions: [myTransaction] });
}

describe('Demo mode switch', () => {
  it('starts off, showing your own data', () => {
    renderRoute('/transactions', { repository: myRepository() });

    expect(demoSwitch()).not.toBeChecked();
    expect(demoSwitch()).toHaveTextContent('Demo mode:Off');
    expect(screen.getByText('My real purchase')).toBeInTheDocument();
  });

  it('sits just before the theme button in the top bar', () => {
    renderRoute('/');

    const theme = screen.getByRole('button', { name: /^Switch to (light|dark) theme$/ });
    // The theme button sits in a wrapper that hides it on the narrowest phones.
    expect(demoSwitch().nextElementSibling).toContainElement(theme);
  });

  it('shows the demo, generated into its own storage, without writing your data', async () => {
    const repository = myRepository();
    const before = structuredClone(repository.saved);
    const demoRepository = createMemoryRepository();
    const { user, modeStore } = renderRoute('/transactions', { repository, demoRepository });

    await user.click(demoSwitch());

    expect(demoSwitch()).toBeChecked();
    expect(demoSwitch()).toHaveTextContent('Demo mode:On');
    expect(modeStore.read()).toBe('demo');
    expect(screen.queryByText('My real purchase')).not.toBeInTheDocument();
    expect(demoRepository.saved?.transactions).toHaveLength(DEMO.transactions.length);
    expect(repository.saved).toEqual(before);
    expect(notifications()).toHaveTextContent('Demo mode on: showing fictional data');
  });

  it('switches back to your data exactly as it was, keeping the demo for next time', async () => {
    const repository = myRepository();
    const before = structuredClone(repository.saved);
    const demoRepository = createMemoryRepository(DEMO);
    const { user, modeStore } = renderRoute('/transactions', {
      repository,
      demoRepository,
      mode: 'demo',
    });
    expect(demoSwitch()).toBeChecked();

    await user.click(demoSwitch());

    expect(demoSwitch()).not.toBeChecked();
    expect(modeStore.read()).toBe('personal');
    expect(screen.getByText('My real purchase')).toBeInTheDocument();
    expect(repository.saved).toEqual(before);
    expect(demoRepository.saved?.transactions).toHaveLength(DEMO.transactions.length);
    expect(notifications()).toHaveTextContent('Showing your own data');
  });

  it('works from the keyboard', async () => {
    const { user, modeStore } = renderRoute('/');

    demoSwitch().focus();
    await user.keyboard(' ');
    expect(demoSwitch()).toBeChecked();
    // The page is rebuilt on the other data set; focus stays on the switch.
    expect(demoSwitch()).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(demoSwitch()).not.toBeChecked();
    expect(modeStore.read()).toBe('personal');
  });
});
