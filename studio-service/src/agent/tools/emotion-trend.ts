/** emotion_trend 工具（设计 7.5，需求 9.4、15.2、15.6）：按粒度统计区间内情绪趋势。 */
import { z } from 'zod';
import { dreamDateKey } from '../../domain/dates.js';
import { emotionTrend, type TrendPoint } from '../../domain/stats.js';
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
      granularity: z.enum(['day', 'week', 'month']).default('week').describe('分桶粒度，默认 week'),
      entryType: entryTypeParam,
    })
    .strict(),
);

type Args = {
  dateFrom: string;
  dateTo: string;
  granularity: 'day' | 'week' | 'month';
  entryType: EntryTypeValue | 'all';
};

export type TypedTrendPoint = TrendPoint & { entryType: EntryTypeValue };

export const emotionTrendTool: AgentTool<Args, TypedTrendPoint[]> = {
  name: 'emotion_trend',
  description:
    '按天、周或月统计指定日期区间内的平均情绪分数、数量与主导情绪，结果按时间升序。entryType 为 all 时按类型分别给出，不跨类型求平均。',
  schema: schema as AgentTool<Args, TypedTrendPoint[]>['schema'],
  run(args, ctx) {
    const tz = process.env.TZ || DEFAULT_TIMEZONE;
    const inRange = selectEntries(ctx.dreams, args.entryType).filter((d) => {
      const key = dreamDateKey(d, tz);
      return key !== null && key >= args.dateFrom && key <= args.dateTo;
    });
    const types = args.entryType === 'all' ? ENTRY_TYPES : [args.entryType];
    // 每种类型单独分桶；emotionScore 永不跨类型合并
    const data: TypedTrendPoint[] = [];
    for (const t of types) {
      const points = emotionTrend(
        inRange.filter((d) => entryTypeOf(d) === t),
        args.granularity,
        tz,
      );
      for (const p of points) data.push({ ...p, entryType: t });
    }
    return data.length === 0 ? { ok: true, data, empty: true } : { ok: true, data };
  },
};
