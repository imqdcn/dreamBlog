import { createHash, timingSafeEqual } from 'node:crypto';

/** 常量时间比较：先各自取 SHA-256 摘要再 timingSafeEqual，避免长度泄露与长度不等抛错。 */
export function tokenMatches(provided: unknown, expected: string | undefined): boolean {
  if (!expected || typeof provided !== 'string' || provided === '') return false;
  const a = createHash('sha256').update(provided).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}
