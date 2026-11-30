import { logger } from '../logger.js';

/** 梦境写入字段（与 backend 的 dream schema 对应） */
export interface DreamWrite {
  rawContent?: string;
  title?: string;
  summary?: string;
  keywords?: string[];
  emotion?: string;
  emotionScore?: number;
  clarity?: number;
  dreamedAt?: string;
  aiProcessed?: boolean;
  source?: string;
  isFavorite?: boolean;
  tags?: string[];
  entryType?: 'dream' | 'mood' | 'diary';
  status?: 'pending' | 'confirmed';
  enrichmentError?: string | null;
}

export interface StoryWrite {
  title: string;
  content: string;
  style: string;
  tags?: string[];
  /** 来源梦境的 documentId 列表 */
  sourceDreams: string[];
  sourceSnapshot?: Array<{ documentId: string; title: string }>;
}

export interface AgentRunWrite {
  runId: string;
  question: string;
  finalAnswer?: string;
  terminationReason?: string;
  trace?: unknown[];
  promptTokens?: number;
  completionTokens?: number;
  estimatedCost?: number;
  durationMs?: number;
  stepCount?: number;
  model?: string;
  redacted?: boolean;
  usageEstimated?: boolean;
}

/** Backend 设备绑定视图（只含掩码、状态、失败类别） */
export interface DeviceBindingView {
  bound: boolean;
  bindingId?: string;
  endpointMask?: string;
  connectionState?: string;
  failureCategory?: string | null;
  disabled?: boolean;
}

export interface EnrichmentQuotaWrite {
  quotaDate: string;
  enrichmentCount: number;
  callTimestamps: number[];
}

export type EnrichmentQuotaRecord = StrapiEntity<Partial<EnrichmentQuotaWrite>>;

/** Strapi 返回的实体：至少含 id / documentId，其余字段原样透传 */
export type StrapiEntity<T = Record<string, unknown>> = T & { id: number; documentId?: string };

export interface Pagination {
  page: number;
  pageSize: number;
  pageCount: number;
  total: number;
}

export interface StrapiClientOptions {
  baseUrl: string;
  token: string;
  /** Backend device-binding 路由使用的 X-Studio-Service-Token（secrets.serviceToken） */
  serviceToken?: string;
  /** 5xx / 网络错误的重试次数，默认 2 */
  maxRetries?: number;
  /** 重试基准延迟（毫秒），默认 500（500、1000） */
  retryBaseDelayMs?: number;
  /** 单次请求超时（毫秒），默认 10000 */
  timeoutMs?: number;
  /** 注入 fetch，便于测试 */
  fetchImpl?: typeof fetch;
  /** 注入 sleep，便于测试 */
  sleepImpl?: (ms: number) => Promise<void>;
}

/** 4xx 等不可重试的 Strapi 错误，保留状态码 */
export class StrapiError extends Error {
  constructor(
    message: string,
    readonly status?: number
  ) {
    super(message);
    this.name = 'StrapiError';
  }
}

/** 5xx 与网络/超时错误，可重试 */
class RetryableError extends StrapiError {}

const OWNER_FILTER = 'filters[owner][documentId][$eq]';

/** owner 必填：空值直接报错，避免发出无过滤的请求 */
function requireOwnerId(id: unknown): asserts id is string {
  if (typeof id !== 'string' || id.trim() === '') throw new StrapiError('缺少 ownerDocumentId');
}

function documentIdOf(v: unknown): string | null {
  const d = (v as { documentId?: unknown } | null | undefined)?.documentId;
  return typeof d === 'string' && d !== '' ? d : null;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** 列表查询只取摘要字段，不含 trace / finalAnswer */
const RUN_LIST_FIELDS = [
  'runId',
  'question',
  'terminationReason',
  'promptTokens',
  'completionTokens',
  'estimatedCost',
  'durationMs',
  'stepCount',
  'createdAt',
];

/**
 * Studio_Service 使用的 Strapi 写客户端。
 * 所有请求带 Bearer Token 与 10 秒超时；GET/PUT/DELETE 对 5xx 与网络错误重试 2 次
 * （500ms、1000ms），4xx 不重试；createStory / createAgentRun 的 POST 不重试，避免重复记录。
 */
export class StrapiClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly serviceToken: string;
  private readonly maxRetries: number;
  private readonly retryBaseDelayMs: number;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(opts: StrapiClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, '');
    this.token = opts.token;
    this.serviceToken = opts.serviceToken ?? '';
    this.maxRetries = opts.maxRetries ?? 2;
    this.retryBaseDelayMs = opts.retryBaseDelayMs ?? 500;
    this.timeoutMs = opts.timeoutMs ?? 10_000;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.sleep = opts.sleepImpl ?? defaultSleep;
  }

  /** 创建条目（POST，会产生新记录，不重试）；写入 owner。 */
  async createDream(
    ownerDocumentId: string,
    record: DreamWrite & { rawContent: string }
  ): Promise<StrapiEntity> {
    requireOwnerId(ownerDocumentId);
    const json = await this.request(
      'POST',
      '/api/dreams',
      { data: { ...record, owner: ownerDocumentId } },
      false
    );
    return this.entity(json, 'POST /api/dreams');
  }

  /** 更新条目（PUT 幂等，可重试）。先做 owner 过滤读取，不属于该 owner 时抛 404。 */
  async updateDream(ownerDocumentId: string, documentId: string, patch: DreamWrite): Promise<StrapiEntity> {
    await this.assertOwned('dreams', ownerDocumentId, documentId);
    const path = `/api/dreams/${encodeURIComponent(documentId)}`;
    const json = await this.request('PUT', path, { data: patch }, true);
    return this.entity(json, `PUT ${path}`);
  }

  /** 读取单条条目（owner 过滤）；不存在或不属于该 owner 返回 null */
  async getDream(ownerDocumentId: string, documentId: string): Promise<StrapiEntity | null> {
    return this.findOwned('dreams', ownerDocumentId, documentId);
  }

  /**
   * 删除条目（先验证归属，可重试）。pending 与 confirmed 都允许删除。
   * 不存在或不属于该 owner 时返回 false，不区分两者。
   */
  async deleteDream(ownerDocumentId: string, documentId: string): Promise<boolean> {
    if (!(await this.findOwned('dreams', ownerDocumentId, documentId))) return false;
    const path = `/api/dreams/${encodeURIComponent(documentId)}`;
    try {
      await this.request('DELETE', path, undefined, true);
      return true;
    } catch (err) {
      if (err instanceof StrapiError && err.status === 404) return false;
      throw err;
    }
  }

  /** 创建故事（POST，不重试）；写入 owner。 */
  async createStory(ownerDocumentId: string, story: StoryWrite): Promise<StrapiEntity> {
    requireOwnerId(ownerDocumentId);
    const json = await this.request(
      'POST',
      '/api/stories',
      { data: { ...story, owner: ownerDocumentId } },
      false
    );
    return this.entity(json, 'POST /api/stories');
  }

  /** 删除故事（先验证归属）。故事不存在或不属于该 owner 时返回 false。 */
  async deleteStory(ownerDocumentId: string, documentId: string): Promise<boolean> {
    if (!(await this.findOwned('stories', ownerDocumentId, documentId))) return false;
    const path = `/api/stories/${encodeURIComponent(documentId)}`;
    try {
      await this.request('DELETE', path, undefined, true);
      return true;
    } catch (err) {
      if (err instanceof StrapiError && err.status === 404) return false;
      throw err;
    }
  }

  /** 持久化一次 Agent 运行（POST，不重试）；写入 owner。 */
  async createAgentRun(ownerDocumentId: string, record: AgentRunWrite): Promise<StrapiEntity> {
    requireOwnerId(ownerDocumentId);
    const json = await this.request(
      'POST',
      '/api/agent-runs',
      { data: { ...record, owner: ownerDocumentId } },
      false
    );
    return this.entity(json, 'POST /api/agent-runs');
  }

  /** 分页列出该 owner 的运行摘要（按 createdAt 倒序，不含 trace） */
  async listAgentRuns(
    ownerDocumentId: string,
    page = 1,
    pageSize = 50,
    opts: { full?: boolean } = {}
  ): Promise<{ data: Array<StrapiEntity>; pagination: Pagination }> {
    requireOwnerId(ownerDocumentId);
    const qs = new URLSearchParams({
      sort: 'createdAt:desc',
      'pagination[page]': String(page),
      'pagination[pageSize]': String(pageSize),
      [OWNER_FILTER]: ownerDocumentId,
    });
    if (!opts.full) RUN_LIST_FIELDS.forEach((f, i) => qs.set(`fields[${i}]`, f));
    const path = `/api/agent-runs?${qs.toString()}`;
    const json = (await this.request('GET', path, undefined, true)) as {
      data?: Array<StrapiEntity>;
      meta?: { pagination?: Partial<Pagination> };
    };
    const p = json.meta?.pagination ?? {};
    return {
      data: json.data ?? [],
      pagination: {
        page: p.page ?? page,
        pageSize: p.pageSize ?? pageSize,
        pageCount: p.pageCount ?? 1,
        total: p.total ?? json.data?.length ?? 0,
      },
    };
  }

  /** 按 runId 取该 owner 的一条完整运行记录（含 trace）；不存在返回 null */
  async getAgentRun(ownerDocumentId: string, runId: string): Promise<StrapiEntity | null> {
    requireOwnerId(ownerDocumentId);
    const qs = new URLSearchParams({
      'filters[runId][$eq]': runId,
      [OWNER_FILTER]: ownerDocumentId,
      'pagination[pageSize]': '1',
    });
    const path = `/api/agent-runs?${qs.toString()}`;
    const json = (await this.request('GET', path, undefined, true)) as {
      data?: Array<StrapiEntity>;
    };
    return json.data?.[0] ?? null;
  }

  // ---------------------------------------------------------------- 用户解析

  /** 数字 id → documentId（GET /api/users/:id，Strapi Token）；空体 / 204 / 404 → null，不抛错 */
  async resolveUserDocumentId(id: number): Promise<string | null> {
    if (!Number.isInteger(id) || id < 0) return null;
    const path = `/api/users/${id}`;
    try {
      const json = await this.request('GET', path, undefined, true);
      return documentIdOf(json);
    } catch (err) {
      if (err instanceof StrapiError && err.status === 404) return null;
      throw err;
    }
  }

  /** 按用户名查用户 documentId；查不到返回 null */
  async resolveUserByUsername(username: string): Promise<string | null> {
    const qs = new URLSearchParams({ 'filters[username][$eq]': username });
    const json = await this.request('GET', `/api/users?${qs.toString()}`, undefined, true);
    const list = Array.isArray(json) ? json : (json as { data?: unknown } | undefined)?.data;
    return Array.isArray(list) ? documentIdOf(list[0]) : null;
  }

  /** 按用户名查用户的数字 id（用于签发 Backend 兼容 JWT）；查不到返回 null */
  async resolveUserNumericIdByUsername(username: string): Promise<number | null> {
    const qs = new URLSearchParams({ 'filters[username][$eq]': username });
    const json = await this.request('GET', `/api/users?${qs.toString()}`, undefined, true);
    const list = Array.isArray(json) ? json : (json as { data?: unknown } | undefined)?.data;
    const id = Array.isArray(list) ? (list[0] as { id?: unknown } | undefined)?.id : undefined;
    return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? id : null;
  }

  // ---------------------------------------------------------------- 设备绑定（Backend 内部路由）

  /** 查询绑定视图：未绑定为 {bound:false} */
  async getDeviceBinding(ownerUserId: string): Promise<DeviceBindingView> {
    return this.bindingCall('GET', ownerUserId, '', undefined, true);
  }

  /** 创建绑定（POST，不重试） */
  async createDeviceBinding(ownerUserId: string, endpoint: string): Promise<DeviceBindingView> {
    return this.bindingCall('POST', ownerUserId, '', { endpoint }, false);
  }

  /** 更换接入点（PUT，幂等） */
  async replaceDeviceBinding(ownerUserId: string, endpoint: string): Promise<DeviceBindingView> {
    return this.bindingCall('PUT', ownerUserId, '', { endpoint }, true);
  }

  /** 停用绑定（POST，幂等） */
  async disableDeviceBinding(ownerUserId: string): Promise<DeviceBindingView> {
    return this.bindingCall('POST', ownerUserId, '/disable', undefined, true);
  }

  /** 解除绑定（DELETE，幂等） */
  async deleteDeviceBinding(ownerUserId: string): Promise<DeviceBindingView> {
    return this.bindingCall('DELETE', ownerUserId, '', undefined, true);
  }

  private async bindingCall(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    ownerUserId: string,
    suffix: string,
    payload: unknown,
    retry: boolean
  ): Promise<DeviceBindingView> {
    requireOwnerId(ownerUserId);
    if (!this.serviceToken) throw new StrapiError('Studio 服务令牌未配置');
    const path = `/api/device-bindings/owner/${encodeURIComponent(ownerUserId)}${suffix}`;
    const json = await this.request(method, path, payload, retry, {
      'X-Studio-Service-Token': this.serviceToken,
    });
    const data = (json as { data?: DeviceBindingView } | undefined)?.data;
    if (!data || typeof data !== 'object') throw new StrapiError(`${method} ${path} 返回体缺少 data 字段`);
    return data;
  }

  // ---------------------------------------------------------------- 加工额度（enrichment-quota）

  /** 读取该 owner 在 quotaDate 当日的额度记录；没有返回 null */
  async getEnrichmentQuota(ownerDocumentId: string, quotaDate: string): Promise<EnrichmentQuotaRecord | null> {
    requireOwnerId(ownerDocumentId);
    const qs = new URLSearchParams({
      [OWNER_FILTER]: ownerDocumentId,
      'filters[quotaDate][$eq]': quotaDate,
      'pagination[pageSize]': '1',
    });
    const json = (await this.request('GET', `/api/enrichment-quotas?${qs.toString()}`, undefined, true)) as {
      data?: EnrichmentQuotaRecord[];
    };
    return json.data?.[0] ?? null;
  }

  /** 写入额度：已有记录（传 documentId）则更新（owner 先验证），否则创建并写 owner */
  async saveEnrichmentQuota(
    ownerDocumentId: string,
    data: EnrichmentQuotaWrite,
    existingDocumentId?: string
  ): Promise<StrapiEntity> {
    requireOwnerId(ownerDocumentId);
    if (existingDocumentId) {
      await this.assertOwned('enrichment-quotas', ownerDocumentId, existingDocumentId);
      const path = `/api/enrichment-quotas/${encodeURIComponent(existingDocumentId)}`;
      const json = await this.request('PUT', path, { data }, true);
      return this.entity(json, `PUT ${path}`);
    }
    const json = await this.request(
      'POST',
      '/api/enrichment-quotas',
      { data: { ...data, owner: ownerDocumentId } },
      false
    );
    return this.entity(json, 'POST /api/enrichment-quotas');
  }

  // ---------------------------------------------------------------- 内部

  /** 以 documentId + owner 过滤读取单条；不存在返回 null */
  private async findOwned(
    collection: string,
    ownerDocumentId: string,
    documentId: string
  ): Promise<StrapiEntity | null> {
    requireOwnerId(ownerDocumentId);
    const qs = new URLSearchParams({
      'filters[documentId][$eq]': documentId,
      [OWNER_FILTER]: ownerDocumentId,
      'pagination[pageSize]': '1',
    });
    const json = (await this.request('GET', `/api/${collection}?${qs.toString()}`, undefined, true)) as {
      data?: Array<StrapiEntity>;
    };
    return json.data?.[0] ?? null;
  }

  private async assertOwned(collection: string, ownerDocumentId: string, documentId: string): Promise<void> {
    if (!(await this.findOwned(collection, ownerDocumentId, documentId))) {
      throw new StrapiError(`${collection} ${documentId} 不存在`, 404);
    }
  }

  private entity(json: unknown, what: string): StrapiEntity {
    const data = (json as { data?: StrapiEntity } | undefined)?.data;
    if (!data || typeof data !== 'object') {
      throw new StrapiError(`${what} 返回体缺少 data 字段`);
    }
    return data;
  }

  /**
   * 单次/重试请求。retry=false 时只尝试一次。
   * 4xx → StrapiError（不重试）；5xx、网络错误、超时 → 可重试。
   */
  private async request(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    payload: unknown,
    retry: boolean,
    extraHeaders: Record<string, string> = {}
  ): Promise<unknown> {
    const url = `${this.baseUrl}${path}`;
    const headers: Record<string, string> = { Authorization: `Bearer ${this.token}`, ...extraHeaders };
    let body: string | undefined;
    if (payload !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(payload);
    }
    const attempts = retry ? this.maxRetries : 0;
    const label = `${method} ${path.split('?')[0]}`;

    let lastErr: Error | undefined;
    for (let attempt = 0; attempt <= attempts; attempt += 1) {
      try {
        let res: Response;
        try {
          res = await this.fetchImpl(url, {
            method,
            headers,
            body,
            signal: AbortSignal.timeout(this.timeoutMs),
          });
        } catch (netErr) {
          // fetch 抛错（网络故障 / 超时）一律视为可重试
          throw new RetryableError(`${label} 网络错误：${(netErr as Error).message}`);
        }

        if (!res.ok) {
          const text = await res.text().catch(() => '');
          const msg = `${label} Strapi 返回 ${res.status}：${text.slice(0, 300)}`;
          if (res.status >= 500) throw new RetryableError(msg, res.status);
          throw new StrapiError(msg, res.status);
        }

        if (res.status === 204) return undefined;
        const text = await res.text();
        return text ? JSON.parse(text) : undefined;
      } catch (err) {
        lastErr = err as Error;
        if (!(err instanceof RetryableError) || attempt >= attempts) break;
        const delay = this.retryBaseDelayMs * 2 ** attempt;
        logger.warn(`${label} 失败（第 ${attempt + 1} 次），${delay}ms 后重试：${lastErr.message}`);
        await this.sleep(delay);
      }
    }
    if (lastErr instanceof StrapiError) throw lastErr;
    throw new StrapiError(`${label} 最终失败：${lastErr?.message ?? '未知错误'}`);
  }
}
