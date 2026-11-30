export const ENTRY_TYPES = ['dream', 'mood', 'diary'] as const;
export type EntryType = (typeof ENTRY_TYPES)[number];

export const ENTRY_STATUSES = ['pending', 'confirmed'] as const;
export type EntryStatus = (typeof ENTRY_STATUSES)[number];

const COMMON_EMOTIONS = [
  'joyful',
  'peaceful',
  'neutral',
  'anxious',
  'fearful',
  'sad',
  'angry',
  'tired',
  'excited',
] as const;

const EMOTION_SETS: Record<EntryType, readonly string[]> = {
  dream: [...COMMON_EMOTIONS, 'bizarre'],
  mood: COMMON_EMOTIONS,
  diary: COMMON_EMOTIONS,
};

export function isEntryType(v: unknown): v is EntryType {
  return typeof v === 'string' && (ENTRY_TYPES as readonly string[]).includes(v);
}

/** 返回指定 entryType 的 Emotion_Set（需求 12.5、12.6）。 */
export function emotionSetFor(entryType: EntryType): readonly string[] {
  return EMOTION_SETS[entryType];
}
