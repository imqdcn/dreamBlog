import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import planPkg from './plan-migration.js';

const { planMigration } = planPkg as {
  planMigration: (row: Record<string, unknown>, legacyOwnerId: unknown, kind: string) => Record<string, unknown> | null;
};

const ownerArb = fc.oneof(fc.constant(null), fc.constant(undefined), fc.integer({ min: 1 }), fc.string({ minLength: 1 }));
const rowArb = fc.record(
  { owner: ownerArb, entryType: fc.constantFrom(undefined, null, 'dream', 'mood'), status: fc.constantFrom(undefined, null, 'confirmed', 'pending') },
  { requiredKeys: [] },
);

/** Property 9: 迁移脚本的幂等性与选择性 */
describe('Property 9: 迁移幂等与选择性', () => {
  it('已有 owner 的记录一律不处理', () => {
    fc.assert(
      fc.property(rowArb, fc.string({ minLength: 1 }), fc.constantFrom('entry', 'story', 'agent-run'), (row, owner, kind) => {
        if (row.owner === null || row.owner === undefined) return;
        expect(planMigration(row, owner, kind)).toBeNull();
      }),
    );
  });

  it('无主记录写入 Legacy_Owner；Entry 补齐缺失的 entryType/status，已有值保留', () => {
    fc.assert(
      fc.property(rowArb, fc.string({ minLength: 1 }), (row, legacy) => {
        if (row.owner !== null && row.owner !== undefined) return;
        const plan = planMigration(row, legacy, 'entry');
        expect(plan).not.toBeNull();
        expect(plan!.owner).toBe(legacy);
        // 已有值保留 = 不写入该字段；缺失时补默认
        if (row.entryType) expect(plan!.entryType).toBeUndefined();
        else expect(plan!.entryType).toBe('dream');
        if (row.status) expect(plan!.status).toBeUndefined();
        else expect(plan!.status).toBe('confirmed');
      }),
    );
  });

  it('对 story/agent-run 只写 owner，不添加 Entry 字段', () => {
    fc.assert(
      fc.property(rowArb, fc.string({ minLength: 1 }), fc.constantFrom('story' as const, 'agent-run' as const), (row, legacy, kind) => {
        if (row.owner !== null && row.owner !== undefined) return;
        const plan = planMigration(row, legacy, kind)!;
        expect(Object.keys(plan)).toEqual(['owner']);
      }),
    );
  });

  it('幂等：应用计划后再次规划返回 null', () => {
    fc.assert(
      fc.property(rowArb, fc.string({ minLength: 1 }), fc.constantFrom('entry', 'story', 'agent-run'), (row, legacy, kind) => {
        if (row.owner !== null && row.owner !== undefined) return;
        const plan = planMigration(row, legacy, kind)!;
        const applied = { ...row, ...plan };
        expect(planMigration(applied, legacy, kind)).toBeNull();
      }),
    );
  });

  it('只依赖 owner/entryType/status，不修改输入对象', () => {
    fc.assert(
      fc.property(rowArb, fc.string({ minLength: 1 }), (row, legacy) => {
        const before = JSON.stringify(row);
        planMigration(row, legacy, 'entry');
        expect(JSON.stringify(row)).toBe(before);
      }),
    );
  });
});
