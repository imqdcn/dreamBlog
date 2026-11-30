import { describe, it, expect, vi } from 'vitest';
import { ConnectionPool, classifyFailure, createMcpServer, type PoolTransport, type PoolServer } from './connection-pool.js';
import type { DeviceBindingView } from './binding-source.js';

const SECRET = 'wss://secret.example/mcp?token=SUPERSECRET';
const b = (id: string, extra: Partial<DeviceBindingView> = {}): DeviceBindingView => ({
  bindingId: id,
  ownerUserId: 'u-' + id,
  ownerBlocked: false,
  endpoint: SECRET + id,
  disabled: false,
  ...extra,
});

function harness(opts: { failFirst?: Set<string> } = {}) {
  const transports: Array<PoolTransport & { id: string; closed: boolean }> = [];
  const servers: Array<PoolServer & { id: string; closed: boolean; ctl: { isActive(): boolean } }> = [];
  const timers: Array<{ fn: () => void; ms: number; live: boolean }> = [];
  const states: any[] = [];
  const warn = vi.fn();
  const failures = new Map<string, Error>();
  for (const id of opts.failFirst ?? []) failures.set(id, new Error('Unexpected server response: 401'));

  const pool = new ConnectionPool({
    createTransport: (bd) => {
      const t: any = { id: bd.bindingId, closed: false, start: async () => {}, send: async () => {} };
      t.close = async () => {
        t.closed = true;
      };
      transports.push(t);
      return t;
    },
    createServer: (bd, ctl) => {
      const s: any = { id: bd.bindingId, closed: false, ctl };
      s.connect = async (t: PoolTransport) => {
        const err = failures.get(bd.bindingId);
        if (err) {
          failures.delete(bd.bindingId);
          throw err;
        }
        t.onopen?.();
      };
      s.close = async () => {
        s.closed = true;
      };
      servers.push(s);
      return s;
    },
    onState: (...a) => states.push(a),
    setTimeout: (fn, ms) => {
      const t = { fn, ms, live: true };
      timers.push(t);
      return t;
    },
    clearTimeout: (h) => {
      (h as any).live = false;
    },
    logger: { info: vi.fn(), warn },
  });
  return { pool, transports, servers, timers, states, warn };
}

const tick = () => new Promise((r) => setImmediate(r));

describe('ConnectionPool.reconcile', () => {
  it('creates an independent server+transport per binding and reports connected', async () => {
    const h = harness();
    h.pool.reconcile([b('a'), b('b')]);
    await tick();
    expect(h.transports.map((t) => t.id)).toEqual(['a', 'b']);
    expect(h.servers).toHaveLength(2);
    expect(h.states).toContainEqual(['a', 'connected', undefined]);
    expect(h.states).toContainEqual(['b', 'connected', undefined]);
  });

  it('is idempotent for unchanged bindings', async () => {
    const h = harness();
    h.pool.reconcile([b('a')]);
    h.pool.reconcile([b('a')]);
    expect(h.transports).toHaveLength(1);
  });

  it('closes removed, disabled and address-changed bindings', async () => {
    const h = harness();
    h.pool.reconcile([b('a'), b('b'), b('c')]);
    await tick();
    h.pool.reconcile([b('b', { disabled: true }), b('c', { endpoint: 'wss://new/x' })]);
    await tick();
    expect(h.servers.find((s) => s.id === 'a')!.closed).toBe(true);
    expect(h.servers.find((s) => s.id === 'b')!.closed).toBe(true);
    expect(h.servers.filter((s) => s.id === 'c')[0].closed).toBe(true);
    // c reconnected with a new instance
    expect(h.servers.filter((s) => s.id === 'c')).toHaveLength(2);
    expect(h.pool.has('a')).toBe(false);
    expect(h.pool.has('b')).toBe(false);
    expect(h.pool.has('c')).toBe(true);
  });

  it('does not connect blocked/missing-user bindings, warns once with id but without endpoint', () => {
    const h = harness();
    h.pool.reconcile([b('x', { ownerBlocked: true }), b('y', { ownerUserId: '' })]);
    h.pool.reconcile([b('x', { ownerBlocked: true }), b('y', { ownerUserId: '' })]);
    expect(h.transports).toHaveLength(0);
    expect(h.warn).toHaveBeenCalledTimes(2);
    const text = h.warn.mock.calls.map((c) => c.join(' ')).join('\n');
    expect(text).toContain('x');
    expect(text).not.toContain('SUPERSECRET');
  });

  it('closes an existing connection when its owner becomes blocked and rejects tools/call', async () => {
    const h = harness();
    h.pool.reconcile([b('a')]);
    await tick();
    const ctl = h.servers[0].ctl;
    expect(ctl.isActive()).toBe(true);
    h.pool.reconcile([b('a', { ownerBlocked: true })]);
    await tick();
    expect(h.servers[0].closed).toBe(true);
    expect(ctl.isActive()).toBe(false);
    expect(h.warn).toHaveBeenCalledTimes(1);
  });

  it('retries a failed initial connect independently with backoff and reports category', async () => {
    const h = harness({ failFirst: new Set(['a']) });
    h.pool.reconcile([b('a'), b('b')]);
    await tick();
    expect(h.states).toContainEqual(['a', 'failed', 'auth_rejected']);
    expect(h.states).toContainEqual(['b', 'connected', undefined]);
    expect(h.timers).toHaveLength(1);
    expect(h.timers[0].ms).toBe(1000);
    h.timers[0].fn();
    await tick();
    expect(h.states).toContainEqual(['a', 'connected', undefined]);
  });

  it('closeAll closes everything and cancels retries', async () => {
    const h = harness({ failFirst: new Set(['a']) });
    h.pool.reconcile([b('a'), b('b')]);
    await tick();
    await h.pool.closeAll();
    expect(h.timers[0].live).toBe(false);
    expect(h.servers.every((s) => s.closed)).toBe(true);
    h.pool.reconcile([b('c')]);
    expect(h.pool.size).toBe(0);
  });
});

describe('classifyFailure', () => {
  it('maps errors to categories', () => {
    expect(classifyFailure(new Error('Unexpected server response: 403'))).toBe('auth_rejected');
    expect(classifyFailure({ code: 'ECONNREFUSED' })).toBe('unreachable');
    expect(classifyFailure({ code: 'ETIMEDOUT' })).toBe('timeout');
    expect(classifyFailure(new Error('boom'))).toBe('unknown');
  });
});

describe('createMcpServer', () => {
  it('is constructible', () => {
    const s = createMcpServer({ tools: [], call: async () => ({}), control: { isActive: () => true }, bindingId: 'a' });
    expect(typeof s.connect).toBe('function');
  });
});
