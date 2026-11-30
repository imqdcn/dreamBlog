import { describe, expect, it, vi } from 'vitest';
import type { LlmClient } from '../agent/types.js';
import { LlmPermanentError, LlmTransientError } from '../llm/client.js';
import { ruleFor } from '../llm/enrichment-rules.js';
import { ENRICHMENT_STATUS_TTL_MS, EnrichmentQueue } from './enrichment-queue.js';

const good = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({ title: 't', summary: 's', keywords: ['a'], emotion: 'sad', emotionScore: 0.5, ...extra });

function llmReturning(...contents: Array<string | Error>): LlmClient {
  const chat = vi.fn(async () => {
    const c = contents.shift()!;
    if (c instanceof Error) throw c;
    return { content: c, toolCalls: [] };
  });
  return { chat } as unknown as LlmClient;
}

describe('EnrichmentQueue', () => {
  it('成功时一次 PUT 回写并置 aiProcessed，clarity 有值才附带', async () => {
    const updateDream = vi.fn(async () => ({}));
    const q = new EnrichmentQueue({
      llm: llmReturning(good({ clarity: 4 }), good()),
      backend: { updateDream },
    });
    q.enqueue({ ownerUserId: 'o1', documentId: 'a', rawContent: 'x' });
    q.enqueue({ ownerUserId: 'o1', documentId: 'b', rawContent: 'y' });
    expect(q.getStatus('o1', 'a')).toEqual({ status: 'pending' });
    await q.drain();
    expect(updateDream).toHaveBeenCalledTimes(2);
    expect(updateDream.mock.calls[0]).toEqual([
      'o1',
      'a',
      { title: 't', summary: 's', keywords: ['a'], emotion: 'sad', emotionScore: 0.5, clarity: 4, aiProcessed: true, enrichmentError: null },
    ]);
    expect('clarity' in (updateDream.mock.calls[1] as unknown[])[2]!).toBe(false);
    expect(q.getStatus('o1', 'a')).toEqual({ status: 'done' });
  });

  it('LLM 失败时不写 Backend，状态为 failed', async () => {
    const updateDream = vi.fn(async () => ({}));
    const q = new EnrichmentQueue({
      llm: llmReturning(new LlmPermanentError('bad')),
      backend: { updateDream },
    });
    q.enqueue({ ownerUserId: 'o1', documentId: 'a', rawContent: 'x' });
    await q.drain();
    expect(updateDream).not.toHaveBeenCalled();
    expect(q.getStatus('o1', 'a')).toEqual({ status: 'failed', error: 'enrichment_failed' });
  });

  it('瞬时错误重试后成功；回写失败标记 failed 且队列继续', async () => {
    const updateDream = vi
      .fn()
      .mockRejectedValueOnce(new Error('502'))
      .mockResolvedValueOnce({});
    const q = new EnrichmentQueue({
      llm: llmReturning(new LlmTransientError('x'), good(), good()),
      backend: { updateDream },
      retryDelayMs: 1,
    });
    q.enqueue({ ownerUserId: 'o1', documentId: 'a', rawContent: 'x' });
    q.enqueue({ ownerUserId: 'o1', documentId: 'b', rawContent: 'y' });
    await q.drain();
    expect(q.getStatus('o1', 'a')).toEqual({ status: 'failed', error: 'writeback_failed' });
    expect(q.getStatus('o1', 'b')).toEqual({ status: 'done' });
  });

  it('状态 30 分钟后过期', async () => {
    let t = 0;
    const q = new EnrichmentQueue({
      llm: llmReturning(good()),
      backend: { updateDream: async () => ({}) },
      now: () => t,
    });
    q.enqueue({ ownerUserId: 'o1', documentId: 'a', rawContent: 'x' });
    await q.drain();
    t = ENRICHMENT_STATUS_TTL_MS - 1;
    expect(q.getStatus('o1', 'a')).toEqual({ status: 'done' });
    t = ENRICHMENT_STATUS_TTL_MS;
    expect(q.getStatus('o1', 'a')).toBeUndefined();
  });

  it('状态键含 owner：不同用户同 documentId 互不干扰', async () => {
    const q = new EnrichmentQueue({ llm: llmReturning(good(), good()), backend: { updateDream: async () => ({}) } });
    q.enqueue({ ownerUserId: 'o1', documentId: 'a', rawContent: 'x' });
    q.enqueue({ ownerUserId: 'o2', documentId: 'a', rawContent: 'x' });
    expect(q.size).toBeGreaterThanOrEqual(1);
    await q.drain();
    expect(q.getStatus('o1', 'a')).toEqual({ status: 'done' });
    expect(q.getStatus('o2', 'a')).toEqual({ status: 'done' });
    expect(q.getStatus('o3', 'a')).toBeUndefined();
  });

  it('pending 条目不入队、不调用 LLM', async () => {
    const llm = llmReturning(good());
    const q = new EnrichmentQueue({ llm, backend: { updateDream: vi.fn(async () => ({})) } });
    q.enqueue({ ownerUserId: 'o1', documentId: 'a', rawContent: 'x', entryType: 'mood', status: 'pending' });
    await q.drain();
    expect(llm.chat).not.toHaveBeenCalled();
    expect(q.getStatus('o1', 'a')).toBeUndefined();
  });

  it('非 dream 按类型选规则且不写 clarity', async () => {
    const updateDream = vi.fn(async () => ({}));
    const llm = llmReturning(good({ clarity: 5 }));
    const q = new EnrichmentQueue({ llm, backend: { updateDream } });
    q.enqueue({ ownerUserId: 'o1', documentId: 'a', rawContent: 'x', entryType: 'mood' });
    await q.drain();
    const call = (llm.chat as unknown as { mock: { calls: Array<[{ messages: Array<{ content: string }> }]> } }).mock
      .calls[0]![0];
    expect(call.messages[0]!.content).toBe(ruleFor('mood').systemPrompt);
    expect('clarity' in (updateDream.mock.calls[0] as unknown[])[2]!).toBe(false);
  });

  it('额度用尽：不调用 LLM，标记 quota_exceeded；用户间隔离', async () => {
    const updateDream = vi.fn(async () => ({}));
    const llm = llmReturning(good());
    const tryConsume = vi.fn(async (u: string) => u === 'o2');
    const q = new EnrichmentQueue({ llm, backend: { updateDream }, quota: { tryConsume } });
    q.enqueue({ ownerUserId: 'o1', documentId: 'a', rawContent: 'x' });
    q.enqueue({ ownerUserId: 'o2', documentId: 'b', rawContent: 'y' });
    await q.drain();
    expect(q.getStatus('o1', 'a')).toEqual({ status: 'failed', error: 'quota_exceeded' });
    expect(updateDream).toHaveBeenCalledWith('o1', 'a', { aiProcessed: false, enrichmentError: 'quota_exceeded' });
    expect(llm.chat).toHaveBeenCalledTimes(1);
    expect(q.getStatus('o2', 'b')).toEqual({ status: 'done' });
  });

  it('日志含 userId/类型，不含 rawContent', async () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const q = new EnrichmentQueue({
      llm: llmReturning(good()),
      backend: { updateDream: async () => ({}) },
      quota: { tryConsume: async () => false },
    });
    q.enqueue({ ownerUserId: 'o1', documentId: 'a', rawContent: 'SECRET-TEXT', entryType: 'diary' });
    await q.drain();
    const out = spy.mock.calls.map((c) => String(c[0])).join('\n');
    spy.mockRestore();
    expect(out).toContain('"userId":"o1"');
    expect(out).toContain('"entryType":"diary"');
    expect(out).toContain('quotaSkip');
    expect(out).not.toContain('SECRET-TEXT');
  });
});
