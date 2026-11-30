/**
 * record_entry 的 status 判定（需求 9.4、11.1、11.2）。纯函数。
 *
 * - type 不是 dream 且 confirmed 不为 true -> pending
 * - 其余情况（dream，或 confirmed 为 true）-> confirmed
 */
export type EntryType = 'dream' | 'mood' | 'diary';
export type EntryStatus = 'pending' | 'confirmed';

export function deriveEntryStatus(type: EntryType, confirmed?: boolean | null): EntryStatus {
  if (type !== 'dream' && confirmed !== true) return 'pending';
  return 'confirmed';
}
