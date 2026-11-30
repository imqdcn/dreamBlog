/**
 * V7 spike: what does a users-permissions login JWT actually contain, and how can
 * Studio_Service resolve the numeric `id` to a `documentId`?
 *
 * Checks:
 *  1. payload keys of POST /api/auth/local JWT (expect only id/iat/exp, numeric id)
 *  2. GET /api/users/:id with a full-access API token          -> documentId?
 *  3. GET /api/users?filters[id][$eq]=:id with full-access token -> documentId?
 *  4. same with a custom API token holding only
 *     plugin::users-permissions.user.{find,findOne}            -> works? (least privilege)
 *  5. GET /api/users/me with the user's own JWT                 -> documentId?
 *  6. the resolved documentId is stable across calls (cache is safe)
 *
 * Isolation (safe to run in parallel with other spikes):
 *  - temp app built from backend/dist (config + src), node_modules symlinked;
 *  - backend/.tmp/data.db is COPIED to the temp dir, the original is never opened;
 *  - no shared source is edited; port 1447.
 *
 * Usage (from studio-service/):  npx vite-node scripts/spikes/v7-jwt-payload.ts
 * Prereq: backend/dist exists (npm run build in backend) and backend/.env holds secrets.
 * Exit code 0 = PASS, 1 = FAIL, 2 = spike error.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BACKEND = path.resolve(HERE, '..', '..', '..', 'backend');
const PORT = 1447;
const BASE = `http://127.0.0.1:${PORT}`;

function loadDotenv(file: string): Record<string, string> {
  const env: Record<string, string> = {};
  if (!fs.existsSync(file)) return env;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2];
  }
  return env;
}

function decode(jwt: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8'));
}

async function get(url: string, token: string) {
  const res = await fetch(BASE + url, { headers: { authorization: `Bearer ${token}` } });
  let body: any = null;
  try { body = await res.json(); } catch { /* ignore */ }
  return { status: res.status, body };
}

const results: Array<{ name: string; ok: boolean; note: string }> = [];
function record(name: string, ok: boolean, note: string) {
  results.push({ name, ok, note });
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} :: ${note}`);
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v7-spike-'));
  const app = path.join(tmp, 'app');
  fs.mkdirSync(app);
  fs.cpSync(path.join(BACKEND, 'dist', 'config'), path.join(app, 'config'), { recursive: true });
  fs.cpSync(path.join(BACKEND, 'dist', 'src'), path.join(app, 'src'), { recursive: true });
  fs.copyFileSync(path.join(BACKEND, 'package.json'), path.join(app, 'package.json'));
  fs.symlinkSync(path.join(BACKEND, 'node_modules'), path.join(app, 'node_modules'), 'dir');
  fs.mkdirSync(path.join(app, 'public', 'uploads'), { recursive: true });
  fs.copyFileSync(path.join(BACKEND, '.tmp', 'data.db'), path.join(tmp, 'data.db'));

  Object.assign(process.env, loadDotenv(path.join(BACKEND, '.env')), {
    HOST: '127.0.0.1',
    PORT: String(PORT),
    DATABASE_CLIENT: 'sqlite',
    DATABASE_FILENAME: 'data.db',
    NODE_ENV: 'development',
    STRAPI_TELEMETRY_DISABLED: 'true',
    STRAPI_DISABLE_UPDATE_NOTIFICATION: 'true',
  });
  process.chdir(app);

  const req = createRequire(path.join(BACKEND, 'package.json'));
  const { createStrapi } = req('@strapi/strapi');
  const strapi = await createStrapi({ appDir: app, distDir: app, serveAdminPanel: false }).load();
  let code = 2;
  try {
    await strapi.start();
    const role = await strapi.db.query('plugin::users-permissions.role').findOne({ where: { type: 'authenticated' } });
    const username = `v7spike${Date.now()}`;
    const password = 'Spike-Passw0rd-12345';
    const created = await strapi.plugin('users-permissions').service('user').add({
      username,
      email: `${username}@example.invalid`,
      password,
      provider: 'local',
      confirmed: true,
      blocked: false,
      role: role.id,
    });
    const expectedDocId: string = created.documentId;
    console.log('created user id =', created.id, 'documentId =', expectedDocId);

    // 1. login payload
    const res = await fetch(`${BASE}/api/auth/local`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: username, password }),
    });
    const login: any = await res.json();
    if (!res.ok || !login.jwt) throw new Error(`login failed: ${res.status} ${JSON.stringify(login)}`);
    const payload = decode(login.jwt);
    const keys = Object.keys(payload).sort();
    console.log('payload =', JSON.stringify(payload));
    console.log('login response user keys =', Object.keys(login.user ?? {}).join(','));
    record(
      '1 payload only {id,iat,exp} with numeric id',
      keys.join(',') === 'exp,iat,id' && typeof payload.id === 'number',
      `keys=${keys.join(',')} typeof id=${typeof payload.id}`
    );
    record(
      '1b login response body carries documentId (informational)',
      typeof login.user?.documentId === 'string',
      `user.documentId=${login.user?.documentId}`
    );
    const numericId = payload.id as number;

    // API tokens
    const tokenSvc = strapi.service('admin::api-token');
    const full = await tokenSvc.create({ name: `v7-full-${Date.now()}`, description: 'v7', type: 'full-access', lifespan: null });
    let customAccess: string | null = null;
    let customErr = '';
    try {
      const custom = await tokenSvc.create({
        name: `v7-custom-${Date.now()}`,
        description: 'v7',
        type: 'custom',
        lifespan: null,
        permissions: ['plugin::users-permissions.user.find', 'plugin::users-permissions.user.findOne'],
      });
      customAccess = custom.accessKey;
    } catch (e: any) {
      customErr = String(e?.message ?? e);
    }

    // 2. /api/users/:id with full-access token
    const r2 = await get(`/api/users/${numericId}`, full.accessKey);
    record('2 GET /api/users/:id (full-access token)', r2.status === 200 && r2.body?.documentId === expectedDocId,
      `status=${r2.status} documentId=${r2.body?.documentId}`);

    // 3. filter by id
    const r3 = await get(`/api/users?filters[id][$eq]=${numericId}`, full.accessKey);
    const row3 = Array.isArray(r3.body) ? r3.body[0] : undefined;
    record('3 GET /api/users?filters[id] (full-access token)', r3.status === 200 && row3?.documentId === expectedDocId,
      `status=${r3.status} count=${Array.isArray(r3.body) ? r3.body.length : 'n/a'} documentId=${row3?.documentId}`);

    // 4. custom token, least privilege
    if (customAccess) {
      const r4 = await get(`/api/users/${numericId}`, customAccess);
      record('4 GET /api/users/:id (custom token, user.findOne only)', r4.status === 200 && r4.body?.documentId === expectedDocId,
        `status=${r4.status} documentId=${r4.body?.documentId} body=${r4.status === 200 ? '' : JSON.stringify(r4.body)}`);
      if (r4.status === 200) console.log('response keys =', Object.keys(r4.body).join(','));
    } else {
      record('4 create custom token with users-permissions actions', false, customErr);
    }

    // 5. /users/me with user's own JWT
    const r5 = await get('/api/users/me', login.jwt);
    record('5 GET /api/users/me (user JWT)', r5.status === 200 && r5.body?.documentId === expectedDocId && r5.body?.id === numericId,
      `status=${r5.status} id=${r5.body?.id} documentId=${r5.body?.documentId}`);

    // 6. stable
    const r6 = await get(`/api/users/${numericId}`, full.accessKey);
    record('6 mapping stable across calls', r6.body?.documentId === expectedDocId, `documentId=${r6.body?.documentId}`);

    // 7. unknown id
    const r7 = await get('/api/users/99999999', full.accessKey);
    // Observed: Strapi answers 204 (empty body) rather than 404; either way no documentId is returned.
    record('7 unknown numeric id -> no documentId (204/404)', (r7.status === 204 || r7.status === 404) && !r7.body?.documentId, `status=${r7.status}`);

    // Which methods are required to pass: 1, and at least one token-based lookup
    const must = results.filter((r) => r.name.startsWith('1 '));
    const lookup = results.some((r) => /^(2|3|4|5) /.test(r.name) && r.ok);
    code = must.every((r) => r.ok) && lookup ? 0 : 1;
    console.log(code === 0 ? 'RESULT: PASS' : 'RESULT: FAIL');
  } catch (e) {
    console.error('spike error:', e);
    code = 2;
  } finally {
    try { await strapi.destroy(); } catch { /* ignore */ }
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  process.exit(code);
}

main().catch((e) => { console.error(e); process.exit(2); });
