/**
 * Backend（users-permissions）JWT 的本地校验与签发（需求 3.2、3.7、14.1；docs/spikes/V7.md）。
 * 载荷只有 `{ id, iat, exp }`（秒），HS256，密钥为 Backend 的 JWT_SECRET。
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export interface BackendJwtPayload {
  /** Strapi 用户的数字 id（不是 documentId）。 */
  id: number;
  iat: number;
  exp: number;
}

export type BackendJwtResult =
  | { ok: true; payload: BackendJwtPayload }
  | { ok: false; reason: 'malformed' | 'bad_signature' | 'expired' };

/** Backend 登录 JWT 有效期：12 小时（与 Backend 配置一致）。 */
export const BACKEND_JWT_TTL_SEC = 12 * 3600;

const B64URL = /^[A-Za-z0-9_-]+$/;
const HEADER_B64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' }), 'utf8').toString('base64url');

function hmac(secret: string, data: string): Buffer {
  return createHmac('sha256', secret).update(data, 'utf8').digest();
}

/** 签发与 Backend 兼容的 JWT（用于 Legacy 登录）。`now` 为毫秒时间戳。 */
export function signBackendJwt(
  secret: string,
  id: number,
  now: number,
  ttlSec: number = BACKEND_JWT_TTL_SEC,
): { token: string; payload: BackendJwtPayload } {
  const iat = Math.floor(now / 1000);
  const payload: BackendJwtPayload = { id, iat, exp: iat + ttlSec };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signingInput = `${HEADER_B64}.${body}`;
  const sig = hmac(secret, signingInput).toString('base64url');
  return { token: `${signingInput}.${sig}`, payload };
}

/** 验证顺序：格式 → 头部算法 → 签名 → 载荷 → 过期。`now/1000 >= exp` 视为过期。 */
export function verifyBackendJwt(secret: string, token: string, now: number): BackendJwtResult {
  if (typeof token !== 'string') return { ok: false, reason: 'malformed' };
  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, reason: 'malformed' };
  const [h, b, s] = parts;
  if (!B64URL.test(h) || !B64URL.test(b) || !B64URL.test(s)) return { ok: false, reason: 'malformed' };

  let header: unknown;
  try {
    header = JSON.parse(Buffer.from(h, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (typeof header !== 'object' || header === null || (header as { alg?: unknown }).alg !== 'HS256') {
    return { ok: false, reason: 'malformed' };
  }

  const expected = hmac(secret, `${h}.${b}`);
  const actual = Buffer.from(s, 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return { ok: false, reason: 'bad_signature' };
  }

  let obj: unknown;
  try {
    obj = JSON.parse(Buffer.from(b, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (typeof obj !== 'object' || obj === null) return { ok: false, reason: 'malformed' };
  const p = obj as Record<string, unknown>;
  if (
    typeof p.id !== 'number' ||
    !Number.isSafeInteger(p.id) ||
    p.id <= 0 ||
    typeof p.iat !== 'number' ||
    typeof p.exp !== 'number' ||
    !Number.isFinite(p.iat) ||
    !Number.isFinite(p.exp)
  ) {
    return { ok: false, reason: 'malformed' };
  }
  if (Math.floor(now / 1000) >= p.exp) return { ok: false, reason: 'expired' };
  return { ok: true, payload: { id: p.id, iat: p.iat, exp: p.exp } };
}

/**
 * 数字 id → documentId 的解析函数（具体实现见 backend/strapi-client.ts，
 * 用 `GET /api/users/:id`）。用户不存在（204/空体）时返回 null。
 */
export type DocumentIdResolver = (id: number) => Promise<string | null>;

/** 只存 id → documentId 的有界缓存（简单 LRU）；失败结果不写入。 */
export class UserIdCache {
  private readonly map = new Map<number, string>();

  constructor(private readonly maxEntries = 10_000) {}

  get(id: number): string | undefined {
    const v = this.map.get(id);
    if (v === undefined) return undefined;
    this.map.delete(id);
    this.map.set(id, v);
    return v;
  }

  set(id: number, documentId: string): void {
    this.map.delete(id);
    this.map.set(id, documentId);
    if (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
  }

  get size(): number {
    return this.map.size;
  }
}

/** 先查缓存，未命中再调 resolver；resolver 返回空值时返回 null 且不缓存。resolver 抛错则原样抛出。 */
export async function resolveDocumentId(
  cache: UserIdCache,
  resolver: DocumentIdResolver,
  id: number,
): Promise<string | null> {
  const hit = cache.get(id);
  if (hit !== undefined) return hit;
  const documentId = await resolver(id);
  if (typeof documentId !== 'string' || documentId.length === 0) return null;
  cache.set(id, documentId);
  return documentId;
}
