/**
 * 多连接所有者过滤：两个 User 的连接交替调用工具，Backend 收到的 owner 必须与发起连接一致，
 * 且 A 无法确认/丢弃 B 的 Pending_Entry。使用真实 StrapiClient + 内存假 Backend（fetch）。
 * Validates: Requirements 4.9, 10.3, 11.7
 */
import { describe, it, expect } from 'vitest';
import { ToolHandlers } from './tools.js';
import { StrapiClient } from './strapi-client.js';
import type { EnrichmentQueue } from './enrichment-queue.js';
import { QuotaTracker } from './quota-tracker.js';

interface Row {
  documentId: string;
  rawContent: string;
  entryType?: string;
  status?: string;
  owner: string;
}

/** 内存 Backend：按 filters[owner][documentId][$eq] 过滤，并记录每次请求携带的 owner。 */
function makeBackend() {
  const rows: Row[] = [];
  /** 每个梦境请求：方法 + 请求中出现的 owner（过滤条件或 body.owner） */
  const seen: Array<{ method: string; owner: string | null; documentId?: string }> = [];
  let seq = 0;

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    const m = url.pathname.match(/^\/api\/dreams(?:\/([^/]+))?$/);
    if (!m) return json({ data: [] });
    const id = m[1] ? decodeURIComponent(m[1]) : undefined;
    const q = url.searchParams;

    if (method === 'POST') {
      const data = JSON.parse(String(init?.body)).data;
      seen.push({ method, owner: data.owner ?? null });
      seq += 1;
      const row: Row = { documentId: `doc-${seq}`, rawContent: data.rawContent, entryType: data.entryType, status: data.status, owner: data.owner };
      rows.push(row);
      return json({ data: { id: seq, documentId: row.documentId } });
    }
    if (method === 'PUT') {
      const row = rows.find((r) => r.documentId === id)!;
      seen.push({ method, owner: null, documentId: id });
      Object.assign(row, JSON.parse(String(init?.body)).data);
      return json({ data: { id: 1, documentId: id } });
    }
    if (method === 'DELETE') {
      seen.push({ method, owner: null, documentId: id });
      const i = rows.findIndex((r) => r.documentId === id);
      if (i >= 0) rows.splice(i, 1);
      return json({}, 200);
    }
    // GET 列表
    const owner = q.get('filters[owner][documentId][$eq]');
    seen.push({ method, owner, documentId: q.get('filters[documentId][$eq]') ?? undefined });
    let list = rows.filter((r) => owner !== null && r.owner === owner);
    const doc = q.get('filters[documentId][$eq]');
    if (doc) list = list.filter((r) => r.documentId === doc);
    const status = q.get('filters[status][$eq]');
    if (status) list = list.filter((r) => r.status === status);
    if (q.get('sort') === 'createdAt:desc') list = [...list].reverse();
    return json({ data: list.slice(0, 1 * Number(q.get('pagination[pageSize]') ?? 100)), meta: { pagination: { total: list.length } } });
  }) as typeof fetch;

  return { rows, seen, fetchImpl };
}

function makeConnection(strapi: StrapiClient, ownerUserId: string, enqueued: Array<Record<string, unknown>>) {
  const queue = { enqueue: (job: Record<string, unknown>) => void enqueued.push(job), size: 0 } as unknown as EnrichmentQueue;
  const quota = new QuotaTracker({
    client: { getEnrichmentQuota: async () => null, saveEnrichmentQuota: async () => {} },
    dailyLimit: 50,
  });
  return new ToolHandlers(strapi, queue, { ownerUserId, bindingId: `bind-${ownerUserId}` }, quota);
}

function setup() {
  const backend = makeBackend();
  const strapi = new StrapiClient({ baseUrl: 'http://backend', token: 't', fetchImpl: backend.fetchImpl, maxRetries: 0 });
  const enqueuedA: Array<Record<string, unknown>> = [];
  const enqueuedB: Array<Record<string, unknown>> = [];
  const connA = makeConnection(strapi, 'user-A', enqueuedA);
  const connB = makeConnection(strapi, 'user-B', enqueuedB);
  return { ...backend, connA, connB, enqueuedA, enqueuedB };
}

const idOf = (text: string) => text.match(/标识 (\S+?)。/)![1];

describe('两条连接交替调用：owner 与发起连接一致', () => {
  it('record_entry / record_dream 创建的记录归属于调用方', async () => {
    const { connA, connB, rows, enqueuedA, enqueuedB } = setup();

    await connA.call('record_entry', { content: 'A 的日记', type: 'diary', confirmed: true });
    await connB.call('record_entry', { content: 'B 的日记', type: 'diary', confirmed: true });
    await connA.call('record_dream', { content: 'A 的梦' });
    await connB.call('record_dream', { content: 'B 的梦' });
    await connA.call('record_entry', { content: 'A 的心情', type: 'mood' });
    await connB.call('record_entry', { content: 'B 的心情', type: 'mood' });

    expect(rows.map((r) => [r.rawContent, r.owner])).toEqual([
      ['A 的日记', 'user-A'],
      ['B 的日记', 'user-B'],
      ['A 的梦', 'user-A'],
      ['B 的梦', 'user-B'],
      ['A 的心情', 'user-A'],
      ['B 的心情', 'user-B'],
    ]);
    // 入队的加工任务也带着发起连接的 owner（pending 的心情不入队）
    expect(enqueuedA.map((j) => j.ownerUserId)).toEqual(['user-A', 'user-A']);
    expect(enqueuedB.map((j) => j.ownerUserId)).toEqual(['user-B', 'user-B']);
  });

  it('confirm_entry / discard_entry 各自只作用于自己的 Pending_Entry，且每个读请求都带本连接 owner', async () => {
    const { connA, connB, rows, seen } = setup();

    const a1 = idOf((await connA.call('record_entry', { content: 'A 待确认一', type: 'mood' })).content[0].text);
    const b1 = idOf((await connB.call('record_entry', { content: 'B 待确认一', type: 'mood' })).content[0].text);
    const a2 = idOf((await connA.call('record_entry', { content: 'A 待确认二', type: 'diary' })).content[0].text);
    const b2 = idOf((await connB.call('record_entry', { content: 'B 待确认二', type: 'diary' })).content[0].text);

    seen.length = 0;
    const rA = await connA.call('confirm_entry', { entryId: a1 });
    const rB = await connB.call('confirm_entry', { entryId: b1 });
    const dA = await connA.call('discard_entry', { entryId: a2 });
    const dB = await connB.call('discard_entry', { entryId: b2 });
    for (const r of [rA, rB, dA, dB]) expect(r.isError).toBeUndefined();

    expect(rows.map((r) => [r.documentId, r.owner, r.status])).toEqual([
      [a1, 'user-A', 'confirmed'],
      [b1, 'user-B', 'confirmed'],
    ]);

    // 按调用顺序，每个 GET 请求的 owner 过滤与发起连接一致（每个工具 2 个 GET：查询 + 归属校验/仅查询）
    const owners = seen.filter((s) => s.method === 'GET').map((s) => s.owner);
    expect(owners.every((o) => o === 'user-A' || o === 'user-B')).toBe(true);
    expect(owners[0]).toBe('user-A'); // confirm A: getPendingEntry
    expect(owners.filter((o) => o === 'user-A').length).toBe(owners.filter((o) => o === 'user-B').length);
    // 不带 owner 过滤的读取不存在
    expect(seen.filter((s) => s.method === 'GET' && s.owner === null)).toHaveLength(0);
  });

  it('不传 entryId 时各自确认自己最近的一条', async () => {
    const { connA, connB, rows } = setup();
    await connA.call('record_entry', { content: 'A 先', type: 'mood' });
    await connB.call('record_entry', { content: 'B 后', type: 'mood' }); // 全局最新是 B 的

    const r = await connA.call('confirm_entry', {});
    expect(r.isError).toBeUndefined();
    expect(rows.find((x) => x.owner === 'user-A')!.status).toBe('confirmed');
    expect(rows.find((x) => x.owner === 'user-B')!.status).toBe('pending');
  });
});

describe('跨用户访问 Pending_Entry 被拒绝（需求 11.7）', () => {
  it('A 无法确认 B 的 Pending_Entry', async () => {
    const { connA, connB, rows, enqueuedA } = setup();
    const bId = idOf((await connB.call('record_entry', { content: 'B 的秘密', type: 'diary' })).content[0].text);

    const r = await connA.call('confirm_entry', { entryId: bId });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toBe('未找到这条待确认记录');
    expect(rows.find((x) => x.documentId === bId)).toMatchObject({ owner: 'user-B', status: 'pending' });
    expect(enqueuedA).toHaveLength(0);
  });

  it('A 无法丢弃 B 的 Pending_Entry', async () => {
    const { connA, connB, rows } = setup();
    const bId = idOf((await connB.call('record_entry', { content: 'B 的秘密', type: 'mood' })).content[0].text);

    const r = await connA.call('discard_entry', { entryId: bId });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toBe('未找到这条待确认记录');
    expect(rows.find((x) => x.documentId === bId)).toMatchObject({ owner: 'user-B', status: 'pending' });
  });

  it('A 没有自己的待确认记录时，不带 entryId 也不会碰到 B 的', async () => {
    const { connA, connB, rows } = setup();
    await connB.call('record_entry', { content: 'B 的', type: 'mood' });

    const c = await connA.call('confirm_entry', {});
    const d = await connA.call('discard_entry', {});
    expect(c.isError).toBe(true);
    expect(d.isError).toBe(true);
    expect(c.content[0].text).toBe('没有待确认的记录');
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('pending');
  });

  it('工具参数里伪造 owner 字段不会改变归属', async () => {
    const { connA, rows } = setup();
    await connA.call('record_entry', { content: '伪造', type: 'diary', confirmed: true, owner: 'user-B', ownerUserId: 'user-B' });
    expect(rows[0].owner).toBe('user-A');
  });
});
