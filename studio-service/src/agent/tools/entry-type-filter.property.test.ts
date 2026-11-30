import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { DreamRecord } from '../../domain/types.js';
import { ENTRY_TYPES, entryTypeOf, selectEntries, type EntryTypeValue } from './common.js';
import { emotionTrendTool } from './emotion-trend.js';
import { findSimilarDreamsTool } from './find-similar-dreams.js';
import { keywordStatsTool } from './keyword-stats.js';
import { searchDreamsTool } from './search-dreams.js';

const dreamArb: fc.Arbitrary<DreamRecord> = fc.record({
  documentId: fc.string({ minLength: 1, maxLength: 8 }),
  rawContent: fc.constant('raw'),
  title: fc.constant('t'),
  summary: fc.constant('s'),
  keywords: fc.array(fc.string({ minLength: 1, maxLength: 4 }), { maxLength: 3 }),
  tags: fc.constant([]),
  emotion: fc.constantFrom('joyful', 'sad', 'tired'),
  emotionScore: fc.double({ min: -1, max: 1, noNaN: true }),
  dreamedAt: fc.constant('2025-01-15T04:00:00.000Z'),
  createdAt: fc.constant('2025-01-15T04:00:00.000Z'),
  aiProcessed: fc.constant(true),
  isFavorite: fc.constant(false),
  entryType: fc.constantFrom(...ENTRY_TYPES),
  status: fc.constantFrom('pending' as const, 'confirmed' as const),
});

const dreamsArb = fc
  .array(dreamArb, { maxLength: 10 })
  .map((ds) => {
    const seen = new Set<string>();
    return ds.filter((d) => (seen.has(d.documentId) ? false : (seen.add(d.documentId), true)));
  });

const ctxOf = (dreams: DreamRecord[]) => ({ dreams, today: '2025-01-31' });

/** Property 13: Agent 工具按 entryType 过滤与分组 */
describe('Property 13: Agent 工具按类型过滤与分组', () => {
  it('selectEntries 只返回 confirmed 且匹配类型的条目；all 返回全部 confirmed', () => {
    fc.assert(
      fc.property(dreamsArb, fc.constantFrom(...ENTRY_TYPES, 'all' as const), (dreams, type) => {
        const out = selectEntries(dreams, type);
        for (const d of out) {
          expect(d.status).not.toBe('pending');
          if (type !== 'all') expect(entryTypeOf(d)).toBe(type);
        }
        const expectedCount = dreams.filter(
          (d) => d.status !== 'pending' && (type === 'all' || entryTypeOf(d) === type),
        ).length;
        expect(out).toHaveLength(expectedCount);
      }),
    );
  });

  it('search_dreams 默认 dream；all 时逐项标注真实类型', () => {
    fc.assert(
      fc.property(dreamsArb, (dreams) => {
        const ctx = ctxOf(dreams);
        const def = searchDreamsTool.run({ limit: 20, entryType: 'dream' } as never, ctx);
        if (def.ok) for (const h of def.data) expect(h.entryType).toBe('dream');

        const all = searchDreamsTool.run({ limit: 20, entryType: 'all' } as never, ctx);
        if (all.ok) {
          const byId = new Map(dreams.map((d) => [d.documentId, d]));
          for (const h of all.data) expect(h.entryType).toBe(entryTypeOf(byId.get(h.documentId)!));
        }
      }),
    );
  });

  it('emotion_trend 在 all 时按类型分组，不跨类型合并', () => {
    fc.assert(
      fc.property(dreamsArb, (dreams) => {
        const r = emotionTrendTool.run(
          { dateFrom: '2025-01-01', dateTo: '2025-01-31', granularity: 'day', entryType: 'all' },
          ctxOf(dreams),
        );
        if (!r.ok) return;
        // 每种类型单独分桶，因此 (periodStart, entryType) 唯一
        const keys = new Set(r.data.map((p: { periodStart: string; entryType: string }) => `${p.periodStart}|${p.entryType}`));
        expect(keys.size).toBe(r.data.length);
        // 每个类型的计数之和等于该类型 confirmed 条目数
        for (const t of ENTRY_TYPES) {
          const groups = r.data.filter((p: { entryType: string }) => p.entryType === t);
          const counted = groups.reduce((s: number, p: { count: number }) => s + p.count, 0);
          const expected = dreams.filter((d) => d.status !== 'pending' && entryTypeOf(d) === t).length;
          expect(counted).toBe(expected);
          if (groups.length === 0) expect(expected).toBe(0);
        }
      }),
    );
  });

  it('keyword_stats 在 all 时按类型分别统计并标注类型', () => {
    fc.assert(
      fc.property(dreamsArb, (dreams) => {
        const r = keywordStatsTool.run(
          { dateFrom: '2025-01-01', dateTo: '2025-01-31', limit: 10, entryType: 'all' },
          ctxOf(dreams),
        );
        if (!r.ok) return;
        for (const s of r.data) expect(ENTRY_TYPES).toContain(s.entryType);
      }),
    );
  });

  it('find_similar_dreams 只在相同类型之间建立关联', () => {
    fc.assert(
      fc.property(dreamsArb, (dreams) => {
        const visible = dreams.filter((d) => d.status !== 'pending');
        if (visible.length === 0) return;
        const target = visible[0]!;
        const r = findSimilarDreamsTool.run(
          { documentId: target.documentId, limit: 10, entryType: target.entryType ?? 'dream' },
          ctxOf(dreams),
        );
        if (!r.ok) return;
        for (const item of r.data) expect(item.entryType).toBe(entryTypeOf(target));
      }),
    );
  });
});
