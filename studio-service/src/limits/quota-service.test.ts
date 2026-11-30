import { describe, expect, it, vi } from 'vitest';
import { QuotaService } from './quota-service.js';

function backend() {
  const saved: Array<{ count: number; id?: string }> = [];
  return {
    saved,
    getEnrichmentQuota: vi.fn(async () => null),
    saveEnrichmentQuota: vi.fn(async (_o: string, d: { enrichmentCount: number }, id?: string) => {
      saved.push({ count: d.enrichmentCount, id });
      return { documentId: 'q1' };
    }),
  };
}

describe('QuotaService', () => {
  it('达到每日上限后拒绝，且按用户隔离、写回计数', async () => {
    const b = backend();
    const s = new QuotaService({ backend: b, dailyLimit: 2 });
    expect(await s.tryConsume('u1')).toBe(true);
    expect(await s.tryConsume('u1')).toBe(true);
    expect(await s.tryConsume('u1')).toBe(false);
    expect(await s.tryConsume('u2')).toBe(true);
    expect(b.saved.slice(0, 2)).toEqual([{ count: 1, id: undefined }, { count: 2, id: 'q1' }]);
  });

  it('跨自然日重置计数', async () => {
    let t = Date.parse('2025-01-01T04:00:00Z');
    const s = new QuotaService({ backend: backend(), dailyLimit: 1, now: () => t });
    expect(await s.tryConsume('u1')).toBe(true);
    expect(await s.tryConsume('u1')).toBe(false);
    t += 24 * 3600_000;
    expect(await s.tryConsume('u1')).toBe(true);
  });
});
