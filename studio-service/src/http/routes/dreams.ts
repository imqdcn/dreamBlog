/**
 * dreams 路由（设计 7.3、8.4、8.6；需求 4.10、4.11、11.12–11.18、14.2、14.3、18.4）。
 *
 * POST   /v1/dreams                   校验 → 保存（source=web、status=confirmed）→ 立即 201 {dream, enrichment:"pending"}
 * POST   /v1/dreams/:id/confirm       {entryType?}：仅 pending 可确认，否则 409；确认后入队加工
 * DELETE /v1/dreams/:id               删除任意状态的本人 Entry，成功返回 {deleted:true}
 * GET    /v1/dreams/:id/enrichment    {status, error?}
 * POST   /v1/dreams/:id/enrich        仅 failed 可重试，否则 409
 * PATCH  /v1/dreams/:id/tags          {add} 或 {remove} 二选一；校验失败 400 且不写 Backend
 * PUT    /v1/dreams/:id/favorite      先 GET 确认存在（404 不创建），再 PUT 绝对值；PUT 失败 502
 *
 * 所有路由的身份只来自 JWT；每个 Backend 调用都带 owner 过滤，非本人记录统一 404。
 */
import { normalizeDream } from '../../backend/dream-source.js';
import type { DreamWrite } from '../../backend/strapi-client.js';
import { addTag, removeTag } from '../../domain/tags.js';
import {
  validateDreamContent,
  validateEntryType,
  validateFavoriteBody,
  type EntryType,
} from '../../domain/validation.js';
import { EMOTION_SETS } from '../../llm/enrichment-rules.js';
import { EnrichmentQueue, type EnrichmentState } from '../../queue/enrichment-queue.js';
import type { AppDeps, RouteRegistrar } from '../app.js';
import { conflict, invalidArgument, notFound, requireUser } from '../middleware.js';

async function readJsonObject(c: { req: { json(): Promise<unknown> } }): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw invalidArgument('请求体不是合法的 JSON');
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw invalidArgument('请求体必须是对象');
  }
  return body as Record<string, unknown>;
}

/** confirm 的请求体可省略；空体按 {} 处理。 */
async function readOptionalJsonObject(c: { req: { text(): Promise<string> } }): Promise<Record<string, unknown>> {
  const raw = await c.req.text();
  if (raw.trim() === '') return {};
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw invalidArgument('请求体不是合法的 JSON');
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw invalidArgument('请求体必须是对象');
  }
  return body as Record<string, unknown>;
}

function getQueue(deps: AppDeps): EnrichmentQueue {
  const existing = deps.extras?.enrichmentQueue as EnrichmentQueue | undefined;
  if (existing) return existing;
  const created = new EnrichmentQueue({ llm: deps.llm, backend: deps.strapi });
  deps.extras = { ...(deps.extras ?? {}), enrichmentQueue: created };
  return created;
}

export const registerDreamRoutes: RouteRegistrar = (app, deps) => {
  const owner = requireUser(deps);
  const queue = getQueue(deps);

  /** 读取 Dream；不存在抛 404。 */
  const loadDream = async (ownerId: string, id: string) => {
    const entity = await deps.strapi.getDream(ownerId, id);
    const dream = entity ? normalizeDream(entity) : null;
    if (!entity || !dream) throw notFound('记录不存在');
    return { entity, dream };
  };

  app.post('/v1/dreams', owner, async (c) => {
    const body = await readJsonObject(c);
    const content = validateDreamContent(body.content);
    if (!content.ok) throw invalidArgument(content.error, ['content']);

    const type = validateEntryType(body.entryType);
    if (!type.ok) throw invalidArgument(type.error, ['entryType']);
    const entryType = type.value;

    // 情绪与类型联动：显式提交的 emotion 必须属于该类型的集合（需求 12.5、12.6）
    if (body.emotion !== undefined) {
      if (typeof body.emotion !== 'string' || !EMOTION_SETS[entryType].includes(body.emotion)) {
        throw invalidArgument(`emotion 不属于 ${entryType} 的可选集合`, ['emotion']);
      }
    }

    let dreamedAt = new Date(deps.clock.now()).toISOString();
    if (body.dreamedAt !== undefined) {
      if (typeof body.dreamedAt !== 'string' || Number.isNaN(Date.parse(body.dreamedAt))) {
        throw invalidArgument('dreamedAt 必须是合法的日期时间字符串', ['dreamedAt']);
      }
      dreamedAt = body.dreamedAt;
    }

    const rawContent = body.content as string; // 保留原文，不 trim
    const ownerId = c.get('ownerUserId');
    const created = await deps.strapi.createDream(ownerId, {
      rawContent,
      dreamedAt,
      source: 'web',
      entryType,
      status: 'confirmed',
      ...(typeof body.emotion === 'string' ? { emotion: body.emotion } : {}),
      aiProcessed: false,
      isFavorite: false,
      tags: [],
    });
    if (created.documentId) {
      // 先返回、后台加工；pending 条目从不入队（需求 11.9、11.17）
      queue.enqueue({
        ownerUserId: ownerId,
        documentId: created.documentId,
        rawContent,
        entryType,
        status: 'confirmed',
      });
    }
    return c.json({ dream: created, enrichment: 'pending' as const }, 201);
  });

  /** 确认一条 Pending_Entry（需求 11.12、11.18）：可同时纠正类型，确认后按新类型入队加工。 */
  app.post('/v1/dreams/:id/confirm', owner, async (c) => {
    const ownerId = c.get('ownerUserId');
    const id = c.req.param('id');
    const body = await readOptionalJsonObject(c);

    let newType: EntryType | undefined;
    if (body.entryType !== undefined) {
      const t = validateEntryType(body.entryType);
      if (!t.ok) throw invalidArgument(t.error, ['entryType']);
      newType = t.value;
    }

    const { entity, dream } = await loadDream(ownerId, id);
    if (dream.status !== 'pending') throw conflict('仅待确认的记录可以确认');

    const patch: DreamWrite = { status: 'confirmed' };
    if (newType) patch.entryType = newType;
    const updated = await deps.strapi.updateDream(ownerId, id, patch);

    const entryType = newType ?? dream.entryType ?? 'dream';
    queue.enqueue({
      ownerUserId: ownerId,
      documentId: id,
      rawContent: typeof entity.rawContent === 'string' ? entity.rawContent : '',
      entryType,
      status: 'confirmed',
    });
    return c.json({ dream: updated, enrichment: 'pending' as const });
  });

  /** 删除本人任意状态的 Entry（需求 11.13、11.14）；pending 与 confirmed 语义一致。 */
  app.delete('/v1/dreams/:id', owner, async (c) => {
    const deleted = await deps.strapi.deleteDream(c.get('ownerUserId'), c.req.param('id'));
    if (!deleted) throw notFound('记录不存在');
    return c.json({ deleted: true });
  });

  /** 队列状态；过期或进程重启后无记录时，以 Backend 的 aiProcessed 推断。调用方须先完成归属校验。 */
  const resolveStatus = (
    ownerId: string,
    id: string,
    dream: { aiProcessed?: boolean },
  ): EnrichmentState => {
    const known = queue.getStatus(ownerId, id);
    if (known) return known;
    return dream.aiProcessed ? { status: 'done' } : { status: 'failed', error: 'enrichment_failed' };
  };

  // 查询状态前先校验归属（需求 4.11）：删除或不属于当前 User 的记录返回 404
  app.get('/v1/dreams/:id/enrichment', owner, async (c) => {
    const { dream } = await loadDream(c.get('ownerUserId'), c.req.param('id'));
    return c.json(resolveStatus(c.get('ownerUserId'), c.req.param('id'), dream));
  });

  app.post('/v1/dreams/:id/enrich', owner, async (c) => {
    const id = c.req.param('id');
    const { entity, dream } = await loadDream(c.get('ownerUserId'), id);
    // pending 条目从不加工（需求 11.9）
    if (dream.status === 'pending') throw conflict('待确认的记录不加工');
    const state = resolveStatus(c.get('ownerUserId'), id, dream);
    if (state.status !== 'failed') throw conflict('仅加工失败的梦境可以重试');
    const rawContent = typeof entity.rawContent === 'string' ? entity.rawContent : '';
    queue.enqueue({
      ownerUserId: c.get('ownerUserId'),
      documentId: id,
      rawContent,
      entryType: dream.entryType ?? 'dream',
      status: 'confirmed',
    });
    return c.json({ status: 'pending' as const }, 202);
  });

  app.patch('/v1/dreams/:id/tags', owner, async (c) => {
    const id = c.req.param('id');
    const body = await readJsonObject(c);
    const hasAdd = body.add !== undefined;
    const hasRemove = body.remove !== undefined;
    if (hasAdd === hasRemove) throw invalidArgument('add 与 remove 必须二选一', ['add', 'remove']);
    const field = hasAdd ? 'add' : 'remove';
    const value = body[field];
    if (typeof value !== 'string') throw invalidArgument(`${field} 必须是字符串`, [field]);

    const { dream } = await loadDream(c.get('ownerUserId'), id);
    const current = dream?.tags ?? [];
    let next: string[];
    if (hasAdd) {
      const r = addTag(current, value);
      if (!r.ok) throw invalidArgument(r.reason, ['add']);
      next = r.tags;
    } else {
      next = removeTag(current, value);
    }
    await deps.strapi.updateDream(c.get('ownerUserId'), id, { tags: next });
    return c.json({ tags: next });
  });

  app.put('/v1/dreams/:id/favorite', owner, async (c) => {
    const id = c.req.param('id');
    const body = await readJsonObject(c);
    const fav = validateFavoriteBody(body);
    if (!fav.ok) throw invalidArgument(fav.error, ['isFavorite']);
    await loadDream(c.get('ownerUserId'), id); // 404 时不创建任何记录
    await deps.strapi.updateDream(c.get('ownerUserId'), id, { isFavorite: fav.value }); // StrapiError → 502
    return c.json({ isFavorite: fav.value });
  });
};
