import { describe, expect, it, vi } from 'vitest';
import { signBackendJwt } from '../../auth/jwt.js';
import { SlidingWindowLimiter } from '../../limits/sliding-window.js';
import { createApp, type AppDeps } from '../app.js';
import { registerAgentRoutes } from './agent.js';
import { registerDeviceBindingRoutes } from './device-binding.js';
import { registerDreamRoutes } from './dreams.js';
import { registerStoryRoutes } from './stories.js';
import { registerUniverseRoutes } from './universe.js';

const SECRET = 'secret-secret-secret';
const NOW = Date.parse('2025-03-05T10:00:00+08:00');
const OWNER = 'doc-unbound';
const { token } = signBackendJwt(SECRET, 201, NOW);
const auth = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };

type Entry = Record<string, unknown> & { documentId: string; owner: string; status: string; entryType: string };

function setup() {
  const entries: Entry[] = [];
  const strapi = {
    // 该用户没有任何 Device_Binding
    getDeviceBinding: vi.fn(async () => ({ bound: false })),
    getDream: vi.fn(async (owner: string, id: string) => {
      const e = entries.find((x) => x.documentId === id && x.owner === owner);
      return e ?? null;
    }),
    createDream: vi.fn(async (owner: string, r: Record<string, unknown>) => {
      const e = { id: entries.length + 1, documentId: `d${entries.length + 1}`, owner, tags: [], ...r } as Entry;
      entries.push(e);
      return e;
    }),
    updateDream: vi.fn(async (owner: string, id: string, patch: Record<string, unknown>) => {
      const e = entries.find((x) => x.documentId === id && x.owner === owner)!;
      Object.assign(e, patch);
      return e;
    }),
    deleteDream: vi.fn(async (owner: string, id: string) => {
      const i = entries.findIndex((x) => x.documentId === id && x.owner === owner);
      if (i < 0) return false;
      entries.splice(i, 1);
      return true;
    }),
    createStory: vi.fn(async (owner: string, s: Record<string, unknown>) => ({ id: 1, documentId: 's1', owner, ...s })),
    getEnrichmentQuota: vi.fn(async () => null),
    createAgentRun: vi.fn(async (owner: string, r: Record<string, unknown>) => ({ id: 1, documentId: 'r1', owner, ...r })),
  };

  const llm = {
    chat: vi.fn(async () => ({
      content: JSON.stringify({
        title: '标题',
        content: '故事正文',
        summary: '摘要',
        keywords: ['k'],
        emotion: 'neutral',
        emotionScore: 0,
      }),
    })),
  };

  const handle = {
    runId: 'run-1',
    ownerUserId: OWNER,
    question: 'q',
    progress: { runId: 'run-1', step: 1 },
    cancelled: false,
    done: Promise.resolve({
      runId: 'run-1',
      answer: '回答',
      terminationReason: 'answered',
      trace: [],
      promptTokens: 1,
      completionTokens: 1,
      estimatedCost: 0,
      durationMs: 1,
      stepCount: 1,
      model: 'm',
      redacted: false,
      usageEstimated: false,
    }),
  };
  const registry = { isActive: vi.fn(() => false), start: vi.fn(() => handle), get: vi.fn(() => undefined), cancel: vi.fn() };

  const deps = {
    config: {
      corsOrigins: [],
      trustProxy: false,
      timezone: 'Asia/Shanghai',
      secrets: { backendJwtSecret: SECRET },
      enrichmentQuotaDaily: 30,
      quotaTimezone: 'Asia/Shanghai',
    },
    userResolver: async () => OWNER,
    clock: { now: () => NOW, sleep: async () => {} },
    publicLimiter: new SlidingWindowLimiter({ limit: 60, windowMs: 60_000 }),
    strapi,
    llm,
    dreamSource: {
      forOwner: (owner: string) => ({
        listAll: async () => entries.filter((e) => e.owner === owner && e.status === 'confirmed'),
      }),
    },
    extras: { runRegistry: registry },
    routes: [registerDeviceBindingRoutes, registerDreamRoutes, registerStoryRoutes, registerUniverseRoutes, registerAgentRoutes],
  } as unknown as AppDeps;

  return { app: createApp(deps), strapi, llm, entries };
}

const req = (app: ReturnType<typeof setup>['app'], method: string, path: string, body?: unknown) =>
  app.request(path, { method, headers: auth, body: body === undefined ? undefined : JSON.stringify(body) });

describe('无设备用户完整路径（必做）', () => {
  it('设备查询返回 200 与未绑定，不报错', async () => {
    const { app } = setup();
    const res = await req(app, 'GET', '/v1/device-binding');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ bound: false });
  });

  it('无需绑定即可手动记录、查看、删除', async () => {
    const { app } = setup();
    const created = await req(app, 'POST', '/v1/dreams', { content: '今天写了一段日记', entryType: 'diary' });
    expect(created.status).toBe(201);
    const body = (await created.json()) as { dream: { documentId: string; entryType: string; status: string } };
    expect(body.dream.entryType).toBe('diary');
    expect(body.dream.status).toBe('confirmed');

    const universe = (await (await req(app, 'GET', '/v1/universe?entryType=diary')).json()) as {
      nodes: Array<{ documentId: string }>;
    };
    expect(universe.nodes.map((n) => n.documentId)).toEqual([body.dream.documentId]);

    expect((await req(app, 'DELETE', `/v1/dreams/${body.dream.documentId}`)).status).toBe(200);
    expect((await req(app, 'GET', `/v1/dreams/${body.dream.documentId}/enrichment`)).status).toBe(404);
  });

  it('无需绑定即可使用 Story 与 Agent', async () => {
    const { app, llm } = setup();
    const created = (await (await req(app, 'POST', '/v1/dreams', { content: '一个关于灯塔的梦' })).json()) as {
      dream: { documentId: string };
    };

    const story = await req(app, 'POST', '/v1/stories', { dreamIds: [created.dream.documentId], style: 'poetic' });
    expect(story.status).toBe(201);
    expect(llm.chat).toHaveBeenCalled();

    const run = await req(app, 'POST', '/v1/agent/runs', { question: '我最近梦到了什么？' });
    expect(run.status).toBe(202);
    expect(await run.json()).toEqual({ runId: 'run-1' });
  });
});
