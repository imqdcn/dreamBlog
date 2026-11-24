/** 记录梦表单的校验与计数（纯函数）。 */
export const DREAM_MAX = 10000;

export interface CounterState {
  text: string;
  over: boolean;
}

export function trimmedLength(text: string): number {
  return text.trim().length;
}

export function validateDream(text: string): string {
  const n = trimmedLength(text);
  if (n < 1) return '请输入梦的内容';
  if (n > DREAM_MAX) return `内容不能超过 ${DREAM_MAX} 个字符`;
  return '';
}

export function counterState(text: string): CounterState {
  const n = trimmedLength(text);
  return { text: `${n} / ${DREAM_MAX}`, over: n > DREAM_MAX };
}
