/**
 * Spike V8：custom 类型 API Token 能否在「现有 Token」上追加权限（不重新生成 accessKey）。
 * 验证项：
 *   A. studio-service-write（custom）追加 api::dream.dream.delete，accessKey 不变，HTTP 行为由 403 变 204
 *   B. studio-service-write（custom）追加 enrichment-quota 权限
 *   C. mcp-server-write（full-access）：无法也无需追加；已天然覆盖任意新增内容类型的动作
 *   D. update 是「整组替换」而不是「增量追加」：必须传完整集合（现有 + 新增）
 *   E. 重复执行幂等；未注册的 action 会被拒绝，此时输出让 Admin 手动补充的提示（退回方案）
 * 隔离：系统临时目录里的最小 Strapi 应用（符号链接 backend/node_modules，独立 sqlite，端口 1448），
 * 不读写 backend/.tmp/data.db，不改 backend/src、backend/config、backend/dist。结束后删除临时目录。
 * 局限：enrichment-quota 内容类型尚未存在，临时应用里用同名占位类型（仅 title 字段）。
 *       dream 也是占位类型（仅 title 字段），但 UID 与真实的 api::dream.dream 相同，因此动作字符串一致。
 * 运行：node scripts/spikes/v8-token-permissions.js   （在 backend 目录下）
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const assert = require('assert');
const crypto = require('crypto');

const BACKEND = path.resolve(__dirname, '..', '..');
const PORT = 1448;
const APP = fs.mkdtempSync(path.join(os.tmpdir(), 'v8-spike-'));
const b64 = () => crypto.randomBytes(16).toString('base64');

const DREAM_DELETE = 'api::dream.dream.delete';
const QUOTA_ACTIONS = [
  'api::enrichment-quota.enrichment-quota.find',
  'api::enrichment-quota.enrichment-quota.findOne',
  'api::enrichment-quota.enrichment-quota.create',
  'api::enrichment-quota.enrichment-quota.update',
];
// 与 backend/scripts/setup-access.js 中 studio-service-write 当前权限一致（占位类型里只有 dream 的几项会被注册；
// story / agent-run 也建占位类型以保证这些 action 合法）
const STUDIO_BASE = [
  'api::dream.dream.find', 'api::dream.dream.findOne', 'api::dream.dream.create', 'api::dream.dream.update',
  'api::story.story.find', 'api::story.story.findOne', 'api::story.story.create', 'api::story.story.delete',
  'api::agent-run.agent-run.find', 'api::agent-run.agent-run.findOne', 'api::agent-run.agent-run.create',
];

// ---- 临时应用：占位内容类型 ----
const TYPES = ['dream', 'story', 'agent-run', 'enrichment-quota'];
for (const t of TYPES) {
  const base = path.join(APP, 'src', 'api', t);
  fs.mkdirSync(path.join(base, 'content-types', t), { recursive: true });
  for (const d of ['routes', 'controllers', 'services']) fs.mkdirSync(path.join(base, d), { recursive: true });
  fs.writeFileSync(path.join(base, 'content-types', t, 'schema.json'), JSON.stringify({
    kind: 'collectionType',
    collectionName: t.replace(/-/g, '_') + 's',
    info: { singularName: t, pluralName: t + 's', displayName: t },
    options: {},
    pluginOptions: {},
    attributes: { title: { type: 'string' } },
  }));
  const f = (kind) => `const { factories } = require('@strapi/strapi'); module.exports = factories.createCore${kind}('api::${t}.${t}');`;
  fs.writeFileSync(path.join(base, 'routes', t + '.js'), f('Router'));
  fs.writeFileSync(path.join(base, 'controllers', t + '.js'), f('Controller'));
  fs.writeFileSync(path.join(base, 'services', t + '.js'), f('Service'));
}
fs.mkdirSync(path.join(APP, 'config'), { recursive: true });
fs.mkdirSync(path.join(APP, 'public', 'uploads'), { recursive: true });
const w = (n, s) => fs.writeFileSync(path.join(APP, 'config', n), s);
w('server.js', `module.exports = ({ env }) => ({ host: '127.0.0.1', port: ${PORT}, app: { keys: ['${b64()}', '${b64()}'] } });`);
w('admin.js', `module.exports = () => ({ auth: { secret: '${b64()}' }, apiToken: { salt: '${b64()}' }, transfer: { token: { salt: '${b64()}' } }, secrets: { encryptionKey: '${b64()}' }, flags: { nps: false, promoteEE: false } });`);
w('api.js', `module.exports = { rest: { defaultLimit: 25, maxLimit: 100 } };`);
w('plugins.js', `module.exports = () => ({ 'users-permissions': { config: { jwtSecret: '${b64()}' } } });`);
w('database.js', `module.exports = () => ({ connection: { client: 'sqlite', connection: { filename: ${JSON.stringify(path.join(APP, 'spike.db'))} }, useNullAsDefault: true } });`);
w('middlewares.js', `module.exports = ['strapi::logger','strapi::errors','strapi::security','strapi::cors','strapi::poweredBy','strapi::query','strapi::body','strapi::session','strapi::favicon','strapi::public'];`);
fs.writeFileSync(path.join(APP, 'package.json'), JSON.stringify({ name: 'v8-spike', version: '0.0.0', dependencies: { '@strapi/strapi': '5.61.0', '@strapi/plugin-users-permissions': '5.61.0' } }));
fs.symlinkSync(path.join(BACKEND, 'node_modules'), path.join(APP, 'node_modules'), 'dir');

function req(method, p, token, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const headers = { Authorization: 'Bearer ' + token };
    if (data) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = Buffer.byteLength(data); }
    const r = http.request({ host: '127.0.0.1', port: PORT, path: p, method, headers }, (res) => {
      let buf = '';
      res.on('data', (c) => (buf += c));
      res.on('end', () => resolve({ status: res.statusCode, body: buf }));
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}

const MANUAL_HINT = (token, missing) =>
  `[需要 Admin 手动处理] API Token「${token}」缺少权限：\n  - ${missing.join('\n  - ')}\n` +
  `请在 Strapi Admin → Settings → API Tokens → ${token} 勾选上述动作后保存（保存不会改变 Token 明文）。`;

/**
 * 候选的 setup-access 幂等逻辑（任务 5.10 采用）：
 * 读出现有集合，求并集；无缺失则不写；写入失败则输出人工提示，不静默。
 */
async function ensureCustomTokenPermissions(app, name, wanted) {
  const svc = app.service('admin::api-token');
  const tok = await svc.getByName(name);
  if (!tok) return { ok: false, reason: 'token-missing' };
  if (tok.type !== 'custom') return { ok: true, skipped: 'type=' + tok.type }; // full-access/read-only 不能带 permissions
  const rows = await app.db.query('admin::api-token-permission').findMany({ where: { token: tok.id } });
  const current = rows.map((r) => r.action);
  const missing = wanted.filter((a) => !current.includes(a));
  if (missing.length === 0) return { ok: true, added: [] };
  try {
    await svc.update(tok.id, { permissions: [...new Set([...current, ...missing])] });
    return { ok: true, added: missing };
  } catch (e) {
    console.log(MANUAL_HINT(name, missing));
    return { ok: false, reason: String(e && e.message), missing };
  }
}

async function main() {
  process.chdir(APP);
  const { createStrapi } = require(require.resolve('@strapi/strapi', { paths: [BACKEND] }));
  const app = await createStrapi({ appDir: APP, distDir: APP, autoReload: false, serveAdminPanel: false }).load();
  let failed = true;
  const result = {};
  try {
    await app.start();
    const svc = app.service('admin::api-token');

    const mcp = await svc.create({ name: 'mcp-server-write', description: 'spike', type: 'full-access', lifespan: null });
    const studio = await svc.create({ name: 'studio-service-write', description: 'spike', type: 'custom', lifespan: null, permissions: STUDIO_BASE });
    const studioKey = studio.accessKey;
    const hashBefore = (await app.db.query('admin::api-token').findOne({ where: { id: studio.id } })).accessKey;

    const doc = await app.documents('api::dream.dream').create({ data: { title: 'd1' } });
    const doc2 = await app.documents('api::dream.dream').create({ data: { title: 'd2' } });

    // 基线
    const before = await req('DELETE', '/api/dreams/' + doc.documentId, studioKey);
    console.log('A0 追加前 studio DELETE dream ->', before.status);
    assert.strictEqual(before.status, 403, '追加前应 403');
    const quotaBefore = await req('GET', '/api/enrichment-quotas', studioKey);
    console.log('B0 追加前 studio GET enrichment-quotas ->', quotaBefore.status);
    assert.strictEqual(quotaBefore.status, 403);

    // A + B：追加到现有 Token（使用同一个 token id，不重建）
    const r1 = await ensureCustomTokenPermissions(app, 'studio-service-write', [DREAM_DELETE, ...QUOTA_ACTIONS]);
    console.log('A/B ensure ->', JSON.stringify(r1));
    assert(r1.ok && r1.added.length === 1 + QUOTA_ACTIONS.length, '应追加 5 项');
    const after = await app.db.query('admin::api-token').findOne({ where: { id: studio.id } });
    assert.strictEqual(after.accessKey, hashBefore, 'accessKey 哈希不应变化');
    const del = await req('DELETE', '/api/dreams/' + doc.documentId, studioKey);
    console.log('A1 追加后 同一 accessKey DELETE dream ->', del.status);
    assert.strictEqual(del.status, 204);
    const q = await req('GET', '/api/enrichment-quotas', studioKey);
    console.log('B1 追加后 同一 accessKey GET enrichment-quotas ->', q.status);
    assert.strictEqual(q.status, 200);
    const still = await req('GET', '/api/dreams', studioKey);
    assert.strictEqual(still.status, 200, '原有权限应保留');
    result.AB = 'PASS';

    // 幂等
    const r2 = await ensureCustomTokenPermissions(app, 'studio-service-write', [DREAM_DELETE, ...QUOTA_ACTIONS]);
    console.log('E1 重复执行 ->', JSON.stringify(r2));
    assert.deepStrictEqual(r2.added, []);
    const cnt = await app.db.query('admin::api-token-permission').count({ where: { token: studio.id } });
    assert.strictEqual(cnt, STUDIO_BASE.length + 1 + QUOTA_ACTIONS.length, '权限行数应为 16 且无重复');
    result.idempotent = 'PASS';

    // D：update 是整组替换
    await svc.update(studio.id, { permissions: [DREAM_DELETE] });
    const afterReplace = (await app.db.query('admin::api-token-permission').findMany({ where: { token: studio.id } })).map((x) => x.action);
    console.log('D 只传 [dream.delete] 的 update 之后剩余权限 ->', JSON.stringify(afterReplace));
    assert.deepStrictEqual(afterReplace, [DREAM_DELETE], 'update 为整组替换');
    // 恢复完整集合
    await svc.update(studio.id, { permissions: [...STUDIO_BASE, DREAM_DELETE, ...QUOTA_ACTIONS] });
    result.replaceSemantics = 'PASS';

    // C：full-access
    const quotaMcp = await req('GET', '/api/enrichment-quotas', mcp.accessKey);
    const delMcp = await req('DELETE', '/api/dreams/' + doc2.documentId, mcp.accessKey);
    console.log('C1 mcp-server-write(full-access) GET enrichment-quotas / DELETE dream ->', quotaMcp.status, delMcp.status);
    assert.strictEqual(quotaMcp.status, 200);
    assert.strictEqual(delMcp.status, 204);
    let fullAccessErr = null;
    try { await svc.update(mcp.id, { permissions: QUOTA_ACTIONS }); } catch (e) { fullAccessErr = e.message; }
    console.log('C2 对 full-access 传 permissions ->', fullAccessErr);
    assert(fullAccessErr, 'full-access 不应接受 permissions');
    const r3 = await ensureCustomTokenPermissions(app, 'mcp-server-write', QUOTA_ACTIONS);
    console.log('C3 ensure(mcp-server-write) ->', JSON.stringify(r3));
    assert(r3.ok && r3.skipped === 'type=full-access');
    result.fullAccess = 'PASS';

    // E：未注册的 action 会被拒绝 -> 输出人工提示
    const r4 = await ensureCustomTokenPermissions(app, 'studio-service-write', ['api::not-registered.not-registered.find']);
    console.log('E2 未注册 action ->', JSON.stringify(r4));
    assert.strictEqual(r4.ok, false);
    result.fallbackMessage = 'PASS';

    console.log('SUMMARY', JSON.stringify(result));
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
