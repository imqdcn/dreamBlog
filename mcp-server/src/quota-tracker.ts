/**
 * QuotaTracker：每个 User 的每日加工额度与 60 分钟调用频率窗口（需求 13.1、13.2、13.3、13.5、13.7）。
 * - 首次访问某 User 时从 Backend 读取（getEnrichmentQuota），之后使用内存值。
 * - dirty 条目每 30 秒（及 close 时）通过 saveEnrichmentQuota 落盘。
 * - 自然日按配置时区计算，日期变化时懒惰清零加工计数（调用时间戳属于滚动窗口，不随日期清零）。
 */
import type { EnrichmentQuotaState } from './strapi-client.js';
import {
  canEnrich as canEnrichByDay,
  toQuotaDay,
  DEFAULT_QUOTA_TIMEZONE,
} from './quota/quota-rules.js';
import { isRateLimited, pruneTimestamps } from './tools/limits.js';
import { logger } from './logger.js';

export const QUOTA_FLUSH_INTERVAL_MS = 30_000;

/** QuotaTracker 依赖的 StrapiClient 子集（便于注入）。 */
export interface QuotaBackend {
  getEnrichmentQuota(
    ownerDocumentId: string,
    quotaDate: string,
  ): Promise<{ enrichmentCount: number; callTimestamps: number[] } | null>;
  saveEnrichmentQuota(
    ownerDocumentId: string,
    quotaDate: string,
    state: EnrichmentQuotaState,
  ): Promise<void>;
}

export interface QuotaTrackerOptions {
  client: QuotaBackend;
  /** 每日加工上限 */
  dailyLimit: number;
  /** IANA 时区，默认 Asia/Shanghai */
  timezone?: string;
  /** 时钟（毫秒），默认 Date.now */
  now?: () => number;
  /** 落盘间隔，默认 30 秒 */
  flushIntervalMs?: number;
}

interface Entry {
  date: string;
  count: number;
  callTimestamps: number[];
  dirty: boolean;
}

export class QuotaTracker {
  private readonly client: QuotaBackend;
  private readonly dailyLimit: number;
  private readonly timezone: string;
  private readonly now: () => number;
  private readonly flushIntervalMs: number;
  private readonly cache = new Map<string, Entry>();
  private readonly loading = new Map<string, Promise<Entry>>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private flushing: Promise<void> | null = null;

  constructor(opts: QuotaTrackerOptions) {
    this.client = opts.client;
    this.dailyLimit = opts.dailyLimit;
    this.timezone = opts.timezone ?? DEFAULT_QUOTA_TIMEZONE;
    this.now = opts.now ?? Date.now;
    this.flushIntervalMs = opts.flushIntervalMs ?? QUOTA_FLUSH_INTERVAL_MS;
  }

  /** 启动定时落盘。 */
  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.flush();
    }, this.flushIntervalMs);
    this.timer.unref?.();
  }

  /** 停止定时器并做最后一次落盘。 */
  async close(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    await this.flush();
  }

  /** 今日已加工次数（已按自然日懒重置）。 */
  async getCount(ownerUserId: string): Promise<number> {
    return (await this.load(ownerUserId)).count;
  }

  /** 是否还能加工：（重置后的）计数 < 上限。 */
  async canEnrich(ownerUserId: string): Promise<boolean> {
    const e = await this.load(ownerUserId);
    const now = this.now();
    return canEnrichByDay({
      count: e.count,
      limit: this.dailyLimit,
      recordedDate: e.date,
      now,
      timezone: this.timezone,
    });
  }

  /** 记一次加工。 */
  async recordEnrichment(ownerUserId: string): Promise<void> {
    const e = await this.load(ownerUserId);
    e.count += 1;
    e.dirty = true;
  }

  /** 60 分钟窗口内调用次数是否仍未达上限。 */
  async canCall(ownerUserId: string): Promise<boolean> {
    const e = await this.load(ownerUserId);
    return !isRateLimited(e.callTimestamps, this.now());
  }

  /** 记一次成功调用，并裁剪窗口外的时间戳。 */
  async recordCall(ownerUserId: string): Promise<void> {
    const e = await this.load(ownerUserId);
    const now = this.now();
    e.callTimestamps = pruneTimestamps(e.callTimestamps, now);
    e.callTimestamps.push(now);
    e.dirty = true;
  }

  /** 原子地检查并记录一次调用；达到上限返回 false 且不记录。 */
  async tryAcquireCall(ownerUserId: string): Promise<boolean> {
    const e = await this.load(ownerUserId);
    const now = this.now();
    if (isRateLimited(e.callTimestamps, now)) return false;
    e.callTimestamps = pruneTimestamps(e.callTimestamps, now);
    e.callTimestamps.push(now);
    e.dirty = true;
    return true;
  }

  /** 把 dirty 条目写回 Backend；失败的条目保持 dirty，下个周期重试。 */
  async flush(): Promise<void> {
    if (this.flushing) {
      await this.flushing;
    }
    this.flushing = this.doFlush().finally(() => {
      this.flushing = null;
    });
    await this.flushing;
  }

  private async doFlush(): Promise<void> {
    for (const [owner, e] of [...this.cache]) {
      if (!e.dirty) continue;
      // 先清标记再写；写入期间的新修改会重新置 dirty
      e.dirty = false;
      const state: EnrichmentQuotaState = {
        enrichmentCount: e.count,
        callTimestamps: pruneTimestamps(e.callTimestamps, this.now()),
      };
      try {
        await this.client.saveEnrichmentQuota(owner, e.date, state);
      } catch (err) {
        e.dirty = true;
        logger.warn('quota 落盘失败，稍后重试', {
          owner,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  private today(): string {
    return toQuotaDay(this.now(), this.timezone);
  }

  private async load(owner: string): Promise<Entry> {
    const today = this.today();
    const cached = this.cache.get(owner);
    if (cached) {
      if (cached.date !== today) {
        // 跨自然日：先把旧日期的脏数据保留给下次 flush 无法区分，故此处先同步落盘语义由 flush 使用 e.date；
        // 为避免丢失旧日计数，旧日条目在新建前尽力写出。
        if (cached.dirty) {
          cached.dirty = false;
          try {
            await this.client.saveEnrichmentQuota(owner, cached.date, {
              enrichmentCount: cached.count,
              callTimestamps: pruneTimestamps(cached.callTimestamps, this.now()),
            });
          } catch (err) {
            logger.warn('跨日落盘旧日期 quota 失败', {
              owner,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }
        // 懒重置：计数归零，滚动窗口的调用时间戳保留（可能已被并发调用重置，再次检查）
        if (cached.date !== today) {
          cached.date = today;
          cached.count = 0;
          cached.dirty = true;
        }
      }
      return cached;
    }
    const pending = this.loading.get(owner);
    if (pending) return pending;
    const p = (async () => {
      try {
        const rec = await this.client.getEnrichmentQuota(owner, today);
        const entry: Entry = {
          date: today,
          count: rec?.enrichmentCount ?? 0,
          callTimestamps: rec ? pruneTimestamps(rec.callTimestamps, this.now()) : [],
          dirty: false,
        };
        this.cache.set(owner, entry);
        return entry;
      } finally {
        this.loading.delete(owner);
      }
    })();
    this.loading.set(owner, p);
    return p;
  }
}
