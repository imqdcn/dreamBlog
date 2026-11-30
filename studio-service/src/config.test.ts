import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config.js';
import { assertLegacyOwnerExists, LegacyOwnerError } from './legacy-owner.js';

const base = {
  STUDIO_STRAPI_TOKEN: 'tok',
  STUDIO_LLM_API_KEY: 'key',
  STUDIO_SESSION_SECRET: 'session-secret-123',
  STUDIO_BACKEND_JWT_SECRET: 'jwt-secret-123',
};

describe('loadConfig', () => {
  it('does not require STUDIO_OWNER_PASSPHRASE when legacy login is off; applies defaults', () => {
    const c = loadConfig(base);
    expect(c.legacyPassphraseLogin).toBe(false);
    expect(c.secrets.ownerPassphrase).toBe('');
    expect(c.enrichmentQuotaDaily).toBe(30);
    expect(c.quotaTimezone).toBe('Asia/Shanghai');
  });

  it('requires the backend JWT secret', () => {
    const rest: Record<string, string> = { ...base };
    delete rest.STUDIO_BACKEND_JWT_SECRET;
    expect(() => loadConfig(rest)).toThrow(ConfigError);
  });

  it('requires passphrase and legacy owner when legacy login is on', () => {
    let err: ConfigError | undefined;
    try {
      loadConfig({ ...base, LEGACY_PASSPHRASE_LOGIN: 'true' });
    } catch (e) {
      err = e as ConfigError;
    }
    expect(err?.missing.sort()).toEqual(['LEGACY_OWNER_USERNAME', 'STUDIO_OWNER_PASSPHRASE']);
  });

  it('accepts a complete legacy configuration', () => {
    const c = loadConfig({
      ...base,
      LEGACY_PASSPHRASE_LOGIN: 'true',
      LEGACY_OWNER_USERNAME: 'owner',
      STUDIO_OWNER_PASSPHRASE: 'a-long-passphrase',
      ENRICHMENT_QUOTA_DAILY: '5',
    });
    expect(c.legacyOwnerUsername).toBe('owner');
    expect(c.enrichmentQuotaDaily).toBe(5);
  });
});

describe('assertLegacyOwnerExists', () => {
  const opts = { strapiUrl: 'http://b', token: 't', username: 'owner' };
  const resp = (body: unknown, ok = true) =>
    (async () => ({ ok, status: ok ? 200 : 403, json: async () => body })) as unknown as typeof fetch;

  it('passes when the user is found', async () => {
    await expect(assertLegacyOwnerExists({ ...opts, fetchImpl: resp([{ id: 1 }]) })).resolves.toBeUndefined();
  });

  it('fails when not found, on HTTP error and on network error', async () => {
    await expect(assertLegacyOwnerExists({ ...opts, fetchImpl: resp([]) })).rejects.toThrow(LegacyOwnerError);
    await expect(assertLegacyOwnerExists({ ...opts, fetchImpl: resp({}, false) })).rejects.toThrow(LegacyOwnerError);
    const boom = (async () => {
      throw new Error('x');
    }) as unknown as typeof fetch;
    await expect(assertLegacyOwnerExists({ ...opts, fetchImpl: boom })).rejects.toThrow(LegacyOwnerError);
  });
});
