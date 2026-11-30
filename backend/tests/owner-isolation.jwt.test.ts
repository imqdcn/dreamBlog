/**
 * 任务 4.7：所有者过滤自动化测试（JWT 路径）。
 * Validates: Requirements 2.12, 4.3, 4.4, 4.5, 4.6, 4.7, 5.2, 6.6
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startStrapiHarness, type StrapiHarness } from './helpers/strapi-harness';

const KINDS = [
  { name: 'Entry', uid: 'api::dream.dream', path: '/api/dreams', make: (t: string, _src?: string) => ({ rawContent: t } as Record<string, unknown>), field: 'rawContent', changed: { rawContent: 'changed' } },
  { name: 'Story', uid: 'api::story.story', path: '/api/stories', make: (t: string, src?: string) => ({ title: t, content: 'body', style: 'poetic', ...(src ? { sourceDreams: [src] } : {}) } as Record<string, unknown>), field: 'title', changed: { title: 'changed' } },
] as const;

describe('owner isolation (JWT)', () => {
  let h: StrapiHarness;
  beforeAll(async () => {
    h = await startStrapiHarness();
  });
  afterAll(async () => {
    if (h) await h.stop();
  });

  /** Story 需要 1-5 条来源梦境：给每个用户各准备一条自己的 Entry。 */
  const srcDream: Record<number, string> = {};
  beforeAll(async () => {
    for (const u of [h.userA, h.userB]) {
      const r = await h.http('POST', '/api/dreams', { token: u.jwt, body: { data: { rawContent: `src-${u.username}` } } });
      srcDream[u.id] = r.json.data.documentId;
    }
  });

  const ownerIdOf = async (uid: string, documentId: string) => {
    const row = await h.strapi.db.query(uid).findOne({ where: { documentId }, populate: { owner: true } });
    return { row, ownerId: row?.owner?.id ?? null };
  };

  for (const k of KINDS) {
    describe(k.name, () => {
      let bDoc: string;
      let ownerless: string;

      beforeAll(async () => {
        const created = await h.http('POST', k.path, { token: h.userB.jwt, body: { data: k.make(`B-${k.name}`, srcDream[h.userB.id]) } });
        expect(created.status, JSON.stringify(created.json)).toBe(201);
        bDoc = created.json.data.documentId;
        // 绕过 Document Service 中间件（它会拒绝无 owner 的写入）直接造一条无主记录
        const orphan = await h.strapi.db.query(k.uid).create({
          data: { ...k.make(`orphan-${k.name}`), documentId: `orphan${k.name.toLowerCase()}0000000000000` },
        });
        ownerless = orphan.documentId;
      });

      it('B owns what B created', async () => {
        expect((await ownerIdOf(k.uid, bDoc)).ownerId).toBe(h.userB.id);
      });

      it("A cannot read B's record (404)", async () => {
        const res = await h.http('GET', `${k.path}/${bDoc}`, { token: h.userA.jwt });
        expect(res.status).toBe(404);
      });

      it("A cannot update B's record; B's data unchanged", async () => {
        const res = await h.http('PUT', `${k.path}/${bDoc}`, { token: h.userA.jwt, body: { data: k.changed } });
        expect(res.status).toBe(404);
        const { row, ownerId } = await ownerIdOf(k.uid, bDoc);
        expect(row[k.field]).toBe(`B-${k.name}`);
        expect(ownerId).toBe(h.userB.id);
      });

      it("A cannot delete B's record; it still exists", async () => {
        const res = await h.http('DELETE', `${k.path}/${bDoc}`, { token: h.userA.jwt });
        expect(res.status).toBe(404);
        const { row } = await ownerIdOf(k.uid, bDoc);
        expect(row).toBeTruthy();
      });

      it("A's list excludes B's and ownerless records, even with forged owner filters", async () => {
        const urls = [
          k.path,
          `${k.path}?filters[owner][id][$eq]=${h.userB.id}`,
          `${k.path}?filters[owner][id]=${h.userB.id}`,
        ];
        for (const u of urls) {
          const res = await h.http('GET', u, { token: h.userA.jwt });
          expect(res.status).toBe(200);
          const ids = res.json.data.map((d: any) => d.documentId);
          expect(ids).not.toContain(bDoc);
          expect(ids).not.toContain(ownerless);
          expect(res.json.meta.pagination.total).toBe(ids.length);
        }
      });

      it('B sees own record but not the ownerless one in list', async () => {
        const res = await h.http('GET', k.path, { token: h.userB.jwt });
        const ids = res.json.data.map((d: any) => d.documentId);
        expect(ids).toContain(bDoc);
        expect(ids).not.toContain(ownerless);
      });

      it('ownerless record is invisible/immutable to JWT users', async () => {
        for (const u of [h.userA, h.userB]) {
          expect((await h.http('GET', `${k.path}/${ownerless}`, { token: u.jwt })).status).toBe(404);
          expect((await h.http('PUT', `${k.path}/${ownerless}`, { token: u.jwt, body: { data: k.changed } })).status).toBe(404);
          expect((await h.http('DELETE', `${k.path}/${ownerless}`, { token: u.jwt })).status).toBe(404);
        }
        const { row, ownerId } = await ownerIdOf(k.uid, ownerless);
        expect(row).toBeTruthy();
        expect(ownerId).toBeNull();
      });

      it("A's create with forged owner is overridden to A", async () => {
        const res = await h.http('POST', k.path, {
          token: h.userA.jwt,
          body: { data: { ...k.make(`A-forged-${k.name}`, srcDream[h.userA.id]), owner: h.userB.id } },
        });
        expect(res.status).toBe(201);
        expect((await ownerIdOf(k.uid, res.json.data.documentId)).ownerId).toBe(h.userA.id);
      });

      it('update trying to change owner is ignored', async () => {
        const created = await h.http('POST', k.path, { token: h.userA.jwt, body: { data: k.make(`A-own-${k.name}`, srcDream[h.userA.id]) } });
        const doc = created.json.data.documentId;
        const res = await h.http('PUT', `${k.path}/${doc}`, {
          token: h.userA.jwt,
          body: { data: { ...k.changed, owner: h.userB.id } },
        });
        expect(res.status).toBe(200);
        const { row, ownerId } = await ownerIdOf(k.uid, doc);
        expect(ownerId).toBe(h.userA.id);
        expect(row[k.field]).toBe('changed');
      });

      it('A can read and delete own record', async () => {
        const created = await h.http('POST', k.path, { token: h.userA.jwt, body: { data: k.make(`A-del-${k.name}`, srcDream[h.userA.id]) } });
        const doc = created.json.data.documentId;
        expect((await h.http('GET', `${k.path}/${doc}`, { token: h.userA.jwt })).status).toBe(200);
        expect((await h.http('DELETE', `${k.path}/${doc}`, { token: h.userA.jwt })).status).toBeLessThan(300);
        expect((await ownerIdOf(k.uid, doc)).row).toBeNull();
      });

      it('public (unauthenticated) requests are rejected', async () => {
        for (const [m, u, body] of [
          ['GET', k.path, undefined],
          ['GET', `${k.path}/${bDoc}`, undefined],
          ['POST', k.path, { data: k.make('x') }],
          ['PUT', `${k.path}/${bDoc}`, { data: k.changed }],
          ['DELETE', `${k.path}/${bDoc}`, undefined],
        ] as const) {
          const res = await h.http(m, u, { body });
          expect([401, 403]).toContain(res.status);
        }
        expect((await ownerIdOf(k.uid, bDoc)).row[k.field]).toBe(`B-${k.name}`);
      });
    });
  }

  it('/api/users/me returns the user without password', async () => {
    const res = await h.http('GET', '/api/users/me', { token: h.userA.jwt });
    expect(res.status).toBe(200);
    expect(res.json.id).toBe(h.userA.id);
    expect(res.json).not.toHaveProperty('password');
    expect(JSON.stringify(res.json)).not.toContain(h.userA.password);
  });
});
