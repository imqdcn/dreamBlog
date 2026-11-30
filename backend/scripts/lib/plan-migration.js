'use strict';

/**
 * 迁移计划（纯函数，不访问数据库）。
 *
 * planMigration(row, legacyOwnerId, kind)
 *  - row：一条记录，至少包含 owner / entryType / status 字段（owner 为空表示无主）。
 *  - kind：'entry' | 'story' | 'agent-run'。
 *  - 返回：需要写入的 data 对象；记录已有 owner 时返回 null（不处理，保证幂等与选择性）。
 *
 * 只有 Entry 会补写 entryType=dream、status=confirmed（仅在未设置时）。
 */

function hasOwner(row) {
  return row.owner !== null && row.owner !== undefined;
}

function planMigration(row, legacyOwnerId, kind) {
  if (hasOwner(row)) return null;

  const data = { owner: legacyOwnerId };
  if (kind === 'entry') {
    if (!row.entryType) data.entryType = 'dream';
    if (!row.status) data.status = 'confirmed';
  }
  return data;
}

module.exports = { planMigration, hasOwner };
