'use strict';

/**
 * 上线顺序守卫：供迁移脚本与 setup-access.js（revoke-public 阶段）共用。
 * 参数 app 为已 load 的 Strapi 实例。
 */

// kind 与 plan-migration 的 kind 对应
const OWNED_TYPES = [
  { kind: 'entry', uid: 'api::dream.dream', label: 'entry' },
  { kind: 'story', uid: 'api::story.story', label: 'story' },
  { kind: 'agent-run', uid: 'api::agent-run.agent-run', label: 'agent-run' },
];

const USER_UID = 'plugin::users-permissions.user';

/** 统计各类型无主记录数量，返回 { entry, story, 'agent-run', total } */
async function countOwnerless(app) {
  const counts = {};
  let total = 0;
  for (const { kind, uid } of OWNED_TYPES) {
    const n = await app.db.query(uid).count({ where: { owner: null } });
    counts[kind] = n;
    total += n;
  }
  counts.total = total;
  return counts;
}

/** 按用户名查 Legacy_Owner，不存在返回 null */
async function findLegacyOwner(app, username) {
  if (!username) return null;
  return app.db.query(USER_UID).findOne({ where: { username } });
}

/** Legacy_Owner 是否存在 */
async function legacyOwnerExists(app, username) {
  return (await findLegacyOwner(app, username)) !== null;
}

module.exports = { OWNED_TYPES, countOwnerless, findLegacyOwner, legacyOwnerExists };
