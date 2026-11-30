/**
 * record_entry / record_dream 的限流判定（需求 13.7 至 13.10）。纯函数。
 */
export const RATE_LIMIT_MAX_CALLS = 60;
export const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
export const MAX_PENDING_ENTRIES = 20;

/**
 * 滑动窗口判定：timestamps 为该 User 此前成功调用的时间（毫秒），
 * now 时刻窗口 (now - windowMs, now] 内已有 max 次则拒绝。
 */
export function isRateLimited(
  timestamps: readonly number[],
  now: number,
  max: number = RATE_LIMIT_MAX_CALLS,
  windowMs: number = RATE_LIMIT_WINDOW_MS,
): boolean {
  let count = 0;
  for (const t of timestamps) {
    if (t > now - windowMs && t <= now) count++;
  }
  return count >= max;
}

/** 丢弃窗口之外的时间戳，返回新数组。 */
export function pruneTimestamps(
  timestamps: readonly number[],
  now: number,
  windowMs: number = RATE_LIMIT_WINDOW_MS,
): number[] {
  return timestamps.filter((t) => t > now - windowMs);
}

/** Pending_Entry 数量已达上限时，不能再创建新的 Pending_Entry。 */
export function isPendingCapReached(
  pendingCount: number,
  max: number = MAX_PENDING_ENTRIES,
): boolean {
  return pendingCount >= max;
}
