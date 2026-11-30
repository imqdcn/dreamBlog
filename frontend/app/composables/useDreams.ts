import type { Dream, EntryStatus, EntryType } from '../types/dream';

/** Strapi v5 列表响应结构 */
interface StrapiListResponse<T> {
  data: Array<T & { id: number; documentId?: string }>;
  meta?: {
    pagination?: { page: number; pageSize: number; pageCount: number; total: number };
  };
}

interface StrapiItemResponse<T> {
  data: (T & { id: number; documentId?: string }) | null;
}

/**
 * Strapi v5 默认把字段平铺在 data 元素上（非 v4 的 attributes 包裹），
 * 这里做一次规范化，保证前端拿到扁平的 Dream。
 */
export function normalize(item: any): Dream {
  const src = item.attributes ? { id: item.id, documentId: item.documentId, ...item.attributes } : item;
  return {
    id: src.id,
    documentId: src.documentId,
    rawContent: src.rawContent ?? '',
    title: src.title ?? undefined,
    summary: src.summary ?? undefined,
    keywords: Array.isArray(src.keywords) ? src.keywords : undefined,
    emotion: src.emotion ?? undefined,
    emotionScore: typeof src.emotionScore === 'number' ? src.emotionScore : undefined,
    clarity: typeof src.clarity === 'number' ? src.clarity : undefined,
    dreamedAt: src.dreamedAt ?? undefined,
    aiProcessed: src.aiProcessed ?? undefined,
    source: src.source ?? undefined,
    createdAt: src.createdAt ?? undefined,
    isFavorite: src.isFavorite === true,
    tags: Array.isArray(src.tags) ? src.tags : [],
    entryType: (src.entryType ?? undefined) as EntryType | undefined,
    status: (src.status ?? undefined) as EntryStatus | undefined,
    enrichmentError: src.enrichmentError ?? undefined,
  };
}

/** 避免 $fetch 的路由泛型在调用处触发 "Excessive stack depth"，仅调用时收窄类型 */
type SimpleFetcher = (url: string, opts?: Record<string, unknown>) => Promise<unknown>;

export interface FetchDreamsOptions {
  /** Backend JWT；所有读取都附带（需求 3.8、14.1） */
  token?: string | null;
  /** 默认 confirmed；待确认区传 pending */
  status?: EntryStatus;
  /** 401 时由调用方清除会话并跳登录 */
  onUnauthorized?: () => void;
}

function isUnauthorized(e: unknown): boolean {
  const status = (e as { response?: { status?: number }; statusCode?: number; status?: number })?.response?.status
    ?? (e as { statusCode?: number })?.statusCode
    ?? (e as { status?: number })?.status;
  return status === 401 || status === 403;
}

/** 读取梦境列表（按 dreamedAt 倒序，自动分页拉全量，供统计使用） */
export async function fetchDreams(
  baseUrl: string,
  options: FetchDreamsOptions = {},
  fetcher: typeof $fetch = $fetch,
): Promise<Dream[]> {
  const url = `${baseUrl.replace(/\/$/, '')}/api/dreams`;
  const pageSize = 100;
  let page = 1;
  let pageCount = 1;
  const all: Dream[] = [];
  const headers = options.token ? { Authorization: `Bearer ${options.token}` } : undefined;

  do {
    let res: StrapiListResponse<Dream>;
    try {
      res = (await (fetcher as SimpleFetcher)(url, {
        headers,
        params: {
          sort: 'dreamedAt:desc',
          'filters[status][$eq]': options.status ?? 'confirmed',
          'pagination[page]': page,
          'pagination[pageSize]': pageSize,
        },
      })) as StrapiListResponse<Dream>;
    } catch (e) {
      if (isUnauthorized(e)) options.onUnauthorized?.();
      throw e;
    }
    all.push(...res.data.map(normalize));
    pageCount = res.meta?.pagination?.pageCount ?? 1;
    page += 1;
  } while (page <= pageCount);

  return all;
}

/** 读取单条梦境详情（按 documentId） */
export async function fetchDream(
  baseUrl: string,
  documentId: string,
  options: FetchDreamsOptions = {},
  fetcher: typeof $fetch = $fetch,
): Promise<Dream | null> {
  const url = `${baseUrl.replace(/\/$/, '')}/api/dreams/${encodeURIComponent(documentId)}`;
  try {
    const res = (await (fetcher as SimpleFetcher)(url, {
      headers: options.token ? { Authorization: `Bearer ${options.token}` } : undefined,
    })) as StrapiItemResponse<Dream>;
    return res.data ? normalize(res.data) : null;
  } catch (e) {
    if (isUnauthorized(e)) options.onUnauthorized?.();
    throw e;
  }
}

/** Nuxt composable：响应式地加载当前用户的 confirmed 条目 */
export function useDreams() {
  const config = useRuntimeConfig();
  const session = useUserSession();
  const baseUrl = config.public.strapiUrl as string;
  return useAsyncData<Dream[]>('dreams', () =>
    fetchDreams(baseUrl, { token: session.token.value, onUnauthorized: () => session.sessionExpired() }),
  { default: () => [] });
}

/** 待确认区：只读取 pending */
export function usePendingDreams() {
  const config = useRuntimeConfig();
  const session = useUserSession();
  const baseUrl = config.public.strapiUrl as string;
  return useAsyncData<Dream[]>('pending-dreams', () =>
    fetchDreams(baseUrl, {
      token: session.token.value,
      status: 'pending',
      onUnauthorized: () => session.sessionExpired(),
    }),
  { default: () => [] });
}
