import { Link } from 'react-router';

/** The sidebar's closing line, linking to how data is handled. */
export function PrivacyNote({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <p className="px-5 py-4 text-xs text-muted-foreground">
      Your data stays in this browser.{' '}
      <Link
        to="/privacy"
        onClick={onNavigate}
        className="font-medium whitespace-nowrap text-foreground underline decoration-1 underline-offset-2 hover:decoration-2"
      >
        How data is handled
      </Link>
    </p>
  );
}
