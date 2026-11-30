import { describe, expect, it, vi } from 'vitest';
import { signBackendJwt } from '../../auth/jwt.js';
import { StrapiError } from '../../backend/strapi-client.js';
import { SlidingWindowLimiter } from '../../limits/sliding-window.js';
import { createApp, type AppDeps } from '../app.js';
import { registerAgentRoutes } from './agent.js';
import { registerDreamRoutes } from './dreams.js';
import { registerStoryRoutes } from './stories.js';
import { registerUniverseRoutes } from './universe.js';

const SECRET = 'secret-secret-secret';
const NOW = 1_700_000_000_000;
const A = 'doc-a';
const B = 'doc-b';

const tokenA = signBackendJwt(SECRET, 101, NOW).token;
const tokenB = signBackendJwt(SECRET, 102, NOW).token;
const as = (token: string) => ({ authorization: `Bearer ${token}`, 'content-type': 'application/json' });

type Entry = {
  id: number;
  documentId: string;
  owner: string;
  rawContent: string;
  tags: string[];
  status: 'pending' | 'confirmed';
  entryType: 'dream' | 'mood' | 'diary';
  aiProcessed: boolean;
  isFavorite: boolean;
  title: string;
};

function makeEntry(id: number, owner: string, over: Partial<Entry> = {}): Entry {
  return {
    id,
    documentId: `${owner}-e${id}`,
    owner,
    rawContent: `内容 ${id}`,
    tags: ['t'],
    status: 'confirmed',
    entryType: 'dream',
    aiProcessed: false,
    isFavorite: false,
    title: `T${id}`,
    ...over,
  };
}

function setup() {
  const entries: Entry[] = [
    makeEntry(1, A),
    makeEntry(2, B, { tags: ['secret'] }),
    makeEntry(3, B, { status: 'pending', entryType: 'mood' }),
  ];
  const snapshot = () => JSON.stringify(entries);

  const strapi = {
    getDream: vi.fn(async (owner: string, id: string) => {
      const e = entries.find((x) => x.documentId === id);
      return e && e.owner === owner ? { ...e } : null;
    }),
    createDream: vi.fn(async (owner: string, r: Record<string, unknown>) => {
      const e = { ...makeEntry(entries.length + 1, owner), ...r } as Entry;
      entries.push(e);
      return e;
    }),
    updateDream: vi.fn(async (owner: string, id: string, patch: Record<string, unknown>) => {
      const e = entries.find((x) => x.documentId === id);
      if (!e || e.owner !== owner) throw new StrapiError('not found', 404);
      Object.assign(e, patch);
      return { ...e };
    }),
    deleteDream: vi.fn(async (owner: string, id: string) => {
      const i = entries.findIndex((x) => x.documentId === id && x.owner === owner);
      if (i < 0) return false;
      entries.splice(i, 1);
      return true;
    }),
    createStory: vi.fn(async (owner: string, s: Record<string, unknown>) => ({ id: 1, documentId: 's1', owner, ...s })),
    deleteStory: vi.fn(async (owner: string, id: string) => {
      if (owner !== A && owner !== B) return false;
      return false;
    }),
    listAgentRuns: vi.fn(async (owner: string) => ({
      data: owner === A ? [{ id: 1, runId: 'a-run', question: 'A 的问题' }] : [{ id: 2, runId: 'b-run', question: 'B 的问题' }],
      pagination: { page: 1, pageSize: 50, pageCount: 1, total: 1 },
    })),
    getAgentRun: vi.fn(async (owner: string, runId: string) =>
      runId === `${owner === A ? 'a' : 'b'}-run` ? { id: 1, runId, question: 'q' } : null,
    ),
    createAgentRun: vi.fn(async (owner: string, r: Record<string, unknown>) => ({ id: 1, documentId: 'run1', owner, ...r })),
  };

  const llm = {
    chat: vi.fn(async () =>
      JSON.stringify({ title: 't', content: 'c', summary: 's', keywords: ['k'], emotion: 'neutral', emotionScore: 0 }),
    ),
  };

  const bRun = {
    runId: 'b-run',
    ownerUserId: B,
    question: 'B 的问题',
    progress: { runId: 'b-run', step: 1 },
    done: Promise.resolve(),
    cancelled: false,
  };
  const registry = {
    get: vi.fn((runId: string) => (runId === 'b-run' ? bRun : undefined)),
    isActive: vi.fn(() => false),
    start: vi.fn(),
    cancel: vi.fn(),
  };

  const sourceOwners: string[] = [];
  const deps = {
    config: {
      corsOrigins: [],
      trustProxy: false,
      timezone: 'Asia/Shanghai',
      secrets: { backendJwtSecret: SECRET },
    },
    userResolver: async (id: number) => (id === 101 ? A : id === 102 ? B : null),
    clock: { now: () => NOW, sleep: async () => {} },
    publicLimiter: new SlidingWindowLimiter({ limit: 60, windowMs: 60_000 }),
    strapi,
    llm,
    dreamSource: {
      forOwner: (owner: string) => ({
        listAll: async () => {
          sourceOwners.push(owner);
          return entries.filter((e) => e.owner === owner && e.status === 'confirmed');
        },
      }),
    },
    extras: { runRegistry: registry },
    routes: [registerDreamRoutes, registerStoryRoutes, registerAgentRoutes, registerUniverseRoutes],
  } as unknown as AppDeps;

  return { app: createApp(deps), strapi, llm, entries, snapshot, registry, bRun, sourceOwners };
}

const req = (
  app: ReturnType<typeof setup>['app'],
  token: string,
  method: string,
  path: string,
  body?: unknown,
) => app.request(path, { method, headers: as(token), body: body === undefined ? undefined : JSON.stringify(body) });

describe('跨用户隔离（必做）', () => {
  it('A 对 B 的 Entry 的读取/加工/珍藏/标签/确认/删除全部 404，B 数据不变', async () => {
    const { app, snapshot } = setup();
    const before = snapshot();
    const bId = 'doc-b-e2';
    const cases: Array<[string, string, unknown?]> = [
      ['GET', `/v1/dreams/${bId}/enrichment`],
      ['POST', `/v1/dreams/${bId}/enrich`],
      ['PATCH', `/v1/dreams/${bId}/tags`, { add: 'x' }],
      ['PUT', `/v1/dreams/${bId}/favorite`, { isFavorite: true }],
      ['POST', `/v1/dreams/${bId}/confirm`, {}],
      ['DELETE', `/v1/dreams/${bId}`],
    ];
    for (const [method, path, body] of cases) {
      expect((await req(app, tokenA, method, path, body)).status, `${method} ${path}`).toBe(404);
    }
    expect(snapshot()).toBe(before);
  });

  it('A 不能确认 B 的 pending 记录', async () => {
    const { app, entries } = setup();
    const res = await req(app, tokenA, 'POST', '/v1/dreams/doc-b-e3/confirm', {});
    expect(res.status).toBe(404);
    expect(entries.find((e) => e.documentId === 'doc-b-e3')!.status).toBe('pending');
  });

  it('A 不能把 B 的 Entry 选为 Story 来源，且不调用 LLM', async () => {
    const { app, llm, strapi } = setup();
    const res = await req(app, tokenA, 'POST', '/v1/stories', { dreamIds: ['doc-b-e2'], style: 'poetic' });
    expect(res.status).toBe(400);
    expect(llm.chat).not.toHaveBeenCalled();
    expect(strapi.createStory).not.toHaveBeenCalled();
  });

  it('Agent_Run 的进度、详情、取消只对本人可见', async () => {
    const { app, registry } = setup();
    expect((await req(app, tokenA, 'GET', '/v1/agent/runs/b-run/progress')).status).toBe(404);
    expect((await req(app, tokenA, 'GET', '/v1/agent/runs/b-run')).status).toBe(404);
    expect((await req(app, tokenA, 'POST', '/v1/agent/runs/b-run/cancel')).status).toBe(404);
    expect(registry.cancel).not.toHaveBeenCalled();

    expect((await req(app, tokenB, 'GET', '/v1/agent/runs/b-run/progress')).status).toBe(200);
    expect((await req(app, tokenB, 'GET', '/v1/agent/runs/b-run')).status).toBe(200);
  });

  it('Agent_Run 列表只返回本人记录', async () => {
    const { app } = setup();
    const a = (await (await req(app, tokenA, 'GET', '/v1/agent/runs')).json()) as { items?: Array<{ runId: string }> };
    const b = (await (await req(app, tokenB, 'GET', '/v1/agent/runs')).json()) as { items?: Array<{ runId: string }> };
    expect(a.items?.map((x) => x.runId)).toEqual(['a-run']);
    expect(b.items?.map((x) => x.runId)).toEqual(['b-run']);
  });

  it('宇宙与 Agent 数据源只按 JWT 的 owner 取数', async () => {
    const { app, sourceOwners } = setup();
    const res = (await (await req(app, tokenA, 'GET', '/v1/universe')).json()) as {
      nodes: Array<{ documentId: string }>;
    };
    expect(sourceOwners).toEqual([A]);
    expect(res.nodes.map((n) => n.documentId)).toEqual(['doc-a-e1']);
    // 即使请求里伪造 owner，也不影响身份
    expect((await req(app, tokenA, 'GET', `/v1/universe?owner=${B}`)).status).toBe(200);
    expect(sourceOwners).toEqual([A, A]);
  });
});
