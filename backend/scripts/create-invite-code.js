'use strict';
/**
 * 生成一次性邀请码（需求 2.8）：不可预测、至少 16 个字符、带有效期。
 *
 * 用法：
 *   node ./scripts/create-invite-code.js [--days=7]
 *   node ./scripts/create-invite-code.js [--hours=24]
 *
 * 默认有效期 7 天。邀请码只在这里打印一次（字段为 private，API 不返回）。
 */
const crypto = require('node:crypto');
const { createStrapi, compileStrapi } = require('@strapi/strapi');

const INVITE_UID = 'api::invite-code.invite-code';
const DEFAULT_DAYS = 7;

function parseTtlMs(args) {
  const hours = args.find((a) => a.startsWith('--hours='));
  const days = args.find((a) => a.startsWith('--days='));
  if (hours && days) throw new Error('--hours 与 --days 只能指定一个');
  if (hours) return positive(hours.slice('--hours='.length), '--hours') * 3600 * 1000;
  const d = days ? positive(days.slice('--days='.length), '--days') : DEFAULT_DAYS;
  return d * 24 * 3600 * 1000;
}

function positive(raw, name) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${name} 必须是正数`);
  return n;
}

async function main() {
  let ttlMs;
  try {
    ttlMs = parseTtlMs(process.argv.slice(2));
  } catch (err) {
    console.error(`参数错误：${err.message}。用法：node ./scripts/create-invite-code.js [--days=N | --hours=N]`);
    process.exit(1);
  }

  const appContext = await compileStrapi();
  const app = await createStrapi(appContext).load();
  app.log.level = 'error';

  const code = crypto.randomBytes(16).toString('base64url'); // 22 个字符
  const expiresAt = new Date(Date.now() + ttlMs);
  try {
    await app.db.query(INVITE_UID).create({ data: { code, expiresAt } });
  } catch (err) {
    console.error('创建邀请码失败：', err.message);
    await app.destroy().catch(() => {});
    process.exit(1);
  }

  console.log(`邀请码：${code}`);
  console.log(`有效期至：${expiresAt.toISOString()}（仅可使用一次）`);
  await app.destroy();
  process.exit(0);
}

main().catch((err) => {
  console.error('create-invite-code 执行失败：', err.message);
  process.exit(1);
});
