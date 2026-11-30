/**
 * StrapiClient 所有者契约：每个梦境读写方法的第一个参数 ownerDocumentId 必填。
 * 类型层断言由 `tsc`（含本文件）检查；运行时再验证空 owner 被拒绝且不发请求。
 * Validates: Requirements 4.9, 10.3
 */
import { describe, it, expect, expectTypeOf, vi } from 'vitest';
import { StrapiClient } from './strapi-client.js';

type Client = StrapiClient;

describe('StrapiClient 类型契约：ownerDocumentId 必填', () => {
  it('每个读写方法的首个参数都是 string（非可选）', () => {
    expectTypeOf<Parameters<Client['createDream']>[0]>().toEqualTypeOf<string>();
    expectTypeOf<Parameters<Client['updateDream']>[0]>().toEqualTypeOf<string>();
    expectTypeOf<Parameters<Client['deleteDream']>[0]>().toEqualTypeOf<string>();
    expectTypeOf<Parameters<Client['getPendingEntry']>[0]>().toEqualTypeOf<string>();
    expectTypeOf<Parameters<Client['getLatestPendingEntry']>[0]>().toEqualTypeOf<string>();
    expectTypeOf<Parameters<Client['countPendingEntries']>[0]>().toEqualTypeOf<string>();
    expectTypeOf<Parameters<Client['listUnprocessed']>[0]>().toEqualTypeOf<string>();
    expectTypeOf<Parameters<Client['getEnrichmentQuota']>[0]>().toEqualTypeOf<string>();
    expectTypeOf<Parameters<Client['saveEnrichmentQuota']>[0]>().toEqualTypeOf<string>();
  });

  it('省略或传 undefined 的 owner 在编译期报错', () => {
    const c = new StrapiClient({
      baseUrl: 'http://x',
      token: 't',
      fetchImpl: (async () => new Response('{}')) as typeof fetch,
    });
    const never = (p: Promise<unknown>) => void p.catch(() => {});
    // @ts-expect-error 缺少 ownerDocumentId
    never(c.createDream({ rawContent: 'x' }));
    // @ts-expect-error 缺少 ownerDocumentId
    never(c.updateDream('doc', { status: 'confirmed' }));
    // @ts-expect-error 缺少 ownerDocumentId
    never(c.deleteDream());
    // @ts-expect-error 缺少 ownerDocumentId
    never(c.getPendingEntry());
    // @ts-expect-error 缺少 ownerDocumentId
    never(c.getLatestPendingEntry());
    // @ts-expect-error 缺少 ownerDocumentId
    never(c.countPendingEntries());
    // @ts-expect-error 缺少 ownerDocumentId
    never(c.listUnprocessed());
    // @ts-expect-error owner 不可为 undefined
    never(c.getPendingEntry(undefined, 'doc'));
    // @ts-expect-error owner 不可为 undefined
    never(c.createDream(undefined, { rawContent: 'x' }));
  });
});

describe('StrapiClient 运行时契约：空 owner 被拒绝且不发请求', () => {
  it.each([
    ['createDream', (c: Client, o: string) => c.createDream(o, { rawContent: 'x' })],
    ['updateDream', (c: Client, o: string) => c.updateDream(o, 'd', { status: 'confirmed' })],
    ['deleteDream', (c: Client, o: string) => c.deleteDream(o, 'd')],
    ['getPendingEntry', (c: Client, o: string) => c.getPendingEntry(o, 'd')],
    ['getLatestPendingEntry', (c: Client, o: string) => c.getLatestPendingEntry(o)],
    ['countPendingEntries', (c: Client, o: string) => c.countPendingEntries(o)],
    ['listUnprocessed', (c: Client, o: string) => c.listUnprocessed(o)],
    ['getEnrichmentQuota', (c: Client, o: string) => c.getEnrichmentQuota(o, '2026-01-01')],
    [
      'saveEnrichmentQuota',
      (c: Client, o: string) =>
        c.saveEnrichmentQuota(o, '2026-01-01', { enrichmentCount: 0, callTimestamps: [] }),
    ],
  ])('%s 在 owner 为空串时抛错', async (_name, run) => {
    const fetchImpl = vi.fn(async () => new Response('{}'));
    const c = new StrapiClient({ baseUrl: 'http://x', token: 't', fetchImpl: fetchImpl as unknown as typeof fetch });
    await expect(run(c, '')).rejects.toThrow('缺少 ownerDocumentId');
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
