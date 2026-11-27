/**
 * Spike V3：register() 中的 strapi.server.use 全局中间件能否在路由与鉴权前拦截 /api/auth/local。
 * 隔离：在系统临时目录建一个最小 Strapi 应用（符号链接 backend/node_modules，
 * 独立 sqlite、端口 1443），不读写 backend/.tmp/data.db，不改 backend/src 与 backend/config。
 * 运行：node scripts/spikes/v3-server-use.js   （在 backend 目录下）
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const assert = require('assert');
const crypto = require('crypto');

const BACKEND = path.resolve(__dirname, '..', '..');
const PORT = 1443;
const APP = fs.mkdtempSync(path.join(os.tmpdir(), 'v3-spike-'));
const b64 = () => crypto.randomBytes(16).toString('base64');

// --- 1. 把真实的 LoginGuard (TS) 转译进临时应用 ---
const ts = require(require.resolve('typescript', { paths: [BACKEND] }));
const guardSrc = fs.readFileSync(path.join(BACKEND, 'src/middlewares/login-guard.ts'), 'utf8');
fs.mkdirSync(path.join(APP, 'src'), { recursive: true });
fs.mkdirSync(path.join(APP, 'config'), { recursive: true });
fs.mkdirSync(path.join(APP, 'public', 'uploads'), { recursive: true });
fs.writeFileSync(
  path.join(APP, 'src/login-guard.js'),
  ts.transpileModule(guardSrc, { compilerOptions: { module: 'commonjs', target: 'es2020' } }).outputText
);

// --- 2. 临时应用：register() 里用 strapi.server.use ---
fs.writeFileSync(
  path.join(APP, 'src/index.js'),
  `
const { LoginGuard } = require('./login-guard');
module.exports = {
  register({ strapi }) {
    global.__v3 = { serverAtRegister: !!strapi.server && typeof strapi.server.use === 'function', trace: [] };
    const guard = new LoginGuard();
    strapi.server.use(async (ctx, next) => {
      if (ctx.method !== 'POST' || ctx.path !== '/api/auth/local') return next();
      // 记录进入时的状态：此时路由未匹配、鉴权未执行、body 未解析
      global.__v3.trace.push({ routeMatched: !!ctx._matchedRoute, hasAuthState: !!(ctx.state && ctx.state.auth), bodyParsed: ctx.request.body !== undefined });
      const key = ctx.request.ip;
      const st = guard.check(key);
      if (st.locked) {
        ctx.status = 429;
        ctx.set('Retry-After', String(Math.ceil(st.retryAfterMs / 1000)));
        ctx.body = { error: { status: 429, message: 'too many attempts' } };
        return;
      }
      await next();
      if (ctx.status === 200) guard.recordSuccess(key);
      else if (ctx.status === 400 || ctx.status === 401) guard.recordFailure(key);
    });
  },
  bootstrap() {},
};
`
);

// --- 3. 临时配置（与 backend 同构，仅 DB/端口/密钥不同） ---
const w = (n, s) => fs.writeFileSync(path.join(APP, 'config', n), s);
w('server.js', `module.exports = ({ env }) => ({ host: '127.0.0.1', port: ${PORT}, app: { keys: ['${b64()}', '${b64()}'] } });`);
w('admin.js', `module.exports = () => ({ auth: { secret: '${b64()}' }, apiToken: { salt: '${b64()}' }, transfer: { token: { salt: '${b64()}' } }, secrets: { encryptionKey: '${b64()}' }, flags: { nps: false, promoteEE: false } });`);
w('api.js', `module.exports = { rest: { defaultLimit: 25, maxLimit: 100 } };`);
w('plugins.js', `module.exports = () => ({ 'users-permissions': { config: { jwtSecret: '${b64()}' } } });`);
w('database.js', `module.exports = () => ({ connection: { client: 'sqlite', connection: { filename: ${JSON.stringify(path.join(APP, 'spike.db'))} }, useNullAsDefault: true } });`);
w('middlewares.js', `module.exports = ['strapi::logger','strapi::errors','strapi::security','strapi::cors','strapi::poweredBy','strapi::query','strapi::body','strapi::session','strapi::favicon','strapi::public'];`);
fs.writeFileSync(path.join(APP, 'package.json'), JSON.stringify({ name: 'v3-spike', version: '0.0.0', dependencies: { '@strapi/strapi': '5.61.0', '@strapi/plugin-users-permissions': '5.61.0' } }));
fs.symlinkSync(path.join(BACKEND, 'node_modules'), path.join(APP, 'node_modules'), 'dir');

function post(body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request(
      { host: '127.0.0.1', port: PORT, path: '/api/auth/local', method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } },
      (res) => {
        let buf = '';
        res.on('data', (c) => (buf += c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: buf }));
      }
    );
    req.on('error', reject);
    req.end(data);
  });
}

async function main() {
  process.chdir(APP);
  const { createStrapi } = require(require.resolve('@strapi/strapi', { paths: [BACKEND] }));
  const app = await createStrapi({ appDir: APP, distDir: APP, autoReload: false, serveAdminPanel: false }).load();
  let failed = true;
  try {
    assert(global.__v3.serverAtRegister, 'strapi.server.use 在 register() 阶段不可用');
    await app.start();

    // 建用户（直接走 service，避免依赖注册开关）
    const role = await app.db.query('plugin::users-permissions.role').findOne({ where: { type: 'authenticated' } });
    await app.plugin('users-permissions').service('user').add({
      username: 'alice', email: 'alice@example.com', provider: 'local', confirmed: true, blocked: false,
      role: role.id, password: 'Correct-Pass-1',
    });
    // 基线：正确口令可登录
    const ok = await post({ identifier: 'alice', password: 'Correct-Pass-1' });
    console.log('baseline correct login ->', ok.status);
    assert.strictEqual(ok.status, 200, '基线登录应为 200，实际 ' + ok.status + ' ' + ok.body);

    const statuses = [];
    for (let i = 1; i <= 5; i++) statuses.push((await post({ identifier: 'alice', password: 'wrong-' + i })).status);
    console.log('5 wrong logins ->', statuses.join(','));
    assert(statuses.every((s) => s === 400 || s === 401), '前 5 次应为 4xx(非 429)：' + statuses);

    const sixthWrong = await post({ identifier: 'alice', password: 'wrong-6' });
    console.log('6th wrong ->', sixthWrong.status, 'Retry-After=', sixthWrong.headers['retry-after']);
    assert.strictEqual(sixthWrong.status, 429, '第 6 次应为 429');

    const sixthRight = await post({ identifier: 'alice', password: 'Correct-Pass-1' });
    console.log('6th with CORRECT password ->', sixthRight.status);
    assert.strictEqual(sixthRight.status, 429, '锁定期内即使口令正确也应 429（不比较口令）');

    console.log('middleware entry trace (first):', JSON.stringify(global.__v3.trace[0]));
    console.log('RESULT: PASS');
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
