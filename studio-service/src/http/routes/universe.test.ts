import { beforeEach, describe, expect, it } from 'vitest';
import { signBackendJwt } from '../../auth/jwt.js';
import { clearUniverseCache } from '../../domain/similarity.js';
import type { DreamRecord } from '../../domain/types.js';
import { SlidingWindowLimiter } from '../../limits/sliding-window.js';
import { createApp, type AppDeps } from '../app.js';
import { registerUniverseRoutes } from './universe.js';

let now = 1_700_000_000_000;

const SECRET = 'secret-secret-secret';
const OWNER = 'user-doc-1';
const { token } = signBackendJwt(SECRET, 1, now);
const auth = { authorization: `Bearer ${token}` };

const dream = (
  id: string,
  keywords: string[],
  opts: { entryType?: 'dream' | 'mood' | 'diary'; updatedAt?: string } = {},
): DreamRecord => ({
  documentId: id,
  rawContent: 'x',
  keywords,
  tags: [],
  createdAt: '2024-01-01T00:00:00Z',
  updatedAt: opts.updatedAt ?? '2024-01-01T00:00:00Z',
  aiProcessed: true,
  isFavorite: false,
  entryType: opts.entryType ?? 'dream',
  status: 'confirmed',
});

function makeApp(dreams: DreamRecord[], counter: { calls: number }) {
  const deps = {
    config: { corsOrigins: [], trustProxy: false, secrets: { backendJwtSecret: SECRET } },
    userResolver: async () => OWNER,
    clock: { now: () => now, sleep: async () => {} },
    publicLimiter: new SlidingWindowLimiter({ limit: 60, windowMs: 60_000 }),
    dreamSource: {
      forOwner: (owner: string) => ({
        listAll: async () => {
          counter.calls++;
          return owner === OWNER ? dreams : [];
        },
      }),
    },
    routes: [registerUniverseRoutes],
  } as unknown as AppDeps;
  return createApp(deps);
}

describe('GET /v1/universe', () => {
  beforeEach(() => clearUniverseCache());

  it('401 without session', async () => {
    const app = makeApp([], { calls: 0 });
    expect((await app.request('/v1/universe')).status).toBe(401);
  });

  it('returns empty edges when fewer than 2 dreams', async () => {
    const app = makeApp([dream('a', ['x'])], { calls: 0 });
    const body = (await (await app.request('/v1/universe', { headers: auth })).json()) as {
      nodes: unknown[];
      edges: unknown[];
    };
    expect(body.nodes).toHaveLength(1);
    expect(body.edges).toEqual([]);
  });

  it('links similar dreams and caches result for 60s', async () => {
    const counter = { calls: 0 };
    const app = makeApp([dream('a', ['海', '船']), dream('b', ['海', '船'])], counter);
    const r1 = (await (await app.request('/v1/universe?threshold=0.3', { headers: auth })).json()) as { edges: unknown[] };
    expect(r1.edges).toHaveLength(1);
    const r2 = (await (await app.request('/v1/universe?threshold=0.3', { headers: auth })).json()) as { edges: unknown[] };
    expect(r2).toEqual(r1);
    now += 61_000;
    await app.request('/v1/universe?threshold=0.3', { headers: auth });
    expect(counter.calls).toBe(3);
  });

  it('defaults to dream and filters by entryType; no cross-type edges', async () => {
    const counter = { calls: 0 };
    const app = makeApp(
      [
        dream('a', ['海', '船']),
        dream('b', ['海', '船']),
        dream('m1', ['海', '船'], { entryType: 'mood' }),
        dream('m2', ['海', '船'], { entryType: 'mood' }),
      ],
      counter,
    );

    const def = (await (await app.request('/v1/universe', { headers: auth })).json()) as {
      nodes: Array<{ documentId: string }>;
      edges: unknown[];
    };
    expect(def.nodes.map((n) => n.documentId).sort()).toEqual(['a', 'b']);
    expect(def.edges).toHaveLength(1);

    const mood = (await (await app.request('/v1/universe?entryType=mood', { headers: auth })).json()) as {
      nodes: Array<{ documentId: string }>;
      edges: unknown[];
    };
    expect(mood.nodes.map((n) => n.documentId).sort()).toEqual(['m1', 'm2']);
    expect(mood.edges).toHaveLength(1);

    expect((await app.request('/v1/universe?entryType=all', { headers: auth })).status).toBe(400);
    expect((await app.request('/v1/universe?entryType=story', { headers: auth })).status).toBe(400);
  });

  it('400 on invalid threshold', async () => {
    const app = makeApp([], { calls: 0 });
    const res = await app.request('/v1/universe?threshold=abc', { headers: auth });
    expect(res.status).toBe(400);
  });
});
