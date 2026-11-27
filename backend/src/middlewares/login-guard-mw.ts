/**
 * 登录失败锁定中间件（需求 3.3、3.4、3.5、3.6）。
 *
 * 只拦截 POST /api/auth/local。按用户名与来源地址各用一个 LoginGuard 实例分别计数。
 * 必须登记在 `strapi::body` 之后（见 config/middlewares.ts），否则读不到请求体里的 identifier
 * （docs/spikes/V3.md：strapi.server.use 先于 body 解析运行）。
 *
 * - 任一键锁定：返回 429 + Retry-After，不调用 next()，因此不会比较口令也不会签发 JWT。
 * - 下游返回 2xx 且带 jwt：清零用户名计数。来源地址计数不清零，否则攻击者用自己的
 *   账号成功登录一次即可重置来源地址上的暴力破解计数。
 * - 下游返回 400/401/403（Strapi 原生登录失败为 400）：两个键各记一次失败。
 *   用户不存在与口令错误的响应体一致，由 Strapi 默认行为保证，这里不改写状态码与响应体。
 */
import { LoginGuard, resolveSourceAddress } from './login-guard';

export const LOGIN_PATH = '/api/auth/local';

const guards: { byUser: LoginGuard; byAddress: LoginGuard } = {
  byUser: new LoginGuard(),
  byAddress: new LoginGuard(),
};

export function createLoginGuardMiddleware(
  deps: {
    byUser?: LoginGuard;
    byAddress?: LoginGuard;
    trustProxy?: boolean;
  } = {}
) {
  const byUser = deps.byUser ?? guards.byUser;
  const byAddress = deps.byAddress ?? guards.byAddress;
  const trustProxy = deps.trustProxy ?? false;
  if (!deps.byUser) byUser.startSweeper();
  if (!deps.byAddress) byAddress.startSweeper();

  return async (ctx: any, next: () => Promise<unknown>) => {
    if (ctx.method !== 'POST' || ctx.path !== LOGIN_PATH) return next();

    const body = ctx.request?.body;
    const identifier =
      body && typeof body.identifier === 'string' ? body.identifier.trim().toLowerCase() : '';
    const userKey = identifier ? `user:${identifier}` : undefined;
    const fwd = ctx.get ? ctx.get('x-forwarded-for') : ctx.headers?.['x-forwarded-for'];
    const addrKey = `addr:${resolveSourceAddress({
      trustProxy,
      forwardedFor: Array.isArray(fwd) ? fwd[0] : fwd,
      remoteAddress: ctx.req?.socket?.remoteAddress ?? ctx.ip,
    })}`;

    const checks = [byAddress.check(addrKey), userKey ? byUser.check(userKey) : { locked: false as const }];
    const locked = checks.filter((c): c is { locked: true; retryAfterMs: number } => c.locked);
    if (locked.length > 0) {
      const retryAfterMs = Math.max(...locked.map((c) => c.retryAfterMs));
      ctx.set('Retry-After', String(Math.ceil(retryAfterMs / 1000)));
      ctx.status = 429;
      ctx.body = {
        data: null,
        error: {
          status: 429,
          name: 'TooManyRequestsError',
          message: 'Too many failed login attempts. Try again later.',
          details: {},
        },
      };
      return;
    }

    const recordFailure = () => {
      byAddress.recordFailure(addrKey);
      if (userKey) byUser.recordFailure(userKey);
    };

    try {
      await next();
    } catch (err: any) {
      // Strapi 的登录控制器抛 ValidationError，由外层 strapi::errors 转成 400；
      // 这里先于它看到异常，按客户端错误记失败后原样重抛。
      const s = err?.status ?? err?.statusCode;
      const clientError = (typeof s === 'number' && s >= 400 && s < 500 && s !== 429) || err?.name === 'ValidationError' || err?.name === 'ApplicationError';
      if (clientError) recordFailure();
      throw err;
    }

    const status: number = ctx.status;
    const issued = status >= 200 && status < 300 && !!ctx.body && typeof ctx.body === 'object' && 'jwt' in ctx.body;
    if (issued) {
      if (userKey) byUser.recordSuccess(userKey);
    } else if (status >= 400 && status !== 429) {
      recordFailure();
    }
  };
}

/** Strapi 自定义中间件入口：登记名 `global::login-guard-mw`。 */
export default (config: { trustProxy?: boolean } = {}) =>
  createLoginGuardMiddleware({
    trustProxy: config.trustProxy ?? process.env.LOGIN_GUARD_TRUST_PROXY === 'true',
  });
