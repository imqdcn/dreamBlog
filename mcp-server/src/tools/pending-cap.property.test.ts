import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { MAX_PENDING_ENTRIES, isPendingCapReached } from './limits.js';

/** Property 8: Pending_Entry 数量上限 */
describe('Property 8: Pending_Entry 数量上限', () => {
  it('当且仅当 pending 数 >= 上限时不能再创建', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 200 }), (n) => {
        expect(isPendingCapReached(n)).toBe(n >= MAX_PENDING_ENTRIES);
      }),
    );
  });

  it('边界：上限 -1 允许，上限拒绝，超出仍拒绝', () => {
    expect(isPendingCapReached(MAX_PENDING_ENTRIES - 1)).toBe(false);
    expect(isPendingCapReached(MAX_PENDING_ENTRIES)).toBe(true);
    expect(isPendingCapReached(MAX_PENDING_ENTRIES + 1)).toBe(true);
  });

  it('自定义上限按同一规则判定', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 50 }), fc.integer({ min: 0, max: 100 }), (max, n) => {
        expect(isPendingCapReached(n, max)).toBe(n >= max);
      }),
    );
  });
});
