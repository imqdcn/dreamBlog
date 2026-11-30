/**
 * device-binding controller
 *
 * 内部路由，均为 `auth: false`，在此校验服务间共享令牌（常量时间比较）：
 * - MCP_Server：`X-MCP-Service-Token` = MCP_SERVICE_TOKEN
 * - Studio_Service：`X-Studio-Service-Token` = STUDIO_SERVICE_TOKEN（设计补充，待用户确认）
 *
 * 隐私约束（需求 10.19）：日志与错误信息只出现 bindingId / endpointMask，
 * 绝不出现完整接入点、密文或 DEVICE_ENDPOINT_ENC_KEY；`active` 的响应体不写日志。
 */
import { factories } from '@strapi/strapi';
import { tokenMatches } from '../../../utils/service-token';
import { validateEndpointFormat, maskEndpoint } from '../../../utils/endpoint';
import { decryptEndpoint, encryptEndpoint, fingerprintEndpoint, getEndpointKey } from '../../../utils/endpoint-crypto';

const UID = 'api::device-binding.device-binding';
const USER_UID = 'plugin::users-permissions.user';

const REPORTABLE_STATES = ['connecting', 'connected', 'failed'] as const;
const FAILURE_CATEGORIES = ['auth_rejected', 'unreachable', 'timeout', 'unknown'] as const;

function fail(ctx: any, status: number, name: string, message: string, details?: Record<string, unknown>) {
  ctx.status = status;
  ctx.body = { data: null, error: { status, name, message, ...(details ? { details } : {}) } };
}

function requireToken(ctx: any, headerName: string, envName: string): boolean {
  const expected = process.env[envName];
  if (!expected) {
    fail(ctx, 503, 'ServiceUnavailable', 'service token is not configured');
    return false;
  }
  if (!tokenMatches(ctx.request.header[headerName], expected)) {
    fail(ctx, 401, 'UnauthorizedError', 'Missing or invalid service token');
    return false;
  }
  return true;
}

/** 面向 Studio_Service 的视图：只含掩码、状态、失败类别。 */
function toView(row: any) {
  return {
    bound: true,
    bindingId: row.documentId,
    endpointMask: row.endpointMask,
    connectionState: row.connectionState,
    failureCategory: row.connectionState === 'failed' ? (row.failureCategory ?? 'unknown') : null,
    disabled: row.connectionState === 'disabled',
  };
}

const UNBOUND_VIEW = { bound: false };

export default factories.createCoreController(UID, ({ strapi }) => {
  const db = () => strapi.db.query(UID);

  async function findOwner(ownerUserId: unknown) {
    if (typeof ownerUserId !== 'string' || ownerUserId.trim() === '') return null;
    return strapi.db.query(USER_UID).findOne({ where: { documentId: ownerUserId } });
  }

  async function findByOwner(ownerId: number | string) {
    return db().findOne({ where: { owner: ownerId } });
  }

  /** 校验请求体中的 endpoint；返回规范化（trim）后的地址，或已写入响应的 null。 */
  function readEndpoint(ctx: any): string | null {
    const raw = ctx.request.body?.endpoint;
    const result = validateEndpointFormat(typeof raw === 'string' ? raw : '');
    if (!result.valid) {
      // 不回显输入，只给出原因类别
      fail(ctx, 400, 'ValidationError', 'Invalid MCP endpoint format', { reason: (result as { reason: string }).reason });
      return null;
    }
    return raw.trim();
  }

  /** 加密 + 指纹 + 占用检查。失败时写入响应并返回 null；不触碰数据库写。 */
  async function prepare(ctx: any, endpoint: string, selfRowId?: number | string) {
    let enc: { ciphertext: string; fingerprint: string };
    try {
      const key = getEndpointKey();
      enc = { ciphertext: encryptEndpoint(endpoint, key), fingerprint: fingerprintEndpoint(endpoint, key) };
    } catch {
      strapi.log.error('device-binding: endpoint encryption is unavailable');
      fail(ctx, 500, 'InternalServerError', 'Internal Server Error');
      return null;
    }
    const taken = await db().findOne({ where: { endpointFingerprint: enc.fingerprint } });
    if (taken && String(taken.id) !== String(selfRowId)) {
      // 不泄露占用者
      fail(ctx, 409, 'ConflictError', 'This MCP endpoint is not available');
      return null;
    }
    return { ...enc, mask: maskEndpoint(endpoint) };
  }

  function isUniqueViolation(e: unknown): boolean {
    const m = String((e as any)?.message ?? '').toLowerCase();
    return m.includes('unique') || m.includes('duplicate');
  }

  return {
    // ---------- MCP_Server ----------

    async active(ctx: any) {
      if (!requireToken(ctx, 'x-mcp-service-token', 'MCP_SERVICE_TOKEN')) return;
      const rows = await db().findMany({
        where: { connectionState: { $ne: 'disabled' } },
        populate: ['owner'],
      });
      const data: Array<Record<string, unknown>> = [];
      let key: Buffer;
      try {
        key = getEndpointKey();
      } catch {
        strapi.log.error('device-binding: endpoint decryption is unavailable');
        return fail(ctx, 500, 'InternalServerError', 'Internal Server Error');
      }
      for (const r of rows) {
        if (!r.owner) continue;
        try {
          data.push({
            bindingId: r.documentId,
            ownerUserId: r.owner.documentId,
            ownerBlocked: Boolean(r.owner.blocked),
            endpoint: decryptEndpoint(r.endpointCiphertext, key),
            disabled: false,
          });
        } catch {
          strapi.log.warn(`device-binding: cannot decrypt binding ${r.documentId}; skipped`);
        }
      }
      ctx.status = 200;
      ctx.body = { data }; // 响应体不得写入日志
    },

    async reportState(ctx: any) {
      if (!requireToken(ctx, 'x-mcp-service-token', 'MCP_SERVICE_TOKEN')) return;
      const body = ctx.request.body ?? {};
      const state = body.connectionState;
      const category = body.failureCategory;
      if (!REPORTABLE_STATES.includes(state)) {
        return fail(ctx, 400, 'ValidationError', 'Invalid connectionState');
      }
      if (state === 'failed') {
        if (category !== undefined && category !== null && !FAILURE_CATEGORIES.includes(category)) {
          return fail(ctx, 400, 'ValidationError', 'Invalid failureCategory');
        }
      } else if (category !== undefined && category !== null) {
        return fail(ctx, 400, 'ValidationError', 'failureCategory is only allowed with failed state');
      }
      const row = await db().findOne({ where: { documentId: ctx.params.id } });
      // 已停用的绑定不允许被状态上报重新启用
      if (!row || row.connectionState === 'disabled') {
        return fail(ctx, 404, 'NotFoundError', 'Not Found');
      }
      await db().update({
        where: { id: row.id },
        data: { connectionState: state, failureCategory: state === 'failed' ? (category ?? 'unknown') : null },
      });
      ctx.status = 200;
      ctx.body = { data: { bindingId: row.documentId, connectionState: state } };
    },

    // ---------- Studio_Service ----------

    async studioGet(ctx: any) {
      if (!requireToken(ctx, 'x-studio-service-token', 'STUDIO_SERVICE_TOKEN')) return;
      const owner = await findOwner(ctx.params.ownerUserId);
      if (!owner) return fail(ctx, 404, 'NotFoundError', 'Not Found');
      const row = await findByOwner(owner.id);
      ctx.status = 200;
      ctx.body = { data: row ? toView(row) : UNBOUND_VIEW };
    },

    async studioCreate(ctx: any) {
      if (!requireToken(ctx, 'x-studio-service-token', 'STUDIO_SERVICE_TOKEN')) return;
      const owner = await findOwner(ctx.params.ownerUserId);
      if (!owner) return fail(ctx, 404, 'NotFoundError', 'Not Found');
      const endpoint = readEndpoint(ctx);
      if (endpoint === null) return;
      const existing = await findByOwner(owner.id);
      // 每个 User 最多 1 条启用绑定；已有启用绑定须走更换
      if (existing && existing.connectionState !== 'disabled') {
        return fail(ctx, 409, 'ConflictError', 'User already has an enabled binding');
      }
      const p = await prepare(ctx, endpoint, existing?.id);
      if (!p) return;
      try {
        const data = {
          endpointCiphertext: p.ciphertext,
          endpointFingerprint: p.fingerprint,
          endpointMask: p.mask,
          connectionState: 'connecting',
          failureCategory: null,
          disabledAt: null,
        };
        const row = existing
          ? await db().update({ where: { id: existing.id }, data })
          : await db().create({ data: { ...data, owner: owner.id } });
        ctx.status = existing ? 200 : 201;
        ctx.body = { data: toView(row) };
      } catch (e) {
        if (isUniqueViolation(e)) return fail(ctx, 409, 'ConflictError', 'This MCP endpoint is not available');
        strapi.log.error('device-binding: create failed');
        return fail(ctx, 500, 'InternalServerError', 'Internal Server Error');
      }
    },

    async studioReplace(ctx: any) {
      if (!requireToken(ctx, 'x-studio-service-token', 'STUDIO_SERVICE_TOKEN')) return;
      const owner = await findOwner(ctx.params.ownerUserId);
      if (!owner) return fail(ctx, 404, 'NotFoundError', 'Not Found');
      const endpoint = readEndpoint(ctx);
      if (endpoint === null) return;
      const existing = await findByOwner(owner.id);
      if (!existing) return fail(ctx, 404, 'NotFoundError', 'No binding to replace');
      // 所有校验与加密完成后才执行单条 update；任何失败都不改动旧绑定
      const p = await prepare(ctx, endpoint, existing.id);
      if (!p) return;
      try {
        const row = await db().update({
          where: { id: existing.id },
          data: {
            endpointCiphertext: p.ciphertext,
            endpointFingerprint: p.fingerprint,
            endpointMask: p.mask,
            connectionState: 'connecting',
            failureCategory: null,
            disabledAt: null,
          },
        });
        ctx.status = 200;
        ctx.body = { data: toView(row) };
      } catch (e) {
        if (isUniqueViolation(e)) return fail(ctx, 409, 'ConflictError', 'This MCP endpoint is not available');
        strapi.log.error(`device-binding: replace failed for ${existing.documentId}`);
        return fail(ctx, 500, 'InternalServerError', 'Internal Server Error');
      }
    },

    async studioDisable(ctx: any) {
      if (!requireToken(ctx, 'x-studio-service-token', 'STUDIO_SERVICE_TOKEN')) return;
      const owner = await findOwner(ctx.params.ownerUserId);
      if (!owner) return fail(ctx, 404, 'NotFoundError', 'Not Found');
      const existing = await findByOwner(owner.id);
      if (!existing) return fail(ctx, 404, 'NotFoundError', 'No binding to disable');
      const row =
        existing.connectionState === 'disabled'
          ? existing
          : await db().update({
              where: { id: existing.id },
              data: { connectionState: 'disabled', failureCategory: null, disabledAt: new Date() },
            });
      ctx.status = 200;
      ctx.body = { data: toView(row) };
    },

    async studioUnbind(ctx: any) {
      if (!requireToken(ctx, 'x-studio-service-token', 'STUDIO_SERVICE_TOKEN')) return;
      const owner = await findOwner(ctx.params.ownerUserId);
      if (!owner) return fail(ctx, 404, 'NotFoundError', 'Not Found');
      const existing = await findByOwner(owner.id);
      // 只删除绑定记录；该 User 的 Entry 与 Story 不受影响（需求 10.16）。幂等：无绑定也返回 200。
      if (existing) await db().delete({ where: { id: existing.id } });
      ctx.status = 200;
      ctx.body = { data: UNBOUND_VIEW };
    },
  };
});
