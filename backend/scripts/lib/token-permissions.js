'use strict';

/**
 * custom 类型 API Token 追加权限（逻辑来自 scripts/spikes/v8-token-permissions.js，见 docs/spikes/V8.md）。
 * 注意 update(id, { permissions }) 是整组替换，所以必须传「现有 ∪ 新增」。
 * full-access / read-only 类型的 Token 跳过。
 */

const manualHint = (token, missing) =>
  `[需要 Admin 手动处理] API Token「${token}」缺少权限：\n  - ${missing.join('\n  - ')}\n` +
  `请在 Strapi Admin → Settings → API Tokens → ${token} 勾选上述动作后保存（保存不会改变 Token 明文）。`;

/** 纯函数：返回需要追加的 action 与更新后的完整集合 */
function unionPermissions(current, wanted) {
  const missing = [...new Set(wanted)].filter((a) => !current.includes(a));
  return { missing, next: [...new Set([...current, ...missing])] };
}

async function ensureCustomTokenPermissions(app, name, wanted, log = console.log) {
  const svc = app.service('admin::api-token');
  const tok = await svc.getByName(name);
  if (!tok) return { ok: false, reason: 'token-missing' };
  if (tok.type !== 'custom') return { ok: true, skipped: 'type=' + tok.type };
  const rows = await app.db.query('admin::api-token-permission').findMany({ where: { token: tok.id } });
  const current = rows.map((r) => r.action);
  const { missing, next } = unionPermissions(current, wanted);
  if (missing.length === 0) return { ok: true, added: [] };
  try {
    await svc.update(tok.id, { permissions: next });
    return { ok: true, added: missing };
  } catch (e) {
    log(manualHint(name, missing));
    return { ok: false, reason: String((e && e.message) || e), missing };
  }
}

module.exports = { ensureCustomTokenPermissions, unionPermissions, manualHint };
