import { describe, expect, it } from 'vitest';
import { LoginGuard } from '../../auth/login-guard.js';
import { signBackendJwt, verifyBackendJwt } from '../../auth/jwt.js';
import { SlidingWindowLimiter } from '../../limits/sliding-window.js';
import { createApp, type AppDeps } from '../app.js';
import { registerAuthRoutes } from './auth.js';
import { registerHealthRoutes } from './health.js';

const PASS = 'correct-passphrase';
const SECRET = 'secret-secret-secret';
const JWT_SECRET = 'backend-jwt-secret';
let now = 1_700_000_000_000;

function makeApp(fetchImpl: unknown, overrides: Record<string, unknown> = {}) {
  const deps = {
    config: {
      legacyPassphraseLogin: true,
      legacyOwnerUsername: 'owner',
      enrichmentQuotaDaily: 30,
      quotaTimezone: 'Asia/Shanghai',
      ...overrides,
      corsOrigins: [],
      trustProxy: false,
      strapiUrl: 'http://strapi.test',
      secrets: { sessionSecret: SECRET, ownerPassphrase: PASS, backendJwtSecret: JWT_SECRET },
    },
    clock: { now: () => now, sleep: async () => {} },
    loginGuard: new LoginGuard({ now: () => now }),
    publicLimiter: new SlidingWindowLimiter({ limit: 60, windowMs: 60_000 }),
    strapi: {
      resolveUserNumericIdByUsername: async (u: string) => (u === 'owner' ? 7 : null),
      getEnrichmentQuota: async () => ({ id: 1, quotaDate: '2023-11-15', enrichmentCount: 4 }),
      getDeviceBinding: async () => ({ bound: true }),
    },
    userResolver: async (id: number) => (id === 7 ? 'doc-7' : null),
    extras: { fetch: fetchImpl },
    routes: [registerHealthRoutes, registerAuthRoutes],
  } as unknown as AppDeps;
  return createApp(deps);
}

const login = (app: ReturnType<typeof makeApp>, passphrase: string) =>
  app.request('/v1/auth/legacy-login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ passphrase }),
  });

describe('GET /health', () => {
  it('reports ok when backend reachable', async () => {
    const app = makeApp(async () => ({ ok: true }));
    const res = await app.request('/health');
    expect(await res.json()).toEqual({ status: 'ok', backend: 'reachable' });
  });
  it('reports degraded when backend fails', async () => {
    const app = makeApp(async () => {
      throw new Error('boom');
    });
    const res = await app.request('/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'degraded', backend: 'unreachable' });
  });
});

describe('POST /v1/auth/legacy-login', () => {
  it('issues a Backend-compatible 12h JWT for the Legacy_Owner', async () => {
    const app = makeApp(async () => ({ ok: true }));
    const res = await login(app, PASS);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token: string; expiresAt: number };
    const v = verifyBackendJwt(JWT_SECRET, body.token, now);
    expect(v.ok && v.payload.id).toBe(7);
    expect(body.expiresAt).toBe(Math.floor(now / 1000) * 1000 + 12 * 3600 * 1000);
  });

  it('404 when legacy login is disabled', async () => {
    const app = makeApp(async () => ({ ok: true }), { legacyPassphraseLogin: false });
    expect((await login(app, PASS)).status).toBe(404);
  });

  it('401 on wrong passphrase, then 429 after lockout even with correct one', async () => {
    const app = makeApp(async () => ({ ok: true }));
    for (let i = 0; i < 5; i++) expect((await login(app, 'wrong')).status).toBe(401);
    const locked = await login(app, PASS);
    expect(locked.status).toBe(429);
    expect(locked.headers.get('retry-after')).not.toBeNull();
  });
});

const userLogin = (app: ReturnType<typeof makeApp>) =>
  app.request('/v1/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'alice', password: 'pw' }),
  });

describe('POST /v1/auth/login', () => {
  it('forwards identifier+password to Backend and returns jwt with expiry', async () => {
    const { token, payload } = signBackendJwt(JWT_SECRET, 7, now);
    let seen: { url: string; body: unknown } | undefined;
    const app = makeApp(async (url: string, init: { body: string }) => {
      seen = { url, body: JSON.parse(init.body) };
      return new Response(JSON.stringify({ jwt: token, user: { id: 7 } }), { status: 200 });
    });
    const res = await userLogin(app);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ token, expiresAt: payload.exp * 1000 });
    expect(seen).toEqual({
      url: 'http://strapi.test/api/auth/local',
      body: { identifier: 'alice', password: 'pw' },
    });
  });

  it('maps Backend 400 to a credential error', async () => {
    const app = makeApp(async () => new Response('{"error":{}}', { status: 400 }));
    const res = await userLogin(app);
    expect(res.status).toBe(401);
    expect(JSON.stringify(await res.json())).not.toContain('pw');
  });

  it('relays Backend 429 with Retry-After', async () => {
    const app = makeApp(async () => new Response('{}', { status: 429, headers: { 'retry-after': '90' } }));
    const res = await userLogin(app);
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('90');
  });

  it('502 when Backend is unreachable', async () => {
    const app = makeApp(async () => {
      throw new Error('down');
    });
    expect((await userLogin(app)).status).toBe(502);
  });
});

describe('GET /v1/me', () => {
  it('requires a token', async () => {
    const app = makeApp(async () => ({ ok: true }));
    expect((await app.request('/v1/me')).status).toBe(401);
  });

  it('returns username, legacy flag, quota and device state without secrets', async () => {
    const { token } = signBackendJwt(JWT_SECRET, 7, now);
    const app = makeApp(async () => new Response(JSON.stringify({ username: 'owner' }), { status: 200 }));
    const res = await app.request('/v1/me', { headers: { authorization: `Bearer ${token}` } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      username: 'owner',
      legacy: true,
      quota: { used: 4, limit: 30 },
      deviceBound: true,
    });
  });
});
