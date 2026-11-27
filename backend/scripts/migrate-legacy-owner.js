'use strict';

/**
 * 存量数据迁移：把无 owner 的 Entry / Story / Agent_Run 归属到 Legacy_Owner，
 * 并为未设置的 Entry 写入 entryType=dream、status=confirmed。
 *
 * 用法：
 *   node ./scripts/migrate-legacy-owner.js <legacy-owner-username>             # 只统计，不写入
 *   node ./scripts/migrate-legacy-owner.js <legacy-owner-username> --confirm   # 执行写入
 *
 * 逐条独立写入，不使用大事务：失败时打印失败记录标识并以非零码退出，已迁移记录保留，
 * 重复执行只处理仍无 owner 的记录。
 */

const { createStrapi, compileStrapi } = require('@strapi/strapi');
const { planMigration } = require('./lib/plan-migration');
const { OWNED_TYPES, countOwnerless, findLegacyOwner } = require('./lib/rollout-guards');

const BATCH_SIZE = 100;

async function main() {
  const args = process.argv.slice(2);
  const confirm = args.includes('--confirm');
  const username = args.find((a) => !a.startsWith('--'));

  if (!username) {
    console.error('缺少参数：Legacy_Owner 用户名。用法：node ./scripts/migrate-legacy-owner.js <username> [--confirm]');
    process.exit(1);
  }

  const appContext = await compileStrapi();
  const app = await createStrapi(appContext).load();
  app.log.level = 'error';

  // 1. 修改前输出各类型待处理数量
  const pending = await countOwnerless(app);
  console.log(
    `将处理：entry=${pending.entry} story=${pending.story} agent-run=${pending['agent-run']}`
  );

  // 2. Legacy_Owner 必须存在，否则不修改任何记录
  const user = await findLegacyOwner(app, username);
  if (!user) {
    console.error(`用户不存在：${username}。未修改任何记录。`);
    await app.destroy();
    process.exit(1);
  }

  // 3. 没有显式确认参数时不写入
  if (!confirm) {
    console.log('未传 --confirm，不执行写入。');
    await app.destroy();
    process.exit(0);
  }

  // 4. 逐类型、逐条写入
  for (const { kind, uid } of OWNED_TYPES) {
    let processed = 0;
    while (true) {
      const batch = await app.db.query(uid).findMany({ where: { owner: null }, limit: BATCH_SIZE });
      if (batch.length === 0) break;
      for (const row of batch) {
        const data = planMigration(row, user.id, kind);
        if (!data) continue;
        try {
          await app.db.query(uid).update({ where: { id: row.id }, data });
          processed += 1;
        } catch (err) {
          console.error(
            `迁移失败：uid=${uid} id=${row.id} documentId=${row.documentId ?? ''} error=${err.message}`
          );
          console.error(`已迁移记录保留；修正问题后可重新执行以继续。本类型本次已处理 ${processed} 条。`);
          await app.destroy().catch(() => {});
          process.exit(1);
        }
      }
    }
    console.log(`${kind}（${uid}）本次处理 ${processed} 条`);
  }

  await app.destroy();
  process.exit(0);
}

main().catch((err) => {
  console.error('migrate-legacy-owner 执行失败：', err);
  process.exit(1);
});
