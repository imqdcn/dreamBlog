import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  MISSING_OWNER_MESSAGE,
  decideOwnerPolicy,
  type Identity,
  type OwnerAction,
  type OwnerId,
} from './owner-policy.js';

const ACTIONS: OwnerAction[] = ['create', 'update', 'delete', 'findOne', 'findMany'];
const identityArb: fc.Arbitrary<Identity> = fc.oneof(
  fc.record({ kind: fc.constant('jwt' as const), userId: fc.oneof(fc.integer(), fc.string({ minLength: 1, maxLength: 20 })) }),
  fc.constant({ kind: 'api-token' as const }),
  fc.constant({ kind: 'none' as const }),
);
const ownerArb: fc.Arbitrary<OwnerId | null> = fc.oneof(fc.integer(), fc.string({ minLength: 1, maxLength: 20 }), fc.constant(null));

/** Property 10: Owner 过滤策略覆盖所有身份与操作组合 */
describe('Property 10: Owner 过滤策略', () => {
  const decisionArb = fc
    .record({ action: fc.constantFrom(...ACTIONS), identity: identityArb, existingOwner: ownerArb, bodyOwner: ownerArb })
    .map((input) => ({ input, decision: decideOwnerPolicy(input) }));

  it('所有组合都返回合法决策且不抛错', () => {
    fc.assert(
      fc.property(decisionArb, ({ decision }) => {
        expect(['allow', 'not-found', 'bad-request']).toContain(decision.outcome);
        if (decision.outcome === 'allow' && decision.filterOwner !== undefined) {
          expect(decision.filterOwner).not.toBe('');
        }
      }),
    );
  });

  it('JWT 创建：无论请求体写谁，都强制为本人', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1 }), ownerArb, fc.boolean(), (userId, bodyOwner, hasBody) => {
        const d = decideOwnerPolicy({
          action: 'create',
          identity: { kind: 'jwt', userId },
          bodyOwner: hasBody ? bodyOwner : undefined,
        });
        expect(d.outcome).toBe('allow');
        if (d.outcome === 'allow') {
          expect(d.forceOwner).toBe(userId);
          expect(Boolean(d.ignoreBodyOwner)).toBe(hasBody && bodyOwner !== null);
        }
      }),
    );
  });

  it('API Token 创建：缺少 owner 必为 400，提供 owner 则放行', () => {
    fc.assert(
      fc.property(ownerArb, (bodyOwner) => {
        const d = decideOwnerPolicy({ action: 'create', identity: { kind: 'api-token' }, bodyOwner });
        const has = bodyOwner !== null && bodyOwner !== ('' as unknown as string);
        if (has) expect(d.outcome).toBe('allow');
        else {
          expect(d).toEqual({ outcome: 'bad-request', message: MISSING_OWNER_MESSAGE });
        }
      }),
    );
  });

  it('无身份创建一律 400', () => {
    fc.assert(
      fc.property(ownerArb, (bodyOwner) => {
        const d = decideOwnerPolicy({ action: 'create', identity: { kind: 'none' }, bodyOwner });
        expect(d.outcome).toBe('bad-request');
      }),
    );
  });

  it('JWT 列表查询：无条件附加 filterOwner=本人', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1 }), (userId) => {
        const d = decideOwnerPolicy({ action: 'findMany', identity: { kind: 'jwt', userId } });
        expect(d).toEqual({ outcome: 'allow', filterOwner: userId });
      }),
    );
  });

  it('JWT 读/改/删：非本人或无主记录一律当作不存在', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('update' as const, 'delete' as const, 'findOne' as const),
        fc.string({ minLength: 1 }),
        ownerArb,
        (action, userId, existingOwner) => {
          const d = decideOwnerPolicy({ action, identity: { kind: 'jwt', userId }, existingOwner });
          const mine = existingOwner !== null && String(existingOwner) === userId;
          expect(d.outcome).toBe(mine ? 'allow' : 'not-found');
        },
      ),
    );
  });

  it('JWT 更新本人记录：owner 恒为本人，且请求体 owner 被忽略', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1 }), ownerArb, (userId, bodyOwner) => {
        const d = decideOwnerPolicy({
          action: 'update',
          identity: { kind: 'jwt', userId },
          existingOwner: userId,
          bodyOwner,
        });
        expect(d.outcome).toBe('allow');
        if (d.outcome === 'allow') {
          expect(d.forceOwner).toBe(userId);
          expect(Boolean(d.ignoreBodyOwner)).toBe(bodyOwner !== null);
        }
      }),
    );
  });
});