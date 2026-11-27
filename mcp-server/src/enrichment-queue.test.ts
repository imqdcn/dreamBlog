import { describe, it, expect, vi } from 'vitest';
import { EnrichmentQueue } from './enrichment-queue.js';
import type { StrapiClient, DreamEnrichmentPatch } from './strapi-client.js';
import type { QuotaTracker } from './quota-tracker.js';
import type { LlmProcessor, DreamEnrichment } from './llm-processor.js';

function makeQueue(opts: {
  enrich: () => Promise<DreamEnrichment | null>;
  updateImpl?: (documentId: string, patch: DreamEnrichmentPatch) => Promise<void>;
  unprocessed?: () => Promise<
    Array<{ documentId: string; rawContent: string; ownerUserId: string; entryType?: 'dream' | 'mood' | 'diary' }>
  >;
  canEnrich?: (owner: string) => boolean;
}) {
  const updates: Array<{ owner: string; documentId: string; patch: DreamEnrichmentPatch }> = [];
  const strapi = {
    updateDream: vi.fn(async (owner: string, documentId: string, patch: DreamEnrichmentPatch) => {
      if (opts.updateImpl) await opts.updateImpl(documentId, patch);
      updates.push({ owner, documentId, patch });
      return { id: 1, documentId };
    }),
    listUnprocessedConfirmed: vi.fn(opts.unprocessed ?? (async () => [])),
  } as unknown as StrapiClient;
  const llm = {
    enrich: vi.fn(opts.enrich),
  } as unknown as LlmProcessor;
  const recorded: string[] = [];
  const quota = {
    canEnrich: vi.fn(async (o: string) => (opts.canEnrich ? opts.canEnrich(o) : true)),
    recordEnrichment: vi.fn(async (o: string) => {
      recorded.push(o);
    }),
  } as unknown as QuotaTracker;
  return { queue: new EnrichmentQueue(strapi, llm, quota), updates, strapi, llm, quota, recorded };
}

const sampleEnrichment: DreamEnrichment = {
  title: '飞翔',
  summary: '在天上飞。',
  keywords: ['飞', '天空'],
  emotion: 'joyful',
  emotionScore: 0.9,
  clarity: 5,
};

describe('EnrichmentQueue', () => {
  it('加工成功后回写全部字段并置 aiProcessed=true', async () => {
    const { queue, updates } = makeQueue({ enrich: async () => sampleEnrichment });
    queue.enqueue({ documentId: 'doc-1', rawContent: '梦', entryType: 'dream', ownerUserId: 'owner-1' });
    await queue.drain();

    expect(updates).toHaveLength(1);
    expect(updates[0].documentId).toBe('doc-1');
    expect(updates[0].patch.title).toBe('飞翔');
    expect(updates[0].patch.emotion).toBe('joyful');
    expect(updates[0].patch.clarity).toBe(5);
    expect(updates[0].patch.aiProcessed).toBe(true);
  });

  it('加工返回 null 时不回写（保留原文）', async () => {
    const { queue, updates } = makeQueue({ enrich: async () => null });
    queue.enqueue({ documentId: 'doc-1', rawContent: '梦', entryType: 'dream', ownerUserId: 'owner-1' });
    await queue.drain();
    expect(updates).toHaveLength(0);
  });

  it('无 clarity 时不包含该字段', async () => {
    const { queue, updates } = makeQueue({
      enrich: async () => ({ ...sampleEnrichment, clarity: undefined }),
    });
    queue.enqueue({ documentId: 'doc-1', rawContent: '梦', entryType: 'dream', ownerUserId: 'owner-1' });
    await queue.drain();
    expect('clarity' in updates[0].patch).toBe(false);
  });

  it('串行消费多条任务', async () => {
    const { queue, updates } = makeQueue({ enrich: async () => sampleEnrichment });
    queue.enqueue({ documentId: 'a', rawContent: '1', entryType: 'dream', ownerUserId: 'owner-1' });
    queue.enqueue({ documentId: 'b', rawContent: '2', entryType: 'dream', ownerUserId: 'owner-1' });
    queue.enqueue({ documentId: 'c', rawContent: '3', entryType: 'dream', ownerUserId: 'owner-1' });
    await queue.drain();
    expect(updates.map((u) => u.documentId)).toEqual(['a', 'b', 'c']);
  });

  it('回写失败不中断队列（后续任务仍处理）', async () => {
    let n = 0;
    const { queue, updates } = makeQueue({
      enrich: async () => sampleEnrichment,
      updateImpl: async () => {
        n += 1;
        if (n === 1) throw new Error('write failed');
      },
    });
    queue.enqueue({ documentId: 'a', rawContent: '1', entryType: 'dream', ownerUserId: 'owner-1' });
    queue.enqueue({ documentId: 'b', rawContent: '2', entryType: 'dream', ownerUserId: 'owner-1' });
    await queue.drain();
    // 第一条回写抛错（updates 里不会 push），第二条成功
    expect(updates.map((u) => u.documentId)).toEqual(['b']);
  });

  it('drain 在空队列上立即返回', async () => {
    const { queue } = makeQueue({ enrich: async () => sampleEnrichment });
    await expect(queue.drain()).resolves.toBeUndefined();
  });
});

describe('EnrichmentQueue 额度与按类型回写', () => {
  it('额度用尽：不调用 LLM，aiProcessed=false 且 enrichmentError=quota_exceeded', async () => {
    const { queue, updates, llm, recorded } = makeQueue({
      enrich: async () => sampleEnrichment,
      canEnrich: () => false,
    });
    queue.enqueue({ documentId: 'd', rawContent: '梦', entryType: 'dream', ownerUserId: 'u1' });
    await queue.drain();
    expect(llm.enrich).not.toHaveBeenCalled();
    expect(recorded).toHaveLength(0);
    expect(updates).toHaveLength(1);
    expect(updates[0].patch).toEqual({ aiProcessed: false, enrichmentError: 'quota_exceeded' });
  });

  it('成功加工按任务 owner 计一次额度', async () => {
    const { queue, recorded } = makeQueue({ enrich: async () => sampleEnrichment });
    queue.enqueue({ documentId: 'd', rawContent: 'x', entryType: 'mood', ownerUserId: 'u7' });
    await queue.drain();
    expect(recorded).toEqual(['u7']);
  });

  it('额度按 owner 独立判断', async () => {
    const { queue, updates } = makeQueue({
      enrich: async () => sampleEnrichment,
      canEnrich: (o) => o === 'u1',
    });
    queue.enqueue({ documentId: 'a', rawContent: 'x', entryType: 'dream', ownerUserId: 'u1' });
    queue.enqueue({ documentId: 'b', rawContent: 'x', entryType: 'dream', ownerUserId: 'u2' });
    await queue.drain();
    expect(updates[0].patch.aiProcessed).toBe(true);
    expect(updates[1].patch.enrichmentError).toBe('quota_exceeded');
  });

  it('非 dream 不写 clarity，即使 LLM 返回了', async () => {
    const { queue, updates, llm } = makeQueue({ enrich: async () => sampleEnrichment });
    queue.enqueue({ documentId: 'd', rawContent: 'x', entryType: 'diary', ownerUserId: 'u1' });
    await queue.drain();
    expect(llm.enrich).toHaveBeenCalledWith('x', 'diary');
    expect('clarity' in updates[0].patch).toBe(false);
  });
});

describe('EnrichmentQueue.recover（开机补偿扫描）', () => {
  it('把待加工记录重新入队并加工回写', async () => {
    const { queue, updates } = makeQueue({
      enrich: async () => sampleEnrichment,
      unprocessed: async () => [
        { documentId: 'a', rawContent: '1', ownerUserId: 'owner-1' },
        { documentId: 'b', rawContent: '2', ownerUserId: 'owner-2', entryType: 'mood' },
      ],
    });
    const n = await queue.recover();
    expect(n).toBe(2);
    await queue.drain();
    expect(updates.map((u) => [u.owner, u.documentId])).toEqual([
      ['owner-1', 'a'],
      ['owner-2', 'b'],
    ]);
  });

  it('无待加工记录时返回 0', async () => {
    const { queue } = makeQueue({
      enrich: async () => sampleEnrichment,
      unprocessed: async () => [],
    });
    expect(await queue.recover()).toBe(0);
  });

  it('查询失败不抛出，返回 0', async () => {
    const { queue } = makeQueue({
      enrich: async () => sampleEnrichment,
      unprocessed: async () => {
        throw new Error('strapi down');
      },
    });
    await expect(queue.recover()).resolves.toBe(0);
  });
});
