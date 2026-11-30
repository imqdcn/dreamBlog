/**
 * GET /v1/universe?threshold=0.3&entryType=dream（需求 15.8、15.13）。
 *
 * 只返回当前 User 的 confirmed 条目；entryType 默认 dream，可切到 mood 或 diary，
 * 每次只构建一种类型的星图（不支持 all）。经 60 秒指纹缓存构建节点与边；
 * 少于 2 条时 edges 为空。
 */
import { getUniverseCached } from '../../domain/similarity.js';
import type { RouteRegistrar } from '../app.js';
import { invalidArgument, requireUser } from '../middleware.js';

export const DEFAULT_UNIVERSE_THRESHOLD = 0.3;
export const UNIVERSE_TYPES = ['dream', 'mood', 'diary'] as const;
export type UniverseEntryType = (typeof UNIVERSE_TYPES)[number];

function parseEntryType(raw: string | undefined): UniverseEntryType {
  if (raw === undefined || raw.trim() === '') return 'dream';
  if (!(UNIVERSE_TYPES as readonly string[]).includes(raw)) {
    throw invalidArgument(`entryType 必须是 ${UNIVERSE_TYPES.join(', ')} 之一`, ['entryType']);
  }
  return raw as UniverseEntryType;
}

function parseThreshold(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') return DEFAULT_UNIVERSE_THRESHOLD;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 1) {
    throw invalidArgument('threshold 必须是 0 到 1 之间的数字', ['threshold']);
  }
  return n;
}

export const registerUniverseRoutes: RouteRegistrar = (app, deps) => {
  app.get('/v1/universe', requireUser(deps), async (c) => {
    const threshold = parseThreshold(c.req.query('threshold'));
    const entryType = parseEntryType(c.req.query('entryType'));
    const all = await deps.dreamSource.forOwner(c.get('ownerUserId')).listAll(c.req.raw.signal);
    // 缺省 entryType 视为 dream（历史数据）；每次只构建一种类型
    const dreams = all.filter((d) => (d.entryType ?? 'dream') === entryType);
    // getUniverseCached 在少于 2 条时由 buildUniverse 返回空 edges。
    const universe = getUniverseCached(dreams, threshold, deps.clock.now(), entryType);
    return c.json(universe);
  });
};
