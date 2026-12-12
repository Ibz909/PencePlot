import { useCallback, useEffect, useMemo, useState } from 'react';
import { Outlet, useLocation, useNavigation } from 'react-router';
import { APP_TITLE, getPageTitle } from '../../constants/navigation';
import { AskPanel } from '../../features/ask/AskPanel';
import { suggestedQuestions } from '../../features/ask/suggestions';
import { DismissedInsightsProvider } from '../../features/insights/dismissedInsights';
import { useDemoAi } from '../../hooks/useAiClient';
import { useAppData, useClock } from '../../hooks/useAppData';
import { todayIsoDate } from '../../utils/dates';
import { DemoModeBanner } from './DemoModeBanner';
import { MobileNav } from './MobileNav';
import { RecurringCatchUpNotice } from './RecurringCatchUpNotice';
import { Sidebar } from './Sidebar';
import { StorageNotice } from './StorageNotice';
import { TopBar } from './TopBar';

export function AppShell() {
  const { pathname } = useLocation();
  const title = getPageTitle(pathname);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isAskOpen, setIsAskOpen] = useState(false);
  // Only in demo mode with an API. Switching mode remounts the shell, clearing the conversation.
  const askClient = useDemoAi();
  const { transactions } = useAppData();
  const today = todayIsoDate(useClock()());
  // Questions about what the demo's own insights find; worked out only while Ask exists.
  const suggestions = useMemo(
    () => (askClient ? suggestedQuestions(transactions, today) : []),
    [askClient, transactions, today],
  );
  // True while the next page's code is downloading; the current page stays put.
  const isLoadingPage = useNavigation().state === 'loading';
  // Stable identity so MobileNav's effects don't re-subscribe every render.
  const closeMenu = useCallback(() => {
    setIsMenuOpen(false);
  }, []);
  const closeAsk = useCallback(() => {
    setIsAskOpen(false);
  }, []);

  useEffect(() => {
    // The page name first keeps tabs and screen-reader titles distinct per page.
    document.title = `${title} · ${APP_TITLE}`;
  }, [title]);

  return (
    <div className="min-h-dvh lg:pl-64">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2 focus:shadow-md"
      >
        Skip to main content
      </a>
      <Sidebar />
      <div className="flex min-h-dvh flex-col">
        <TopBar
          title={title}
          isMenuOpen={isMenuOpen}
          onOpenMenu={() => {
            setIsMenuOpen(true);
          }}
          {...(askClient
            ? {
                ask: {
                  open: isAskOpen,
                  onOpen: () => {
                    setIsAskOpen(true);
                  },
                },
              }
            : {})}
        />
        <main
          id="main-content"
          tabIndex={-1}
          aria-busy={isLoadingPage}
          className="relative flex-1 px-4 py-6 outline-none sm:px-6 lg:px-8"
        >
          {isLoadingPage && (
            // Visual only: aria-busy tells assistive technology the page is changing.
            <div
              aria-hidden="true"
              data-testid="page-loading-bar"
              className="absolute inset-x-0 top-0 h-0.5 animate-pulse bg-accent"
            />
          )}
          <div className="mx-auto max-w-7xl">
            <StorageNotice />
            <DemoModeBanner />
            <RecurringCatchUpNotice />
            <DismissedInsightsProvider>
              <Outlet />
            </DismissedInsightsProvider>
          </div>
        </main>
      </div>
      <MobileNav open={isMenuOpen} onClose={closeMenu} />
      {askClient && (
        <AskPanel
          client={askClient}
          suggestions={suggestions}
          open={isAskOpen}
          onClose={closeAsk}
        />
      )}
    </div>
  );
}
