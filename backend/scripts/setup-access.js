'use strict';

/**
 * 访问权限引导脚本（分阶段）。
 *
 *   node ./scripts/setup-access.js                 # 等同 --phase=grant
 *   node ./scripts/setup-access.js --phase=grant
 *   node ./scripts/setup-access.js --phase=revoke-public
 *
 * grant（默认，可重复执行）：
 *   - 创建（或复用）mcp-server-write（full-access）与 studio-service-write（custom）API Token
 *   - 关闭 allow_register
 *   - Authenticated 角色获得 dream / story 的 find、findOne、create、update、delete
 *   - studio-service-write 追加 dream.delete、enrichment-quota 动作、users 查询动作（并集，不重建 Token）
 *   - 移除 Public 的 forgotPassword / resetPassword / emailConfirmation / sendEmailConfirmation / connect / register
 *   - 不会为 Public 新增 dream / story 权限（过渡期已有的保持不动，由 revoke-public 收回）
 *
 * revoke-public：先调用 rollout-guards 检查无主记录；仍有则拒绝并非零退出；否则收回 Public 对 dream / story 的 find / findOne。
 */

const { ensureCustomTokenPermissions } = require('./lib/token-permissions');

const OWNED = ['dream', 'story'];
const CRUD = ['find', 'findOne', 'create', 'update', 'delete'];

const STUDIO_TOKEN_NAME = 'studio-service-write';
const MCP_TOKEN_NAME = 'mcp-server-write';

const STUDIO_BASE_PERMISSIONS = [
  'api::dream.dream.find',
  'api::dream.dream.findOne',
  'api::dream.dream.create',
  'api::dream.dream.update',
  'api::story.story.find',
  'api::story.story.findOne',
  'api::story.story.create',
  'api::story.story.delete',
  'api::agent-run.agent-run.find',
  'api::agent-run.agent-run.findOne',
  'api::agent-run.agent-run.create',
];

const STUDIO_ADDED_PERMISSIONS = [
  'api::dream.dream.delete',
  'api::enrichment-quota.enrichment-quota.find',
  'api::enrichment-quota.enrichment-quota.findOne',
  'api::enrichment-quota.enrichment-quota.create',
  'api::enrichment-quota.enrichment-quota.update',
  // docs/spikes/V7.md：按 JWT 的用户 id 解析 documentId 所需
  'plugin::users-permissions.user.find',
  'plugin::users-permissions.user.findOne',
];

const PUBLIC_REMOVE = [
  'plugin::users-permissions.auth.forgotPassword',
  'plugin::users-permissions.auth.resetPassword',
  'plugin::users-permissions.auth.emailConfirmation',
  'plugin::users-permissions.auth.sendEmailConfirmation',
  'plugin::users-permissions.auth.connect',
  'plugin::users-permissions.auth.register',
];

const PUBLIC_REVOKE_READ = OWNED.flatMap((t) => [`api::${t}.${t}.find`, `api::${t}.${t}.findOne`]);

/**
 * 纯函数：根据角色当前已有的 action 计算授予/移除计划。
 * @param {{ authenticated?: string[], public?: string[] }} current
 * @param {'grant'|'revoke-public'} phase
 * @returns {{ authenticatedAdd: string[], publicRemove: string[], studioWanted: string[] }}
 */
function computePermissionPlan(current = {}, phase = 'grant') {
  const auth = new Set(current.authenticated || []);
  const pub = new Set(current.public || []);
  if (phase === 'revoke-public') {
    return {
      authenticatedAdd: [],
      publicRemove: PUBLIC_REVOKE_READ.filter((a) => pub.has(a)),
      studioWanted: [],
    };
  }
  const authWanted = OWNED.flatMap((t) => CRUD.map((c) => `api::${t}.${t}.${c}`));
  return {
    authenticatedAdd: authWanted.filter((a) => !auth.has(a)),
    publicRemove: PUBLIC_REMOVE.filter((a) => pub.has(a)),
    studioWanted: [...STUDIO_ADDED_PERMISSIONS],
  };
}

function parsePhase(argv) {
  const arg = argv.find((a) => a.startsWith('--phase='));
  const phase = arg ? arg.slice('--phase='.length) : 'grant';
  if (phase !== 'grant' && phase !== 'revoke-public') {
    throw new Error(`未知 --phase=${phase}，可选 grant | revoke-public`);
  }
  return phase;
}

async function roleActions(app, roleId) {
  const rows = await app.query('plugin::users-permissions.permission').findMany({ where: { role: roleId } });
  return rows.map((r) => r.action);
}

async function ensureTokens(app) {
  const svc = app.service('admin::api-token');
  const out = {};

  if (await svc.getByName(MCP_TOKEN_NAME)) {
    console.log(`\nAPI Token「${MCP_TOKEN_NAME}」已存在（无法再次显示明文）。`);
  } else {
    out.mcp = (
      await svc.create({
        name: MCP_TOKEN_NAME,
        description: 'MCP Server 写入梦境用（full-access）',
        type: 'full-access',
        lifespan: null,
      })
    ).accessKey;
  }

  if (await svc.getByName(STUDIO_TOKEN_NAME)) {
    console.log(`API Token「${STUDIO_TOKEN_NAME}」已存在（无法再次显示明文）。`);
  } else {
    out.studio = (
      await svc.create({
        name: STUDIO_TOKEN_NAME,
        description: 'Studio Service 写入用（custom）',
        type: 'custom',
        lifespan: null,
        permissions: [...STUDIO_BASE_PERMISSIONS, ...STUDIO_ADDED_PERMISSIONS],
      })
    ).accessKey;
  }
  return out;
}

async function runGrant(app) {
  let failed = false;
  const tokens = await ensureTokens(app);

  // allow_register
  const store = app.store({ type: 'plugin', name: 'users-permissions', key: 'advanced' });
  const advanced = (await store.get()) || {};
  if (advanced.allow_register !== false) {
    await store.set({ value: { ...advanced, allow_register: false } });
    console.log('已关闭 allow_register');
  } else {
    console.log('allow_register 已为关闭状态');
  }

  const permQuery = app.query('plugin::users-permissions.permission');
  const roles = {};
  for (const type of ['authenticated', 'public']) {
    roles[type] = await app.query('plugin::users-permissions.role').findOne({ where: { type } });
  }

  const current = {
    authenticated: roles.authenticated ? await roleActions(app, roles.authenticated.id) : [],
    public: roles.public ? await roleActions(app, roles.public.id) : [],
  };
  const plan = computePermissionPlan(current, 'grant');

  if (roles.authenticated) {
    for (const action of plan.authenticatedAdd) {
      await permQuery.create({ data: { action, role: roles.authenticated.id } });
      console.log(`已为 Authenticated 开启权限：${action}`);
    }
    if (plan.authenticatedAdd.length === 0) console.log('Authenticated 权限已齐全');
  } else {
    console.error('未找到 Authenticated 角色');
    failed = true;
  }

  if (roles.public) {
    for (const action of plan.publicRemove) {
      await permQuery.deleteMany({ where: { action, role: roles.public.id } });
      console.log(`已移除 Public 权限：${action}`);
    }
  }

  // Studio token 追加权限（并集）
  const r = await ensureCustomTokenPermissions(app, STUDIO_TOKEN_NAME, plan.studioWanted);
  if (!r.ok) {
    if (r.reason === 'token-missing') {
      console.error(
        `[需要 Admin 手动处理] 未找到 API Token「${STUDIO_TOKEN_NAME}」，请先创建后为其勾选：\n  - ${plan.studioWanted.join('\n  - ')}`,
      );
    }
    failed = true;
  } else if (r.added && r.added.length) {
    console.log(`已为 ${STUDIO_TOKEN_NAME} 追加权限：${r.added.join(', ')}`);
  }

  if (tokens.mcp) {
    console.log('\n==================== API TOKEN（请复制保存）====================');
    console.log(tokens.mcp);
    console.log('================================================================');
    console.log('把它填入 mcp-server/.env 的 Strapi Token 变量。\n');
  }
  if (tokens.studio) {
    console.log('\n============== STUDIO API TOKEN（请复制保存）==============');
    console.log(tokens.studio);
    console.log('===========================================================');
    console.log('把它填入 studio-service/.env 的 Strapi Token 变量。\n');
  }
  return failed ? 1 : 0;
}

async function runRevokePublic(app) {
  const { countOwnerless } = require('./lib/rollout-guards');
  const counts = await countOwnerless(app);
  if (counts.total > 0) {
    console.error(
      `拒绝收回 Public 读权限：仍有 ${counts.total} 条无主记录（` +
        `entry=${counts.entry}, story=${counts.story}, agent-run=${counts['agent-run']}）。` +
        '请先运行 migrate-legacy-owner.js 完成迁移。',
    );
    return 1;
  }
  const publicRole = await app.query('plugin::users-permissions.role').findOne({ where: { type: 'public' } });
  if (!publicRole) {
    console.log('未找到 Public 角色，无需收回。');
    return 0;
  }
  const plan = computePermissionPlan({ public: await roleActions(app, publicRole.id) }, 'revoke-public');
  for (const action of plan.publicRemove) {
    await app.query('plugin::users-permissions.permission').deleteMany({ where: { action, role: publicRole.id } });
    console.log(`已收回 Public 权限：${action}`);
  }
  if (plan.publicRemove.length === 0) console.log('Public 已无 dream/story 读权限');
  return 0;
}

async function main() {
  const phase = parsePhase(process.argv.slice(2));
  const { createStrapi, compileStrapi } = require('@strapi/strapi');
  const appContext = await compileStrapi();
  const app = await createStrapi(appContext).load();
  app.log.level = 'error';
  let code = 1;
  try {
    code = phase === 'grant' ? await runGrant(app) : await runRevokePublic(app);
  } finally {
    await app.destroy();
  }
  process.exit(code);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('setup-access 执行失败：', err);
    process.exit(1);
  });
}

module.exports = {
  computePermissionPlan,
  parsePhase,
  STUDIO_ADDED_PERMISSIONS,
  STUDIO_BASE_PERMISSIONS,
  PUBLIC_REMOVE,
  PUBLIC_REVOKE_READ,
};
