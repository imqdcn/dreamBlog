import { describe, expect, it, vi } from 'vitest';
import { fetchStories } from './useStories';

function makeFetcher() {
  const calls: Array<{ url: string; opts?: Record<string, unknown> }> = [];
  const fetcher = (async (url: string, opts?: Record<string, unknown>) => {
    calls.push({ url, opts });
    return { data: [] };
  }) as unknown as typeof $fetch;
  return { calls, fetcher };
}

describe('fetchStories 鉴权', () => {
  it('带 token 时附加 Authorization 头', async () => {
    const { calls, fetcher } = makeFetcher();
    await fetchStories('http://backend', { token: 'jwt-abc' }, fetcher);
    expect(calls).toHaveLength(1);
    expect((calls[0]!.opts!.headers as Record<string, string>).Authorization).toBe('Bearer jwt-abc');
    expect((calls[0]!.opts!.params as Record<string, unknown>).populate).toBe('sourceDreams');
  });

  it('没有 token 时不附加 Authorization', async () => {
    const { calls, fetcher } = makeFetcher();
    await fetchStories('http://backend', {}, fetcher);
    expect(calls[0]!.opts!.headers).toBeUndefined();
  });

  it('401 时触发 onUnauthorized 并把错误交给调用方', async () => {
    const onUnauthorized = vi.fn();
    const fetcher = (async () => {
      throw Object.assign(new Error('unauthorized'), { response: { status: 401 } });
    }) as unknown as typeof $fetch;
    const r = await fetchStories('http://backend', { token: 'bad', onUnauthorized }, fetcher);
    expect(onUnauthorized).toHaveBeenCalledOnce();
    expect(r.error).toBeTruthy();
  });
});
