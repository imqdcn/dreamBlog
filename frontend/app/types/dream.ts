import { resolveEmotion } from '../utils/emotion';

/** 与 backend dream schema 对齐的情绪枚举 */
export type DreamEmotion =
  | 'joyful'
  | 'peaceful'
  | 'neutral'
  | 'anxious'
  | 'fearful'
  | 'sad'
  | 'bizarre'
  | 'angry'
  | 'tired'
  | 'excited';

/** 条目类型（与 backend dream.entryType 对齐） */
export type EntryType = 'dream' | 'mood' | 'diary';

/** 确认状态（pending 只在「待确认」区展示） */
export type EntryStatus = 'pending' | 'confirmed';

export const ENTRY_TYPE_META: Record<EntryType, { label: string; short: string }> = {
  dream: { label: '梦境', short: '梦' },
  mood: { label: '心情', short: '心情' },
  diary: { label: '日记', short: '日记' },
};

export const ENTRY_TYPE_VALUES: readonly EntryType[] = ['dream', 'mood', 'diary'];

/** 前端使用的梦境记录（已从 Strapi 响应结构扁平化） */
export interface Dream {
  id: number;
  documentId?: string;
  rawContent: string;
  title?: string;
  summary?: string;
  keywords?: string[];
  emotion?: DreamEmotion;
  emotionScore?: number;
  clarity?: number;
  dreamedAt?: string;
  aiProcessed?: boolean;
  source?: string;
  createdAt?: string;
  isFavorite?: boolean;
  tags?: string[];
  entryType?: EntryType;
  status?: EntryStatus;
  enrichmentError?: string;
}

export type StoryStyle = 'gentle_fairytale' | 'mystery' | 'sci_fi' | 'poetic';

export type TerminationReason =
  | 'answered'
  | 'max_steps'
  | 'repeated_call'
  | 'token_budget'
  | 'timeout'
  | 'tool_failure'
  | 'llm_failure'
  | 'cancelled';

/** 梦境故事（Strapi story 扁平化） */
export interface Story {
  id: number;
  documentId: string;
  title: string;
  content: string;
  style: StoryStyle;
  tags?: string[];
  sourceDreams?: Dream[];
  /** 创建时的来源快照，用于识别已删除的来源梦境 */
  sourceSnapshot?: Array<{ documentId: string; title: string }>;
  createdAt?: string;
}

/** Agent 运行列表项（不含 trace 与回答） */
export interface AgentRunSummary {
  documentId?: string;
  runId?: string;
  question: string;
  terminationReason: TerminationReason;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCost: number;
  durationMs: number;
  createdAt?: string;
}

export interface TraceLlmInfo {
  promptTokens: number;
  completionTokens: number;
  durationMs: number;
  usageEstimated: boolean;
  aborted?: boolean;
}

export interface ToolCallTrace {
  callId: string;
  name: string;
  args: unknown;
  status: 'ok' | 'error' | 'rejected' | 'skipped';
  errorCode?: string;
  empty?: boolean;
  truncated?: boolean;
  resultBytes: number;
  durationMs: number;
  resultPreview?: string;
}

export interface StepTrace {
  kind: 'step';
  step: number;
  startedAtMs: number;
  llm: TraceLlmInfo;
  toolCalls: ToolCallTrace[];
}

export interface CompressionTrace {
  kind: 'compression';
  atStep: number;
  trigger: 'over_budget_before_llm_call';
  compressedSteps: number[];
  tokensBefore: number;
  tokensAfter: number;
}

export interface SummaryTrace {
  kind: 'summary';
  reason: 'max_steps' | 'repeated_call';
  llm: TraceLlmInfo;
  failed?: boolean;
}

export type TraceEntry = StepTrace | CompressionTrace | SummaryTrace;

/** 情绪的中文展示与配色（color 为设计令牌引用） */
export const EMOTION_META: Record<DreamEmotion, { label: string; color: string; emoji: string }> = {
  joyful: { label: '愉悦', color: 'var(--emotion-joyful)', emoji: '😊' },
  peaceful: { label: '平静', color: 'var(--emotion-peaceful)', emoji: '😌' },
  neutral: { label: '中性', color: 'var(--emotion-neutral)', emoji: '😐' },
  anxious: { label: '焦虑', color: 'var(--emotion-anxious)', emoji: '😰' },
  fearful: { label: '恐惧', color: 'var(--emotion-fearful)', emoji: '😨' },
  sad: { label: '悲伤', color: 'var(--emotion-sad)', emoji: '😢' },
  bizarre: { label: '离奇', color: 'var(--emotion-bizarre)', emoji: '🌀' },
  angry: { label: '愤怒', color: 'var(--emotion-angry)', emoji: '😠' },
  tired: { label: '疲惫', color: 'var(--emotion-tired)', emoji: '😴' },
  excited: { label: '兴奋', color: 'var(--emotion-excited)', emoji: '🤩' },
};

const UNKNOWN_META = { label: '未知', color: 'var(--emotion-unknown)', emoji: '❔' };

export function emotionMeta(emotion?: DreamEmotion) {
  const key = resolveEmotion(emotion);
  return key === 'unknown' ? UNKNOWN_META : EMOTION_META[key];
}
