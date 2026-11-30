/** 记录条目表单的校验与计数（纯函数）。 */
import { ENTRY_TYPE_META, ENTRY_TYPE_VALUES, type EntryType } from '../types/dream';

export const DREAM_MAX = 10000;
export const CONTENT_MAX = DREAM_MAX;

export interface CounterState {
  text: string;
  over: boolean;
}

export function trimmedLength(text: string): number {
  return text.trim().length;
}

/** 提交前校验：1–10000 字符；错误文案随类型变化。 */
export function validateEntry(text: string, entryType: EntryType = 'dream'): string {
  const n = trimmedLength(text);
  const label = ENTRY_TYPE_META[entryType]?.label ?? '内容';
  if (n < 1) return `请输入${label}的内容`;
  if (n > CONTENT_MAX) return `内容不能超过 ${CONTENT_MAX} 个字符`;
  return '';
}

/** 兼容旧调用：按梦境校验 */
export function validateDream(text: string): string {
  return validateEntry(text, 'dream');
}

export function validateEntryType(value: unknown): value is EntryType {
  return typeof value === 'string' && (ENTRY_TYPE_VALUES as readonly string[]).includes(value);
}

export function counterState(text: string): CounterState {
  const n = trimmedLength(text);
  return { text: `${n} / ${CONTENT_MAX}`, over: n > CONTENT_MAX };
}
