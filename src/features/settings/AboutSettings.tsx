import { ExternalLink, Info } from 'lucide-react';
import { Link } from 'react-router';
import { APP_NAME, SOURCE_URL } from '../../constants/navigation';
import { useAiConfigured } from '../../hooks/useAiClient';
import { SettingRow, SettingsSection } from './SettingsLayout';

const PRIVATE = 'Your own data never leaves this browser: no account and no tracking.';
const DEMO_AI =
  'In demo mode, AI features send what you type, and requests about the fictional data, to PencePlot’s server and Cloudflare Workers AI.';

export function AboutSettings() {
  // Mention the server only when this build can reach one.
  const aiConfigured = useAiConfigured();
  return (
    <SettingsSection id="about" title="About" icon={Info}>
      <SettingRow
        title={`${APP_NAME} ${__APP_VERSION__}`}
        description={aiConfigured ? `${PRIVATE} ${DEMO_AI}` : PRIVATE}
      >
        <a
          href={SOURCE_URL}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-11 items-center justify-center gap-2 rounded-md border border-input-border px-4 text-sm font-medium transition-colors duration-150 hover:bg-muted sm:h-10"
        >
          View source on GitHub
          <ExternalLink aria-hidden="true" className="size-4" />
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
        <Link
          to="/privacy"
          className="inline-flex h-11 items-center justify-center rounded-md border border-input-border px-4 text-sm font-medium transition-colors duration-150 hover:bg-muted sm:h-10"
        >
          How data is handled
        </Link>
      </SettingRow>
    </SettingsSection>
  );
}
