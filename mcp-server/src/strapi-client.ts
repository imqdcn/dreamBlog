import { logger } from './logger.js';
import type { EntryType } from './enrichment-rules.js';

export type EntryStatus = 'pending' | 'confirmed';

/** 写入 Strapi 的梦境记录字段（与 backend 的 dream schema 对应；owner 由客户端方法参数注入） */
export interface DreamRecord {
  rawContent: string;
  title?: string;
  summary?: string;
  keywords?: string[];
  emotion?: string;
  emotionScore?: number;
  clarity?: number;
  dreamedAt?: string;
  aiProcessed?: boolean;
  source?: string;
  entryType?: EntryType;
  status?: EntryStatus;
  enrichmentError?: string | null;
}

/** 回写字段（部分更新）。不含 owner：归属不可经更新修改。 */
export type DreamEnrichmentPatch = Partial<
  Pick<
    DreamRecord,
    | 'title'
    | 'summary'
    | 'keywords'
    | 'emotion'
    | 'emotionScore'
    | 'clarity'
    | 'aiProcessed'
    | 'entryType'
    | 'status'
    | 'enrichmentError'
  >
>;

/** 待加工/待确认条目的最小视图 */
export interface EntryView {
  documentId: string;
  rawContent: string;
  entryType?: EntryType;
}

/** enrichment-quota 记录视图 */
export interface EnrichmentQuotaRecord {
  documentId: string;
  quotaDate: string;
  enrichmentCount: number;
  callTimestamps: number[];
}

export interface EnrichmentQuotaState {
  enrichmentCount: number;
  callTimestamps: number[];
}

export interface StrapiClientOptions {
  baseUrl: string;
  token: string;
  /** 失败重试次数 */
  maxRetries?: number;
  /** 重试基准延迟（毫秒） */
  retryBaseDelayMs?: number;
  /** 注入 fetch，便于测试 */
  fetchImpl?: typeof fetch;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 标记可重试的错误（5xx / 网络） */
class RetryableError extends Error {}

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

interface Json {
  data?: any;
  meta?: { pagination?: { pageCount?: number; total?: number } };
}

/** 所有梦境读写都必须带 owner 的过滤条件键 */
const OWNER_FILTER = 'filters[owner][documentId][$eq]';

function requireOwner(ownerDocumentId: string): void {
  if (typeof ownerDocumentId !== 'string' || ownerDocumentId.length === 0) {
    throw new Error('缺少 ownerDocumentId');
  }
}

/**
 * Strapi REST 客户端（受控版）。所有梦境读写方法都必须传入 ownerDocumentId：
 * 读取总带 `filters[owner][documentId][$eq]`，创建时写入 owner，
 * 更新/删除前先按 owner 校验记录归属（不属于该 owner 视同不存在）。
 * 日志只记录资源名，不输出完整 endpoint（含 baseUrl/ID）。
 */
export class StrapiClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly maxRetries: number;
  private readonly retryBaseDelayMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: StrapiClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/$/, '');
    this.token = opts.token;
    this.maxRetries = opts.maxRetries ?? 2;
    this.retryBaseDelayMs = opts.retryBaseDelayMs ?? 500;
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  /** 创建一条属于 ownerDocumentId 的记录 */
  async createDream(
    ownerDocumentId: string,
    record: DreamRecord
  ): Promise<{ id: number; documentId?: string }> {
    requireOwner(ownerDocumentId);
    const json = await this.request('POST', '/api/dreams', 'dreams', {
      data: { ...record, owner: ownerDocumentId },
    });
    const data = this.requireData(json);
    logger.info(`梦境已写入 Strapi：id=${data.id} documentId=${data.documentId ?? '-'}`);
    return { id: data.id, documentId: data.documentId };
  }

  /** 更新一条记录。先校验归属；不属于该 owner 则抛「不存在」。 */
  async updateDream(
    ownerDocumentId: string,
    documentId: string,
    patch: DreamEnrichmentPatch
  ): Promise<{ id: number; documentId?: string }> {
    requireOwner(ownerDocumentId);
    await this.assertOwned(ownerDocumentId, documentId);
    const json = await this.request(
      'PUT',
      `/api/dreams/${encodeURIComponent(documentId)}`,
      'dreams/:id',
      { data: patch }
    );
    const data = this.requireData(json);
    logger.info(`梦境已更新：documentId=${documentId}`);
    return { id: data.id, documentId: data.documentId };
  }

  /** 删除一条记录。先校验归属；不属于该 owner 则抛「不存在」。 */
  async deleteDream(ownerDocumentId: string, documentId: string): Promise<void> {
    requireOwner(ownerDocumentId);
    await this.assertOwned(ownerDocumentId, documentId);
    await this.request('DELETE', `/api/dreams/${encodeURIComponent(documentId)}`, 'dreams/:id');
    logger.info(`梦境已删除：documentId=${documentId}`);
  }

  /** 按 documentId 取 owner 名下 status=pending 的记录；不存在/非本人/非 pending 一律返回 null */
  async getPendingEntry(ownerDocumentId: string, documentId: string): Promise<EntryView | null> {
    requireOwner(ownerDocumentId);
    const items = await this.queryEntries(ownerDocumentId, {
      'filters[documentId][$eq]': documentId,
      'filters[status][$eq]': 'pending',
      'pagination[pageSize]': '1',
    });
    return items[0] ?? null;
  }

  /** owner 名下最新的 pending 记录，没有则 null */
  async getLatestPendingEntry(ownerDocumentId: string): Promise<EntryView | null> {
    requireOwner(ownerDocumentId);
    const items = await this.queryEntries(ownerDocumentId, {
      'filters[status][$eq]': 'pending',
      sort: 'createdAt:desc',
      'pagination[pageSize]': '1',
    });
    return items[0] ?? null;
  }

  /** owner 名下 pending 记录总数 */
  async countPendingEntries(ownerDocumentId: string): Promise<number> {
    requireOwner(ownerDocumentId);
    const qs = new URLSearchParams({
      [OWNER_FILTER]: ownerDocumentId,
      'filters[status][$eq]': 'pending',
      'fields[0]': 'documentId',
      'pagination[page]': '1',
      'pagination[pageSize]': '1',
      'pagination[withCount]': 'true',
    });
    const json = await this.request('GET', `/api/dreams?${qs.toString()}`, 'dreams');
    return json.meta?.pagination?.total ?? 0;
  }

  /**
   * 跨 owner 的补偿扫描：列出所有 status=confirmed 且 aiProcessed=false 的条目，
   * 并带出各自的 owner documentId（pending 条目不加工，需求 11.9）。分页拉全量。
   */
  async listUnprocessedConfirmed(): Promise<Array<EntryView & { ownerUserId: string }>> {
    const pageSize = 100;
    let page = 1;
    let pageCount = 1;
    const out: Array<EntryView & { ownerUserId: string }> = [];
    do {
      const qs = new URLSearchParams({
        'filters[aiProcessed][$eq]': 'false',
        'filters[status][$eq]': 'confirmed',
        'fields[0]': 'rawContent',
        'fields[1]': 'entryType',
        'populate[owner][fields][0]': 'documentId',
        'pagination[page]': String(page),
        'pagination[pageSize]': String(pageSize),
        sort: 'createdAt:asc',
      });
      const json = await this.request('GET', `/api/dreams?${qs.toString()}`, 'dreams');
      const items = (json.data as any[] | undefined) ?? [];
      for (const it of items) {
        const ownerId = it?.owner?.documentId;
        if (!it?.documentId || typeof ownerId !== 'string' || !ownerId) continue;
        out.push({
          documentId: it.documentId,
          rawContent: it.rawContent ?? '',
          entryType: it.entryType ?? undefined,
          ownerUserId: ownerId,
        });
      }
      pageCount = json.meta?.pagination?.pageCount ?? 1;
      page += 1;
    } while (page <= pageCount);
    return out;
  }

  /** 列出 owner 名下所有 aiProcessed=false 的记录（开机补偿扫描），分页拉全量 */
  async listUnprocessed(ownerDocumentId: string): Promise<EntryView[]> {
    requireOwner(ownerDocumentId);
    const pageSize = 100;
    let page = 1;
    let pageCount = 1;
    const out: EntryView[] = [];
    do {
      const qs = new URLSearchParams({
        [OWNER_FILTER]: ownerDocumentId,
        'filters[aiProcessed][$eq]': 'false',
        'fields[0]': 'rawContent',
        'fields[1]': 'entryType',
        'pagination[page]': String(page),
        'pagination[pageSize]': String(pageSize),
        sort: 'createdAt:asc',
      });
      const json = await this.request('GET', `/api/dreams?${qs.toString()}`, 'dreams');
      out.push(...this.toEntryViews(json));
      pageCount = json.meta?.pagination?.pageCount ?? 1;
      page += 1;
    } while (page <= pageCount);
    return out;
  }

  /** 按用户名解析 Legacy_Owner 的 documentId；找不到返回 null */
  async resolveOwnerByUsername(username: string): Promise<{ documentId: string; id?: number } | null> {
    const qs = new URLSearchParams({ 'filters[username][$eq]': username });
    // users-permissions 的 /api/users 直接返回数组（无 data 包裹）
    const json = (await this.request('GET', `/api/users?${qs.toString()}`, 'users')) as unknown;
    const list = Array.isArray(json) ? json : ((json as Json).data as unknown[] | undefined) ?? [];
    const u = list[0] as { documentId?: string; id?: number } | undefined;
    return u?.documentId ? { documentId: u.documentId, id: u.id } : null;
  }

  /** 读取 owner 某日的加工额度记录；不存在返回 null */
  async getEnrichmentQuota(
    ownerDocumentId: string,
    quotaDate: string
  ): Promise<EnrichmentQuotaRecord | null> {
    requireOwner(ownerDocumentId);
    const qs = new URLSearchParams({
      [OWNER_FILTER]: ownerDocumentId,
      'filters[quotaDate][$eq]': quotaDate,
      'pagination[pageSize]': '1',
    });
    const json = await this.request('GET', `/api/enrichment-quotas?${qs.toString()}`, 'enrichment-quotas');
    const item = (json.data as any[] | undefined)?.[0];
    if (!item?.documentId) return null;
    return {
      documentId: item.documentId,
      quotaDate: item.quotaDate ?? quotaDate,
      enrichmentCount: Number(item.enrichmentCount ?? 0),
      callTimestamps: Array.isArray(item.callTimestamps)
        ? item.callTimestamps.filter((t: unknown): t is number => typeof t === 'number')
        : [],
    };
  }

  /** 写入（不存在则创建，存在则更新）owner 某日的加工额度记录 */
  async saveEnrichmentQuota(
    ownerDocumentId: string,
    quotaDate: string,
    state: EnrichmentQuotaState
  ): Promise<void> {
    requireOwner(ownerDocumentId);
    const existing = await this.getEnrichmentQuota(ownerDocumentId, quotaDate);
    if (existing) {
      await this.request(
        'PUT',
        `/api/enrichment-quotas/${encodeURIComponent(existing.documentId)}`,
        'enrichment-quotas/:id',
        { data: state }
      );
    } else {
      await this.request('POST', '/api/enrichment-quotas', 'enrichment-quotas', {
        data: { ...state, quotaDate, owner: ownerDocumentId },
      });
    }
  }

  /** 健康检查：能否访问 Strapi（不校验业务数据） */
  async ping(): Promise<boolean> {
    try {
      const res = await this.fetchImpl(`${this.baseUrl}/api/dreams?pagination[pageSize]=1`, {
        headers: { Authorization: `Bearer ${this.token}` },
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  private async queryEntries(
    ownerDocumentId: string,
    params: Record<string, string>
  ): Promise<EntryView[]> {
    const qs = new URLSearchParams({
      [OWNER_FILTER]: ownerDocumentId,
      'fields[0]': 'rawContent',
      'fields[1]': 'entryType',
      ...params,
    });
    const json = await this.request('GET', `/api/dreams?${qs.toString()}`, 'dreams');
    return this.toEntryViews(json);
  }

  private toEntryViews(json: Json): EntryView[] {
    const out: EntryView[] = [];
    for (const item of (json.data as any[] | undefined) ?? []) {
      if (item.documentId && item.rawContent) {
        out.push({
          documentId: item.documentId,
          rawContent: item.rawContent,
          ...(item.entryType ? { entryType: item.entryType as EntryType } : {}),
        });
      }
    }
    return out;
  }

  /** 校验 documentId 属于 owner，否则按「不存在」处理 */
  private async assertOwned(ownerDocumentId: string, documentId: string): Promise<void> {
    const qs = new URLSearchParams({
      [OWNER_FILTER]: ownerDocumentId,
      'filters[documentId][$eq]': documentId,
      'fields[0]': 'documentId',
      'pagination[pageSize]': '1',
    });
    const json = await this.request('GET', `/api/dreams?${qs.toString()}`, 'dreams');
    if (!((json.data as unknown[] | undefined)?.length)) {
      throw new Error('Strapi 返回 404：记录不存在');
    }
  }

  private requireData(json: Json): { id: number; documentId?: string } {
    const data = json.data as { id: number; documentId?: string } | undefined;
    if (!data) throw new Error('Strapi 返回体缺少 data 字段');
    return data;
  }

  /**
   * 通用请求 + 指数退避重试。4xx 不重试，5xx 与网络错误（TypeError）可重试。
   * `label` 是脱敏后的资源名，仅用于日志/错误信息（不含 baseUrl、ID、查询串）。
   */
  private async request(
    method: Method,
    path: string,
    label: string,
    payload?: unknown
  ): Promise<Json> {
    const url = `${this.baseUrl}${path}`;
    const body = payload === undefined ? undefined : JSON.stringify(payload);

    let lastErr: Error | undefined;
    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      try {
        const res = await this.fetchImpl(url, {
          method,
          headers: {
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            Authorization: `Bearer ${this.token}`,
          },
          ...(body !== undefined ? { body } : {}),
        });

        if (!res.ok) {
          const text = await res.text().catch(() => '');
          if (res.status >= 400 && res.status < 500) {
            throw new Error(`Strapi 返回 ${res.status}：${text.slice(0, 300)}`);
          }
          throw new RetryableError(`Strapi 返回 ${res.status}：${text.slice(0, 300)}`);
        }
        if (res.status === 204) return {};
        const text = await res.text();
        return text ? (JSON.parse(text) as Json) : {};
      } catch (err) {
        lastErr = err as Error;
        const retryable = err instanceof RetryableError || err instanceof TypeError;
        if (!retryable || attempt === this.maxRetries) break;
        const delay = this.retryBaseDelayMs * 2 ** attempt;
        logger.warn(
          `${method} ${label} 失败（第 ${attempt + 1} 次），${delay}ms 后重试：${(err as Error).message}`
        );
        await sleep(delay);
      }
    }
    throw new Error(`${method} ${label} 最终失败：${lastErr?.message ?? '未知错误'}`);
  }
}
