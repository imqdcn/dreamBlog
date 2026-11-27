import { describe, expect, it, vi } from 'vitest';
import cronTasks, { buildExpiredPendingFilters, cleanupPendingEntries, resolveTtlHours } from '../config/cron-tasks';

describe('pending entry cleanup', () => {
  const now = new Date('2026-01-02T12:00:00.000Z');

  it('defaults TTL to 24 and honors valid env values', () => {
    expect(resolveTtlHours(undefined)).toBe(24);
    expect(resolveTtlHours('abc')).toBe(24);
    expect(resolveTtlHours('-1')).toBe(24);
    expect(resolveTtlHours('6')).toBe(6);
  });

  it('builds a filter for pending entries older than the cutoff', () => {
    expect(buildExpiredPendingFilters(now, 24)).toEqual({
      status: 'pending',
      createdAt: { $lt: '2026-01-01T12:00:00.000Z' },
    });
  });

  it('deletes only the documents returned by the expired query', async () => {
    const findMany = vi.fn().mockResolvedValue([{ documentId: 'a' }, { documentId: 'b' }]);
    const del = vi.fn().mockResolvedValue({});
    const strapi = { documents: vi.fn(() => ({ findMany, delete: del })) };
    const n = await cleanupPendingEntries(strapi, now, 24);
    expect(n).toBe(2);
    expect(strapi.documents).toHaveBeenCalledWith('api::dream.dream');
    expect(findMany.mock.calls[0][0].filters).toEqual(buildExpiredPendingFilters(now, 24));
    expect(del).toHaveBeenCalledWith({ documentId: 'a' });
    expect(del).toHaveBeenCalledWith({ documentId: 'b' });
  });

  it('is scheduled every 10 minutes', () => {
    expect(Object.keys(cronTasks)).toEqual(['*/10 * * * *']);
  });
});
