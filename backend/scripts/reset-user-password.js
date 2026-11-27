'use strict';
/**
 * Admin 重置用户口令（需求 2.9）：更新口令并把 passwordChangedAt 置为当前时间，
 * 使旧 JWT 在 `global::password-changed` policy 下返回 401。
 *
 * 用法（口令不通过命令行参数传入，避免出现在进程列表与 shell 历史中）：
 *   NEW_PASSWORD='...' node ./scripts/reset-user-password.js <username>
 *   echo '...' | node ./scripts/reset-user-password.js <username>
 *
 * 口令长度 12 到 128 个字符。脚本不打印口令。
 */
const { createStrapi, compileStrapi } = require('@strapi/strapi');

const USER_UID = 'plugin::users-permissions.user';
const MIN_LEN = 12;
const MAX_LEN = 128;

async function readPassword() {
  if (process.env.NEW_PASSWORD) return process.env.NEW_PASSWORD;
  if (process.stdin.isTTY) return '';
  let data = '';
  for await (const chunk of process.stdin) data += chunk;
  return data.replace(/\r?\n$/, '');
}

async function main() {
  const username = process.argv.slice(2).find((a) => !a.startsWith('--'));
  if (!username) {
    console.error("缺少参数：用户名。用法：NEW_PASSWORD='...' node ./scripts/reset-user-password.js <username>");
    process.exit(1);
  }
  const password = await readPassword();
  if (password.length < MIN_LEN || password.length > MAX_LEN) {
    console.error(`口令长度不合法：需要 ${MIN_LEN} 到 ${MAX_LEN} 个字符（通过 NEW_PASSWORD 环境变量或标准输入提供）。`);
    process.exit(1);
  }

  const appContext = await compileStrapi();
  const app = await createStrapi(appContext).load();
  app.log.level = 'error';

  const user = await app.db.query(USER_UID).findOne({ where: { username } });
  if (!user) {
    console.error(`用户不存在：${username}。未做任何修改。`);
    await app.destroy();
    process.exit(1);
  }

  try {
    // user.edit 内部会对 password 做哈希；passwordChangedAt 同次写入
    await app.plugin('users-permissions').service('user').edit(user.id, {
      password,
      passwordChangedAt: new Date(),
    });
  } catch (err) {
    console.error(`重置失败：username=${username} error=${err.message}`);
    await app.destroy().catch(() => {});
    process.exit(1);
  }

  console.log(`已重置用户 ${username} 的口令；该用户的旧会话将失效（401），需重新登录。`);
  await app.destroy();
  process.exit(0);
}

main().catch((err) => {
  console.error('reset-user-password 执行失败：', err.message);
  process.exit(1);
});
