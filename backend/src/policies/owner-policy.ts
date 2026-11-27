/**
 * 所有者策略纯函数（design §2.2；需求 4.2、4.3、4.4、4.5、4.6）。
 * 不依赖 Strapi，不抛错；由中间件/controller 把决策翻译成 ValidationError / NotFoundError / 写入改动。
 */

export type OwnerAction = 'create' | 'update' | 'delete' | 'findOne' | 'findMany';

export type Identity =
  | { kind: 'jwt'; userId: number | string }
  | { kind: 'api-token' }
  | { kind: 'none' };

export type OwnerId = number | string;

export interface OwnerPolicyInput {
  action: OwnerAction;
  identity: Identity;
  /** 目标记录当前的 owner；记录不存在或无 owner 时为 null/undefined。create/findMany 忽略。 */
  existingOwner?: OwnerId | null;
  /** 请求体里携带的 owner（如有）。 */
  bodyOwner?: OwnerId | null;
}

export type OwnerDecision =
  /** 放行。forceOwner 非空：把写入数据的 owner 强制设为该值。ignoreBodyOwner：删除请求体里的 owner。
   *  filterOwner 非空：列表查询必须附加 owner = 该值的过滤。 */
  | { outcome: 'allow'; forceOwner?: OwnerId; ignoreBodyOwner?: boolean; filterOwner?: OwnerId }
  /** 假装记录不存在（404）。 */
  | { outcome: 'not-found' }
  /** 400，message 说明原因。 */
  | { outcome: 'bad-request'; message: string };

export const MISSING_OWNER_MESSAGE = '缺少所有者（owner）';
export const UNKNOWN_OWNER_MESSAGE = '无法确定请求所有者';

function sameOwner(a: OwnerId | null | undefined, b: OwnerId): boolean {
  return a !== null && a !== undefined && String(a) === String(b);
}

function hasOwner(v: OwnerId | null | undefined): v is OwnerId {
  return v !== null && v !== undefined && v !== '';
}

export function decideOwnerPolicy(input: OwnerPolicyInput): OwnerDecision {
  const { action, identity, existingOwner, bodyOwner } = input;

  if (action === 'create') {
    if (identity.kind === 'jwt') {
      // 4.6：无论请求体写了谁，都强制为请求者自身
      return { outcome: 'allow', forceOwner: identity.userId, ignoreBodyOwner: hasOwner(bodyOwner) };
    }
    if (identity.kind === 'api-token') {
      // 4.2：API Token 必须显式带 owner
      if (!hasOwner(bodyOwner)) return { outcome: 'bad-request', message: MISSING_OWNER_MESSAGE };
      return { outcome: 'allow' };
    }
    return { outcome: 'bad-request', message: UNKNOWN_OWNER_MESSAGE };
  }

  if (action === 'findMany') {
    // 4.3：已登录用户只能看到自己的记录
    if (identity.kind === 'jwt') return { outcome: 'allow', filterOwner: identity.userId };
    return { outcome: 'allow' };
  }

  // update / delete / findOne
  if (identity.kind === 'jwt') {
    // 4.4 / 4.5：非自己的记录（含无 owner 的记录）一律当作不存在
    if (!sameOwner(existingOwner, identity.userId)) return { outcome: 'not-found' };
    if (action === 'update') {
      // 4.6：更新时 owner 恒为自己
      return { outcome: 'allow', forceOwner: identity.userId, ignoreBodyOwner: hasOwner(bodyOwner) };
    }
    return { outcome: 'allow' };
  }

  if (identity.kind === 'api-token') {
    // 4.6：API Token 的 update 不允许改 owner；与现有 owner 不同的值被忽略
    if (action === 'update' && hasOwner(bodyOwner) && !sameOwner(existingOwner, bodyOwner)) {
      return { outcome: 'allow', ignoreBodyOwner: true };
    }
    return { outcome: 'allow' };
  }

  // 无身份：由角色权限层拒绝，这里不额外决策
  return { outcome: 'allow' };
}
