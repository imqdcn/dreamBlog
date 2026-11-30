#!/usr/bin/env node
// 情绪集合一致性检查：比对 shared/emotion-sets.json 与四处硬编码取值。
// 不一致时打印具体文件与取值并以退出码 1 结束。
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');

const shared = JSON.parse(read('shared/emotion-sets.json'));
const errors = [];

/** dream 集合是三类型集合的并集（bizarre 仅 dream） */
const expected = [...new Set([...shared.dream, ...shared.mood, ...shared.diary])];

// 共享文件自身的约束（需求 12.5、12.6）
if (!shared.dream.includes('bizarre')) errors.push('shared/emotion-sets.json: dream 缺少 bizarre');
for (const t of ['mood', 'diary']) {
  if (shared[t].includes('bizarre')) errors.push(`shared/emotion-sets.json: ${t} 不应包含 bizarre`);
}
for (const v of expected) {
  if (!shared.dream.includes(v)) errors.push(`shared/emotion-sets.json: dream 缺少 ${v}`);
}
for (const k of ['angry', 'tired', 'excited']) {
  const m = shared.meta?.[k];
  if (!m || !m.label || !m.color || !m.emoji) errors.push(`shared/emotion-sets.json: meta.${k} 缺少 label/color/emoji`);
}

function compare(file, actual) {
  if (!actual || actual.length === 0) {
    errors.push(`${file}: 未能解析出情绪取值`);
    return;
  }
  const missing = expected.filter((v) => !actual.includes(v));
  const extra = actual.filter((v) => !expected.includes(v));
  if (missing.length) errors.push(`${file}: 缺少取值 ${missing.join(', ')}`);
  if (extra.length) errors.push(`${file}: 多出取值 ${extra.join(', ')}`);
}

const quoted = (s) => [...s.matchAll(/'([^']+)'|"([^"]+)"/g)].map((m) => m[1] ?? m[2]);

/** 提取 `type DreamEmotion = | 'a' | 'b';` 的取值 */
function unionValues(src, typeName) {
  const m = src.match(new RegExp(`type\\s+${typeName}\\s*=([^;]+);`));
  return m ? quoted(m[1]) : null;
}

/** 提取 `NAME ... = [ ... ]` 数组字面量的取值 */
function arrayValues(src, name) {
  const m = src.match(new RegExp(`${name}[^=]*=\\s*\\[([^\\]]*)\\]`));
  return m ? quoted(m[1]) : null;
}

// 1. Backend dream schema
{
  const file = 'backend/src/api/dream/content-types/dream/schema.json';
  try {
    compare(file, JSON.parse(read(file)).attributes?.emotion?.enum);
  } catch (e) {
    errors.push(`${file}: 读取失败 (${e.message})`);
  }
}

// 2. MCP_Server
{
  const file = 'mcp-server/src/llm-processor.ts';
  const src = read(file);
  compare(`${file} (VALID_EMOTIONS)`, arrayValues(src, 'VALID_EMOTIONS'));
  compare(`${file} (DreamEmotion)`, unionValues(src, 'DreamEmotion'));
}

// 3. Studio_Service
compare('studio-service/src/domain/types.ts (DreamEmotion)', unionValues(read('studio-service/src/domain/types.ts'), 'DreamEmotion'));

// 4. Frontend
{
  const file = 'frontend/app/types/dream.ts';
  const src = read(file);
  compare(`${file} (DreamEmotion)`, unionValues(src, 'DreamEmotion'));

  const body = src.match(/EMOTION_META[^=]*=\s*\{([\s\S]*?)\n\};/);
  const metaKeys = body ? [...body[1].matchAll(/^\s*(\w+):\s*\{/gm)].map((m) => m[1]) : null;
  compare(`${file} (EMOTION_META)`, metaKeys);
  if (body) {
    for (const [k, m] of Object.entries(shared.meta ?? {})) {
      const line = body[1].split('\n').find((l) => new RegExp(`^\\s*${k}:`).test(l));
      if (!line) continue;
      if (!line.includes(`'${m.label}'`)) errors.push(`${file}: EMOTION_META.${k} 的 label 应为 ${m.label}`);
      if (!line.includes(m.emoji)) errors.push(`${file}: EMOTION_META.${k} 的 emoji 应为 ${m.emoji}`);
    }
  }

  const util = 'frontend/app/utils/emotion.ts';
  const keys = arrayValues(read(util), 'EMOTION_KEYS');
  compare(`${util} (EMOTION_KEYS，不含 unknown)`, keys && keys.filter((k) => k !== 'unknown'));
  if (keys && !keys.includes('unknown')) errors.push(`${util}: EMOTION_KEYS 缺少 unknown`);
}

// 镜像文件内容必须完全一致（MCP_Server 与 Studio_Service 各持一份，无法共享运行时模块）
for (const [a, b] of [
  ['studio-service/src/limits/quota-rules.ts', 'mcp-server/src/quota/quota-rules.ts'],
  ['studio-service/src/llm/enrichment-rules.ts', 'mcp-server/src/enrichment-rules.ts'],
]) {
  if (read(a) !== read(b)) errors.push(`镜像文件不一致：${a} 与 ${b}`);
}

if (errors.length) {
  console.error('情绪集合不一致：');
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log(`情绪集合一致（${expected.length} 个取值）。`);
