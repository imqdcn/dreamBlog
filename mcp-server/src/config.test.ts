import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('dotenv/config', () => ({}));

import { loadConfig } from './config.js';

const KEYS = [
  'MCP_ENDPOINT', 'LEGACY_OWNER_USERNAME', 'MCP_SERVICE_TOKEN', 'BINDING_POLL_INTERVAL_MS',
  'ENRICHMENT_QUOTA_DAILY', 'QUOTA_TIMEZONE', 'STRAPI_TOKEN',
];

describe('loadConfig', () => {
  const saved: Record<string, string | undefined> = {};
  beforeEach(() => {
    for (const k of KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
    process.env.STRAPI_TOKEN = 't';
  });
  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
    }
  });

  it('uses defaults and does not require MCP_ENDPOINT', () => {
    const c = loadConfig();
    expect(c.mcpEndpoint).toBeUndefined();
    expect(c.legacyBinding).toBeUndefined();
    expect(c.bindingPollIntervalMs).toBe(15000);
    expect(c.enrichmentQuotaDaily).toBe(30);
    expect(c.quotaTimezone).toBe('Asia/Shanghai');
    expect(c.mcpServiceToken).toBeUndefined();
  });

  it('still requires STRAPI_TOKEN', () => {
    delete process.env.STRAPI_TOKEN;
    expect(() => loadConfig()).toThrow('STRAPI_TOKEN');
  });

  it('builds legacyBinding only when endpoint and legacy owner are both set', () => {
    process.env.MCP_ENDPOINT = 'wss://h/x?token=a';
    expect(loadConfig().legacyBinding).toBeUndefined();
    process.env.LEGACY_OWNER_USERNAME = 'alice';
    expect(loadConfig().legacyBinding).toEqual({ endpoint: 'wss://h/x?token=a', ownerUsername: 'alice' });
  });

  it('reads overrides and rejects invalid numbers and timezones', () => {
    process.env.MCP_SERVICE_TOKEN = 'svc';
    process.env.BINDING_POLL_INTERVAL_MS = '5000';
    process.env.ENRICHMENT_QUOTA_DAILY = '10';
    process.env.QUOTA_TIMEZONE = 'UTC';
    const c = loadConfig();
    expect([c.mcpServiceToken, c.bindingPollIntervalMs, c.enrichmentQuotaDaily, c.quotaTimezone])
      .toEqual(['svc', 5000, 10, 'UTC']);
    process.env.ENRICHMENT_QUOTA_DAILY = '0';
    expect(() => loadConfig()).toThrow('ENRICHMENT_QUOTA_DAILY');
    process.env.ENRICHMENT_QUOTA_DAILY = '10';
    process.env.QUOTA_TIMEZONE = 'Not/AZone';
    expect(() => loadConfig()).toThrow('QUOTA_TIMEZONE');
  });
});
