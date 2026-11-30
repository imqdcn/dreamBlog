import { describe, it, expect, vi, afterEach } from 'vitest';
import { ToolHandlers, TOOL_DEFINITIONS } from './tools.js';
import type { StrapiClient, DreamRecord } from './strapi-client.js';
import type { EnrichmentQueue } from './enrichment-queue.js';
import { QuotaTracker } from './quota-tracker.js';


function makeHandlers(opts: {
  createImpl?: (r: DreamRecord) => Promise<{ id: number; documentId?: string }>;
  pendingCount?: number;
  dailyLimit?: number;
  initialCalls?: number[];
  initialCount?: number;
  ownerUserId?: string;
} = {}) {
  const created: DreamRecord[] = [];
  const enqueued: Array<Record<string, unknown>> = [];
  let seq = 0;

  const strapi = {
    createDream: vi.fn(async (_owner: string, r: DreamRecord) => {
      created.push(r);
      seq += 1;
      return opts.createImpl ? opts.createImpl(r) : { id: seq, documentId: `doc-${seq}` };
    }),
    countPendingEntries: vi.fn(async () => opts.pendingCount ?? 0),
  } as unknown as StrapiClient;

  const queue = {
    enqueue: vi.fn((job: Record<string, unknown>) => {
      enqueued.push(job);
    }),
    size: 0,
  } as unknown as EnrichmentQueue;

  const quota = new QuotaTracker({
    client: {
      getEnrichmentQuota: async () => ({
        enrichmentCount: opts.initialCount ?? 0,
        callTimestamps: opts.initialCalls ?? [],
      }),
      saveEnrichmentQuota: async () => {},
    },
    dailyLimit: opts.dailyLimit ?? 50,
  });
  const ctx = { ownerUserId: opts.ownerUserId ?? 'owner-1', bindingId: 'b-1' };
  return { handlers: new ToolHandlers(strapi, queue, ctx, quota), strapi, created, enqueued };
}

describe('ToolHandlers echo', () => {
  it('原样回显', async () => {
    const { handlers } = makeHandlers();
    const r = await handlers.call('echo', { text: 'hello' });
    expect(r.content[0].text).toBe('hello');
    expect(r.isError).toBeUndefined();
  });
});

describe('ToolHandlers record_dream（异步加工）', () => {
  it('先落库原文（aiProcessed=false）并立即回话', async () => {
    const { handlers, created } = makeHandlers();
    const r = await handlers.call('record_dream', { content: '我梦见自己飞起来了' });
    expect(r.isError).toBeUndefined();
    expect(created).toHaveLength(1);
    expect(created[0].rawContent).toBe('我梦见自己飞起来了');
    expect(created[0].aiProcessed).toBe(false);
    expect(created[0].source).toBe('xiaozhi');
    expect(created[0].dreamedAt).toBeTruthy();
    // 回话不再包含标题（加工转后台）
    expect(created[0].title).toBeUndefined();
  });

  it('落库成功后把加工任务入队', async () => {
    const { handlers, enqueued } = makeHandlers();
    await handlers.call('record_dream', { content: '一段梦' });
    expect(enqueued).toHaveLength(1);
    expect(enqueued[0]).toEqual({
      documentId: 'doc-1',
      rawContent: '一段梦',
      entryType: 'dream',
      ownerUserId: 'owner-1',
    });
  });

  it('尊重传入的 dreamedAt', async () => {
    const { handlers, created } = makeHandlers();
    await handlers.call('record_dream', { content: '梦', dreamedAt: '2026-01-01T00:00:00.000Z' });
    expect(created[0].dreamedAt).toBe('2026-01-01T00:00:00.000Z');
  });

  it('Strapi 写入失败返回 isError 且不入队', async () => {
    const { handlers, enqueued } = makeHandlers({
      createImpl: async () => {
        throw new Error('db down');
      },
    });
    const r = await handlers.call('record_dream', { content: '梦' });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain('出了点问题');
    expect(enqueued).toHaveLength(0);
  });

  it('未获得 documentId 时跳过入队但仍成功回话', async () => {
    const { handlers, enqueued } = makeHandlers({
      createImpl: async () => ({ id: 9 }), // 无 documentId
    });
    const r = await handlers.call('record_dream', { content: '梦' });
    expect(r.isError).toBeUndefined();
    expect(enqueued).toHaveLength(0);
  });

  it('空内容被 zod 拒绝', async () => {
    const { handlers } = makeHandlers();
    await expect(handlers.call('record_dream', { content: '' })).rejects.toThrow();
  });

  it('未知工具返回错误', async () => {
    const { handlers } = makeHandlers();
    const r = await handlers.call('nonexistent', {});
    expect(r.isError).toBe(true);
  });
});

describe('record_dream 与限流/额度', () => {
  afterEach(() => vi.useRealTimers());

  it('正常文案保持不变', async () => {
    const { handlers } = makeHandlers();
    const r = await handlers.call('record_dream', { content: '梦' });
    expect(r.content[0].text).toBe('已经帮你记下这段梦了，稍后会自动整理好标题和摘要。');
  });

  it('额度用尽时仍保存并追加说明', async () => {
    const { handlers, created } = makeHandlers({ dailyLimit: 1, initialCount: 1 });
    const r = await handlers.call('record_dream', { content: '梦' });
    expect(created).toHaveLength(1);
    expect(r.isError).toBeUndefined();
    expect(r.content[0].text).toContain('额度已用完');
  });

  it('计入 60 次/60 分钟窗口，满额后拒绝', async () => {
    const now = Date.now();
    const { handlers, created } = makeHandlers({ initialCalls: Array(60).fill(now - 1000) });
    const r = await handlers.call('record_dream', { content: '梦' });
    expect(r.isError).toBe(true);
    expect(created).toHaveLength(0);
  });
});

describe('ToolHandlers record_entry', () => {
  afterEach(() => vi.useRealTimers());

  it('dream 默认 confirmed：落库、入队、文案含类型名与前 20 字', async () => {
    const { handlers, created, enqueued } = makeHandlers();
    const content = '一二三四五六七八九十一二三四五六七八九十多余';
    const r = await handlers.call('record_entry', { content, type: 'dream' });
    expect(r.isError).toBeUndefined();
    expect(created[0]).toMatchObject({
      rawContent: content,
      entryType: 'dream',
      status: 'confirmed',
      source: 'xiaozhi',
    });
    expect(enqueued).toEqual([
      { documentId: 'doc-1', rawContent: content, entryType: 'dream', ownerUserId: 'owner-1' },
    ]);
    expect(r.content[0].text).toContain('梦境');
    expect(r.content[0].text).toContain('一二三四五六七八九十一二三四五六七八九十');
    expect(r.content[0].text).not.toContain('多余');
  });

  it('mood 未确认 -> pending，不入队，文案询问并含 entry id', async () => {
    const { handlers, created, enqueued } = makeHandlers();
    const r = await handlers.call('record_entry', { content: '好累', type: 'mood' });
    expect(created[0].status).toBe('pending');
    expect(enqueued).toHaveLength(0);
    expect(r.content[0].text).toContain('是否记录为心情');
    expect(r.content[0].text).toContain('doc-1');
  });

  it('diary confirmed=true -> confirmed 并入队', async () => {
    const { handlers, created, enqueued } = makeHandlers();
    await handlers.call('record_entry', { content: '今天很充实', type: 'diary', confirmed: true });
    expect(created[0].status).toBe('confirmed');
    expect(enqueued).toHaveLength(1);
  });

  it('content 去空白后为空或超长、type 非法被拒绝', async () => {
    const { handlers } = makeHandlers();
    await expect(handlers.call('record_entry', { content: '   ', type: 'mood' })).rejects.toThrow();
    await expect(handlers.call('record_entry', { content: 'a'.repeat(10001), type: 'mood' })).rejects.toThrow();
    await expect(handlers.call('record_entry', { content: 'x', type: 'other' })).rejects.toThrow();
  });

  it('60 秒内重复返回原确认文案且不新建；超过 60 秒则新建', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const { handlers, created } = makeHandlers();
    const first = await handlers.call('record_entry', { content: '好累', type: 'mood' });
    vi.advanceTimersByTime(30_000);
    const second = await handlers.call('record_entry', { content: ' 好累 ', type: 'mood' });
    expect(second.content[0].text).toBe(first.content[0].text);
    expect(created).toHaveLength(1);
    vi.advanceTimersByTime(31_000);
    await handlers.call('record_entry', { content: '好累', type: 'mood' });
    expect(created).toHaveLength(2);
  });

  it('pending 达 20 条上限时拒绝；confirmed 不受影响', async () => {
    const { handlers, created } = makeHandlers({ pendingCount: 20 });
    const r = await handlers.call('record_entry', { content: '好累', type: 'mood' });
    expect(r.isError).toBe(true);
    expect(created).toHaveLength(0);
    const ok = await handlers.call('record_entry', { content: '梦', type: 'dream' });
    expect(ok.isError).toBeUndefined();
  });

  it('60 分钟内已满 60 次则拒绝', async () => {
    const { handlers, created } = makeHandlers({ initialCalls: Array(60).fill(Date.now()) });
    const r = await handlers.call('record_entry', { content: '梦', type: 'dream' });
    expect(r.isError).toBe(true);
    expect(created).toHaveLength(0);
  });

  it('额度用尽仍保存，文案说明额度用完但内容已保存', async () => {
    const { handlers, created } = makeHandlers({ dailyLimit: 1, initialCount: 1 });
    const r = await handlers.call('record_entry', { content: '梦', type: 'dream' });
    expect(created).toHaveLength(1);
    expect(r.isError).toBeUndefined();
    expect(r.content[0].text).toContain('额度已用完');
    expect(r.content[0].text).toContain('已保存');
  });

  it('Backend 写入失败 -> isError 且不入队', async () => {
    const { handlers, enqueued } = makeHandlers({
      createImpl: async () => {
        throw new Error('down');
      },
    });
    const r = await handlers.call('record_entry', { content: '梦', type: 'dream' });
    expect(r.isError).toBe(true);
    expect(enqueued).toHaveLength(0);
  });

  it('owner 未知 -> isError 且不创建', async () => {
    const { handlers, created } = makeHandlers({ ownerUserId: '' });
    const r = await handlers.call('record_entry', { content: '梦', type: 'dream' });
    expect(r.isError).toBe(true);
    expect(created).toHaveLength(0);
  });
});

describe('ToolHandlers confirm_entry / discard_entry', () => {
  type Pending = { documentId: string; rawContent: string; entryType?: 'dream' | 'mood' | 'diary' };
  function make(pending: Pending[], owner = 'owner-1', calls: number[] = []) {
    const updates: Array<{ owner: string; id: string; patch: Record<string, unknown> }> = [];
    const deletes: Array<{ owner: string; id: string }> = [];
    const enqueued: Array<Record<string, unknown>> = [];
    const strapi = {
      getPendingEntry: vi.fn(async (o: string, id: string) =>
        o === 'owner-1' ? (pending.find((p) => p.documentId === id) ?? null) : null),
      getLatestPendingEntry: vi.fn(async (o: string) => (o === 'owner-1' ? (pending[0] ?? null) : null)),
      updateDream: vi.fn(async (o: string, id: string, patch: Record<string, unknown>) => {
        updates.push({ owner: o, id, patch });
        return { id: 1, documentId: id };
      }),
      deleteDream: vi.fn(async (o: string, id: string) => {
        deletes.push({ owner: o, id });
      }),
    } as unknown as StrapiClient;
    const queue = { enqueue: vi.fn((j: Record<string, unknown>) => enqueued.push(j)) } as unknown as EnrichmentQueue;
    const quota = new QuotaTracker({
      client: {
        getEnrichmentQuota: async () => ({ enrichmentCount: 0, callTimestamps: calls }),
        saveEnrichmentQuota: async () => {},
      },
      dailyLimit: 50,
    });
    const handlers = new ToolHandlers(strapi, queue, { ownerUserId: owner, bindingId: 'b-1' }, quota);
    return { handlers, updates, deletes, enqueued };
  }
  const p1: Pending = { documentId: 'e1', rawContent: '好累', entryType: 'mood' };

  it('未指定 entryId 时确认最近一条，置 confirmed 并按原类型入队', async () => {
    const { handlers, updates, enqueued } = make([p1]);
    const r = await handlers.call('confirm_entry', {});
    expect(r.isError).toBeUndefined();
    expect(updates).toEqual([{ owner: 'owner-1', id: 'e1', patch: { status: 'confirmed' } }]);
    expect(enqueued).toEqual([
      { documentId: 'e1', rawContent: '好累', entryType: 'mood', ownerUserId: 'owner-1' },
    ]);
  });

  it('确认时可纠正 type，更新 entryType 并按新类型入队', async () => {
    const { handlers, updates, enqueued } = make([p1]);
    const r = await handlers.call('confirm_entry', { entryId: 'e1', type: 'diary' });
    expect(r.content[0].text).toContain('日记');
    expect(updates[0].patch).toEqual({ status: 'confirmed', entryType: 'diary' });
    expect(enqueued[0].entryType).toBe('diary');
  });

  it('entryId 不存在/非本人/非 pending：统一 isError，无数据变更', async () => {
    const a = make([p1]);
    const miss = await a.handlers.call('confirm_entry', { entryId: 'nope' });
    expect(miss.isError).toBe(true);
    const b = make([p1], 'owner-2');
    const other = await b.handlers.call('confirm_entry', { entryId: 'e1' });
    expect(other.isError).toBe(true);
    expect(other.content[0].text).toBe(miss.content[0].text);
    const d = await b.handlers.call('discard_entry', { entryId: 'e1' });
    expect(d.isError).toBe(true);
    for (const x of [a, b]) {
      expect(x.updates).toHaveLength(0);
      expect(x.deletes).toHaveLength(0);
      expect(x.enqueued).toHaveLength(0);
    }
  });

  it('无待确认记录且未指定 entryId：isError 并说明没有待确认记录', async () => {
    const { handlers, updates, deletes } = make([]);
    for (const tool of ['confirm_entry', 'discard_entry']) {
      const r = await handlers.call(tool, {});
      expect(r.isError).toBe(true);
      expect(r.content[0].text).toContain('没有待确认');
    }
    expect(updates).toHaveLength(0);
    expect(deletes).toHaveLength(0);
  });

  it('discard_entry 删除最近一条并返回已丢弃，不入队', async () => {
    const { handlers, deletes, enqueued } = make([p1]);
    const r = await handlers.call('discard_entry', {});
    expect(r.isError).toBeUndefined();
    expect(r.content[0].text).toContain('已丢弃');
    expect(deletes).toEqual([{ owner: 'owner-1', id: 'e1' }]);
    expect(enqueued).toHaveLength(0);
  });

  it('discard_entry 可指定 entryId', async () => {
    const { handlers, deletes } = make([p1]);
    await handlers.call('discard_entry', { entryId: 'e1' });
    expect(deletes).toHaveLength(1);
  });

  it('计入调用窗口：满 60 次后拒绝且无变更', async () => {
    const { handlers, updates } = make([p1], 'owner-1', Array(60).fill(Date.now()));
    const r = await handlers.call('confirm_entry', {});
    expect(r.isError).toBe(true);
    expect(updates).toHaveLength(0);
  });
});

describe('TOOL_DEFINITIONS', () => {
  it('包含 echo、record_dream 与三个新工具', () => {
    expect(TOOL_DEFINITIONS.map((t) => t.name)).toEqual([
      'echo',
      'record_dream',
      'record_entry',
      'confirm_entry',
      'discard_entry',
    ]);
  });

  it('record_entry 描述含各类型触发词与原话、confirmed 说明', () => {
    const d = TOOL_DEFINITIONS.find((t) => t.name === 'record_entry')!.description;
    expect(d).toContain('记一下今天的心情');
    expect(d).toContain('写日记');
    expect(d).toContain('帮我记录一个梦');
    expect(d).toContain('原话');
    expect(d).toContain('confirmed');
  });

  it('record_dream 输入模式不变，描述引导改用 record_entry', () => {
    const def = TOOL_DEFINITIONS.find((t) => t.name === 'record_dream')!;
    expect(Object.keys((def.inputSchema as any).properties)).toEqual(['content', 'dreamedAt']);
    expect((def.inputSchema as any).required).toEqual(['content']);
    expect(def.description).toContain('record_entry');
  });
});
