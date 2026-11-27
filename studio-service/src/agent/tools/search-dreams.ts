/** search_dreams 工具（设计 7.5，需求 9.2、9.9）：按关键词/日期/情绪/标签搜索，仅返回摘要。 */

import { z } from 'zod';
import { searchDreams, type SearchHit } from '../../domain/search.js';
import { DEFAULT_TIMEZONE } from '../prompt.js';
import {
  boundedString,
  dateString,
  entryTypeOf,
  entryTypeParam,
  selectEntries,
  withDateRange,
  type AgentTool,
  type EntryTypeValue,
} from './common.js';

export const EMOTION_VALUES = [
  'joyful',
  'peaceful',
  'neutral',
  'anxious',
  'fearful',
  'sad',
  'bizarre',
  'angry',
  'tired',
  'excited',
] as const;

export type SearchHitWithType = SearchHit & { entryType: EntryTypeValue };

export const searchDreamsSchema = withDateRange(
  z
    .object({
      query: boundedString(200).optional().describe('搜索词，可为空'),
      dateFrom: dateString.optional(),
      dateTo: dateString.optional(),
      emotion: z.enum(EMOTION_VALUES).optional(),
      tag: z.string().min(1).max(50).optional(),
      limit: z.number().int().min(1).max(20).default(10),
      entryType: entryTypeParam,
    })
    .strict(),
);

export type SearchDreamsArgs = z.output<typeof searchDreamsSchema>;

/** tz 用于把 Dream 折算为日期；ToolContext 不含时区，由装配处注入（默认 Asia/Shanghai）。 */
export function createSearchDreamsTool(
  tz: string = DEFAULT_TIMEZONE,
): AgentTool<SearchDreamsArgs, SearchHitWithType[]> {
  return {
    name: 'search_dreams',
    description:
      '按关键词、日期范围、情绪或标签搜索梦境、心情或日记，返回按相关度排序的摘要列表。可用 entryType 指定类型（默认 dream，all 为混合）。',
    schema: searchDreamsSchema as unknown as AgentTool<SearchDreamsArgs, SearchHitWithType[]>['schema'],
    run(args, ctx) {
      const pool = selectEntries(ctx.dreams, args.entryType);
      const typeById = new Map(pool.map((d) => [d.documentId, entryTypeOf(d)] as const));
      const hits = searchDreams(
        pool,
        {
          query: args.query,
          dateFrom: args.dateFrom,
          dateTo: args.dateTo,
          emotion: args.emotion,
          tag: args.tag,
        },
        tz,
      )
        .slice(0, args.limit)
        .map((h): SearchHitWithType => ({ ...h, entryType: typeById.get(h.documentId) as EntryTypeValue }));
      return hits.length === 0 ? { ok: true, data: [], empty: true } : { ok: true, data: hits };
    },
  };
}

export const searchDreamsTool = createSearchDreamsTool();
