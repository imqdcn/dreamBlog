import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fingerprintEndpoint, getEndpointKey } from '../src/utils/endpoint-crypto';
import { startStrapiHarness, type StrapiHarness } from './helpers/strapi-harness';

/**
 * 任务 5.2：注册原子性与失败路径（需求 2.3–2.6、2.14–2.16）。
 * 覆盖事务回滚、接入点格式/占用、邀请码无效/已用/过期、用户名重复、匿名注册关闭。
 */
describe('invite-register', () => {
  let h: StrapiHarness;
  const encKey = crypto.randomBytes(32).toString('base64');

  beforeAll(async () => {
    h = await startStrapiHarness({ env: { DEVICE_ENDPOINT_ENC_KEY: encKey } });
  });
  afterAll(async () => {
    if (h) await h.stop();
  });

  const INVITE = 'api::invite-code.invite-code';
  const BINDING = 'api::device-binding.device-binding';
  const USER = 'plugin::users-permissions.user';

  const uniqueName = (p: string) => `${p}-${crypto.randomUUID().slice(0, 8)}`;
  const PASSWORD = 'Register-Passw0rd-123';

  async function createInvite(over: Record<string, unknown> = {}) {
    return h.strapi.db.query(INVITE).create({
      data: {
        code: `INV-${crypto.randomUUID().replace(/-/g, '')}`,
        expiresAt: new Date(Date.now() + 3600_000),
        ...over,
      },
    });
  }

  const register = (body: Record<string, unknown>) => h.http('POST', '/api/invite-register', { body });

  it('无接入点注册成功：创建用户、消耗邀请码、返回 JWT', async () => {
    const invite = await createInvite();
    const username = uniqueName('plain');
    const res = await register({ username, password: PASSWORD, inviteCode: invite.code });

    expect(res.status).toBe(200);
    expect(typeof res.json.jwt).toBe('string');
    expect(res.json.deviceBindingCreated).toBe(false);
    expect(res.json.user.username).toBe(username);

    const savedInvite = await h.strapi.db.query(INVITE).findOne({
      where: { id: invite.id },
      populate: ['usedBy'],
    });
    expect(savedInvite.usedAt).toBeTruthy();
    expect(savedInvite.usedBy).toBeTruthy();
    const count = await h.strapi.db.query(BINDING).count({ where: { owner: res.json.user.id } });
    expect(count).toBe(0);

    const login = await h.http('POST', '/api/auth/local', { body: { identifier: username, password: PASSWORD } });
    expect(login.status).toBe(200);
    expect(login.json.jwt).toBeTruthy();
  });

  it('带接入点注册：创建加密绑定，响应不含完整地址', async () => {
    const invite = await createInvite();
    const username = uniqueName('binded');
    const endpoint = 'wss://api.example.com/mcp/?token=SECRET-1234';
    const res = await register({ username, password: PASSWORD, inviteCode: invite.code, mcpEndpoint: endpoint });

    expect(res.status).toBe(200);
    expect(res.json.deviceBindingCreated).toBe(true);
    expect(JSON.stringify(res.json)).not.toContain('SECRET-1234');

    const binding = await h.strapi.db.query(BINDING).findOne({ where: { owner: res.json.user.id } });
    expect(binding).toBeTruthy();
    expect(binding.endpointMask).toBe('1234');
    expect(binding.connectionState).toBe('connecting');
    expect(binding.endpointCiphertext).not.toBe(endpoint);
    expect(binding.endpointFingerprint).toBe(fingerprintEndpoint(endpoint, getEndpointKey()));
  });

  it('接入点格式非法返回 400，且不创建用户、不消耗邀请码', async () => {
    const invite = await createInvite();
    const username = uniqueName('badendpoint');
    const res = await register({
      username,
      password: PASSWORD,
      inviteCode: invite.code,
      mcpEndpoint: 'http://not-wss.example.com',
    });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.json)).toContain('mcpEndpoint');

    expect(await h.strapi.db.query(USER).findOne({ where: { username } })).toBeNull();
    const saved = await h.strapi.db.query(INVITE).findOne({ where: { id: invite.id } });
    expect(saved.usedAt).toBeNull();
  });

  it('接入点已被占用返回 409，且不创建用户', async () => {
    const endpoint = 'wss://taken.example.com/mcp/?token=TAKEN-9999';
    await h.strapi.db.query(BINDING).create({
      data: {
        owner: h.userA.id,
        endpointCiphertext: 'cipher',
        endpointMask: '9999',
        endpointFingerprint: fingerprintEndpoint(endpoint, getEndpointKey()),
        connectionState: 'connected',
      },
    });

    const invite = await createInvite();
    const username = uniqueName('endpoint-taken');
    const res = await register({ username, password: PASSWORD, inviteCode: invite.code, mcpEndpoint: endpoint });
    expect(res.status).toBe(409);
    expect(JSON.stringify(res.json)).toContain('mcpEndpoint');
    expect(await h.strapi.db.query(USER).findOne({ where: { username } })).toBeNull();
    const saved = await h.strapi.db.query(INVITE).findOne({ where: { id: invite.id } });
    expect(saved.usedAt).toBeNull();
  });

  it('邀请码不存在、已使用、已过期都返回 400', async () => {
    const username = uniqueName('badinvite');
    expect((await register({ username, password: PASSWORD, inviteCode: 'NOT-EXIST-123456' })).status).toBe(400);

    const used = await createInvite({ usedAt: new Date() });
    expect((await register({ username, password: PASSWORD, inviteCode: used.code })).status).toBe(400);

    const expired = await createInvite({ expiresAt: new Date(Date.now() - 1000) });
    expect((await register({ username, password: PASSWORD, inviteCode: expired.code })).status).toBe(400);

    expect(await h.strapi.db.query(USER).findOne({ where: { username } })).toBeNull();
  });

  it('用户名重复返回 409（大小写不敏感）', async () => {
    const existing = await h.createUser(uniqueName('dup'));
    const invite = await createInvite();
    const res = await register({
      username: existing.username.toUpperCase(),
      password: PASSWORD,
      inviteCode: invite.code,
    });
    expect(res.status).toBe(409);
    expect(JSON.stringify(res.json)).toContain('username');
    const saved = await h.strapi.db.query(INVITE).findOne({ where: { id: invite.id } });
    expect(saved.usedAt).toBeNull();
  });

  it('最后一步失败时事务回滚：用户、绑定都不创建，邀请码不消耗', async () => {
    const invite = await createInvite();
    const username = uniqueName('rollback');
    const endpoint = 'wss://rollback.example.com/mcp/?token=ROLL-4321';

    const originalQuery = h.strapi.db.query.bind(h.strapi.db);
    let armed = true;
    h.strapi.db.query = (uid: string) => {
      const q = originalQuery(uid);
      if (uid === INVITE && armed) {
        return new Proxy(q, {
          get(target, prop, receiver) {
            // 在创建 User 与 Device_Binding 之后、消耗邀请码时强制失败
            if (prop === 'updateMany') {
              return async () => {
                throw new Error('forced invite consume failure');
              };
            }
            return Reflect.get(target, prop, receiver);
          },
        });
      }
      return q;
    };

    try {
      const res = await register({ username, password: PASSWORD, inviteCode: invite.code, mcpEndpoint: endpoint });
      expect(res.status).toBeGreaterThanOrEqual(500);
    } finally {
      armed = false;
      h.strapi.db.query = originalQuery;
    }

    expect(await h.strapi.db.query(USER).findOne({ where: { username } })).toBeNull();
    expect(
      await h.strapi.db.query(BINDING).findOne({
        where: { endpointFingerprint: fingerprintEndpoint(endpoint, getEndpointKey()) },
      }),
    ).toBeNull();
    const saved = await h.strapi.db.query(INVITE).findOne({ where: { id: invite.id } });
    expect(saved.usedAt).toBeNull();
  });

  it('关闭 allow_register 后匿名 auth.register 不可用', async () => {
    const store = h.strapi.store({ type: 'plugin', name: 'users-permissions' });
    const advanced = (await store.get({ key: 'advanced' })) ?? {};
    await store.set({ key: 'advanced', value: { ...advanced, allow_register: false } });
    try {
      const res = await h.http('POST', '/api/auth/local/register', {
        body: {
          username: uniqueName('anon'),
          email: `${crypto.randomUUID()}@example.invalid`,
          password: PASSWORD,
        },
      });
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.status).toBeLessThan(500);
    } finally {
      await store.set({ key: 'advanced', value: { ...advanced, allow_register: true } });
    }
  });
});
