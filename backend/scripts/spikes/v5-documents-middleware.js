#!/usr/bin/env node
/**
 * V5 spike: what does the `strapi.documents.use` middleware `ctx` look like for
 * findMany / findOne / create / update / delete, and can the Koa `ctx.state.user`
 * be reached from inside it?
 *
 * Isolation (safe to run in parallel with other spikes):
 *  - builds a temp app dir from backend/dist (compiled config + src), symlinks node_modules;
 *  - copies backend/.tmp/data.db into the temp dir (the original is never opened);
 *  - the probe middleware, the `owner` relation on dream and the role grants live ONLY in
 *    the temp dir / temp DB copy (no shared backend src/config is edited);
 *  - listens on port 1445.
 *
 * Usage (from backend/):  node scripts/spikes/v5-documents-middleware.js
 * Prereq: backend/dist exists (npm run build) and backend/.env holds the secrets.
 * Exit code 0 = PASS (ctx.state.user reachable from the documents middleware, via the
 *            Strapi request-context store), 1 = FAIL (use controller-override fallback),
 *            2 = spike error.
 * A machine-readable summary is printed after the line "=== SUMMARY JSON ===".
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const BACKEND = path.resolve(__dirname, '..', '..');
const PORT = 1445;
const BASE = `http://127.0.0.1:${PORT}`;

function loadDotenv(file) {
  const env = {};
  if (!fs.existsSync(file)) return env;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2];
  }
  return env;
}

// Probe middleware source, written into the temp app only.
const PROBE_INDEX = `'use strict';
const events = [];
let label = null;
global.__V5 = { events, setLabel: (l) => { label = l; } };

function shape(v, depth = 0) {
  if (v === null || v === undefined) return v === null ? null : 'undefined';
  if (typeof v === 'function') return 'function';
  if (typeof v !== 'object') return typeof v;
  if (Array.isArray(v)) return 'array(' + v.length + ')';
  if (depth >= 2) return 'object';
  const out = {};
  for (const k of Object.keys(v)) out[k] = shape(v[k], depth + 1);
  return out;
}

module.exports = {
  register({ strapi }) {
    strapi.documents.use(async (ctx, next) => {
      if (ctx.uid !== 'api::dream.dream') return next();
      const koa = strapi.requestContext.get();
      const ev = {
        label,
        action: ctx.action,
        uid: ctx.uid,
        ctxKeys: Object.keys(ctx),
        ctxProtoKeys: Object.getOwnPropertyNames(Object.getPrototypeOf(ctx) || {}),
        paramsKeys: ctx.params ? Object.keys(ctx.params) : null,
        params: ctx.params ? JSON.parse(JSON.stringify(ctx.params, (k, v) => (k === 'data' && v && typeof v === 'object' ? { __keys: Object.keys(v), ...v } : v))) : null,
        paramsShape: shape(ctx.params),
        optionsShape: shape(ctx.options),
        hasContentType: !!ctx.contentType,
        contentTypeUid: ctx.contentType && ctx.contentType.uid,
        hasTrx: 'trx' in ctx,
        // --- can we reach the Koa request? ---
        requestContextAvailable: !!koa,
        koaMethodPath: koa ? koa.method + ' ' + koa.path : null,
        koaStateUser: koa && koa.state && koa.state.user ? { id: koa.state.user.id, documentId: koa.state.user.documentId } : null,
        koaStateAuthStrategy: koa && koa.state && koa.state.auth ? koa.state.auth.strategy && koa.state.auth.strategy.name : null,
        koaStateKeys: koa && koa.state ? Object.keys(koa.state) : null,
        ctxHasKoaState: !!(ctx.state || ctx.request),
      };
      events.push(ev);
      return next();
    });
  },
  bootstrap() {},
};
`;

function slimEvent(e) {
  return {
    label: e.label,
    action: e.action,
    ctxKeys: e.ctxKeys,
    paramsKeys: e.paramsKeys,
    params: e.params,
    optionsShape: e.optionsShape,
    hasContentType: e.hasContentType,
    hasTrx: e.hasTrx,
    requestContextAvailable: e.requestContextAvailable,
    koaMethodPath: e.koaMethodPath,
    koaStateUser: e.koaStateUser,
    koaStateAuthStrategy: e.koaStateAuthStrategy,
    ctxHasKoaState: e.ctxHasKoaState,
  };
}

async function http(method, url, { token, body } = {}) {
  const res = await fetch(BASE + url, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch (_) {}
  return { status: res.status, json };
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v5-spike-'));
  const app = path.join(tmp, 'app');
  fs.mkdirSync(app);
  fs.cpSync(path.join(BACKEND, 'dist', 'config'), path.join(app, 'config'), { recursive: true });
  fs.cpSync(path.join(BACKEND, 'dist', 'src'), path.join(app, 'src'), { recursive: true });
  fs.copyFileSync(path.join(BACKEND, 'package.json'), path.join(app, 'package.json'));
  fs.symlinkSync(path.join(BACKEND, 'node_modules'), path.join(app, 'node_modules'), 'dir');
  fs.mkdirSync(path.join(app, 'public', 'uploads'), { recursive: true });
  // database.js resolves the file as <config>/../../<DATABASE_FILENAME> => <tmp>/data.db
  fs.copyFileSync(path.join(BACKEND, '.tmp', 'data.db'), path.join(tmp, 'data.db'));

  // Temp-only: replace the app's index with the probe (the real middleware chain is not needed here)
  fs.writeFileSync(path.join(app, 'src', 'index.js'), PROBE_INDEX);
  // Temp-only: add the `owner` relation the design will add in task 3.1
  const schemaFile = path.join(app, 'src', 'api', 'dream', 'content-types', 'dream', 'schema.json');
  const schema = JSON.parse(fs.readFileSync(schemaFile, 'utf8'));
  schema.attributes.owner = { type: 'relation', relation: 'manyToOne', target: 'plugin::users-permissions.user' };
  fs.writeFileSync(schemaFile, JSON.stringify(schema, null, 2));

  const dotenv = loadDotenv(path.join(BACKEND, '.env'));
  Object.assign(process.env, dotenv, {
    HOST: '127.0.0.1',
    PORT: String(PORT),
    DATABASE_CLIENT: 'sqlite',
    DATABASE_FILENAME: 'data.db',
    NODE_ENV: 'development',
    STRAPI_TELEMETRY_DISABLED: 'true',
    STRAPI_DISABLE_UPDATE_NOTIFICATION: 'true',
  });
  process.chdir(app);

  const { createStrapi } = require(path.join(BACKEND, 'node_modules', '@strapi', 'strapi'));
  const strapi = await createStrapi({ appDir: app, distDir: app, serveAdminPanel: false }).load();
  let code = 2;
  const record = {};
  const V5 = () => global.__V5;
  // Run one step and capture only the middleware events fired during it
  async function step(label, fn) {
    V5().setLabel(label);
    const start = V5().events.length;
    const out = await fn();
    const evs = V5().events.slice(start).map(slimEvent);
    record[label] = { result: out, events: evs };
    console.log(`\n--- ${label} ---`);
    console.log('result:', JSON.stringify(out));
    for (const e of evs) console.log('event:', JSON.stringify(e));
    return out;
  }

  try {
    await strapi.start();

    // ---- fixtures (all in the temp DB copy) ----
    const role = await strapi.db.query('plugin::users-permissions.role').findOne({ where: { type: 'authenticated' } });
    for (const a of ['find', 'findOne', 'create', 'update', 'delete']) {
      await strapi.db.query('plugin::users-permissions.permission').create({
        data: { action: `api::dream.dream.${a}`, role: role.id },
      });
    }
    const username = `v5spike${Date.now()}`;
    const password = 'Spike-Passw0rd-12345';
    const user = await strapi.plugin('users-permissions').service('user').add({
      username, email: `${username}@example.invalid`, password,
      provider: 'local', confirmed: true, blocked: false, role: role.id,
    });
    const login = await http('POST', '/api/auth/local', { body: { identifier: username, password } });
    const jwt = login.json && login.json.jwt;
    if (!jwt) throw new Error('login failed ' + JSON.stringify(login));

    const tokenService = strapi.service('admin::api-token');
    const apiTok = await tokenService.create({
      name: `v5-spike-${Date.now()}`, description: 'v5 spike', type: 'full-access', lifespan: null,
    });
    const apiToken = apiTok.accessKey;

    // ---- A. REST with a user JWT (users-permissions strategy) ----
    let docId;
    await step('A1 REST create (JWT)', async () => {
      // A user JWT sending `owner` is itself probed first (REST input sanitization), then the realistic body.
      const withOwner = await http('POST', '/api/dreams', { token: jwt, body: { data: { rawContent: 'v5 spike owner-in-body', owner: user.id } } });
      const r = await http('POST', '/api/dreams', { token: jwt, body: { data: { rawContent: 'v5 spike' } } });
      docId = r.json && r.json.data && r.json.data.documentId;
      return { status: r.status, ownerInBodyStatus: withOwner.status, ownerInBodyError: withOwner.json && withOwner.json.error && withOwner.json.error.message };
    });
    await step('A2 REST find (JWT)', async () => ({ status: (await http('GET', '/api/dreams?filters[rawContent][$eq]=v5%20spike', { token: jwt })).status }));
    await step('A3 REST findOne (JWT)', async () => ({ status: (await http('GET', `/api/dreams/${docId}`, { token: jwt })).status }));
    await step('A4 REST update (JWT)', async () => ({ status: (await http('PUT', `/api/dreams/${docId}`, { token: jwt, body: { data: { title: 't' } } })).status }));
    await step('A5 REST delete (JWT)', async () => ({ status: (await http('DELETE', `/api/dreams/${docId}`, { token: jwt })).status }));

    // ---- B. REST with an API token (no end user) ----
    let docId2;
    await step('B1 REST create (API token)', async () => {
      const r = await http('POST', '/api/dreams', { token: apiToken, body: { data: { rawContent: 'v5 spike api' } } });
      docId2 = r.json && r.json.data && r.json.data.documentId;
      return { status: r.status };
    });
    await step('B2 REST find (API token)', async () => ({ status: (await http('GET', '/api/dreams', { token: apiToken })).status }));
    await step('B3 REST delete (API token)', async () => ({ status: (await http('DELETE', `/api/dreams/${docId2}`, { token: apiToken })).status }));

    // ---- C. Direct Document Service call outside any HTTP request (bootstrap/cron/script) ----
    let docId3;
    await step('C1 direct create (no HTTP)', async () => {
      const d = await strapi.documents('api::dream.dream').create({ data: { rawContent: 'v5 direct' } });
      docId3 = d.documentId; return { ok: true };
    });
    await step('C2 direct findMany (no HTTP)', async () => ({ n: (await strapi.documents('api::dream.dream').findMany({ filters: { rawContent: 'v5 direct' } })).length }));
    await step('C3 direct findOne (no HTTP)', async () => ({ found: !!(await strapi.documents('api::dream.dream').findOne({ documentId: docId3 })) }));
    await step('C4 direct update (no HTTP)', async () => { await strapi.documents('api::dream.dream').update({ documentId: docId3, data: { title: 'x' } }); return { ok: true }; });
    await step('C5 direct delete (no HTTP)', async () => { await strapi.documents('api::dream.dream').delete({ documentId: docId3 }); return { ok: true }; });

    // ---- D. Can the middleware mutate params? (filter injection on findMany, owner on create) ----
    // Second probe: register a mutating middleware now (temp app only) and see whether it takes effect.
    const otherOwner = await strapi.plugin('users-permissions').service('user').add({
      username: `${username}b`, email: `${username}b@example.invalid`, password,
      provider: 'local', confirmed: true, blocked: false, role: role.id,
    });
    await strapi.documents('api::dream.dream').create({ data: { rawContent: 'v5 mut A', owner: user.id } });
    await strapi.documents('api::dream.dream').create({ data: { rawContent: 'v5 mut B', owner: otherOwner.id } });
    strapi.documents.use(async (ctx, next) => {
      if (ctx.uid !== 'api::dream.dream') return next();
      const koa = strapi.requestContext.get();
      const u = koa && koa.state && koa.state.user;
      if (!u) return next();
      if (ctx.action === 'findMany') {
        ctx.params.filters = { $and: [ctx.params.filters || {}, { owner: { id: { $eq: u.id } } }] };
      }
      if (ctx.action === 'create') {
        ctx.params.data = { ...(ctx.params.data || {}), owner: u.id };
      }
      return next();
    });
    await step('D1 findMany filter injection via requestContext user (JWT)', async () => {
      const r = await http('GET', '/api/dreams?filters[rawContent][$contains]=v5%20mut', { token: jwt });
      return { status: r.status, rawContents: (r.json && r.json.data || []).map((d) => d.rawContent) };
    });
    await step('D2 create owner override via requestContext user (JWT, no owner in body)', async () => {
      // owner is injected by the middleware; the client body carries none (REST rejects `owner` from this role, see A1)
      const r = await http('POST', '/api/dreams', { token: jwt, body: { data: { rawContent: 'v5 override' } } });
      const dd = await strapi.db.query('api::dream.dream').findOne({ where: { rawContent: 'v5 override' }, populate: ['owner'] });
      return { status: r.status, storedOwnerId: dd && dd.owner && dd.owner.id, expectedOwnerId: user.id, otherOwnerId: otherOwner.id };
    });

    // ---- verdict ----
    const jwtEvents = ['A1 REST create (JWT)', 'A2 REST find (JWT)', 'A3 REST findOne (JWT)', 'A4 REST update (JWT)', 'A5 REST delete (JWT)']
      .flatMap((k) => record[k].events);
    const jwtReachable = jwtEvents.length > 0 && jwtEvents.every((e) => e.koaStateUser && e.koaStateUser.id === user.id);
    const apiEvents = ['B1 REST create (API token)', 'B2 REST find (API token)', 'B3 REST delete (API token)'].flatMap((k) => record[k].events);
    const apiNoUser = apiEvents.length > 0 && apiEvents.every((e) => !e.koaStateUser);
    const directNoKoa = ['C1 direct create (no HTTP)', 'C2 direct findMany (no HTTP)', 'C3 direct findOne (no HTTP)', 'C4 direct update (no HTTP)', 'C5 direct delete (no HTTP)']
      .flatMap((k) => record[k].events).every((e) => !e.requestContextAvailable || !e.koaStateUser);
    const d1 = record['D1 findMany filter injection via requestContext user (JWT)'].result;
    const d2 = record['D2 create owner override via requestContext user (JWT, no owner in body)'].result;
    const filterInjectionWorks = d1.status === 200 && d1.rawContents.length === 1 && d1.rawContents[0] === 'v5 mut A';
    const createOverrideWorks = d2.storedOwnerId === user.id;

    const summary = {
      ctxDirectlyExposesKoaState: record['A1 REST create (JWT)'].events.some((e) => e.ctxHasKoaState),
      koaUserReachableViaRequestContext_jwt: jwtReachable,
      apiTokenHasNoUser: apiNoUser,
      directCallsHaveNoUser: directNoKoa,
      filterInjectionOnFindManyWorks: filterInjectionWorks,
      createOwnerOverrideWorks: createOverrideWorks,
      eventsPerRestCall: Object.fromEntries(Object.entries(record).map(([k, v]) => [k, v.events.map((e) => e.action)])),
    };
    console.log('\n=== SUMMARY JSON ===');
    console.log(JSON.stringify(summary, null, 2));

    if (jwtReachable && filterInjectionWorks && createOverrideWorks) {
      console.log('RESULT: PASS - ctx.state.user reachable from documents middleware via strapi.requestContext.get()');
      code = 0;
    } else {
      console.log('RESULT: FAIL - use fallback: controller override as main path; middleware only guards create-without-owner');
      code = 1;
    }
  } catch (e) {
    console.error('spike error:', e);
    code = 2;
  } finally {
    try { await strapi.destroy(); } catch (_) {}
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  process.exit(code);
}

main().catch((e) => { console.error(e); process.exit(2); });
