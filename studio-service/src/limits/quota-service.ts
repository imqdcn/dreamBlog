/**
 * QuotaService：每个 User 的每日加工额度（需求 13.2、13.3），与 mcp-server/src/quota-tracker.ts 同一语义。
 * - 首次访问某 User 当日时从 Backend 读取（getEnrichmentQuota），之后使用内存值。
 * - tryConsume 在内存中原子地检查并计数，随后立即写回 Backend（失败只记日志，内存计数保留）。
 * - 自然日按配置时区计算，跨日懒清零。
 * - 日志只含 userId，不含条目原文。
 */
import type { EnrichmentQuotaRecord, EnrichmentQuotaWrite } from '../backend/strapi-client.js';
import { logger } from '../logger.js';
import { canEnrich, DEFAULT_QUOTA_TIMEZONE, toQuotaDay } from './quota-rules.js';

/** QuotaService 依赖的 StrapiClient 子集（便于注入）。 */
export interface QuotaBackend {
  getEnrichmentQuota(ownerDocumentId: string, quotaDate: string): Promise<EnrichmentQuotaRecord | null>;
  saveEnrichmentQuota(
    ownerDocumentId: string,
    data: EnrichmentQuotaWrite,
    existingDocumentId?: string,
  ): Promise<{ documentId?: string }>;
}

export interface QuotaServiceOptions {
  backend: QuotaBackend;
  /** 每日加工上限 */
  dailyLimit: number;
  /** IANA 时区，默认 Asia/Shanghai */
  timezone?: string;
  /** 时钟（毫秒），默认 Date.now */
  now?: () => number;
}

/** 队列使用的最小接口 */
export interface EnrichmentQuota {
  /** 额度未用尽时计一次并返回 true；已用尽返回 false 且不计数。 */
  tryConsume(ownerUserId: string): Promise<boolean>;
}

interface Entry {
  date: string;
  count: number;
  callTimestamps: number[];
  documentId?: string;
}

export class QuotaService implements EnrichmentQuota {
  private readonly backend: QuotaBackend;
  private readonly dailyLimit: number;
  private readonly timezone: string;
  private readonly now: () => number;
  private readonly cache = new Map<string, Entry>();
  /** 每个 owner 的串行链，保证读取/计数/写回不交错 */
  private readonly chains = new Map<string, Promise<unknown>>();

  constructor(opts: QuotaServiceOptions) {
    this.backend = opts.backend;
    this.dailyLimit = opts.dailyLimit;
    this.timezone = opts.timezone ?? DEFAULT_QUOTA_TIMEZONE;
    this.now = opts.now ?? Date.now;
  }

  /** 今日已加工次数。 */
  async getCount(ownerUserId: string): Promise<number> {
    return this.serial(ownerUserId, async () => (await this.load(ownerUserId)).count);
  }

  /** 是否还能加工（不计数）。 */
  async canEnrich(ownerUserId: string): Promise<boolean> {
    return this.serial(ownerUserId, async () => {
      const e = await this.load(ownerUserId);
      return canEnrich({
        count: e.count,
        limit: this.dailyLimit,
        recordedDate: e.date,
        now: this.now(),
        timezone: this.timezone,
      });
    });
  }

  async tryConsume(ownerUserId: string): Promise<boolean> {
    return this.serial(ownerUserId, async () => {
      const e = await this.load(ownerUserId);
      if (
        !canEnrich({
          count: e.count,
          limit: this.dailyLimit,
          recordedDate: e.date,
          now: this.now(),
          timezone: this.timezone,
        })
      ) {
        return false;
      }
      e.count += 1;
      try {
        const saved = await this.backend.saveEnrichmentQuota(
          ownerUserId,
          { quotaDate: e.date, enrichmentCount: e.count, callTimestamps: e.callTimestamps },
          e.documentId,
        );
        if (saved?.documentId) e.documentId = saved.documentId;
      } catch (err) {
        logger.warn('quota 写回失败，使用内存计数', undefined, {
          userId: ownerUserId,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
      return true;
    });
  }

  private serial<T>(owner: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.chains.get(owner) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    const tail = next.catch(() => undefined);
    this.chains.set(owner, tail);
    void tail.then(() => {
      if (this.chains.get(owner) === tail) this.chains.delete(owner);
    });
    return next;
  }

  private async load(owner: string): Promise<Entry> {
    const today = toQuotaDay(this.now(), this.timezone);
    const cached = this.cache.get(owner);
    if (cached && cached.date === today) return cached;
    const rec = await this.backend.getEnrichmentQuota(owner, today);
    const entry: Entry = {
      date: today,
      count: rec?.enrichmentCount ?? 0,
      callTimestamps: rec?.callTimestamps ?? cached?.callTimestamps ?? [],
      documentId: rec?.documentId,
    };
    this.cache.set(owner, entry);
    return entry;
  }
}
