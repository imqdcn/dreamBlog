import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startStrapiHarness, type StrapiHarness } from './strapi-harness';

describe('strapi-harness', () => {
  let h: StrapiHarness;
  beforeAll(async () => {
    h = await startStrapiHarness();
  });
  afterAll(async () => {
    if (h) await h.stop();
  });

  it('uses an isolated temp database, not backend/.tmp/data.db', () => {
    const file = h.strapi.config.get('database.connection.connection.filename');
    expect(path.resolve(file).startsWith(h.tmpDir) || fs.realpathSync(path.dirname(file)).startsWith(fs.realpathSync(h.tmpDir))).toBe(true);
    expect(file).not.toContain(path.join('backend', '.tmp'));
  });

  it('creates two distinct users whose JWTs authenticate as themselves', async () => {
    expect(h.userA.id).not.toBe(h.userB.id);
    const a = await h.http('GET', '/api/users/me', { token: h.userA.jwt });
    const b = await h.http('GET', '/api/users/me', { token: h.userB.jwt });
    expect(a.json.id).toBe(h.userA.id);
    expect(b.json.id).toBe(h.userB.id);
  });

  it('creates a working API token', async () => {
    const token = await h.createApiToken();
    const res = await h.http('GET', '/api/dreams', { token });
    expect(res.status).toBe(200);
  });
});
