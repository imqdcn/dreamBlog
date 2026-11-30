import { validateDreamWrite } from './validation/dream';
import { validateStoryWrite } from './validation/story';
import { decideOwnerPolicy, type Identity } from './policies/owner-policy';
import { errors } from '@strapi/utils';

const OWNED_UIDS = new Set(['api::dream.dream', 'api::story.story', 'api::agent-run.agent-run']);

/** 从 relation 写法（id、documentId、{connect}/{set}/{documentId}/{id}）中取出 owner 标识。 */
function extractOwner(raw: any): number | string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number' || typeof raw === 'string') return raw;
  if (Array.isArray(raw)) return raw.length ? extractOwner(raw[0]) : null;
  if (typeof raw === 'object') {
    if (raw.documentId) return raw.documentId;
    if (raw.id !== undefined && raw.id !== null) return raw.id;
    if (raw.connect) return extractOwner(raw.connect);
    if (raw.set) return extractOwner(raw.set);
  }
  return null;
}

/** 经 requestContext 取得请求身份（V5）；Document Service 直接调用没有请求上下文，视为 none。 */
function resolveIdentity(strapi: any): Identity {
  const state = strapi.requestContext?.get?.()?.state;
  if (!state) return { kind: 'none' };
  const strategy = state.auth?.strategy?.name;
  if (strategy === 'content-api-token' || strategy === 'api-token') return { kind: 'api-token' };
  if (strategy === 'users-permissions' && state.user?.id !== undefined && state.user?.id !== null) {
    return { kind: 'jwt', userId: state.user.id };
  }
  return { kind: 'none' };
}

export default {
  /**
   * 在应用初始化、依赖注册之前执行。
   * 注册 Document Service 写入校验中间件（需求 3.7、3.8、16.5）。
   * 校验失败抛出 ValidationError，发生在写库之前，因此数据保持不变。
   */
  register({ strapi }: { strapi: any }) {
    // 启动校验（需求 17.2）：JWT_SECRET 缺失或仍为占位值时拒绝启动，只输出变量名
    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret || jwtSecret === 'toBeModified') {
      process.stderr.write('JWT_SECRET\n');
      process.exit(1);
    }

    strapi.documents.use(async (ctx: any, next: () => Promise<unknown>) => {
      const action = ctx.action;
      if (action !== 'create' && action !== 'update') return next();

      // 纵深防御：create 必须带 owner（需求 4.1、4.2）。findOne/update/delete 的归属检查由 controller 负责（V5）。
      if (action === 'create' && OWNED_UIDS.has(ctx.uid)) {
        const identity = resolveIdentity(strapi);
        ctx.params = ctx.params ?? {};
        const data = (ctx.params.data = ctx.params.data ?? {});
        const decision = decideOwnerPolicy({
          action: 'create',
          identity,
          bodyOwner: extractOwner(data.owner),
        });
        if (decision.outcome === 'bad-request') {
          throw new errors.ValidationError(decision.message, {
            errors: [{ path: ['owner'], message: decision.message }],
          });
        }
        if (decision.outcome === 'allow' && decision.forceOwner !== undefined) {
          data.owner = decision.forceOwner;
        }
      }

      if (ctx.uid === 'api::dream.dream' || ctx.uid === 'api::story.story') {
        // 缺少 data 时无需校验，交给后续处理
        const data = ctx.params?.data;
        if (data && typeof data === 'object') {
          if (ctx.uid === 'api::dream.dream') validateDreamWrite(data, action);
          else validateStoryWrite(data, action);
        }
      }
      return next();
    });
  },

  /**
   * 在应用完成初始化、准备好对外服务之后执行。
   * 幂等回填存量 Dream（需求 3.9）：isFavorite 为 null -> false，tags 为 null -> []。
   * 没有可回填的行时 updateMany 为空操作，重复运行结果不变。
   */
  async bootstrap({ strapi }: { strapi: any }) {
    const query = strapi.db.query('api::dream.dream');
    await query.updateMany({ where: { isFavorite: null }, data: { isFavorite: false } });
    await query.updateMany({ where: { tags: null }, data: { tags: [] } });
  },
};
