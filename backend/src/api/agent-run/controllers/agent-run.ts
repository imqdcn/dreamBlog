/**
 * agent-run controller
 *
 * Agent_Run 只允许经 API Token（Studio_Service）访问（需求 4.8）；
 * 通过 Write_Token 创建时必须显式带 owner，缺失返回 400（需求 4.1、4.2）。
 */
import { factories } from '@strapi/strapi';
import { errors } from '@strapi/utils';
import { decideOwnerPolicy, type Identity } from '../../../policies/owner-policy';

function resolveIdentity(ctx: any): Identity {
  const strategy = ctx.state?.auth?.strategy?.name;
  // Strapi V5 的 API Token 策略名为 'content-api-token'
  if (strategy === 'content-api-token') return { kind: 'api-token' };
  const userId = ctx.state?.user?.id;
  if (userId !== undefined && userId !== null) return { kind: 'jwt', userId };
  return { kind: 'none' };
}

/** Strapi 的 relation 可能写成 id、documentId 字符串，或 { connect: [...] } / { documentId } 形式。 */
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

export default factories.createCoreController('api::agent-run.agent-run', () => ({
  async create(ctx) {
    const identity = resolveIdentity(ctx);
    // 4.8：非 API Token 身份（Public / Authenticated）不得访问 Agent_Run
    if (identity.kind !== 'api-token') {
      throw new errors.ForbiddenError('Forbidden');
    }
    const bodyOwner = extractOwner((ctx.request.body as any)?.data?.owner);
    const decision = decideOwnerPolicy({ action: 'create', identity, bodyOwner });
    if (decision.outcome === 'bad-request') {
      return ctx.badRequest(decision.message, {
        errors: [{ path: ['owner'], message: decision.message }],
      });
    }
    return super.create(ctx);
  },
}));
