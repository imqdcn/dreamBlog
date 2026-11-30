import { describe, expect, it } from 'vitest';
import type { DreamRecord } from '../../domain/types.js';
import type { ToolContext } from './common.js';
import { emotionTrendTool } from './emotion-trend.js';
import { findSimilarDreamsTool } from './find-similar-dreams.js';
import { getDreamTool } from './get-dream.js';
import { keywordStatsTool } from './keyword-stats.js';
import { EMOTION_VALUES, searchDreamsTool } from './search-dreams.js';

const mk = (o: Partial<DreamRecord> & { documentId: string }): DreamRecord => ({
  rawContent: 'x',
  keywords: [],
  tags: [],
  createdAt: '2024-03-01T00:00:00Z',
  dreamedAt: '2024-03-01',
  aiProcessed: true,
  isFavorite: false,
  ...o,
});

const dreams = [
  mk({ documentId: 'd1', entryType: 'dream', keywords: ['海'], emotion: 'joyful', emotionScore: 1 }),
  mk({ documentId: 'd2', entryType: 'dream', keywords: ['海'], emotion: 'sad', emotionScore: 0 }),
  mk({ documentId: 'legacy', keywords: ['海'], emotionScore: 0.2 }),
  mk({ documentId: 'm1', entryType: 'mood', keywords: ['海'], emotion: 'tired', emotionScore: -1 }),
  mk({ documentId: 'm2', entryType: 'mood', keywords: ['海'], emotion: 'tired', emotionScore: -0.5 }),
  mk({ documentId: 'y1', entryType: 'diary', keywords: ['海'], emotion: 'excited', emotionScore: 0.5 }),
  mk({ documentId: 'p1', entryType: 'dream', status: 'pending', keywords: ['海'] }),
];
const ctx: ToolContext = { dreams, today: '2024-03-10' };
const range = { dateFrom: '2024-03-01', dateTo: '2024-03-31' };
const parse = <T>(s: { parse(v: unknown): T }, v: unknown) => s.parse(v);

describe('entryType 参数', () => {
  it('默认值为 dream：不含 mood/diary，也不含 pending', () => {
    const args = parse(searchDreamsTool.schema, {});
    expect(args.entryType).toBe('dream');
    const r = searchDreamsTool.run(args, ctx);
    expect(r.ok && r.data.map((h) => h.documentId).sort()).toEqual(['d1', 'd2', 'legacy']);
  });

  it('search_dreams all：混合结果并逐项标注 entryType', () => {
    const r = searchDreamsTool.run(parse(searchDreamsTool.schema, { entryType: 'all' }), ctx);
    if (!r.ok) throw new Error();
    expect(r.data).toHaveLength(6);
    const byId = Object.fromEntries(r.data.map((h) => [h.documentId, h.entryType]));
    expect(byId).toMatchObject({ d1: 'dream', legacy: 'dream', m1: 'mood', y1: 'diary' });
  });

  it('EMOTION_VALUES 含 angry、tired、excited', () => {
    expect(EMOTION_VALUES).toEqual(expect.arrayContaining(['angry', 'tired', 'excited']));
    expect(searchDreamsTool.schema.safeParse({ emotion: 'tired' }).success).toBe(true);
  });

  it('非法 entryType 被拒绝', () => {
    expect(searchDreamsTool.schema.safeParse({ entryType: 'story' }).success).toBe(false);
  });

  it('emotion_trend all：按类型分别给出，不跨类型求平均', () => {
    const args = parse(emotionTrendTool.schema, { ...range, entryType: 'all', granularity: 'month' });
    const r = emotionTrendTool.run(args, ctx);
    if (!r.ok) throw new Error();
    const by = Object.fromEntries(r.data.map((p) => [p.entryType, p]));
    expect(r.data).toHaveLength(3);
    expect(by.mood).toMatchObject({ count: 2, avgEmotionScore: -0.75 });
    expect(by.diary).toMatchObject({ count: 1, avgEmotionScore: 0.5 });
    expect(by.dream!.count).toBe(3);
  });

  it('emotion_trend 默认只含 dream', () => {
    const r = emotionTrendTool.run(parse(emotionTrendTool.schema, range), ctx);
    if (!r.ok) throw new Error();
    expect(r.data.every((p) => p.entryType === 'dream')).toBe(true);
  });

  it('keyword_stats：mood 仅统计 mood；all 逐项标注', () => {
    const m = keywordStatsTool.run(parse(keywordStatsTool.schema, { ...range, entryType: 'mood' }), ctx);
    expect(m.ok && m.data).toEqual([{ keyword: '海', count: 2, entryType: 'mood' }]);
    const a = keywordStatsTool.run(parse(keywordStatsTool.schema, { ...range, entryType: 'all' }), ctx);
    expect(a.ok && a.data.map((s) => `${s.entryType}:${s.count}`)).toEqual(['dream:3', 'mood:2', 'diary:1']);
  });

  it('find_similar_dreams：只在同类型之间比较', () => {
    const r = findSimilarDreamsTool.run(
      parse(findSimilarDreamsTool.schema, { documentId: 'm1', entryType: 'all' }),
      ctx,
    );
    expect(r.ok && r.data.map((i) => [i.documentId, i.entryType])).toEqual([['m2', 'mood']]);
    // 默认 dream 下 mood 条目不可见
    const hidden = findSimilarDreamsTool.run(parse(findSimilarDreamsTool.schema, { documentId: 'm1' }), ctx);
    expect(hidden).toMatchObject({ ok: false, error: { code: 'not_found' } });
  });

  it('get_dream：返回 entryType，三种类型均可读，pending 不可读', () => {
    for (const [id, t] of [['d1', 'dream'], ['m1', 'mood'], ['y1', 'diary'], ['legacy', 'dream']] as const) {
      const r = getDreamTool.run({ documentId: id }, ctx);
      expect(r.ok && r.data.entryType).toBe(t);
    }
    expect(getDreamTool.run({ documentId: 'p1' }, ctx)).toMatchObject({ ok: false });
  });
});
