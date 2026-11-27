/**
 * 认证路由（需求 3.1、7.1、7.2、7.3、14.8）：
 * - POST /v1/auth/login        转发用户名/密码到 Backend /api/auth/local，返回其 JWT 与到期时间
 * - POST /v1/auth/legacy-login Owner_Passphrase 兼容登录（仅 LEGACY_PASSPHRASE_LOGIN=true），签发 12 小时 Backend 兼容 JWT
 * - GET  /v1/me                当前用户名、Legacy 标记、加工额度、是否已绑定设备
 * 响应与日志不含口令、令牌以外的任何密钥。
 */
import { z } from 'zod';
import { BACKEND_JWT_TTL_SEC, signBackendJwt } from '../../auth/jwt.js';
import { verifyPassphrase } from '../../auth/passphrase.js';
import { effectiveCount, toQuotaDay } from '../../limits/quota-rules.js';
import type { AppDeps, RouteRegistrar } from '../app.js';
import {
  ApiError,
  notFound,
  parseJsonBody,
  rateLimited,
  requireUser,
  sourceAddressOf,
  unauthorized,
  upstreamFailed,
} from '../middleware.js';

const LoginBody = z.object({
  username: z.string().min(1).max(200),
  password: z.string().min(1).max(1000),
});
const LegacyLoginBody = z.object({ passphrase: z.string() });

type FetchFn = typeof fetch;
const BACKEND_LOGIN_TIMEOUT_MS = 10_000;

/** 从 JWT 载荷读取 exp（秒）；只用于告知客户端到期时间，不作信任判断。 */
function jwtExpMs(token: string): number | null {
  try {
    const body = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')) as {
      exp?: unknown;
    };
    return typeof body.exp === 'number' && Number.isFinite(body.exp) ? body.exp * 1000 : null;
  } catch {
    return null;
  }
}

function retryAfterMsOf(res: Response): number | undefined {
  const raw = res.headers.get('retry-after');
  if (!raw) return undefined;
  const sec = Number(raw);
  return Number.isFinite(sec) && sec > 0 ? sec * 1000 : undefined;
}

export const registerAuthRoutes: RouteRegistrar = (app, deps: AppDeps) => {
  const fetchImpl = (deps.extras?.fetch as FetchFn | undefined) ?? globalThis.fetch;

  app.post('/v1/auth/login', async (c) => {
    const { username, password } = await parseJsonBody(c, LoginBody);
    let res: Response;
    try {
      res = await fetchImpl(`${deps.config.strapiUrl}/api/auth/local`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ identifier: username, password }),
        signal: AbortSignal.timeout(BACKEND_LOGIN_TIMEOUT_MS),
      });
    } catch {
      throw upstreamFailed('登录服务暂不可用');
    }
    if (res.status === 429) {
      throw rateLimited('登录失败次数过多，请稍后再试', retryAfterMsOf(res));
    }
    if (res.status === 400 || res.status === 401) throw unauthorized('用户名或密码错误');
    if (!res.ok) throw upstreamFailed('登录服务暂不可用');
    const body = (await res.json().catch(() => null)) as { jwt?: unknown } | null;
    if (!body || typeof body.jwt !== 'string' || body.jwt === '') throw upstreamFailed('登录服务返回异常');
    const expiresAt = jwtExpMs(body.jwt) ?? deps.clock.now() + BACKEND_JWT_TTL_SEC * 1000;
    return c.json({ token: body.jwt, expiresAt });
  });

  app.post('/v1/auth/legacy-login', async (c) => {
    // 需求 7.3：未开启兼容模式时该端点不存在
    if (!deps.config.legacyPassphraseLogin) throw notFound();
    const { passphrase } = await parseJsonBody(c, LegacyLoginBody);
    const address = sourceAddressOf(c, deps.config.trustProxy);

    const state = deps.loginGuard.check(address);
    if (state.locked) throw rateLimited('登录失败次数过多，请稍后再试', state.retryAfterMs);

    if (!verifyPassphrase(passphrase, deps.config.secrets.ownerPassphrase)) {
      deps.loginGuard.recordFailure(address);
      throw unauthorized('口令错误');
    }
    deps.loginGuard.recordSuccess(address);

    const ownerName = deps.config.legacyOwnerUsername;
    const numericId = ownerName ? await deps.strapi.resolveUserNumericIdByUsername(ownerName) : null;
    if (numericId === null) throw upstreamFailed('Legacy_Owner 不可用');
    const { payload, token } = signBackendJwt(deps.config.secrets.backendJwtSecret, numericId, deps.clock.now());
    return c.json({ token, expiresAt: payload.exp * 1000 });
  });

  app.get('/v1/me', requireUser(deps), async (c) => {
    const ownerUserId = c.get('ownerUserId');
    const auth = c.req.header('authorization') ?? '';

    // 用户名：用调用者自己的 JWT 向 Backend 查询 /api/users/me
    let username: string | null = null;
    try {
      const res = await fetchImpl(`${deps.config.strapiUrl}/api/users/me`, {
        headers: { Authorization: auth },
        signal: AbortSignal.timeout(BACKEND_LOGIN_TIMEOUT_MS),
      });
      if (res.status === 401 || res.status === 403) throw unauthorized();
      if (!res.ok) throw upstreamFailed('用户信息暂不可用');
      const u = (await res.json().catch(() => null)) as { username?: unknown } | null;
      if (typeof u?.username === 'string') username = u.username;
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw upstreamFailed('用户信息暂不可用');
    }
    if (username === null) throw upstreamFailed('用户信息暂不可用');

    const tz = deps.config.quotaTimezone;
    const now = deps.clock.now();
    const limit = deps.config.enrichmentQuotaDaily;
    const today = toQuotaDay(now, tz);
    const quota = await deps.strapi.getEnrichmentQuota(ownerUserId, today);
    const used = quota
      ? effectiveCount({
          count: quota.enrichmentCount ?? 0,
          limit,
          recordedDate: quota.quotaDate ?? today,
          now,
          timezone: tz,
        })
      : 0;
    const binding = await deps.strapi.getDeviceBinding(ownerUserId);

    c.header('Cache-Control', 'no-store');
    return c.json({
      username,
      legacy: deps.config.legacyPassphraseLogin && username === deps.config.legacyOwnerUsername,
      quota: { used, limit },
      deviceBound: binding.bound === true,
    });
  });
};
