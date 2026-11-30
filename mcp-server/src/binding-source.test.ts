import { describe, it, expect, vi } from 'vitest';
import { PollingBindingSource, type Clock } from './binding-source.js';

/** 手动推进的假时钟 */
function fakeClock() {
  let now = 0;
  let seq = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const clock: Clock = {
    setTimeout(fn, ms) {
      const id = ++seq;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout(h) {
      timers.delete(h as number);
    },
  };
  async function advance(ms: number) {
    const target = now + ms;
    for (let i = 0; i < 10; i++) await Promise.resolve();
    for (;;) {
      const next = [...timers.entries()].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      timers.delete(next[0]);
      now = next[1].at;
      next[1].fn();
      for (let i = 0; i < 10; i++) await Promise.resolve();
    }
    now = target;
  }
  return { clock, advance, pending: () => timers.size };
}

const quiet = { info: vi.fn(), warn: vi.fn(), debug: vi.fn() };
const SECRET = 'wss://secret.example/mcp?token=SUPERSECRET';
const item = { bindingId: 'b1', ownerUserId: 'u1', ownerBlocked: false, endpoint: SECRET, disabled: false };
const ok = (data: unknown) => ({ ok: true, status: 200, json: async () => ({ data }) });

function make(fetchImpl: any, extra: Record<string, unknown> = {}) {
  const c = fakeClock();
  const src = new PollingBindingSource({
    baseUrl: 'http://backend:1337/',
    serviceToken: 'tok',
    pollIntervalMs: 1000,
    fetch: fetchImpl,
    clock: c.clock,
    logger: quiet,
    ...extra,
  });
  return { src, ...c };
}

describe('PollingBindingSource polling', () => {
  it('sends token header, parses items, and only notifies on change', async () => {
    const fetchMock = vi.fn(async () => ok([item, { bad: true }]));
    const { src, advance } = make(fetchMock);
    const onChange = vi.fn();
    src.start(onChange);
    await advance(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as any;
    expect(url).toBe('http://backend:1337/api/device-bindings/active');
    expect(init.headers['X-MCP-Service-Token']).toBe('tok');
    expect(onChange).toHaveBeenCalledWith([item]);
    await advance(1000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenCalledTimes(1);
    src.stop();
  });

  it('keeps last known set on failure without leaking endpoint or token', async () => {
    let fail = false;
    const fetchMock = vi.fn(async () => {
      if (fail) throw new Error('boom');
      return ok([item]);
    });
    const warn = vi.fn();
    const { src, advance } = make(fetchMock, { logger: { info: vi.fn(), warn, debug: vi.fn() } });
    const onChange = vi.fn();
    src.start(onChange);
    await advance(0);
    fail = true;
    await advance(1000);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(src.getLastKnown()).toEqual([item]);
    expect(warn).toHaveBeenCalled();
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).not.toContain('SUPERSECRET');
    expect(logged).not.toContain('tok"');
    src.stop();
  });

  it('treats non-2xx as failure and does not poll without a token', async () => {
    const fetchMock = vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) }));
    const a = make(fetchMock);
    const onChange = vi.fn();
    a.src.start(onChange);
    await a.advance(0);
    expect(onChange).not.toHaveBeenCalled();
    a.src.stop();

    const b = make(fetchMock, { serviceToken: undefined });
    b.src.start(onChange);
    await b.advance(5000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('PollingBindingSource reportState', () => {
  it('debounces and reports only the latest state within 10s', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }));
    const { src, advance } = make(fetchMock);
    src.start(() => {});
    await advance(0);
    fetchMock.mockClear();
    src.reportState('b1', 'connecting');
    src.reportState('b1', 'failed', 'timeout');
    await advance(499);
    expect(fetchMock).not.toHaveBeenCalled();
    await advance(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as any;
    expect(url).toBe('http://backend:1337/api/device-bindings/b1/state');
    expect(init.method).toBe('PUT');
    expect(init.headers['X-MCP-Service-Token']).toBe('tok');
    expect(JSON.parse(init.body)).toEqual({ connectionState: 'failed', failureCategory: 'timeout' });
    src.stop();
  });

  it('retries on failure until it succeeds, within 10s', async () => {
    let calls = 0;
    const fetchMock = vi.fn(async (url: string, init: any) => {
      if (init.method === 'GET') return ok([]);
      calls++;
      if (calls < 3) throw new Error('down');
      return { ok: true, status: 200, json: async () => ({}) };
    });
    const { src, advance, pending } = make(fetchMock);
    src.start(() => {});
    src.reportState('b1', 'connected');
    await advance(500 + 2000 + 2000);
    expect(calls).toBe(3);
    await advance(10_000);
    expect(calls).toBe(3);
    src.stop();
    expect(pending()).toBe(0);
  });

  it('does not retry on 4xx and sends the newer state after an in-flight one', async () => {
    const puts: any[] = [];
    const fetchMock = vi.fn(async (_u: string, init: any) => {
      if (init.method === 'GET') return ok([]);
      puts.push(JSON.parse(init.body));
      return { ok: false, status: 404, json: async () => ({}) };
    });
    const { src, advance } = make(fetchMock);
    src.start(() => {});
    src.reportState('b1', 'connected');
    await advance(500);
    await advance(10_000);
    expect(puts).toEqual([{ connectionState: 'connected' }]);
    src.stop();
  });
});
