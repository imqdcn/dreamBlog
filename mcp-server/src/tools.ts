import { z } from 'zod';
import { StrapiClient, type DreamRecord, type EntryView } from './strapi-client.js';
import { EnrichmentQueue } from './enrichment-queue.js';
import { logger } from './logger.js';
import { TRIGGER_GUIDANCE, buildRecordEntryDescription } from './trigger-guidance.js';
import { QuotaTracker } from './quota-tracker.js';
import { deriveEntryStatus, type EntryType } from './tools/entry-status.js';
import { isPendingCapReached } from './tools/limits.js';
import { findDuplicate, DEDUPE_WINDOW_MS, type DedupeRecord } from './tools/dedupe.js';
import { buildLogEntry, type LogResult } from './logging.js';

/** MCP 工具的 JSON Schema 定义（供 tools/list 返回给小智端） */
export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    name: 'echo',
    description: '测试工具：原样返回传入的文本，用于验证 MCP 接入点连通性。',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '要回显的文本' },
      },
      required: ['text'],
    },
  },
  {
    name: 'record_dream',
    description:
      '记录一段梦境。当用户说出类似「帮我记录一个梦」「我做了个梦」并口述梦境内容时调用。' +
      '系统会用 AI 自动生成标题、摘要、关键词与情绪分析，并保存到梦境日记中。' +
      '仅用于用户明确口述梦境的场景；情绪或日记内容不明确时，请改用 record_entry。',
    inputSchema: {
      type: 'object',
      properties: {
        content: {
          type: 'string',
          description: '用户口述的完整梦境内容',
        },
        dreamedAt: {
          type: 'string',
          description: '可选，梦境发生的时间（ISO 8601）。不传则使用当前时间。',
        },
      },
      required: ['content'],
    },
  },
  {
    name: 'record_entry',
    description: buildRecordEntryDescription(TRIGGER_GUIDANCE),
    inputSchema: {
      type: 'object',
      properties: {
        content: { type: 'string', description: '用户口述的原话，1-10000 字符' },
        type: { type: 'string', enum: ['dream', 'mood', 'diary'], description: '记录类型' },
        dreamedAt: { type: 'string', description: '可选，发生时间（ISO 8601）' },
        confirmed: {
          type: 'boolean',
          description: '仅当用户明确要求记录时才设为 true，默认 false',
        },
      },
      required: ['content', 'type'],
    },
  },
  {
    name: 'confirm_entry',
    description:
      '确认一条待确认（pending）的记录。可选传入 entryId 指定记录，可选传入 type 纠正类型；不传 entryId 则确认最近一条。',
    inputSchema: {
      type: 'object',
      properties: {
        entryId: { type: 'string', description: '可选，待确认记录的标识' },
        type: { type: 'string', enum: ['dream', 'mood', 'diary'], description: '可选，纠正后的类型' },
      },
    },
  },
  {
    name: 'discard_entry',
    description:
      '丢弃一条待确认（pending）的记录。可选传入 entryId 指定记录；不传则丢弃最近一条。',
    inputSchema: {
      type: 'object',
      properties: {
        entryId: { type: 'string', description: '可选，待确认记录的标识' },
      },
    },
  },
];

const echoArgs = z.object({ text: z.string() });
const recordDreamArgs = z.object({
  content: z.string().min(1, '梦境内容不能为空'),
  dreamedAt: z.string().optional(),
});

const recordEntryArgs = z.object({
  content: z.string().trim().min(1, '内容不能为空').max(10000, '内容不能超过 10000 字'),
  type: z.enum(['dream', 'mood', 'diary']),
  dreamedAt: z.string().optional(),
  confirmed: z.boolean().optional().default(false),
});

const confirmEntryArgs = z.object({
  entryId: z.string().trim().min(1).optional(),
  type: z.enum(['dream', 'mood', 'diary']).optional(),
});
const discardEntryArgs = z.object({
  entryId: z.string().trim().min(1).optional(),
});

const NO_PENDING_TEXT = '没有待确认的记录';
/** 记录不存在、不属于该用户、不是 pending 三种情况统一文案（需求 11.7） */
const ENTRY_NOT_FOUND_TEXT = '未找到这条待确认记录';

const TYPE_LABELS: Record<EntryType, string> = { dream: '梦境', mood: '心情', diary: '日记' };
const RATE_LIMITED_TEXT = '记录过于频繁，请稍后再试';
const PENDING_CAP_TEXT = '待确认记录已达上限，请先确认或丢弃已有记录';
const QUOTA_USED_UP_TEXT = '今天的整理额度已用完，内容已保存。';
const PREVIEW_CHARS = 20;

function errorResult(text: string): ToolResult {
  return { content: [{ type: 'text', text }], isError: true };
}

/** 工具调用的返回（MCP content 块） */
export interface ToolResult {
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
}

/** 每个 Device_Connection 的调用上下文 */
export interface ToolContext {
  ownerUserId: string;
  bindingId: string;
}

/**
 * 工具处理器：持有 Strapi 客户端与后台加工队列，负责执行具体工具逻辑。
 */
export class ToolHandlers {
  constructor(
    private readonly strapi: StrapiClient,
    private readonly queue: EnrichmentQueue,
    /** 连接上下文：owner 来自 Device_Binding，绝不从工具参数读取 */
    private readonly ctx: ToolContext,
    /** 每日加工额度与 60 分钟调用频率窗口 */
    private readonly quota: QuotaTracker
  ) {}

  /** 同一 Device_Binding 的 60 秒去重记录（需求 11.15） */
  private readonly recent: Array<DedupeRecord & { text: string }> = [];

  private get ownerDocumentId(): string {
    return this.ctx.ownerUserId;
  }

  async call(name: string, rawArgs: unknown): Promise<ToolResult> {
    switch (name) {
      case 'echo':
        return this.echo(rawArgs);
      case 'record_dream':
        return this.recordDream(rawArgs);
      case 'record_entry':
        return this.recordEntry(rawArgs);
      case 'confirm_entry':
        return this.confirmEntry(rawArgs);
      case 'discard_entry':
        return this.discardEntry(rawArgs);
      default:
        return {
          content: [{ type: 'text', text: `未知工具：${name}` }],
          isError: true,
        };
    }
  }

  private echo(rawArgs: unknown): ToolResult {
    const { text } = echoArgs.parse(rawArgs);
    logger.info('echo 工具被调用：', text);
    return { content: [{ type: 'text', text }] };
  }

  private async recordDream(rawArgs: unknown): Promise<ToolResult> {
    const args = recordDreamArgs.parse(rawArgs);
    logger.info('record_dream 工具被调用，内容长度：', args.content.length);

    // 0. 计入 60 分钟调用窗口（需求 13.7、13.8）
    try {
      if (!(await this.quota.tryAcquireCall(this.ownerDocumentId))) {
        this.logCall('record_dream', 'dream', { errorCode: 'rate_limited' });
        return errorResult(RATE_LIMITED_TEXT);
      }
    } catch (err) {
      logger.error('record_dream 读取调用窗口失败：', (err as Error).message);
      this.logCall('record_dream', 'dream', { errorCode: 'quota_unavailable' });
      return errorResult('抱歉，刚才记录梦境时出了点问题，请稍后再试一次。');
    }

    // 1. 先把原文落库（aiProcessed=false），保证快速响应、绝不丢记录
    const record: DreamRecord = {
      rawContent: args.content,
      dreamedAt: args.dreamedAt ?? new Date().toISOString(),
      source: 'xiaozhi',
      aiProcessed: false,
    };

    let created: { id: number; documentId?: string };
    try {
      created = await this.strapi.createDream(this.ownerDocumentId, record);
    } catch (err) {
      logger.error('record_dream 写入失败：', (err as Error).message);
      return {
        content: [{ type: 'text', text: '抱歉，刚才记录梦境时出了点问题，请稍后再试一次。' }],
        isError: true,
      };
    }

    // 2. 把 LLM 加工排入后台队列，不阻塞本次回话
    if (created.documentId) {
      this.queue.enqueue({
        documentId: created.documentId,
        rawContent: args.content,
        entryType: 'dream',
        ownerUserId: this.ownerDocumentId,
      });
    } else {
      // 没拿到 documentId 则无法回写，跳过加工（极少见）
      logger.warn(`record_dream 未获得 documentId，跳过后台加工：id=${created.id}`);
    }

    // 3. 立即回话。加工结果稍后在日记里自动补全。
    logger.info(`record_dream 已落库：id=${created.id}，加工转入后台`);
    return {
      content: [
        {
          type: 'text',
          text:
            '已经帮你记下这段梦了，稍后会自动整理好标题和摘要。' +
            ((await this.isQuotaExhausted()) ? QUOTA_USED_UP_TEXT : ''),
        },
      ],
    };
  }

  /** 今日加工额度是否已用尽；读取失败时按未用尽处理（不影响保存） */
  private async isQuotaExhausted(): Promise<boolean> {
    try {
      return !(await this.quota.canEnrich(this.ownerDocumentId));
    } catch {
      return false;
    }
  }

  /** 日志不含 content（需求 8.10） */
  private logCall(tool: string, type: string | undefined, result: LogResult): void {
    logger.info(
      `${tool} 调用`,
      buildLogEntry({ tool, type, bindingId: this.ctx.bindingId, result })
    );
  }

  /**
   * confirm_entry / discard_entry 共用：计入调用窗口并解析目标 Pending_Entry。
   * 返回 { error } 表示已构造好的失败结果。
   */
  private async resolvePending(
    tool: string,
    entryId: string | undefined,
    logType: string | undefined
  ): Promise<{ error: ToolResult } | { entry: EntryView }> {
    const owner = this.ownerDocumentId;
    if (typeof owner !== 'string' || owner.length === 0) {
      this.logCall(tool, logType, { errorCode: 'unknown_owner' });
      return { error: errorResult('无法确定记录归属，未做任何修改') };
    }
    try {
      if (!(await this.quota.tryAcquireCall(owner))) {
        this.logCall(tool, logType, { errorCode: 'rate_limited' });
        return { error: errorResult(RATE_LIMITED_TEXT) };
      }
    } catch (err) {
      logger.error(`${tool} 读取调用窗口失败：`, (err as Error).message);
      this.logCall(tool, logType, { errorCode: 'quota_unavailable' });
      return { error: errorResult('抱歉，刚才操作时出了点问题，请稍后再试一次。') };
    }
    let entry: EntryView | null;
    try {
      entry = entryId
        ? await this.strapi.getPendingEntry(owner, entryId)
        : await this.strapi.getLatestPendingEntry(owner);
    } catch (err) {
      logger.error(`${tool} 查询待确认记录失败：`, (err as Error).message);
      this.logCall(tool, logType, { errorCode: 'backend_error' });
      return { error: errorResult('抱歉，刚才操作时出了点问题，请稍后再试一次。') };
    }
    if (!entry) {
      this.logCall(tool, logType, { errorCode: entryId ? 'not_found' : 'no_pending' });
      return { error: errorResult(entryId ? ENTRY_NOT_FOUND_TEXT : NO_PENDING_TEXT) };
    }
    return { entry };
  }

  private async confirmEntry(rawArgs: unknown): Promise<ToolResult> {
    const args = confirmEntryArgs.parse(rawArgs ?? {});
    const owner = this.ownerDocumentId;
    const resolved = await this.resolvePending('confirm_entry', args.entryId, args.type);
    if ('error' in resolved) return resolved.error;
    const entry = resolved.entry;
    const type: EntryType = args.type ?? entry.entryType ?? 'dream';

    try {
      await this.strapi.updateDream(owner, entry.documentId, {
        status: 'confirmed',
        ...(args.type ? { entryType: args.type } : {}),
      });
    } catch (err) {
      logger.error('confirm_entry 更新失败：', (err as Error).message);
      this.logCall('confirm_entry', type, { entryId: entry.documentId, errorCode: 'backend_error' });
      return errorResult('抱歉，刚才操作时出了点问题，请稍后再试一次。');
    }

    // 按（可能被纠正的）新类型入队（需求 11.4、11.5）
    this.queue.enqueue({
      documentId: entry.documentId,
      rawContent: entry.rawContent,
      entryType: type,
      ownerUserId: owner,
    });

    let text = `已确认并记为${TYPE_LABELS[type]}。`;
    if (await this.isQuotaExhausted()) text += QUOTA_USED_UP_TEXT;
    this.logCall('confirm_entry', type, { status: 'confirmed', entryId: entry.documentId });
    return { content: [{ type: 'text', text }] };
  }

  private async discardEntry(rawArgs: unknown): Promise<ToolResult> {
    const args = discardEntryArgs.parse(rawArgs ?? {});
    const owner = this.ownerDocumentId;
    const resolved = await this.resolvePending('discard_entry', args.entryId, undefined);
    if ('error' in resolved) return resolved.error;
    const entry = resolved.entry;

    try {
      await this.strapi.deleteDream(owner, entry.documentId);
    } catch (err) {
      logger.error('discard_entry 删除失败：', (err as Error).message);
      this.logCall('discard_entry', entry.entryType, { entryId: entry.documentId, errorCode: 'backend_error' });
      return errorResult('抱歉，刚才操作时出了点问题，请稍后再试一次。');
    }
    this.logCall('discard_entry', entry.entryType, { status: 'discarded', entryId: entry.documentId });
    return { content: [{ type: 'text', text: '已丢弃这条待确认记录。' }] };
  }

  private async recordEntry(rawArgs: unknown): Promise<ToolResult> {
    const args = recordEntryArgs.parse(rawArgs);
    const owner = this.ownerDocumentId;
    const type = args.type;
    const label = TYPE_LABELS[type];

    // 0. owner 必须已知（需求 10.11）
    if (typeof owner !== 'string' || owner.length === 0) {
      this.logCall('record_entry', type, { errorCode: 'unknown_owner' });
      return errorResult('无法确定记录归属，未创建记录');
    }

    // 1. 频率限制（需求 13.7、13.8）
    try {
      if (!(await this.quota.tryAcquireCall(owner))) {
        this.logCall('record_entry', type, { errorCode: 'rate_limited' });
        return errorResult(RATE_LIMITED_TEXT);
      }
    } catch (err) {
      logger.error('record_entry 读取调用窗口失败：', (err as Error).message);
      this.logCall('record_entry', type, { errorCode: 'quota_unavailable' });
      return errorResult('抱歉，刚才记录时出了点问题，请稍后再试一次。');
    }

    // 2. 60 秒去重（需求 11.15）：返回已有条目的确认文案，不创建新条目
    const now = Date.now();
    for (let i = this.recent.length - 1; i >= 0; i -= 1) {
      if (now - this.recent[i].at > DEDUPE_WINDOW_MS) this.recent.splice(i, 1);
    }
    const dup = findDuplicate(this.recent, { bindingId: this.ctx.bindingId, type, content: args.content, at: now });
    if (dup) {
      this.logCall('record_entry', type, { errorCode: 'duplicate' });
      return { content: [{ type: 'text', text: dup.text }] };
    }

    const status = deriveEntryStatus(type, args.confirmed);

    // 3. pending 数量上限（需求 13.9、13.10）：仅在将创建 pending 时检查
    if (status === 'pending') {
      try {
        if (isPendingCapReached(await this.strapi.countPendingEntries(owner))) {
          this.logCall('record_entry', type, { errorCode: 'pending_cap' });
          return errorResult(PENDING_CAP_TEXT);
        }
      } catch (err) {
        logger.error('record_entry 查询待确认数量失败：', (err as Error).message);
        this.logCall('record_entry', type, { errorCode: 'backend_error' });
        return errorResult('抱歉，刚才记录时出了点问题，请稍后再试一次。');
      }
    }

    // 4. 落库（Backend 内部已重试，共 3 次尝试；失败不入队，需求 8.8）
    let created: { id: number; documentId?: string };
    try {
      created = await this.strapi.createDream(owner, {
        rawContent: args.content,
        dreamedAt: args.dreamedAt ?? new Date().toISOString(),
        source: 'xiaozhi',
        aiProcessed: false,
        entryType: type,
        status,
      });
    } catch (err) {
      logger.error('record_entry 写入失败：', (err as Error).message);
      this.logCall('record_entry', type, { status, errorCode: 'backend_error' });
      return errorResult('抱歉，刚才记录时出了点问题，请稍后再试一次。');
    }
    const entryId = created.documentId ?? String(created.id);

    // 5. 仅 confirmed 入队（需求 11.9）；入队是同步内存操作，不等待 LLM
    let text: string;
    if (status === 'pending') {
      text = `是否记录为${label}？已暂存这条记录，标识 ${entryId}。`;
    } else {
      if (created.documentId) {
        this.queue.enqueue({
          documentId: created.documentId,
          rawContent: args.content,
          entryType: type,
          ownerUserId: owner,
        });
      } else {
        logger.warn(`record_entry 未获得 documentId，跳过后台加工：id=${created.id}`);
      }
      const chars = Array.from(args.content);
      const preview = chars.slice(0, PREVIEW_CHARS).join('') + (chars.length > PREVIEW_CHARS ? '…' : '');
      text = `已记为${label}：${preview}`;
      if (await this.isQuotaExhausted()) text += QUOTA_USED_UP_TEXT;
    }

    this.recent.push({ bindingId: this.ctx.bindingId, type, content: args.content, at: now, text });
    this.logCall('record_entry', type, { status, entryId });
    return { content: [{ type: 'text', text }] };
  }
}
