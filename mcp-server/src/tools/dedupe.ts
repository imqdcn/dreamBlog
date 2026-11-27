/**
 * record_entry 去重窗口（需求 11.15）。纯函数。
 *
 * 同一 Device_Binding、相同 type、去除首尾空白后相同 content，
 * 且与已有记录的时间差在 60 秒以内（含 60 秒）视为重复。
 */
export const DEDUPE_WINDOW_MS = 60_000;

export interface DedupeRecord {
  bindingId: string;
  type: string;
  content: string;
  /** 创建时间，毫秒时间戳 */
  at: number;
}

export function isDuplicate(
  prev: DedupeRecord,
  next: { bindingId: string; type: string; content: string; at: number },
  windowMs: number = DEDUPE_WINDOW_MS,
): boolean {
  if (prev.bindingId !== next.bindingId) return false;
  if (prev.type !== next.type) return false;
  if (prev.content.trim() !== next.content.trim()) return false;
  const delta = next.at - prev.at;
  return delta >= 0 && delta <= windowMs;
}

/** 在已有记录中找出最近一条与 next 重复的记录，没有则返回 undefined。 */
export function findDuplicate<T extends DedupeRecord>(
  records: readonly T[],
  next: { bindingId: string; type: string; content: string; at: number },
  windowMs: number = DEDUPE_WINDOW_MS,
): T | undefined {
  let found: T | undefined;
  for (const r of records) {
    if (isDuplicate(r, next, windowMs) && (!found || r.at > found.at)) found = r;
  }
  return found;
}
