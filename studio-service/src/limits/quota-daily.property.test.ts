import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { canEnrich, effectiveCount, toQuotaDay } from './quota-rules.js';

const dateStr = fc
  .tuple(fc.integer({ min: 2020, max: 2030 }), fc.integer({ min: 1, max: 12 }), fc.integer({ min: 1, max: 28 }))
  .map(([y, m, d]) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
const countArb = fc.integer({ min: 0, max: 100 });
const limitArb = fc.integer({ min: 1, max: 50 });

/** Property 6: 每日加工额度的允许判定与自然日重置 */
describe('Property 6: 每日加工额度', () => {
  it('canEnrich 当且仅当重置后的计数 < 上限', () => {
    fc.assert(
      fc.property(countArb, limitArb, dateStr, dateStr, (count, limit, recordedDate, now) => {
        const input = { count, limit, recordedDate, now };
        expect(canEnrich(input)).toBe(effectiveCount(input) < limit);
      }),
    );
  });

  it('同一自然日：有效计数等于记录计数', () => {
    fc.assert(
      fc.property(countArb, limitArb, dateStr, (count, limit, day) => {
        expect(effectiveCount({ count, limit, recordedDate: day, now: day })).toBe(count);
      }),
    );
  });

  it('跨自然日：有效计数重置为 0，因此上限为正时总是允许', () => {
    fc.assert(
      fc.property(countArb, limitArb, dateStr, dateStr.filter((d) => d !== '2025-01-01'), (count, limit, other) => {
        const input = { count, limit, recordedDate: '2025-01-01', now: other };
        if (other === '2025-01-01') return;
        expect(effectiveCount(input)).toBe(0);
        expect(canEnrich(input)).toBe(true);
      }),
    );
  });

  it('边界：count = limit-1 允许，count = limit 或更大拒绝', () => {
    fc.assert(
      fc.property(limitArb, dateStr, (limit, day) => {
        expect(canEnrich({ count: limit - 1, limit, recordedDate: day, now: day })).toBe(true);
        expect(canEnrich({ count: limit, limit, recordedDate: day, now: day })).toBe(false);
        expect(canEnrich({ count: limit + 1, limit, recordedDate: day, now: day })).toBe(false);
      }),
    );
  });

  it('时区换算：上海时间的午夜前后属于不同自然日', () => {
    const before = '2025-01-01T15:59:59.000Z'; // 上海 23:59:59
    const after = '2025-01-01T16:00:00.000Z'; // 上海次日 00:00:00
    expect(toQuotaDay(before, 'Asia/Shanghai')).toBe('2025-01-01');
    expect(toQuotaDay(after, 'Asia/Shanghai')).toBe('2025-01-02');
    expect(effectiveCount({ count: 30, limit: 30, recordedDate: before, now: after, timezone: 'Asia/Shanghai' })).toBe(0);
  });

  it('纯日期串原样返回，结果只取决于日期而非时间', () => {
    fc.assert(
      fc.property(dateStr, (d) => {
        expect(toQuotaDay(d)).toBe(d);
      }),
    );
  });
});
