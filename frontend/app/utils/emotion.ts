/** 情绪键与设计令牌映射（令牌声明于 assets/css/tokens.css） */
export const EMOTION_KEYS = [
  'joyful',
  'peaceful',
  'neutral',
  'anxious',
  'fearful',
  'sad',
  'bizarre',
  'angry',
  'tired',
  'excited',
  'unknown',
] as const;

export type EmotionKey = (typeof EMOTION_KEYS)[number];

/** 非前七种已知情绪的任意值一律归为 'unknown' */
export function resolveEmotion(value: unknown): EmotionKey {
  if (typeof value !== 'string') return 'unknown';
  return value !== 'unknown' && (EMOTION_KEYS as readonly string[]).includes(value)
    ? (value as EmotionKey)
    : 'unknown';
}

export function emotionVar(key: EmotionKey): string {
  return `var(--emotion-${key})`;
}

export function emotionTintVar(key: EmotionKey): string {
  return `var(--emotion-${key}-tint)`;
}
