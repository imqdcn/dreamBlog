/**
 * Spike V1：strapi.db.transaction 回调内的 strapi.db.query(...).create() 是否自动绑定事务。
 *
 * 用法（在 backend/ 目录）：node scripts/spikes/v1-transaction.js
 * 退出码：0 = 事务语义成立；1 = 不成立（需走手动补偿回退方案）；2 = 脚本自身异常。
 *
 * 隔离：复制 .tmp/data.db 到 .tmp/spike-v1.db（DATABASE_FILENAME 相对 backend/），
 * 只 load() Strapi（不 listen），PORT 固定 1441。不改动 src/、config/，结束后删除临时库。
 */
const fs = require('fs');
const path = require('path');

const backendDir = path.resolve(__dirname, '..', '..');
const srcDb = path.join(backendDir, '.tmp', 'data.db');
const relDb = '.tmp/spike-v1.db';
const spikeDb = path.join(backendDir, relDb);

process.chdir(backendDir);
process.env.PORT = '1441';
process.env.HOST = '127.0.0.1';
process.env.DATABASE_CLIENT = 'sqlite';
process.env.DATABASE_FILENAME = relDb;

const USER_UID = 'plugin::users-permissions.user';
// Device_Binding 尚未建模，用现有 dream 内容类型作为「第二张表」的替身
const BINDING_LIKE_UID = 'api::dream.dream';

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
}

function cleanupFiles() {
  for (const suffix of ['', '-shm', '-wal', '-journal']) {
    try { fs.unlinkSync(spikeDb + suffix); } catch (_) { /* ignore */ }
  }
}

async function main() {
  if (!fs.existsSync(srcDb)) throw new Error(`找不到源库 ${srcDb}`);
  cleanupFiles();
  fs.copyFileSync(srcDb, spikeDb);
  for (const suffix of ['-wal']) {
    // 若源库有未合并的 WAL，一并复制以保证 schema 完整
    if (fs.existsSync(srcDb + suffix)) fs.copyFileSync(srcDb + suffix, spikeDb + suffix);
  }

  const { createStrapi, compileStrapi } = require('@strapi/strapi');
  const appContext = await compileStrapi();
  const strapi = await createStrapi(appContext).load();

  const tag = `spike-v1-${Date.now()}`;
  const count = (uid, where) => strapi.db.query(uid).count({ where });
  const userWhere = (n) => ({ username: `${tag}-${n}` });
  const bindWhere = (n) => ({ rawContent: `${tag}-${n}` });

  try {
    // 场景 A：用户 -> 绑定替身 -> 最后一步抛错，期望全部回滚
    const boom = new Error('boom: 最后一步故意失败');
    let caught = null;
    try {
      await strapi.db.transaction(async () => {
        await strapi.db.query(USER_UID).create({
          data: { username: `${tag}-A`, email: `${tag}-A@example.com`, provider: 'local', confirmed: true },
        });
        await strapi.db.query(BINDING_LIKE_UID).create({ data: { rawContent: `${tag}-A` } });
        throw boom;
      });
    } catch (e) {
      caught = e;
    }
    check('A0 事务回调的异常被原样抛出', caught === boom);
    check('A1 抛错后 User 已回滚', (await count(USER_UID, userWhere('A'))) === 0);
    check('A2 抛错后 Binding 替身已回滚', (await count(BINDING_LIKE_UID, bindWhere('A'))) === 0);

    // 场景 B：对照组，无异常应提交，证明 A 的“零行”不是因为写入本身失败
    await strapi.db.transaction(async () => {
      await strapi.db.query(USER_UID).create({
        data: { username: `${tag}-B`, email: `${tag}-B@example.com`, provider: 'local', confirmed: true },
      });
      await strapi.db.query(BINDING_LIKE_UID).create({ data: { rawContent: `${tag}-B` } });
    });
    check('B1 无异常时 User 已提交', (await count(USER_UID, userWhere('B'))) === 1);
    check('B2 无异常时 Binding 替身已提交', (await count(BINDING_LIKE_UID, bindWhere('B'))) === 1);

    // 场景 C：回调里同时 update（模拟「标记 invite-code 已使用」）后失败，update 也应回滚
    const seed = await strapi.db.query(BINDING_LIKE_UID).findOne({ where: bindWhere('B') });
    try {
      await strapi.db.transaction(async () => {
        await strapi.db.query(BINDING_LIKE_UID).update({
          where: { id: seed.id }, data: { rawContent: `${tag}-C-changed` },
        });
        throw new Error('boom');
      });
    } catch (_) { /* expected */ }
    const after = await strapi.db.query(BINDING_LIKE_UID).findOne({ where: { id: seed.id } });
    check('C1 事务内 update 在失败后已回滚', after && after.rawContent === `${tag}-B`);

    // 场景 D：Document Service（strapi.documents）在事务内是否同样回滚（实现时可能用到）
    try {
      await strapi.db.transaction(async () => {
        await strapi.documents(BINDING_LIKE_UID).create({ data: { rawContent: `${tag}-D` } });
        throw new Error('boom');
      });
    } catch (_) { /* expected */ }
    check('D1 事务内 strapi.documents().create 在失败后已回滚',
      (await count(BINDING_LIKE_UID, bindWhere('D'))) === 0);
  } finally {
    await strapi.destroy();
  }
}

main()
  .then(() => {
    cleanupFiles();
    const failed = results.filter((r) => !r.ok);
    console.log(failed.length === 0
      ? '\n结论：V1 成立 —— db.transaction 内的 db.query().create() 自动绑定事务，失败整体回滚。'
      : `\n结论：V1 不成立（${failed.length} 项失败）—— 需使用手动补偿回退方案（逆序删除 User/Binding，清空 invite-code 的 usedAt/usedBy）。`);
    process.exit(failed.length === 0 ? 0 : 1);
  })
  .catch((err) => {
    cleanupFiles();
    console.error('spike 脚本异常：', err);
    process.exit(2);
  });
