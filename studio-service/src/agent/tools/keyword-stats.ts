/** keyword_stats 工具（设计 7.5，需求 9.6）：统计区间内关键词出现次数。 */
import { z } from 'zod';
import { dreamDateKey } from '../../domain/dates.js';
import { keywordStats, type KeywordStat } from '../../domain/stats.js';
import { DEFAULT_TIMEZONE } from '../prompt.js';
import {
  ENTRY_TYPES,
  dateString,
  entryTypeOf,
  entryTypeParam,
  selectEntries,
  withDateRange,
  type AgentTool,
  type EntryTypeValue,
} from './common.js';

const schema = withDateRange(
  z
    .object({
      dateFrom: dateString.describe('起始日期 YYYY-MM-DD（含）'),
      dateTo: dateString.describe('结束日期 YYYY-MM-DD（含），不得早于 dateFrom'),
      limit: z.number().int().min(1).max(50).default(20).describe('返回条数 1–50，默认 20（all 时每种类型各取该数量）'),
      entryType: entryTypeParam,
    })
    .strict(),
);

type Args = { dateFrom: string; dateTo: string; limit: number; entryType: EntryTypeValue | 'all' };

export type TypedKeywordStat = KeywordStat & { entryType: EntryTypeValue };

export const keywordStatsTool: AgentTool<Args, TypedKeywordStat[]> = {
  name: 'keyword_stats',
  description:
    '统计指定日期区间内关键词的出现次数，按次数降序、同次数按字典序升序返回。可用 entryType 指定类型（默认 dream，all 按类型分别统计）。',
  schema: schema as AgentTool<Args, TypedKeywordStat[]>['schema'],
  run(args, ctx) {
    const tz = process.env.TZ || DEFAULT_TIMEZONE;
    const inRange = selectEntries(ctx.dreams, args.entryType).filter((d) => {
      const key = dreamDateKey(d, tz);
      return key !== null && key >= args.dateFrom && key <= args.dateTo;
    });
    const types = args.entryType === 'all' ? ENTRY_TYPES : [args.entryType];
    // 每种类型单独统计并逐项标注 entryType
    const data: TypedKeywordStat[] = [];
    for (const t of types) {
      for (const s of keywordStats(
        inRange.filter((d) => entryTypeOf(d) === t),
        args.limit,
      )) {
        data.push({ ...s, entryType: t });
      }
    }
    return data.length === 0 ? { ok: true, data, empty: true } : { ok: true, data };
  },
};
