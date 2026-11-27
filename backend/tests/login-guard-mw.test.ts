import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startStrapiHarness, type StrapiHarness } from './helpers/strapi-harness';

// 需求 3.3、3.4、3.5、3.6：登录失败锁定中间件（真实 Strapi，经 strapi::body 之后的 global::login-guard-mw）
describe('login-guard-mw', () => {
  let h: StrapiHarness;
  beforeAll(async () => {
    h = await startStrapiHarness({ env: { LOGIN_GUARD_TRUST_PROXY: 'true' } });
    // 关闭 users-permissions 内置的按 IP 限流（5 次/5 分钟，返回 RateLimitError），
    // 否则同一回环地址上的测试请求会先于本中间件的锁定逻辑触发 429。
    h.strapi.config.set('plugin::users-permissions.ratelimit', { enabled: false });
  });
  afterAll(async () => {
    if (h) await h.stop();
  });

  const login = async (identifier: string, password: string, ip: string) => {
    const res = await fetch(`${h.baseUrl}/api/auth/local`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify({ identifier, password }),
    });
    let json: any = null;
    try {
      json = await res.json();
    } catch {
      /* empty */
    }
    return { status: res.status, json, retryAfter: res.headers.get('retry-after') };
  };

  it('locks a username after 5 failures (even with correct password) from varying addresses; no JWT', async () => {
    const u = h.userA;
    for (let i = 0; i < 5; i++) {
      const r = await login(u.username, 'wrong-password', `10.0.0.${i + 1}`);
      expect(r.status).toBe(400); // Strapi 原生失败状态码，不改写
    }
    const locked = await login(u.username, u.password, '10.0.0.99');
    expect(locked.status).toBe(429);
    expect(Number(locked.retryAfter)).toBeGreaterThan(0);
    expect(locked.json?.jwt).toBeUndefined();
    // 其他用户名不受影响
    const other = await login(h.userB.username, h.userB.password, '10.0.0.99');
    expect(other.status).toBe(200);
    expect(other.json.jwt).toBeTruthy();
  });

  it('unknown user and wrong password produce the same error body', async () => {
    const unknown = await login('no-such-user-xyz', 'whatever', '10.1.0.1');
    const wrong = await login(h.userB.username, 'wrong-password', '10.1.0.1');
    expect(unknown.status).toBe(wrong.status);
    expect(unknown.json).toEqual(wrong.json);
  });

  it('locks a source address after 5 failures across different usernames', async () => {
    const ip = '10.2.0.1';
    for (let i = 0; i < 5; i++) {
      const r = await login(`ghost-${i}`, 'wrong-password', ip);
      expect(r.status).toBe(400);
    }
    const locked = await login(h.userB.username, h.userB.password, ip);
    expect(locked.status).toBe(429);
    expect(locked.retryAfter).toBeTruthy();
    const elsewhere = await login(h.userB.username, h.userB.password, '10.2.0.2');
    expect(elsewhere.status).toBe(200);
  });

  it('success clears the username counter', async () => {
    const u = await h.createUser(`guard-clear-${Date.now()}`);
    for (let i = 0; i < 4; i++) await login(u.username, 'wrong-password', `10.3.0.${i + 1}`);
    expect((await login(u.username, u.password, '10.3.1.1')).status).toBe(200);
    for (let i = 0; i < 4; i++) {
      expect((await login(u.username, 'wrong-password', `10.3.2.${i + 1}`)).status).toBe(400);
    }
  });
});
