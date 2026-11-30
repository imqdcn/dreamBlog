import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { UserIdCache, resolveDocumentId, signBackendJwt, verifyBackendJwt } from './jwt.js';

const S = 'jwt-secret-jwt-secret';
const now = 1_700_000_000_000;

describe('backend jwt', () => {
  it('round-trips and carries only id/iat/exp', () => {
    const { token } = signBackendJwt(S, 7, now);
    const r = verifyBackendJwt(S, token, now + 1000);
    expect(r).toEqual({ ok: true, payload: { id: 7, iat: 1_700_000_000, exp: 1_700_000_000 + 12 * 3600 } });
  });

  it('rejects wrong secret, expiry, tampering, alg none and garbage', () => {
    const { token } = signBackendJwt(S, 7, now);
    expect(verifyBackendJwt('other-secret', token, now)).toMatchObject({ ok: false, reason: 'bad_signature' });
    expect(verifyBackendJwt(S, token, now + 12 * 3600_000)).toMatchObject({ ok: false, reason: 'expired' });
    const [h, , s] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ id: 8, iat: 1, exp: 9_999_999_999 })).toString('base64url');
    expect(verifyBackendJwt(S, `${h}.${forged}.${s}`, now).ok).toBe(false);
    const none = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url');
    const body = token.split('.')[1];
    expect(verifyBackendJwt(S, `${none}.${body}.`, now).ok).toBe(false);
    const sig = createHmac('sha256', S).update(`${none}.${body}`).digest('base64url');
    expect(verifyBackendJwt(S, `${none}.${body}.${sig}`, now).ok).toBe(false);
    expect(verifyBackendJwt(S, 'abc', now).ok).toBe(false);
  });
});

describe('resolveDocumentId', () => {
  it('caches hits, never caches misses, and evicts beyond the limit', async () => {
    const cache = new UserIdCache(2);
    const resolver = vi.fn(async (id: number) => (id < 10 ? `doc${id}` : null));
    expect(await resolveDocumentId(cache, resolver, 1)).toBe('doc1');
    expect(await resolveDocumentId(cache, resolver, 1)).toBe('doc1');
    expect(resolver).toHaveBeenCalledTimes(1);
    expect(await resolveDocumentId(cache, resolver, 99)).toBeNull();
    expect(await resolveDocumentId(cache, resolver, 99)).toBeNull();
    expect(resolver).toHaveBeenCalledTimes(3);
    await resolveDocumentId(cache, resolver, 2);
    await resolveDocumentId(cache, resolver, 3);
    expect(cache.size).toBe(2);
  });
});
