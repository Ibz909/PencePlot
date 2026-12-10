import { describe, expect, it } from 'vitest';
import { sha256Hex, signatureHeader, verifySignature } from '../src/lib/hmac';

const SECRET = 'test-only-webhook-signing-value';
const T = 1_765_360_000;
const BODY = '{"eventId":"evt_1"}';

describe('webhook signatures', () => {
  it('verifies a signature made with the same secret, body and time', async () => {
    const header = await signatureHeader(SECRET, T, BODY);
    expect(header).toMatch(/^t=1765360000,v1=[0-9a-f]{64}$/);
    expect(await verifySignature(SECRET, header, BODY, T)).toEqual({ ok: true });
  });

  it('accepts up to 5 minutes either way, and refuses beyond', async () => {
    const header = await signatureHeader(SECRET, T, BODY);
    expect((await verifySignature(SECRET, header, BODY, T + 300)).ok).toBe(true);
    expect((await verifySignature(SECRET, header, BODY, T - 300)).ok).toBe(true);
    expect(await verifySignature(SECRET, header, BODY, T + 301)).toEqual({
      ok: false,
      reason: 'expired',
    });
  });

  it('refuses a changed body, another secret or a moved timestamp', async () => {
    const header = await signatureHeader(SECRET, T, BODY);
    expect(await verifySignature(SECRET, header, `${BODY} `, T)).toEqual({
      ok: false,
      reason: 'mismatch',
    });
    expect((await verifySignature('another-value', header, BODY, T)).ok).toBe(false);
    // Replaying with a fresh time fails: the time is part of what is signed.
    const moved = header.replace(`t=${String(T)}`, `t=${String(T + 60)}`);
    expect(await verifySignature(SECRET, moved, BODY, T + 60)).toEqual({
      ok: false,
      reason: 'mismatch',
    });
  });

  it.each([
    [undefined, 'missing'],
    ['', 'missing'],
    ['v1=abc', 'malformed'],
    [`t=${String(T)}`, 'malformed'],
    [`t=${String(T)},v1=${'z'.repeat(64)}`, 'malformed'],
    [`t=soon,v1=${'0'.repeat(64)}`, 'malformed'],
  ])('refuses the header %j as %s', async (header, reason) => {
    expect(await verifySignature(SECRET, header, BODY, T)).toEqual({ ok: false, reason });
  });

  it('hashes values with SHA-256', async () => {
    expect(await sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});
