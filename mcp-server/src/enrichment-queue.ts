import { logger } from './logger.js';
import type { StrapiClient, DreamEnrichmentPatch } from './strapi-client.js';
import type { LlmProcessor } from './llm-processor.js';
import type { EntryType } from './enrichment-rules.js';
import type { QuotaTracker } from './quota-tracker.js';

/** 加工额度用尽时写入条目的 enrichmentError 值 */
export const QUOTA_EXCEEDED = 'quota_exceeded';

/** 一条待加工任务：已落库且已确认的条目，待 LLM 加工后回写。队列跨用户共享，owner 随任务携带。 */
export interface EnrichmentJob {
  documentId: string;
  rawContent: string;
  entryType: EntryType;
  /** 条目所属 User 的 documentId */
  ownerUserId: string;
}

/**
 * 后台加工队列（跨用户共享，单 worker 串行消费，避免并发压垮 LLM 代理）。
 *
 * 对每条任务：先按任务的 owner 检查 QuotaTracker 额度；
 *   额度用尽 → 不调用 LLM，保持 aiProcessed=false，写入 enrichmentError=quota_exceeded；
 *   否则 LLM 加工（内部已带重试）→ 成功则计一次加工并按类型回写、置 aiProcessed=true。
 * 加工失败不影响已保存的原文，记录保持 aiProcessed=false。
 * 日志只含 User id、类型与 documentId，不输出 rawContent。
 */
export class EnrichmentQueue {
  private readonly jobs: EnrichmentJob[] = [];
  private running = false;
  /** 当前排空 Promise，便于进程退出时 await */
  private idleResolvers: Array<() => void> = [];

  constructor(
    private readonly strapi: StrapiClient,
    private readonly llm: LlmProcessor,
    private readonly quota: QuotaTracker
  ) {}

  /**
   * 开机补偿扫描：由 Backend 一次性返回所有 owner 下 status=confirmed 且 aiProcessed=false 的条目
   * （每条自带 owner），逐条重新入队；pending 条目不会被选中（需求 11.9）。
   * 额度在加工时按各条目的 owner 分别检查并计数。
   * 查询失败不抛出（不阻断启动），仅记录日志。
   */
  async recover(): Promise<number> {
    try {
      const pending = await this.strapi.listUnprocessedConfirmed();
      if (pending.length === 0) {
        logger.info('补偿扫描：没有待加工的条目');
        return 0;
      }
      logger.info(`补偿扫描：发现 ${pending.length} 条待加工条目，重新入队`);
      for (const e of pending) {
        this.enqueue({
          documentId: e.documentId,
          rawContent: e.rawContent,
          entryType: e.entryType ?? 'dream',
          ownerUserId: e.ownerUserId,
        });
      }
      return pending.length;
    } catch (err) {
      logger.error('补偿扫描失败（不影响正常服务）：', (err as Error).message);
      return 0;
    }
  }

  /** 入队一条加工任务，立即返回（不阻塞调用方） */
  enqueue(job: EnrichmentJob): void {
    this.jobs.push(job);
    logger.info(`加工任务入队：user=${job.ownerUserId} type=${job.entryType} documentId=${job.documentId}，当前队列长度=${this.jobs.length}`);
    if (!this.running) {
      void this.run();
    }
  }

  /** 队列当前长度 */
  get size(): number {
    return this.jobs.length;
  }

  /** 等待队列排空（含正在处理的任务）。用于进程优雅退出。 */
  async drain(timeoutMs = 60000): Promise<void> {
    if (!this.running && this.jobs.length === 0) return;
    await Promise.race([
      new Promise<void>((resolve) => this.idleResolvers.push(resolve)),
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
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
      const resolvers = this.idleResolvers;
      this.idleResolvers = [];
      for (const r of resolvers) r();
    }
  }

  private async process(job: EnrichmentJob): Promise<void> {
    const tag = `user=${job.ownerUserId} type=${job.entryType} documentId=${job.documentId}`;
    try {
      if (!(await this.quota.canEnrich(job.ownerUserId))) {
        await this.strapi.updateDream(job.ownerUserId, job.documentId, {
          aiProcessed: false,
          enrichmentError: QUOTA_EXCEEDED,
        });
        logger.warn(`加工额度已用尽，跳过 LLM：${tag}`);
        return;
      }
      const enrichment = await this.llm.enrich(job.rawContent, job.entryType);
      if (!enrichment) {
        // enrich 内部已重试并降级；保持原文记录不变
        logger.warn(`加工未产出结果，保留原文：${tag}`);
        return;
      }
      await this.quota.recordEnrichment(job.ownerUserId);
      const patch: DreamEnrichmentPatch = {
        title: enrichment.title,
        summary: enrichment.summary,
        keywords: enrichment.keywords,
        emotion: enrichment.emotion,
        emotionScore: enrichment.emotionScore,
        aiProcessed: true,
        enrichmentError: null,
      };
      // clarity 仅 dream 回写，mood/diary 不写
      if (job.entryType === 'dream' && enrichment.clarity !== undefined) {
        patch.clarity = enrichment.clarity;
      }
      await this.strapi.updateDream(job.ownerUserId, job.documentId, patch);
      logger.info(`加工完成并回写：${tag}`);
    } catch (err) {
      // 回写失败也不应中断队列；原文已安全保存
      logger.error(`加工回写失败：${tag}：${(err as Error).message}`);
    }
  }
}
