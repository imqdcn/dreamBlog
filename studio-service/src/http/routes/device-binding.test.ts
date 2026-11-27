import { afterEach, describe, expect, it, vi } from 'vitest';
import { signBackendJwt } from '../../auth/jwt.js';
import { StrapiError } from '../../backend/strapi-client.js';
import { SlidingWindowLimiter } from '../../limits/sliding-window.js';
import { createApp, type AppDeps } from '../app.js';
import { registerDeviceBindingRoutes } from './device-binding.js';

const SECRET = 'secret-secret-secret';
const now = Date.parse('2024-03-05T10:00:00+08:00');
const { token } = signBackendJwt(SECRET, 1, now);
const auth = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
const ENDPOINT = 'wss://api.xiaozhi.me/mcp/?token=SUPER-SECRET-TOKEN-abcd';

const view = {
  bound: true,
  bindingId: 'b1',
  endpointMask: 'abcd',
  connectionState: 'connected',
  failureCategory: null,
  endpointCiphertext: 'LEAK',
};

function setup(overrides: Record<string, unknown> = {}, quotaRecord: unknown = null) {
  const strapi = {
    getDeviceBinding: vi.fn(async () => ({ bound: false })),
    createDeviceBinding: vi.fn(async () => view),
    replaceDeviceBinding: vi.fn(async () => view),
    disableDeviceBinding: vi.fn(async () => ({ ...view, connectionState: 'disabled' })),
    deleteDeviceBinding: vi.fn(async () => ({ bound: false })),
    getEnrichmentQuota: vi.fn(async () => quotaRecord),
    ...overrides,
  };
  const deps = {
    config: {
      corsOrigins: [],
      trustProxy: false,
      secrets: { backendJwtSecret: SECRET },
      enrichmentQuotaDaily: 30,
      quotaTimezone: 'Asia/Shanghai',
    },
    userResolver: async () => 'user-doc-1',
    clock: { now: () => now, sleep: async () => {} },
    publicLimiter: new SlidingWindowLimiter({ limit: 60, windowMs: 60_000 }),
    strapi,
    routes: [registerDeviceBindingRoutes],
  } as unknown as AppDeps;
  return { app: createApp(deps), strapi };
}

type App = ReturnType<typeof setup>['app'];
const send = (app: App, method: string, path: string, body?: unknown, headers = auth) =>
  app.request(path, { method, headers, body: body === undefined || method === 'GET' ? undefined : JSON.stringify(body) });

afterEach(() => vi.restoreAllMocks());

describe('device-binding routes', () => {
  it('requires a user session on every route', async () => {
    const { app, strapi } = setup();
    const h = { 'content-type': 'application/json' };
    for (const [m, p] of [
      ['GET', '/v1/device-binding'],
      ['POST', '/v1/device-binding'],
      ['PUT', '/v1/device-binding'],
      ['POST', '/v1/device-binding/disable'],
      ['DELETE', '/v1/device-binding'],
      ['GET', '/v1/quota'],
    ]) {
      expect((await send(app, m, p, { mcpEndpoint: ENDPOINT }, h)).status).toBe(401);
    }
    expect(strapi.getDeviceBinding).not.toHaveBeenCalled();
    expect(strapi.createDeviceBinding).not.toHaveBeenCalled();
  });

  it('query without binding returns 200 unbound', async () => {
    const { app } = setup();
    const res = await send(app, 'GET', '/v1/device-binding');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ bound: false });
  });

  it('create returns only mask, state and failure category', async () => {
    const { app, strapi } = setup();
    const res = await send(app, 'POST', '/v1/device-binding', { mcpEndpoint: ` ${ENDPOINT} ` });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      bound: true,
      endpointMask: 'abcd',
      connectionState: 'connected',
      failureCategory: null,
    });
    expect(strapi.createDeviceBinding).toHaveBeenCalledWith('user-doc-1', ENDPOINT);
  });

  it('replace, disable and unbind use the owner from the JWT', async () => {
    const { app, strapi } = setup();
    expect((await send(app, 'PUT', '/v1/device-binding', { mcpEndpoint: ENDPOINT })).status).toBe(200);
    const dis = await send(app, 'POST', '/v1/device-binding/disable');
    expect((await dis.json()).connectionState).toBe('disabled');
    expect(await (await send(app, 'DELETE', '/v1/device-binding')).json()).toEqual({ bound: false });
    expect(strapi.replaceDeviceBinding).toHaveBeenCalledWith('user-doc-1', ENDPOINT);
    expect(strapi.disableDeviceBinding).toHaveBeenCalledWith('user-doc-1');
    expect(strapi.deleteDeviceBinding).toHaveBeenCalledWith('user-doc-1');
  });

  it('invalid format → 400 with field and reason, never echoing the value', async () => {
    const { app, strapi } = setup();
    const bad = 'ws://example.com/secret-value-123';
    for (const method of ['POST', 'PUT']) {
      const res = await send(app, method, '/v1/device-binding', { mcpEndpoint: bad });
      expect(res.status).toBe(400);
      const text = await res.text();
      expect(JSON.parse(text).error).toMatchObject({ fields: ['mcpEndpoint'], reason: 'non_wss' });
      expect(text).not.toContain('secret-value-123');
    }
    const missing = await send(app, 'POST', '/v1/device-binding', {});
    expect(missing.status).toBe(400);
    expect((await missing.json()).error.fields).toEqual(['mcpEndpoint']);
    expect(strapi.createDeviceBinding).not.toHaveBeenCalled();
    expect(strapi.replaceDeviceBinding).not.toHaveBeenCalled();
  });

  it('Backend 409 → 409 without leaking holder or endpoint, and logs no endpoint', async () => {
    const leak = `Strapi 返回 409：held by user-OTHER ${ENDPOINT}`;
    const { app } = setup({
      createDeviceBinding: vi.fn(async () => {
        throw new StrapiError(leak, 409);
      }),
    });
    const spies = [vi.spyOn(console, 'log'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')].map((s) =>
      s.mockImplementation(() => {}),
    );
    const res = await send(app, 'POST', '/v1/device-binding', { mcpEndpoint: ENDPOINT });
    expect(res.status).toBe(409);
    const text = await res.text();
    expect(text).not.toContain('user-OTHER');
    expect(text).not.toContain('SUPER-SECRET');
    const logged = spies.flatMap((s) => s.mock.calls).join('\n');
    expect(logged).not.toContain('SUPER-SECRET');
    expect(logged).not.toContain('user-OTHER');
  });

  it('other Backend failures → 502 without logging the endpoint', async () => {
    const { app } = setup({
      replaceDeviceBinding: vi.fn(async () => {
        throw new StrapiError(`Strapi 返回 500：${ENDPOINT}`, 500);
      }),
    });
    const spies = [vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')].map((s) => s.mockImplementation(() => {}));
    const res = await send(app, 'PUT', '/v1/device-binding', { mcpEndpoint: ENDPOINT });
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain('SUPER-SECRET');
    expect(spies.flatMap((s) => s.mock.calls).join('\n')).not.toContain('SUPER-SECRET');
  });
});

describe('GET /v1/quota', () => {
  it('returns 0/limit when no record exists', async () => {
    const { app, strapi } = setup();
    const res = await send(app, 'GET', '/v1/quota');
    expect(await res.json()).toEqual({ used: 0, limit: 30, date: '2024-03-05' });
    expect(strapi.getEnrichmentQuota).toHaveBeenCalledWith('user-doc-1', '2024-03-05');
  });

  it('returns the recorded count for today', async () => {
    const { app } = setup({}, { id: 1, quotaDate: '2024-03-05', enrichmentCount: 7 });
    expect(await (await send(app, 'GET', '/v1/quota')).json()).toEqual({ used: 7, limit: 30, date: '2024-03-05' });
  });

  it('treats a stale-day record as 0', async () => {
    const { app } = setup({}, { id: 1, quotaDate: '2024-03-04', enrichmentCount: 9 });
    expect((await (await send(app, 'GET', '/v1/quota')).json()).used).toBe(0);
  });
});
