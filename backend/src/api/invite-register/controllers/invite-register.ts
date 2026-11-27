/**
 * invite-register controller（需求 2.2-2.6、2.12-2.17、19.7）
 * 在一个 strapi.db.transaction 内创建 User、Device_Binding 并消耗 Invite_Code（docs/spikes/V1.md）。
 */
import { validateEndpointFormat, maskEndpoint } from '../../../utils/endpoint';
import { encryptEndpoint, fingerprintEndpoint, getEndpointKey } from '../../../utils/endpoint-crypto';

const USER_UID = 'plugin::users-permissions.user';
const ROLE_UID = 'plugin::users-permissions.role';
const INVITE_UID = 'api::invite-code.invite-code';
const BINDING_UID = 'api::device-binding.device-binding';

const PASSWORD_MIN = 12;
const PASSWORD_MAX = 128;
const USERNAME_MIN = 3;
const USERNAME_MAX = 64;

type FailKind = 'invite' | 'username' | 'endpoint_taken';
class RegisterFailure extends Error {
  constructor(public kind: FailKind) {
    super(kind);
  }
}

const INVITE_MSG = '邀请码无效、已被使用或已过期';

export default ({ strapi }: { strapi: any }) => ({
  async register(ctx: any) {
    const body = (ctx.request?.body ?? {}) as Record<string, unknown>;
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const inviteCode = typeof body.inviteCode === 'string' ? body.inviteCode.trim() : '';
    const rawEndpoint = body.mcpEndpoint;

    // --- 输入校验（事务外，不触碰数据库） ---
    if (!inviteCode) return ctx.badRequest(INVITE_MSG, { fields: ['inviteCode'] });
    if (username.length < USERNAME_MIN || username.length > USERNAME_MAX) {
      return ctx.badRequest('用户名长度不合法', { fields: ['username'] });
    }
    const pwLen = Array.from(password).length;
    if (pwLen < PASSWORD_MIN || pwLen > PASSWORD_MAX) {
      return ctx.badRequest(`口令长度不合法（需 ${PASSWORD_MIN}-${PASSWORD_MAX} 个字符）`, { fields: ['password'] });
    }
    if (rawEndpoint !== undefined && rawEndpoint !== null && typeof rawEndpoint !== 'string') {
      return ctx.badRequest('mcpEndpoint 格式不合法', { fields: ['mcpEndpoint'], reason: 'unparsable' });
    }
    const endpoint = typeof rawEndpoint === 'string' ? rawEndpoint.trim() : '';
    let binding: { ciphertext: string; mask: string; fingerprint: string } | null = null;
    if (endpoint) {
      const fmt = validateEndpointFormat(endpoint);
      if (!fmt.valid) {
        return ctx.badRequest('mcpEndpoint 格式不合法', { fields: ['mcpEndpoint'], reason: (fmt as { reason: string }).reason });
      }
      const key = getEndpointKey();
      binding = {
        ciphertext: encryptEndpoint(endpoint, key),
        mask: maskEndpoint(endpoint),
        fingerprint: fingerprintEndpoint(endpoint, key),
      };
    }

    const role = await strapi.db.query(ROLE_UID).findOne({ where: { type: 'authenticated' } });
    if (!role) throw new Error('authenticated role not found');
    const userService = strapi.plugin('users-permissions').service('user');

    let userId: number;
    try {
      userId = await strapi.db.transaction(async () => {
        const now = new Date();
        const invite = await strapi.db.query(INVITE_UID).findOne({ where: { code: inviteCode } });
        if (!invite || invite.usedAt || !invite.expiresAt || new Date(invite.expiresAt) <= now) {
          throw new RegisterFailure('invite');
        }

        const taken = await strapi.db.query(USER_UID).findOne({
          where: { username: { $eqi: username } },
          select: ['id'],
        });
        if (taken) throw new RegisterFailure('username');

        if (binding) {
          const occupied = await strapi.db.query(BINDING_UID).findOne({
            where: { endpointFingerprint: binding.fingerprint },
            select: ['id'],
          });
          if (occupied) throw new RegisterFailure('endpoint_taken');
        }

        const user = await userService.add({
          username,
          email: `${username.toLowerCase()}@users.invalid`,
          password,
          provider: 'local',
          confirmed: true,
          blocked: false,
          role: role.id,
        });

        if (binding) {
          await strapi.db.query(BINDING_UID).create({
            data: {
              owner: user.id,
              endpointCiphertext: binding.ciphertext,
              endpointMask: binding.mask,
              endpointFingerprint: binding.fingerprint,
              connectionState: 'connecting',
            },
          });
        }

        // 条件更新：并发下只有一个请求能把 usedAt 从空写成非空
        const consumed = await strapi.db.query(INVITE_UID).updateMany({
          where: { id: invite.id, usedAt: null },
          data: { usedAt: now },
        });
        if (!consumed || consumed.count !== 1) throw new RegisterFailure('invite');
        await strapi.db.query(INVITE_UID).update({
          where: { id: invite.id },
          data: { usedBy: user.id },
        });
        return user.id as number;
      });
    } catch (err) {
      if (err instanceof RegisterFailure) {
        if (err.kind === 'invite') return ctx.badRequest(INVITE_MSG, { fields: ['inviteCode'] });
        if (err.kind === 'username') return ctx.conflict('用户名已被占用', { fields: ['username'] });
        return ctx.conflict('该接入点已被使用', { fields: ['mcpEndpoint'] });
      }
      strapi.log.error(`invite-register failed: ${(err as Error)?.name ?? 'error'}`);
      throw err;
    }

    const jwt = strapi.plugin('users-permissions').service('jwt').issue({ id: userId });
    ctx.status = 200;
    ctx.body = {
      jwt,
      user: { id: userId, username },
      deviceBindingCreated: binding !== null,
    };
  },
});
