/**
 * Dream 加工队列与状态存储（设计 4.1；需求 4.7、4.9）。
 *
 * - 进程内单 worker FIFO：任务串行消费
 * - 成功后一次 PUT 回写 title/summary/keywords/emotion/emotionScore/aiProcessed:true，clarity 有值才附带
 * - 状态保存在 Map<`${ownerUserId}:${documentId}`, {status, error?}>，自最近一次状态变更起保留 30 分钟
 * - 按 entryType 选加工规则（需求 12.13）；非 dream 不写 clarity
 * - 执行前检查并计入每日额度（需求 13.2、13.3）；用尽则标记 failed/quota_exceeded，不调用 LLM
 * - pending 条目从不入队（需求 11.9）
 * - 失败时不写 Backend：原文保留，aiProcessed 保持 false，状态为 failed
 * - 日志含 userId/entryType，不含 rawContent
 */
import type { LlmClient } from '../agent/types.js';
import type { DreamWrite } from '../backend/strapi-client.js';
import { LlmTransientError } from '../llm/client.js';
import { enrichDream, type DreamEnrichment } from '../llm/enrich.js';
import type { EntryType } from '../llm/enrichment-rules.js';
import type { EnrichmentQuota } from '../limits/quota-service.js';
import { logger } from '../logger.js';

export type EnrichmentStatus = 'pending' | 'done' | 'failed';

export interface EnrichmentState {
  status: EnrichmentStatus;
  error?: string;
}

export interface EnrichmentJob {
  /** 条目所属用户 documentId，回写时据此校验归属 */
  ownerUserId: string;
  documentId: string;
  rawContent: string;
  /** 条目类型，缺省按 dream 加工 */
  entryType?: EntryType;
  /** 条目状态；pending 从不加工 */
  status?: 'pending' | 'confirmed';
}

/** 额度用尽时写入状态与 enrichmentError 的错误码 */
export const QUOTA_EXCEEDED = 'quota_exceeded';

export function statusKey(ownerUserId: string, documentId: string): string {
  return `${ownerUserId}:${documentId}`;
}

export const ENRICHMENT_STATUS_TTL_MS = 30 * 60 * 1000;

export interface EnrichmentQueueOptions {
  llm: LlmClient;
  /** 每日额度；缺省不限制 */
  quota?: EnrichmentQuota;
  backend: { updateDream(ownerUserId: string, documentId: string, patch: DreamWrite): Promise<unknown> };
  /** 默认 Date.now */
  now?: () => number;
  /** 瞬时 LLM 错误的额外重试次数，默认 2 */
  maxRetries?: number;
  /** 重试间隔毫秒，默认 500 * 2^n */
  retryDelayMs?: number;
  /** 单次 LLM 调用超时毫秒，默认 60000 */
  llmTimeoutMs?: number;
}

export class EnrichmentQueue {
  private readonly jobs: EnrichmentJob[] = [];
  private readonly states = new Map<string, EnrichmentState & { at: number }>();
  private running = false;
  private idleResolvers: Array<() => void> = [];
  private readonly now: () => number;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly llmTimeoutMs: number;

  constructor(private readonly opts: EnrichmentQueueOptions) {
    this.now = opts.now ?? Date.now;
    this.maxRetries = opts.maxRetries ?? 2;
    this.retryDelayMs = opts.retryDelayMs ?? 500;
    this.llmTimeoutMs = opts.llmTimeoutMs ?? 60_000;
  }

  /** 入队并置为 pending；立即返回。同一 owner+documentId 已在排队时不重复入队；pending 条目不入队。 */
  enqueue(job: EnrichmentJob): void {
    if (job.status === 'pending') return;
    const key = statusKey(job.ownerUserId, job.documentId);
    if (this.jobs.some((j) => statusKey(j.ownerUserId, j.documentId) === key)) return;
    this.setState(key, { status: 'pending' });
    this.jobs.push(job);
    if (!this.running) void this.run();
  }

  /** 查询状态；超过 30 分钟的记录视为不存在（返回 undefined）。 */
  getStatus(ownerUserId: string, documentId: string): EnrichmentState | undefined {
    this.sweep();
    const s = this.states.get(statusKey(ownerUserId, documentId));
    if (!s) return undefined;
    return s.error !== undefined ? { status: s.status, error: s.error } : { status: s.status };
  }

  get size(): number {
    return this.jobs.length;
  }

  /** 等待队列排空（含正在处理的任务），最多 timeoutMs。 */
  async drain(timeoutMs = 60_000): Promise<void> {
    if (!this.running && this.jobs.length === 0) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      new Promise<void>((resolve) => this.idleResolvers.push(resolve)),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
    if (timer) clearTimeout(timer);
  }

  private setState(key: string, s: EnrichmentState): void {
    this.states.set(key, { ...s, at: this.now() });
  }

  private sweep(): void {
    const cutoff = this.now() - ENRICHMENT_STATUS_TTL_MS;
    for (const [id, s] of this.states) {
      if (s.at <= cutoff && s.status !== 'pending') this.states.delete(id);
    }
  }

  private async run(): Promise<void> {
    this.running = true;
    try {
      while (this.jobs.length > 0) {
        const job = this.jobs.shift()!;
        await this.process(job);
      }
    } finally {
      this.running = false;
      const rs = this.idleResolvers;
      this.idleResolvers = [];
      for (const r of rs) r();
    }
  }

  private async enrichWithRetry(rawContent: string, entryType: EntryType = 'dream'): Promise<DreamEnrichment> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await enrichDream(this.opts.llm, rawContent, {
          signal: AbortSignal.timeout(this.llmTimeoutMs),
        }, entryType);
      } catch (err) {
        if (!(err instanceof LlmTransientError) || attempt >= this.maxRetries) throw err;
        await new Promise((r) => setTimeout(r, this.retryDelayMs * 2 ** attempt));
      }
    }
  }

  private async process(job: EnrichmentJob): Promise<void> {
    const entryType = job.entryType ?? 'dream';
    const key = statusKey(job.ownerUserId, job.documentId);
    const logCtx = { userId: job.ownerUserId, entryType, documentId: job.documentId };

    if (this.opts.quota) {
      let allowed: boolean;
      try {
        allowed = await this.opts.quota.tryConsume(job.ownerUserId);
      } catch (err) {
        logger.warn('额度检查失败，跳过加工', undefined, { ...logCtx, reason: (err as Error).message });
        this.setState(key, { status: 'failed', error: 'enrichment_failed' });
        return;
      }
      if (!allowed) {
        logger.info('额度已用尽，跳过加工（quota skip）', undefined, { ...logCtx, quotaSkip: true });
        this.setState(key, { status: 'failed', error: QUOTA_EXCEEDED });
        try {
          await this.opts.backend.updateDream(job.ownerUserId, job.documentId, {
            aiProcessed: false,
            enrichmentError: QUOTA_EXCEEDED,
          });
        } catch (err) {
          logger.warn('额度跳过标记回写失败', undefined, { ...logCtx, reason: (err as Error).message });
        }
        return;
      }
    }

    let enrichment: DreamEnrichment;
    try {
      enrichment = await this.enrichWithRetry(job.rawContent, entryType);
    } catch (err) {
      logger.warn('加工失败，保留原文', undefined, { ...logCtx, reason: (err as Error).message });
      this.setState(key, { status: 'failed', error: 'enrichment_failed' });
      return;
    }

    const patch: DreamWrite = {
      title: enrichment.title,
      summary: enrichment.summary,
      keywords: enrichment.keywords,
      emotion: enrichment.emotion,
      emotionScore: enrichment.emotionScore,
      ...(entryType === 'dream' && enrichment.clarity !== undefined ? { clarity: enrichment.clarity } : {}),
      aiProcessed: true,
      enrichmentError: null,
    };
    try {
      await this.opts.backend.updateDream(job.ownerUserId, job.documentId, patch);
      this.setState(key, { status: 'done' });
    } catch (err) {
      logger.error('加工回写失败，保留原文', undefined, { ...logCtx, reason: (err as Error).message });
      this.setState(key, { status: 'failed', error: 'writeback_failed' });
    }
  }
}
