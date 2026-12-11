import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';

/**
 * A Content Security Policy for the built app, as a <meta> tag (GitHub
 * Pages can't set response headers). It allows only the app's own files,
 * the inline theme script by its exact hash, and network calls to the
 * app's own origin and the API Worker, if one is configured.
 *
 * Build only: Vite's development server injects inline scripts and styles
 * that this policy would block.
 */

/** Every inline (no src) script's exact contents, as CSP hashes. */
export function inlineScriptHashes(html: string): string[] {
  const scripts = html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g);
  return [...scripts].map(
    ([, body = '']) => `'sha256-${createHash('sha256').update(body).digest('base64')}'`,
  );
}

export function contentSecurityPolicy(html: string, apiOrigin: string | null): string {
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'", ...inlineScriptHashes(html)],
    'style-src': ["'self'"],
    'img-src': ["'self'", 'data:'],
    'font-src': ["'self'"],
    'connect-src': ["'self'", ...(apiOrigin ? [apiOrigin] : [])],
    'object-src': ["'none'"],
    // The app uses no iframes or web workers; refuse both outright.
    'frame-src': ["'none'"],
    'worker-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
  };
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(' ')}`)
    .join('; ');
}

/** The origin of VITE_API_BASE_URL, or null when it is unset. */
export function apiOriginFrom(baseUrl: string | undefined): string | null {
  const trimmed = baseUrl?.trim();
  if (!trimmed) return null;
  const url = new URL(trimmed);
  if (url.protocol !== 'https:' && url.hostname !== 'localhost') {
    throw new Error(`VITE_API_BASE_URL must use https, got "${trimmed}"`);
  }
  return url.origin;
}

export function cspPlugin(apiOrigin: string | null): Plugin {
  return {
    name: 'penceplot-csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const policy = contentSecurityPolicy(html, apiOrigin);
        return html.replace(
          /(<meta charset="UTF-8" \/>)/,
          `$1\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`,
        );
      },
    },
  };
}
