/**
 * Spike V4：全局中间件 与 users-permissions 鉴权策略 的执行顺序——ctx.state.user 在哪个扩展点已被填充。
 * 候选扩展点：
 *   A  register() 中的 strapi.server.use（下行阶段，调用 next() 之前）
 *   B  config/middlewares.js 数组中的自定义中间件 global::probe（放在 strapi::body 之后，下行阶段）
 *   B' 同一中间件在 await next() 之后（上行阶段）
 *   C  路由级 policy（config.policies: ['global::probe-policy']）
 *   D  controller 入口（对照）
 * 隔离：在系统临时目录建一个最小 Strapi 应用（符号链接 backend/node_modules，全新的独立 sqlite，
 * 端口 1444），不读写 backend/.tmp/data.db，不改 backend/src 与 backend/config。
 * 运行：node scripts/spikes/v4-middleware-order.js   （在 backend 目录下）
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const assert = require('assert');
const crypto = require('crypto');
const BACKEND = path.resolve(__dirname, '..', '..');
const PORT = 1444;
const APP = fs.mkdtempSync(path.join(os.tmpdir(), 'v4-spike-'));
const b64 = () => crypto.randomBytes(16).toString('base64');
const mk = (...p) => fs.mkdirSync(path.join(APP, ...p), { recursive: true });
const wf = (rel, s) => {
  mk(path.dirname(rel));
  fs.writeFileSync(path.join(APP, rel), s);
};

// --- 1. 探针：每个扩展点把「看到的 ctx.state.user」写入 global.__v4.trace ---
const REC = `const rec = (point, ctx) => (global.__v4.trace.push({ point, req: ctx.state.__reqId, user: ctx.state.user ? ctx.state.user.username : null, hasAuth: !!ctx.state.auth }));`;
wf(
  'src/index.js',
  `
${REC}
module.exports = {
  register({ strapi }) {
    global.__v4 = { trace: [] };
    // 候选 A
    strapi.server.use(async (ctx, next) => {
      if (!ctx.path.startsWith('/api/probes')) return next();
      ctx.state.__reqId = ctx.get('x-req');
      rec('A.server.use(before next)', ctx);
      await next();
      rec('A.server.use(after next)', ctx);
    });
  },
  bootstrap() {},
};
`
);
wf(
  'src/middlewares/probe.js',
  `
${REC}
module.exports = () => async (ctx, next) => {
  if (!ctx.path.startsWith('/api/probes')) return next();
  rec('B.config-array middleware(before next)', ctx);
  await next();
  rec('B.config-array middleware(after next)', ctx);
};
`
);
wf(
  'src/policies/probe-policy.js',
  `
${REC}
module.exports = (policyContext) => {
  // policyContext.state === ctx.state
  global.__v4.trace.push({ point: 'C.route policy', req: policyContext.state.__reqId, user: policyContext.state.user ? policyContext.state.user.username : null, hasAuth: !!policyContext.state.auth });
  return true;
};
`
);
wf(
  'src/api/probe/content-types/probe/schema.json',
  JSON.stringify({
    kind: 'collectionType',
    collectionName: 'probes',
    info: { singularName: 'probe', pluralName: 'probes', displayName: 'Probe' },
    options: { draftAndPublish: false },
    attributes: { title: { type: 'string' } },
  })
);
wf(
  'src/api/probe/routes/probe.js',
  `
module.exports = {
  routes: [
    { method: 'GET', path: '/probes', handler: 'probe.find', config: { policies: ['global::probe-policy'] } },
  ],
};
`
);
wf(
  'src/api/probe/controllers/probe.js',
  `
const { factories } = require('@strapi/strapi');
module.exports = factories.createCoreController('api::probe.probe', () => ({
  async find(ctx) {
    global.__v4.trace.push({ point: 'D.controller', req: ctx.state.__reqId, user: ctx.state.user ? ctx.state.user.username : null, hasAuth: !!ctx.state.auth });
    ctx.body = { ok: true };
  },
}));
`
);
wf('src/api/probe/services/probe.js', `module.exports = require('@strapi/strapi').factories.createCoreService('api::probe.probe');`);

// --- 2. 临时配置 ---
wf('config/server.js', `module.exports = () => ({ host: '127.0.0.1', port: ${PORT}, app: { keys: ['${b64()}', '${b64()}'] } });`);
wf('config/admin.js', `module.exports = () => ({ auth: { secret: '${b64()}' }, apiToken: { salt: '${b64()}' }, transfer: { token: { salt: '${b64()}' } }, secrets: { encryptionKey: '${b64()}' }, flags: { nps: false, promoteEE: false } });`);
wf('config/api.js', `module.exports = { rest: { defaultLimit: 25, maxLimit: 100 } };`);
wf('config/plugins.js', `module.exports = () => ({ 'users-permissions': { config: { jwtSecret: '${b64()}' } } });`);
wf('config/database.js', `module.exports = () => ({ connection: { client: 'sqlite', connection: { filename: ${JSON.stringify(path.join(APP, 'spike.db'))} }, useNullAsDefault: true } });`);
wf(
  'config/middlewares.js',
  `module.exports = ['strapi::logger','strapi::errors','strapi::security','strapi::cors','strapi::poweredBy','strapi::query','strapi::body','global::probe','strapi::session','strapi::favicon','strapi::public'];`
);
wf('package.json', JSON.stringify({ name: 'v4-spike', version: '0.0.0', dependencies: { '@strapi/strapi': '5.61.0', '@strapi/plugin-users-permissions': '5.61.0' } }));
mk('public', 'uploads');
fs.symlinkSync(path.join(BACKEND, 'node_modules'), path.join(APP, 'node_modules'), 'dir');

function get(token, reqId) {
  return new Promise((resolve, reject) => {
    const headers = { 'x-req': reqId };
    if (token) headers.Authorization = 'Bearer ' + token;
    http
      .get({ host: '127.0.0.1', port: PORT, path: '/api/probes', headers }, (res) => {
        let buf = '';
        res.on('data', (c) => (buf += c));
        res.on('end', () => resolve({ status: res.statusCode, body: buf }));
      })
      .on('error', reject);
  });
}
const pick = (req) => global.__v4.trace.filter((t) => t.req === req).map((t) => `${t.point} => user=${t.user}`);

async function main() {
  process.chdir(APP);
  const { createStrapi } = require(require.resolve('@strapi/strapi', { paths: [BACKEND] }));
  const app = await createStrapi({ appDir: APP, distDir: APP, autoReload: false, serveAdminPanel: false }).load();
  let failed = true;
  try {
    await app.start();
    const role = await app.db.query('plugin::users-permissions.role').findOne({ where: { type: 'authenticated' } });
    await app.db.query('plugin::users-permissions.permission').create({ data: { action: 'api::probe.probe.find', role: role.id } });
    const user = await app.plugin('users-permissions').service('user').add({
      username: 'alice', email: 'alice@example.com', provider: 'local', confirmed: true, blocked: false,
      role: role.id, password: 'Correct-Pass-1',
    });
    const jwt = app.plugin('users-permissions').service('jwt').issue({ id: user.id });

    const authed = await get(jwt, 'authed');
    const anon = await get(null, 'anon');
    const badTok = await get('not-a-jwt', 'bad');
    console.log('authed ->', authed.status, authed.body);
    console.log(pick('authed').join('\n'));
    console.log('anon (no token) ->', anon.status);
    console.log(pick('anon').join('\n') || '(no probe reached)');
    console.log('invalid token ->', badTok.status);
    console.log(pick('bad').join('\n') || '(no probe reached)');

    const at = (req, point) => global.__v4.trace.find((t) => t.req === req && t.point === point);
    assert.strictEqual(authed.status, 200, '带有效 JWT 请求应为 200：' + authed.status + authed.body);
    // 结论断言（记录实际观察；V4 判定：中间件下行阶段读不到 user，policy 读得到）
    const aBefore = at('authed', 'A.server.use(before next)');
    const bBefore = at('authed', 'B.config-array middleware(before next)');
    const aAfter = at('authed', 'A.server.use(after next)');
    const bAfter = at('authed', 'B.config-array middleware(after next)');
    const policy = at('authed', 'C.route policy');
    const ctrl = at('authed', 'D.controller');
    const summary = {
      'A.before': aBefore.user, 'B.before': bBefore.user, 'A.after': aAfter.user, 'B.after': bAfter.user,
      'C.policy': policy.user, 'D.controller': ctrl.user,
    };
    console.log('SUMMARY', JSON.stringify(summary));
    assert.strictEqual(aBefore.user, null, 'A 下行阶段不应已有 user');
    assert.strictEqual(bBefore.user, null, 'B 下行阶段不应已有 user');
    assert.strictEqual(policy.user, 'alice', 'policy 应能读到 user');
    assert.strictEqual(ctrl.user, 'alice');
    // policy 先于 controller
    const order = global.__v4.trace.filter((t) => t.req === 'authed').map((t) => t.point);
    assert(order.indexOf('C.route policy') < order.indexOf('D.controller'), 'policy 应先于 controller');
    console.log('ORDER', order.join(' -> '));
    console.log('RESULT: PASS（中间件先于鉴权；需走 policy 退回方案）');
    failed = false;
  } finally {
    try { await app.destroy(); } catch {}
    fs.rmSync(APP, { recursive: true, force: true });
  }
  process.exit(failed ? 1 : 0);
}
main().catch((e) => {
  console.error('RESULT: FAIL', e && e.stack ? e.stack : e);
  fs.rmSync(APP, { recursive: true, force: true });
  process.exit(1);
});
