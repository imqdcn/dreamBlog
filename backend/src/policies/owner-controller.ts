/**
 * controller 级所有者过滤辅助（任务 4.1；需求 4.3–4.7、6.6）。
 * 决策来自纯函数 decideOwnerPolicy；这里只负责把决策翻译成 Koa ctx 的改动与 Strapi 错误。
 */
import { errors } from '@strapi/utils';
import { decideOwnerPolicy, type Identity, type OwnerAction } from './owner-policy';

const { NotFoundError, ValidationError } = errors;

export function resolveIdentity(ctx: any): Identity {
  const user = ctx?.state?.user;
  if (user && user.id !== undefined && user.id !== null) return { kind: 'jwt', userId: user.id };
  if (ctx?.state?.auth?.strategy?.name === 'content-api-token') return { kind: 'api-token' };
  return { kind: 'none' };
}

function bodyData(ctx: any): Record<string, any> | undefined {
  const data = ctx?.request?.body?.data;
  return data && typeof data === 'object' ? data : undefined;
}

function decide(ctx: any, action: OwnerAction, existingOwner?: number | string | null) {
  const identity = resolveIdentity(ctx);
  const decision = decideOwnerPolicy({
    action,
    identity,
    existingOwner,
    bodyOwner: bodyData(ctx)?.owner ?? null,
  });
  if (decision.outcome === 'not-found') throw new NotFoundError();
  if (decision.outcome === 'bad-request') throw new ValidationError(decision.message);
  return decision;
}

/** 去掉客户端传入的顶层 owner 过滤键（含 filters[owner]、$and/$or 内的顶层 owner）。 */
function stripOwnerKeys(filters: any): any {
  if (Array.isArray(filters)) return filters.map(stripOwnerKeys);
  if (!filters || typeof filters !== 'object') return filters;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(filters)) {
    if (k === 'owner') continue;
    out[k] = k === '$and' || k === '$or' || k === '$not' ? stripOwnerKeys(v) : v;
  }
  return out;
}

/**
 * find：JWT 用户强制 owner 过滤（findMany 与 count 共用同一 params，同时生效）。
 * Strapi 的内容 API 查询校验会以 "Invalid key owner" 拒绝 owner 关系过滤（请求者没有
 * users-permissions.user.find 权限），所以：先从客户端查询里去掉 owner 键，再在校验/清洗之后
 * 把 owner 过滤合并进传给 service 的参数。
 */
export async function scopedFind(controller: any, strapi: any, uid: string, ctx: any) {
  const decision = decide(ctx, 'findMany');
  const ownerScoped = decision.outcome === 'allow' && decision.filterOwner !== undefined;
  if (ownerScoped && ctx.query?.filters) {
    ctx.query = { ...ctx.query, filters: stripOwnerKeys(ctx.query.filters) };
  }
  await controller.validateQuery(ctx);
  const query: any = await controller.sanitizeQuery(ctx);
  if (ownerScoped) {
    const ownerFilter = { owner: { id: { $eq: (decision as any).filterOwner } } };
    const original = query.filters;
    query.filters =
      original && typeof original === 'object' && Object.keys(original).length > 0
        ? { $and: [original, ownerFilter] }
        : ownerFilter;
  }
  const { results, pagination } = await strapi.service(uid).find(query);
  const sanitized = await controller.sanitizeOutput(results, ctx);
  return controller.transformResponse(sanitized, { pagination });
}

/** findOne / update / delete：查目标记录 owner，非自己的（含无 owner）抛 404。 */
export async function assertOwnership(
  strapi: any,
  uid: string,
  ctx: any,
  action: 'findOne' | 'update' | 'delete'
): Promise<void> {
  const row = await findRow(strapi, uid, ctx);
  const decision = decide(ctx, action, row?.owner?.id ?? null);
  if (decision.outcome === 'allow' && decision.ignoreBodyOwner) delete bodyData(ctx)?.owner;
}

async function findRow(strapi: any, uid: string, ctx: any) {
  const documentId = ctx?.params?.id;
  if (!documentId) return null;
  return strapi.db
    .query(uid)
    .findOne({ where: { documentId: String(documentId) }, populate: { owner: { select: ['id'] } } });
}

/** create：JWT 强制 owner 为自己，忽略请求体 owner。 */
export function applyCreateOwner(ctx: any): void {
  const decision = decide(ctx, 'create');
  if (decision.outcome !== 'allow' || decision.forceOwner === undefined) return;
  // Strapi 的输入校验会以 "Invalid key owner" 拒绝请求体里的 owner 关系，所以这里只丢弃伪造值；
  // 真正的 owner 由 Document Service 中间件（src/index.ts）按请求身份强制写入。
  delete bodyData(ctx)?.owner;
}
