import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { apiOriginFrom, contentSecurityPolicy, cspPlugin, inlineScriptHashes } from './csp';

const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const sha = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

function transform(html: string, origin: string | null): string {
  const hook = cspPlugin(origin).transformIndexHtml;
  if (!hook || typeof hook === 'function' || typeof hook.handler !== 'function') {
    throw new Error('expected an object hook');
  }
  return hook.handler.call(undefined as never, html, undefined as never) as string;
}

describe('Content Security Policy', () => {
  it('allows the theme script in index.html by the hash of its exact contents', () => {
    const body = /<script>([\s\S]*?)<\/script>/.exec(indexHtml)?.[1] ?? '';
    expect(body).toContain('finance-tracker:theme');
    expect(inlineScriptHashes(indexHtml)).toEqual([sha(body)]);
  });

  it('ignores scripts loaded from files', () => {
    expect(inlineScriptHashes('<script type="module" src="/a.js"></script>')).toEqual([]);
  });

  it('allows only the app itself, plus the API when configured', () => {
    expect(contentSecurityPolicy('', null)).toBe(
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; frame-src 'none'; worker-src 'none'; base-uri 'self'; form-action 'self'",
    );
    expect(contentSecurityPolicy('', 'https://api.example.dev')).toContain(
      "connect-src 'self' https://api.example.dev;",
    );
  });

  it('refuses plugins, frames and workers, none of which the app uses', () => {
    const policy = contentSecurityPolicy('', null);
    for (const directive of ['object-src', 'frame-src', 'worker-src']) {
      expect(policy).toContain(`${directive} 'none'`);
    }
  });

  it('adds the policy straight after the charset, before any script', () => {
    const html = transform(indexHtml, null);
    const meta = html.indexOf('http-equiv="Content-Security-Policy"');
    expect(meta).toBeGreaterThan(html.indexOf('<meta charset="UTF-8" />'));
    expect(meta).toBeLessThan(html.indexOf('<script'));
  });

  it('only runs in production builds', () => {
    expect(cspPlugin(null).apply).toBe('build');
  });

  it('reads the API origin, refusing plain http except on localhost', () => {
    expect(apiOriginFrom(undefined)).toBeNull();
    expect(apiOriginFrom(' ')).toBeNull();
    expect(apiOriginFrom('https://api.example.dev/base/')).toBe('https://api.example.dev');
    expect(apiOriginFrom('http://localhost:8787')).toBe('http://localhost:8787');
    expect(() => apiOriginFrom('http://api.example.dev')).toThrow(/https/);
  });
});
