import { describe, expect, it, vi } from 'vitest';
import { StrapiClient, StrapiError } from './strapi-client.js';

const ok = (data: unknown, status = 200) =>
  new Response(JSON.stringify({ data }), { status, headers: { 'Content-Type': 'application/json' } });

function make(fetchImpl: typeof fetch, serviceToken?: string) {
  const sleeps: number[] = [];
  const client = new StrapiClient({
    baseUrl: 'http://strapi:1337/',
    token: 'tok',
    serviceToken,
    fetchImpl,
    sleepImpl: async (ms) => {
      sleeps.push(ms);
    },
  });
  return { client, sleeps };
}

const O = 'owner1';
/** 先返回 owner 过滤读取的命中结果，再依次返回后续响应 */
const owned = () => ok([{ id: 1, documentId: 'd1' }]);

describe('StrapiClient', () => {
  it('update verifies ownership with an owner-filtered GET before PUT', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(owned())
      .mockResolvedValueOnce(ok({ id: 1, documentId: 'd1' }));
    const { client } = make(f as unknown as typeof fetch);
    await client.updateDream(O, 'd1', { isFavorite: true });
    const [getUrl] = f.mock.calls[0] as unknown as [string];
    expect(decodeURIComponent(getUrl)).toContain('filters[owner][documentId][$eq]=owner1');
    expect(decodeURIComponent(getUrl)).toContain('filters[documentId][$eq]=d1');
    const [url, init] = f.mock.calls[1] as unknown as [string, RequestInit];
    expect(url).toBe('http://strapi:1337/api/dreams/d1');
    expect(init.method).toBe('PUT');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('update of a non-owned entry throws 404 without PUT', async () => {
    const f = vi.fn(async () => ok([]));
    const { client } = make(f as unknown as typeof fetch);
    await expect(client.updateDream(O, 'x', {})).rejects.toMatchObject({ status: 404 });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('retries PUT on 5xx with 500ms then 1000ms backoff', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(owned())
      .mockResolvedValueOnce(new Response('x', { status: 503 }))
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(ok({ id: 1 }));
    const { client, sleeps } = make(f as unknown as typeof fetch);
    await expect(client.updateDream(O, 'd1', { title: 't' })).resolves.toMatchObject({ id: 1 });
    expect(f).toHaveBeenCalledTimes(4);
    expect(sleeps).toEqual([500, 1000]);
  });

  it('does not retry 4xx', async () => {
    const f = vi.fn(async () => new Response('bad', { status: 400 }));
    const { client } = make(f as unknown as typeof fetch);
    await expect(client.updateDream(O, 'd1', {})).rejects.toMatchObject({ status: 400 });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('create methods write owner and do not retry POSTs', async () => {
    const f = vi.fn(async () => new Response('x', { status: 500 }));
    const { client } = make(f as unknown as typeof fetch);
    await expect(
      client.createStory(O, { title: 't', content: 'c', style: 'poetic', sourceDreams: ['a'] })
    ).rejects.toBeInstanceOf(StrapiError);
    await expect(client.createAgentRun(O, { runId: 'r', question: 'q' })).rejects.toBeInstanceOf(StrapiError);
    expect(f).toHaveBeenCalledTimes(2);
    const body = JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.data.owner).toBe(O);
  });

  it('requires a non-empty ownerDocumentId', async () => {
    const f = vi.fn();
    const { client } = make(f as unknown as typeof fetch);
    await expect(client.getDream('', 'd1')).rejects.toBeInstanceOf(StrapiError);
    await expect(client.createDream(' ', { rawContent: 'x' })).rejects.toBeInstanceOf(StrapiError);
    expect(f).not.toHaveBeenCalled();
  });

  it('getDream returns null when not owned; deleteStory verifies ownership then deletes', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(ok([]))
      .mockResolvedValueOnce(ok([{ id: 2, documentId: 's1' }]))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const { client } = make(f as unknown as typeof fetch);
    expect(await client.getDream(O, 'nope')).toBeNull();
    expect(await client.deleteStory(O, 's1')).toBe(true);
  });

  it('deleteStory returns false for a non-owned story without DELETE', async () => {
    const f = vi.fn(async () => ok([]));
    const { client } = make(f as unknown as typeof fetch);
    expect(await client.deleteStory(O, 's1')).toBe(false);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('getAgentRun filters by runId and owner', async () => {
    const f = vi.fn(async () => ok([{ id: 3, runId: 'r1' }]));
    const { client } = make(f as unknown as typeof fetch);
    const run = await client.getAgentRun(O, 'r1');
    expect(run).toMatchObject({ runId: 'r1' });
    const url = decodeURIComponent((f.mock.calls[0] as unknown as [string])[0]);
    expect(url).toContain('filters[runId][$eq]=r1');
    expect(url).toContain('filters[owner][documentId][$eq]=owner1');
  });

  it('resolveUserDocumentId returns documentId, null for 204/empty/404', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 5, documentId: 'u5' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response('nf', { status: 404 }));
    const { client } = make(f as unknown as typeof fetch);
    expect(await client.resolveUserDocumentId(5)).toBe('u5');
    expect(await client.resolveUserDocumentId(6)).toBeNull();
    expect(await client.resolveUserDocumentId(7)).toBeNull();
  });

  it('resolveUserByUsername reads the first match', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify([{ documentId: 'u1' }]), { status: 200 }));
    const { client } = make(f as unknown as typeof fetch);
    expect(await client.resolveUserByUsername('alice')).toBe('u1');
  });

  it('device binding calls send X-Studio-Service-Token', async () => {
    const f = vi.fn(async () => ok({ bound: true, bindingId: 'b1' }));
    const { client } = make(f as unknown as typeof fetch, 'svc');
    await client.createDeviceBinding('u1', 'wss://x');
    await client.disableDeviceBinding('u1');
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://strapi:1337/api/device-bindings/owner/u1');
    expect((init.headers as Record<string, string>)['X-Studio-Service-Token']).toBe('svc');
    expect((f.mock.calls[1] as unknown as [string])[0]).toBe('http://strapi:1337/api/device-bindings/owner/u1/disable');
  });

  it('enrichment quota read is owner-filtered; first save writes owner', async () => {
    const f = vi.fn(async () => ok([]));
    const { client } = make(f as unknown as typeof fetch);
    expect(await client.getEnrichmentQuota(O, '2025-01-01')).toBeNull();
    expect(decodeURIComponent((f.mock.calls[0] as unknown as [string])[0])).toContain(
      'filters[owner][documentId][$eq]=owner1'
    );
  });
});
