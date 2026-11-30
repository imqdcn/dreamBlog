import { describe, expect, it } from 'vitest';
import { StrapiDreamSource } from './dream-source.js';
import { StrapiClient, StrapiError } from './strapi-client.js';

const OWNER = 'doc-a';
const OTHER = 'doc-b';

/** 记录请求并返回最小合法响应 */
function makeClient() {
  const calls: Array<{ method: string; url: string; body: unknown }> = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ method, url: u, body });
    if (method === 'DELETE') return new Response(null, { status: 204 });
    // 列表/详情统一返回带 data 的最小实体
    return new Response(JSON.stringify({ data: [{ id: 1, documentId: 'd1' }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  const client = new StrapiClient({ baseUrl: 'http://backend', token: 'write-token', fetchImpl });
  return { client, calls };
}

const decoded = (u: string): string => decodeURIComponent(u);

describe('StrapiClient owner 契约', () => {
  it('类型层：每个读写方法都要求 ownerDocumentId', () => {
    const { client } = makeClient();
    async function typeOnly() {
      // @ts-expect-error ownerDocumentId 必填
      await client.createDream({ rawContent: 'x' });
      // @ts-expect-error ownerDocumentId 必填
      await client.getDream('d1');
      // @ts-expect-error ownerDocumentId 必填
      await client.updateDream('d1', { title: 't' });
      // @ts-expect-error ownerDocumentId 必填
      await client.deleteDream('d1');
      // @ts-expect-error ownerDocumentId 必填
      await client.createStory({ title: 't', content: 'c', style: 'poetic', sourceDreams: [] });
      // @ts-expect-error ownerDocumentId 必填
      await client.deleteStory('s1');
      // @ts-expect-error ownerDocumentId 必填
      await client.createAgentRun({ runId: 'r1', question: 'q' });
      // @ts-expect-error ownerDocumentId 必填
      await client.listAgentRuns();
      // @ts-expect-error ownerDocumentId 必填
      await client.getAgentRun('r1');
      // @ts-expect-error ownerDocumentId 必填
      await client.getEnrichmentQuota('2025-01-01');
    }
    void typeOnly;
  });

  it('运行期：所有读写请求都带 owner，写入体也带 owner', async () => {
    const { client, calls } = makeClient();
    await client.createDream(OWNER, { rawContent: 'x' });
    await client.getDream(OWNER, 'd1');
    await client.updateDream(OWNER, 'd1', { title: 't' });
    await client.deleteDream(OWNER, 'd1');
    await client.createStory(OWNER, { title: 't', content: 'c', style: 'poetic', sourceDreams: [] });
    await client.deleteStory(OWNER, 's1');
    await client.createAgentRun(OWNER, { runId: 'r1', question: 'q' });
    await client.listAgentRuns(OWNER);
    await client.getAgentRun(OWNER, 'r1');
    await client.getEnrichmentQuota(OWNER, '2025-01-01');

    const ownerFilter = `filters[owner][documentId][$eq]=${OWNER}`;
    expect(calls.length).toBeGreaterThan(0);
    for (let i = 0; i < calls.length; i++) {
      const c = calls[i]!;
      if (c.method === 'POST') {
        expect((c.body as { data?: { owner?: string } }).data?.owner).toBe(OWNER);
      } else if (c.method === 'DELETE' || c.method === 'PUT') {
        // 写入/删除前必须先以 owner 过滤读取，确认归属
        expect(calls.slice(0, i).some((x) => x.method === 'GET' && decoded(x.url).includes(ownerFilter))).toBe(true);
      } else {
        expect(decoded(c.url)).toContain(ownerFilter);
      }
    }
  });

  it('运行期：缺少 owner 直接抛错，不发请求', async () => {
    const { client, calls } = makeClient();
    await expect(client.getDream('  ', 'd1')).rejects.toBeInstanceOf(StrapiError);
    expect(calls).toHaveLength(0);
  });

  it('读取其他用户的数据返回 null / false，不泄露存在性', async () => {
    const calls: string[] = [];
    const fetchImpl = (async (url: string | URL | Request) => {
      calls.push(decoded(String(url)));
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }) as typeof fetch;
    const client = new StrapiClient({ baseUrl: 'http://backend', token: 't', fetchImpl });
    expect(await client.getDream(OWNER, 'b1')).toBeNull();
    expect(await client.deleteDream(OWNER, 'b1')).toBe(false);
    expect(calls.every((u) => u.includes(OWNER))).toBe(true);
    expect(calls.some((u) => u.includes(OTHER))).toBe(false);
  });

  it('DreamSource 只发带 owner + confirmed 的查询', async () => {
    const urls: string[] = [];
    const fetchImpl = (async (url: string | URL | Request) => {
      urls.push(decoded(String(url)));
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }) as typeof fetch;
    const source = new StrapiDreamSource({ baseUrl: 'http://backend', token: 't', fetchImpl });
    await source.forOwner(OWNER).listAll(new AbortController().signal);
    await source.forOwner(OWNER).getByDocumentId('d1', new AbortController().signal);
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls) {
      expect(u).toContain(`filters[owner][documentId][$eq]=${OWNER}`);
      expect(u).toContain('filters[status][$eq]=confirmed');
    }
  });
});
