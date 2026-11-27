import { describe, it, expect, vi } from 'vitest';
import { StrapiClient } from './strapi-client.js';

function okResponse(data: unknown) {
  return new Response(JSON.stringify({ data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('StrapiClient.createDream', () => {
  it('成功写入并返回 id', async () => {
    const fetchImpl = vi.fn(async () => okResponse({ id: 1, documentId: 'abc' }));
    const client = new StrapiClient({
      baseUrl: 'http://localhost:1337',
      token: 'tok',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const res = await client.createDream('own', { rawContent: '梦' });
    expect(res.id).toBe(1);
    expect(res.documentId).toBe('abc');

    // 校验请求：POST /api/dreams，带 Bearer，data 包裹
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('http://localhost:1337/api/dreams');
    expect((init as RequestInit).method).toBe('POST');
    const headers = (init as RequestInit).headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer tok');
    const body = JSON.parse((init as RequestInit).body as string);
    expect(body.data.rawContent).toBe('梦');
  });

  it('4xx 不重试直接抛错', async () => {
    const fetchImpl = vi.fn(async () => new Response('forbidden', { status: 403 }));
    const client = new StrapiClient({
      baseUrl: 'http://localhost:1337',
      token: 'tok',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await expect(client.createDream('own', { rawContent: '梦' })).rejects.toThrow(/403/);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('5xx 会重试到上限', async () => {
    const fetchImpl = vi.fn(async () => new Response('err', { status: 500 }));
    const client = new StrapiClient({
      baseUrl: 'http://localhost:1337',
      token: 'tok',
      maxRetries: 2,
      retryBaseDelayMs: 1,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await expect(client.createDream('own', { rawContent: '梦' })).rejects.toThrow();
    // 初次 + 2 次重试 = 3
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('5xx 后恢复则成功', async () => {
    let n = 0;
    const fetchImpl = vi.fn(async () => {
      n += 1;
      return n === 1 ? new Response('err', { status: 503 }) : okResponse({ id: 7 });
    });
    const client = new StrapiClient({
      baseUrl: 'http://localhost:1337',
      token: 'tok',
      maxRetries: 2,
      retryBaseDelayMs: 1,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const res = await client.createDream('own', { rawContent: '梦' });
    expect(res.id).toBe(7);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

/** GET（归属校验）返回命中，其余方法交给 other */
function ownedThen(other: (n: number) => Response | Promise<Response>) {
  let n = 0;
  return vi.fn(async (_url: unknown, init?: RequestInit) => {
    if (!init?.method || init.method === 'GET') return okResponse([{ documentId: 'abc' }]);
    n += 1;
    return other(n);
  });
}

describe('StrapiClient.updateDream', () => {
  it('以 PUT /api/dreams/:documentId 回写字段（先校验归属）', async () => {
    const fetchImpl = ownedThen(() => okResponse({ id: 1, documentId: 'abc' }));
    const client = new StrapiClient({
      baseUrl: 'http://localhost:1337',
      token: 'tok',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await client.updateDream('own', 'abc', { title: '飞翔', aiProcessed: true });

    const [ownUrl] = fetchImpl.mock.calls[0];
    expect(decodeURIComponent(ownUrl as string)).toContain('filters[owner][documentId][$eq]=own');
    const [url, init] = fetchImpl.mock.calls[1];
    expect(url).toBe('http://localhost:1337/api/dreams/abc');
    expect((init as RequestInit).method).toBe('PUT');
    const headers = (init as RequestInit).headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer tok');
    const body = JSON.parse((init as RequestInit).body as string);
    expect(body.data.title).toBe('飞翔');
    expect(body.data.aiProcessed).toBe(true);
  });

  it('不属于该 owner 时不发 PUT 并抛不存在', async () => {
    const fetchImpl = vi.fn(async () => okResponse([]));
    const client = new StrapiClient({
      baseUrl: 'http://localhost:1337',
      token: 'tok',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await expect(client.updateDream('own', 'abc', { aiProcessed: true })).rejects.toThrow(/404/);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('4xx 不重试直接抛错', async () => {
    const fetchImpl = ownedThen(() => new Response('not found', { status: 404 }));
    const client = new StrapiClient({
      baseUrl: 'http://localhost:1337',
      token: 'tok',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await expect(client.updateDream('own', 'abc', { aiProcessed: true })).rejects.toThrow(/404/);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('5xx 会重试', async () => {
    const fetchImpl = ownedThen(() => new Response('err', { status: 500 }));
    const client = new StrapiClient({
      baseUrl: 'http://localhost:1337',
      token: 'tok',
      maxRetries: 2,
      retryBaseDelayMs: 1,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await expect(client.updateDream('own', 'abc', { aiProcessed: true })).rejects.toThrow();
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });
});

describe('StrapiClient.listUnprocessed', () => {
  function pageResponse(
    data: Array<{ documentId?: string; rawContent?: string }>,
    pageCount: number
  ) {
    return new Response(JSON.stringify({ data, meta: { pagination: { pageCount } } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  it('查询 aiProcessed=false 并返回 documentId+rawContent', async () => {
    const fetchImpl = vi.fn(async () =>
      pageResponse([{ documentId: 'a', rawContent: '梦1' }], 1)
    );
    const client = new StrapiClient({
      baseUrl: 'http://localhost:1337',
      token: 'tok',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const res = await client.listUnprocessed('own');
    expect(res).toEqual([{ documentId: 'a', rawContent: '梦1' }]);

    const url = fetchImpl.mock.calls[0][0] as string;
    expect(url).toContain('filters%5BaiProcessed%5D%5B%24eq%5D=false');
    expect(decodeURIComponent(url)).toContain('filters[owner][documentId][$eq]=own');
  });

  it('自动翻页拉全量', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(pageResponse([{ documentId: 'a', rawContent: '1' }], 2))
      .mockResolvedValueOnce(pageResponse([{ documentId: 'b', rawContent: '2' }], 2));
    const client = new StrapiClient({
      baseUrl: 'http://localhost:1337',
      token: 'tok',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const res = await client.listUnprocessed('own');
    expect(res.map((r) => r.documentId)).toEqual(['a', 'b']);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('跳过缺少 documentId 或 rawContent 的项', async () => {
    const fetchImpl = vi.fn(async () =>
      pageResponse(
        [
          { documentId: 'a', rawContent: '1' },
          { documentId: undefined, rawContent: '2' },
          { documentId: 'c' },
        ],
        1
      )
    );
    const client = new StrapiClient({
      baseUrl: 'http://localhost:1337',
      token: 'tok',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const res = await client.listUnprocessed('own');
    expect(res).toEqual([{ documentId: 'a', rawContent: '1' }]);
  });

  it('查询失败抛错', async () => {
    const fetchImpl = vi.fn(async () => new Response('err', { status: 500 }));
    const client = new StrapiClient({
      baseUrl: 'http://localhost:1337',
      token: 'tok',
      retryBaseDelayMs: 1,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await expect(client.listUnprocessed('own')).rejects.toThrow(/500/);
  });
});

function clientWith(fetchImpl: unknown) {
  return new StrapiClient({
    baseUrl: 'http://localhost:1337',
    token: 'tok',
    fetchImpl: fetchImpl as typeof fetch,
  });
}

describe('StrapiClient owner 约束', () => {
  it('createDream 写入 owner 与新字段', async () => {
    const fetchImpl = vi.fn(async () => okResponse({ id: 1, documentId: 'd' }));
    await clientWith(fetchImpl).createDream('own', {
      rawContent: 'x',
      entryType: 'mood',
      status: 'pending',
      enrichmentError: null,
    });
    const body = JSON.parse((fetchImpl.mock.calls[0] as any)[1].body);
    expect(body.data).toMatchObject({ owner: 'own', entryType: 'mood', status: 'pending' });
  });

  it('owner 为空时拒绝（不发请求）', async () => {
    const fetchImpl = vi.fn();
    const c = clientWith(fetchImpl);
    await expect(c.createDream('', { rawContent: 'x' })).rejects.toThrow();
    await expect(c.countPendingEntries('')).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('getPendingEntry / getLatestPendingEntry / countPendingEntries 都带 owner 过滤', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          data: [{ documentId: 'p1', rawContent: 'r', entryType: 'diary' }],
          meta: { pagination: { total: 3 } },
        }),
        { status: 200 }
      )
    );
    const c = clientWith(fetchImpl);
    expect(await c.getPendingEntry('own', 'p1')).toEqual({
      documentId: 'p1',
      rawContent: 'r',
      entryType: 'diary',
    });
    expect((await c.getLatestPendingEntry('own'))?.documentId).toBe('p1');
    expect(await c.countPendingEntries('own')).toBe(3);
    for (const call of fetchImpl.mock.calls as any[]) {
      const u = decodeURIComponent(call[0] as string);
      expect(u).toContain('filters[owner][documentId][$eq]=own');
      expect(u).toContain('filters[status][$eq]=pending');
    }
  });

  it('deleteDream 先校验归属再 DELETE', async () => {
    const fetchImpl = ownedThen(() => new Response(null, { status: 204 }));
    await clientWith(fetchImpl).deleteDream('own', 'abc');
    expect((fetchImpl.mock.calls[1] as any)[1].method).toBe('DELETE');
  });
});

describe('StrapiClient 额度与 Legacy_Owner', () => {
  it('resolveOwnerByUsername 解析数组响应', async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify([{ id: 5, documentId: 'u-doc' }]), { status: 200 })
    );
    expect(await clientWith(fetchImpl).resolveOwnerByUsername('alice')).toEqual({
      documentId: 'u-doc',
      id: 5,
    });
  });

  it('resolveOwnerByUsername 找不到返回 null', async () => {
    const fetchImpl = vi.fn(async () => new Response('[]', { status: 200 }));
    expect(await clientWith(fetchImpl).resolveOwnerByUsername('x')).toBeNull();
  });

  it('saveEnrichmentQuota：无记录则 POST，有记录则 PUT', async () => {
    const post = vi.fn(async (_u: unknown, init?: RequestInit) =>
      init?.method === 'POST' ? okResponse({ id: 1 }) : okResponse([])
    );
    await clientWith(post).saveEnrichmentQuota('own', '2025-01-01', {
      enrichmentCount: 2,
      callTimestamps: [1],
    });
    const postCall = post.mock.calls[1] as any;
    expect(postCall[1].method).toBe('POST');
    expect(JSON.parse(postCall[1].body).data).toMatchObject({ owner: 'own', quotaDate: '2025-01-01' });

    const put = vi.fn(async (_u: unknown, init?: RequestInit) =>
      init?.method === 'PUT'
        ? okResponse({ id: 1 })
        : okResponse([{ documentId: 'q1', enrichmentCount: 1, callTimestamps: [1] }])
    );
    await clientWith(put).saveEnrichmentQuota('own', '2025-01-01', {
      enrichmentCount: 2,
      callTimestamps: [1, 2],
    });
    expect((put.mock.calls[1] as any)[0]).toBe('http://localhost:1337/api/enrichment-quotas/q1');
  });

  it('getEnrichmentQuota 带 owner 过滤并解析', async () => {
    const fetchImpl = vi.fn(async () =>
      okResponse([{ documentId: 'q1', quotaDate: '2025-01-01', enrichmentCount: 4, callTimestamps: [1, 'x'] }])
    );
    const r = await clientWith(fetchImpl).getEnrichmentQuota('own', '2025-01-01');
    expect(r).toEqual({ documentId: 'q1', quotaDate: '2025-01-01', enrichmentCount: 4, callTimestamps: [1] });
    expect(decodeURIComponent((fetchImpl.mock.calls[0] as any)[0])).toContain(
      'filters[owner][documentId][$eq]=own'
    );
  });
});
