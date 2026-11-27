/**
 * 口令变更后旧会话失效（需求 2.9、3.7；docs/spikes/V4.md）。
 * 路由级 policy，在 users-permissions 鉴权之后、controller 之前执行。
 * JWT 的 iat 早于用户的 passwordChangedAt 时抛 UnauthorizedError（401）；
 * 返回 false 会得到 403，所以不用。
 * 挂载写法：`global::password-changed`。
 */
import { errors } from '@strapi/utils';

const USER_UID = 'plugin::users-permissions.user';

/** iat 为秒，passwordChangedAt 为毫秒；取整到秒比较，避免同一秒内重置后签发的新令牌被误判。 */
export function isSessionStale(iatSeconds: number, passwordChangedAt: Date | string | number): boolean {
  const changedMs = new Date(passwordChangedAt).getTime();
  if (!Number.isFinite(changedMs)) return false;
  return iatSeconds < Math.floor(changedMs / 1000);
}

export default async (policyContext: any, _config: unknown, { strapi }: { strapi: any }) => {
  const user = policyContext.state?.user;
  // 没有 JWT 用户（如 API Token）：不适用
  if (!user?.id) return true;

  let iat: unknown;
  try {
    const payload = await strapi.plugin('users-permissions').service('jwt').getToken(policyContext);
    iat = payload?.iat;
  } catch {
    return true; // 令牌已由鉴权层校验，这里不重复拒绝
  }
  // API Token 或 refresh 模式的令牌没有 iat：不适用
  if (typeof iat !== 'number') return true;

  let changedAt = user.passwordChangedAt;
  if (changedAt === undefined) {
    // fetchAuthenticatedUser 的结果不保证包含该隐藏字段，直接查库
    const row = await strapi.db.query(USER_UID).findOne({
      where: { id: user.id },
      select: ['id', 'passwordChangedAt'],
    });
    changedAt = row?.passwordChangedAt;
  }
  if (!changedAt) return true;

  if (isSessionStale(iat, changedAt)) {
    throw new errors.UnauthorizedError('会话已失效，请重新登录');
  }
  return true;
};
