import { describe, it, expect, vi } from 'vitest';
import { QuotaTracker, type QuotaBackend } from './quota-tracker.js';

function setup(opts: { stored?: { enrichmentCount: number; callTimestamps: number[] } | null; limit?: number; start?: number } = {}) {
  let t = opts.start ?? Date.parse('2025-01-01T04:00:00Z'); // 上海 12:00
  const saves: Array<{ owner: string; date: string; count: number; calls: number }> = [];
  const client: QuotaBackend = {
    getEnrichmentQuota: vi.fn(async () => opts.stored ?? null),
    saveEnrichmentQuota: vi.fn(async (owner, date, s) => {
      saves.push({ owner, date, count: s.enrichmentCount, calls: s.callTimestamps.length });
    }),
  };
  const tracker = new QuotaTracker({
    client,
    dailyLimit: opts.limit ?? 2,
    timezone: 'Asia/Shanghai',
    now: () => t,
  });
  return { tracker, client, saves, advance: (ms: number) => (t += ms), set: (v: number) => (t = v) };
}

describe('QuotaTracker', () => {
  it('首次访问从 Backend 加载并缓存，仅查询一次', async () => {
    const { tracker, client } = setup({ stored: { enrichmentCount: 1, callTimestamps: [] } });
    expect(await tracker.getCount('u1')).toBe(1);
    await tracker.canEnrich('u1');
    await tracker.recordCall('u1');
    expect(client.getEnrichmentQuota).toHaveBeenCalledTimes(1);
  });

  it('并发首次访问只加载一次', async () => {
    const { tracker, client } = setup();
    await Promise.all([tracker.canEnrich('u1'), tracker.canEnrich('u1')]);
    expect(client.getEnrichmentQuota).toHaveBeenCalledTimes(1);
  });

  it('达到每日上限后不可加工', async () => {
    const { tracker } = setup({ limit: 2 });
    expect(await tracker.canEnrich('u1')).toBe(true);
    await tracker.recordEnrichment('u1');
    await tracker.recordEnrichment('u1');
    expect(await tracker.canEnrich('u1')).toBe(false);
  });

  it('按配置时区的自然日懒重置', async () => {
    // 上海 23:30 -> 过 1 小时为次日 00:30（UTC 仍是同一天 16:30 -> 17:30）
    const { tracker, set } = setup({ limit: 1, start: Date.parse('2025-01-01T15:30:00Z') });
    await tracker.recordEnrichment('u1');
    expect(await tracker.canEnrich('u1')).toBe(false);
    set(Date.parse('2025-01-01T16:30:00Z'));
    expect(await tracker.canEnrich('u1')).toBe(true);
    expect(await tracker.getCount('u1')).toBe(0);
  });

  it('60 分钟内调用 60 次后限流，窗口滑出后恢复', async () => {
    const { tracker, advance } = setup();
    for (let i = 0; i < 60; i++) expect(await tracker.tryAcquireCall('u1')).toBe(true);
    expect(await tracker.canCall('u1')).toBe(false);
    expect(await tracker.tryAcquireCall('u1')).toBe(false);
    advance(60 * 60 * 1000 + 1);
    expect(await tracker.canCall('u1')).toBe(true);
  });

  it('不同 User 独立计数', async () => {
    const { tracker } = setup({ limit: 1 });
    await tracker.recordEnrichment('u1');
    expect(await tracker.canEnrich('u1')).toBe(false);
    expect(await tracker.canEnrich('u2')).toBe(true);
  });

  it('flush 只写 dirty 条目，写后不再重复写', async () => {
    const { tracker, saves } = setup();
    await tracker.canEnrich('u1'); // 仅加载，不 dirty
    await tracker.recordEnrichment('u2');
    await tracker.flush();
    expect(saves).toEqual([{ owner: 'u2', date: '2025-01-01', count: 1, calls: 0 }]);
    await tracker.flush();
    expect(saves).toHaveLength(1);
  });

  it('flush 失败后保持 dirty 并在下次重试', async () => {
    const { tracker, client, saves } = setup();
    (client.saveEnrichmentQuota as any).mockRejectedValueOnce(new Error('boom'));
    await tracker.recordEnrichment('u1');
    await tracker.flush();
    expect(saves).toHaveLength(0);
    await tracker.flush();
    expect(saves).toHaveLength(1);
  });

  it('定时器每 30 秒落盘，close 时最后落盘', async () => {
    vi.useFakeTimers();
    try {
      const { tracker, saves } = setup();
      tracker.start();
      await tracker.recordEnrichment('u1');
      await vi.advanceTimersByTimeAsync(30_000);
      expect(saves).toHaveLength(1);
      await tracker.recordEnrichment('u1');
      await tracker.close();
      expect(saves).toHaveLength(2);
      expect(saves[1].count).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('跨日时旧日期的脏计数写回旧日期', async () => {
    const { tracker, saves, set } = setup({ start: Date.parse('2025-01-01T04:00:00Z') });
    await tracker.recordEnrichment('u1');
    set(Date.parse('2025-01-02T04:00:00Z'));
    await tracker.getCount('u1');
    expect(saves[0]).toMatchObject({ date: '2025-01-01', count: 1 });
  });
});
