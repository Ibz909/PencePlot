/**
 * Webhook signatures: HMAC-SHA256 over "<timestamp>.<body>", sent as
 *
 *   PencePlot-Signature: t=1765360000,v1=<64 hex characters>
 *
 * The timestamp is inside what is signed, so an old request can't be
 * replayed with a fresh time; receivers also refuse ones older than the
 * tolerance. Verification uses `crypto.subtle.verify`, which compares in
 * constant time, so response timing reveals nothing about the right value.
 */

export const SIGNATURE_HEADER = 'PencePlot-Signature';
/** How old (or how far in the future) a signed request may be. */
export const SIGNATURE_TOLERANCE_SECONDS = 300;

const encoder = new TextEncoder();

function importKey(secret: string, usage: 'sign' | 'verify') {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    [usage],
  );
}

function toHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex: string): Uint8Array | null {
  if (!/^[0-9a-f]{64}$/.test(hex)) return null;
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

/** The header value for this body, signed at `timestamp` (seconds since the epoch). */
export async function signatureHeader(
  secret: string,
  timestamp: number,
  body: string,
): Promise<string> {
  const key = await importKey(secret, 'sign');
  const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(`${String(timestamp)}.${body}`));
  return `t=${String(timestamp)},v1=${toHex(mac)}`;
}

export type SignatureCheck =
  { ok: true } | { ok: false; reason: 'missing' | 'malformed' | 'expired' | 'mismatch' };

/** Checks a signature header against the raw body, as received. */
export async function verifySignature(
  secret: string,
  header: string | undefined,
  body: string,
  nowSeconds: number,
  toleranceSeconds = SIGNATURE_TOLERANCE_SECONDS,
): Promise<SignatureCheck> {
  if (!header) return { ok: false, reason: 'missing' };
  const parts = new Map(
    header.split(',').map((part) => {
      const index = part.indexOf('=');
      return [part.slice(0, index).trim(), part.slice(index + 1).trim()] as const;
    }),
  );
  const t = parts.get('t') ?? '';
  const mac = fromHex(parts.get('v1') ?? '');
  if (!/^\d{1,12}$/.test(t) || !mac) return { ok: false, reason: 'malformed' };
  if (Math.abs(nowSeconds - Number(t)) > toleranceSeconds) return { ok: false, reason: 'expired' };

  const key = await importKey(secret, 'verify');
  const valid = await crypto.subtle.verify('HMAC', key, mac, encoder.encode(`${t}.${body}`));
  return valid ? { ok: true } : { ok: false, reason: 'mismatch' };
}

/** SHA-256 of a value, as hex: stored in place of access tokens. */
export async function sha256Hex(value: string): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
}
