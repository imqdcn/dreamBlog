/**
 * 所有者过滤：API Token 路径与纵深防御（需求 4.1、4.2、4.8）。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startStrapiHarness, type StrapiHarness } from './helpers/strapi-harness';
// 与 setup-access.js 中 studio-service-write 令牌的权限保持一致（含 users-permissions.user.find，
// 否则 Strapi 会以 "Invalid key owner" 拒绝写 owner 关系）
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { STUDIO_BASE_PERMISSIONS, STUDIO_ADDED_PERMISSIONS } = require('../scripts/setup-access');

const WRITE_PERMISSIONS: string[] = [...STUDIO_BASE_PERMISSIONS, ...STUDIO_ADDED_PERMISSIONS];

describe('owner isolation: API token path and defense in depth', () => {
  let h: StrapiHarness;
  let writeToken: string;

  beforeAll(async () => {
    h = await startStrapiHarness();
    writeToken = await h.createApiToken({ type: 'custom', permissions: WRITE_PERMISSIONS });
  }, 120_000);

  afterAll(async () => {
    if (h) await h.stop();
  });

  const entryBody = { data: { rawContent: 'a dream' } };
  const storyBody = { data: { title: 't', content: 'c' } };
  const runBody = { data: { runId: 'r-1', question: 'q' } };

  it('Write_Token creating Entry without owner -> 400 (4.1, 4.2)', async () => {
    const res = await h.http('POST', '/api/dreams', { token: writeToken, body: entryBody });
    expect(res.status).toBe(400);
  });

  it('Write_Token creating Story without owner -> 400 (4.1, 4.2)', async () => {
    const res = await h.http('POST', '/api/stories', { token: writeToken, body: storyBody });
    expect(res.status).toBe(400);
  });

  it('Write_Token creating Agent_Run without owner -> 400, not 403 (4.2, 4.8)', async () => {
    const res = await h.http('POST', '/api/agent-runs', { token: writeToken, body: runBody });
    expect(res.status).toBe(400);
  });

  it('Write_Token creating Agent_Run with owner succeeds (strategy name recognized)', async () => {
    const res = await h.http('POST', '/api/agent-runs', {
      token: writeToken,
      body: { data: { runId: 'r-2', question: 'q', owner: h.userA.id } },
    });
    expect(res.status).toBe(201);
  });

  it('Authenticated users have no Agent_Run permission (4.8)', async () => {
    const create = await h.http('POST', '/api/agent-runs', { token: h.userA.jwt, body: runBody });
    expect(create.status).toBe(403);
    const list = await h.http('GET', '/api/agent-runs', { token: h.userA.jwt });
    expect(list.status).toBe(403);
  });

  it('Public requests have no Agent_Run permission (4.8)', async () => {
    const create = await h.http('POST', '/api/agent-runs', { body: runBody });
    expect(create.status).toBe(403);
    const list = await h.http('GET', '/api/agent-runs');
    expect(list.status).toBe(403);
  });

  it('documents middleware rejects create without owner when controllers are bypassed (4.1, 4.2)', async () => {
    const cases: Array<[string, Record<string, unknown>, Record<string, unknown>]> = [
      ['api::dream.dream', { rawContent: 'direct-x' }, { rawContent: 'direct-x' }],
      ['api::story.story', { title: 'direct-t', content: 'c' }, { title: 'direct-t' }],
      ['api::agent-run.agent-run', { runId: 'r-direct', question: 'q' }, { runId: 'r-direct' }],
    ];
    for (const [uid, data, where] of cases) {
      // 无请求上下文时身份为 none，中间件抛 ValidationError（"无法确定请求所有者"），不写库
      await expect(h.strapi.documents(uid).create({ data })).rejects.toMatchObject({ name: 'ValidationError' });
      expect(await h.strapi.db.query(uid).count({ where })).toBe(0);
    }
  });
});
