import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LoginGuard } from '../src/middlewares/login-guard';
import { createLoginGuardMiddleware } from '../src/middlewares/login-guard-mw';
import { startStrapiHarness, type StrapiHarness } from './helpers/strapi-harness';

/**
 * 任务 4.9：登录锁定与口令重置失效的集成测试（需求 2.9、3.3–3.7）。
 * 真实 Strapi 覆盖 HTTP 行为；15 分钟恢复用同一中间件 + 可注入时钟验证，
 * 避免测试真的等待 15 分钟。
 */
describe('login lock and password reset', () => {
  let h: StrapiHarness;
  beforeAll(async () => {
    h = await startStrapiHarness({ env: { LOGIN_GUARD_TRUST_PROXY: 'true' } });
    // 关闭 users-permissions 内置按 IP 限流，避免先于本中间件返回 429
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
      /* 空响应体 */
    }
    return { status: res.status, json, retryAfter: res.headers.get('retry-after') };
  };

  it('连续 5 次失败后第 6 次（口令正确也）返回 429，且不签发 JWT', async () => {
    const u = await h.createUser(`lock-429-${Date.now()}`);
    for (let i = 0; i < 5; i++) {
      expect((await login(u.username, 'wrong-password', `10.9.0.${i + 1}`)).status).toBe(400);
    }
    const locked = await login(u.username, u.password, '10.9.0.99');
    expect(locked.status).toBe(429);
    expect(Number(locked.retryAfter)).toBeGreaterThan(0);
    expect(locked.json?.jwt).toBeUndefined();
  });

  it('15 分钟后恢复：锁定期内拒绝，到期后放行且重新计数', async () => {
    let now = 1_700_000_000_000;
    const clock = { now: () => now };
    const byUser = new LoginGuard(clock);
    const byAddress = new LoginGuard(clock);
    const mw = createLoginGuardMiddleware({ byUser, byAddress, trustProxy: true });

    const makeCtx = () => {
      const headers: Record<string, string> = { 'x-forwarded-for': '10.9.1.1' };
      return {
        method: 'POST',
        path: '/api/auth/local',
        request: { body: { identifier: 'recover-user', password: 'x' } },
        headers,
        get: (k: string) => headers[k.toLowerCase()],
        set: (k: string, v: string) => {
          headers[k.toLowerCase()] = v;
        },
        status: 200,
        req: { socket: { remoteAddress: '10.9.1.1' } },
        ip: '10.9.1.1',
      };
    };

    let nextCalls = 0;
    const next = async (ctx: any) => {
      nextCalls += 1;
      ctx.status = 400;
    };

    for (let i = 0; i < 5; i++) {
      const ctx = makeCtx();
      await mw(ctx, () => next(ctx));
      expect(ctx.status).toBe(400);
    }
    expect(nextCalls).toBe(5);

    // 锁定期内即使口令正确也不进入下游
    const lockedCtx = makeCtx();
    await mw(lockedCtx, () => next(lockedCtx));
    expect(lockedCtx.status).toBe(429);
    expect(nextCalls).toBe(5);
    expect(Number(lockedCtx.get('retry-after'))).toBe(15 * 60);

    // 15 分钟后恢复
    now += 15 * 60_000;
    const okCtx = makeCtx();
    await mw(okCtx, async () => {
      nextCalls += 1;
      okCtx.status = 200;
    });
    expect(okCtx.status).toBe(200);
    expect(nextCalls).toBe(6);
  });

  it('重置口令后旧 JWT 返回 401，新口令登录可用', async () => {
    const u = await h.createUser(`reset-${Date.now()}`);
    const first = await login(u.username, u.password, '10.9.2.1');
    expect(first.status).toBe(200);
    const oldJwt = first.json.jwt as string;
    expect((await h.http('GET', '/api/dreams', { token: oldJwt })).status).toBe(200);

    // 确保 iat 早于 passwordChangedAt 的秒级取整
    await new Promise((r) => setTimeout(r, 1500));
    const newPassword = 'New-Passw0rd-123456';
    await h.strapi.plugin('users-permissions').service('user').edit(u.id, {
      password: newPassword,
      passwordChangedAt: new Date(),
    });

    expect((await h.http('GET', '/api/dreams', { token: oldJwt })).status).toBe(401);

    const second = await login(u.username, newPassword, '10.9.2.2');
    expect(second.status).toBe(200);
    expect((await h.http('GET', '/api/dreams', { token: second.json.jwt })).status).toBe(200);

    // 旧口令不再可用
    expect((await login(u.username, u.password, '10.9.2.3')).status).toBe(400);
  });

  it('用户名不存在与口令错误的响应完全一致', async () => {
    const unknown = await login('no-such-user-xyz', 'whatever-password', '10.9.3.1');
    const wrong = await login(h.userB.username, 'wrong-password', '10.9.3.1');
    expect(unknown.status).toBe(wrong.status);
    expect(unknown.json).toEqual(wrong.json);
  });
});
