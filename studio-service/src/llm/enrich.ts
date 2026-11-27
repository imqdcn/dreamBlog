/**
 * 梦境加工（设计 4.1；需求 4.7、16.1）。
 *
 * 提示词与 parseAndValidate 规整规则复制自 mcp-server/src/llm-processor.ts（不修改 mcp-server），
 * 保持与 MCP_Server 相同的字段范围：title、summary、keywords、emotion、emotionScore、clarity。
 *
 * 重试策略由调用方（加工队列）决定；本模块只做一次 LLM 调用：
 * - 瞬时/永久 LLM 错误原样向上抛出（LlmTransientError | LlmPermanentError）
 * - 返回内容无法解析为有效结果时抛 LlmPermanentError
 */

import type { LlmClient } from '../agent/types.js';
import type { DreamEmotion } from '../domain/types.js';
import { LlmPermanentError } from './client.js';
import {
  buildUserMessage,
  clampEmotionScore,
  normalizeEmotion,
  ruleFor,
  type EntryType,
} from './enrichment-rules.js';

export type { DreamEmotion };

/** LLM 加工结果：梦境的结构化字段 */
export interface DreamEnrichment {
  title: string;
  summary: string;
  keywords: string[];
  emotion: DreamEmotion;
  /** [-1, 1] */
  emotionScore: number;
  /** [1, 5] 整数；模型未给出数值时为 undefined */
  clarity?: number;
}

/** 梦境系统提示词（兼容旧引用） */
export const ENRICH_SYSTEM_PROMPT = ruleFor('dream').systemPrompt;

/** 解析并校验 LLM 返回的 JSON，非法时返回 null（规则与 mcp-server 一致）。 */
export function parseAndValidate(
  content: string,
  entryType: EntryType = 'dream',
): DreamEnrichment | null {
  let obj: Record<string, unknown>;
  try {
    // 容错：剥离可能的 markdown 代码块围栏
    const cleaned = content
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '');
    obj = JSON.parse(cleaned);
  } catch {
    return null;
  }
  if (obj === null || typeof obj !== 'object') return null;

  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  const summary = typeof obj.summary === 'string' ? obj.summary.trim() : '';
  const keywords = Array.isArray(obj.keywords)
    ? obj.keywords.filter((k): k is string => typeof k === 'string').map((k) => k.trim())
    : [];
  const emotion = normalizeEmotion(entryType, obj.emotion) as DreamEmotion;
  const emotionScore = clampEmotionScore(obj.emotionScore);
  let clarity: number | undefined;
  if (ruleFor(entryType).outputsClarity && typeof obj.clarity === 'number') {
    clarity = Math.max(1, Math.min(5, Math.round(obj.clarity)));
  }

  if (!title && !summary && keywords.length === 0) return null;

  return { title, summary, keywords, emotion, emotionScore, clarity };
}

/**
 * 对梦境原文做一次加工。
 * @throws LlmTransientError | LlmPermanentError（含无法解析的返回内容）
 */
export async function enrichDream(
  llm: LlmClient,
  rawContent: string,
  opts: { signal: AbortSignal },
  entryType: EntryType = 'dream',
): Promise<DreamEnrichment> {
  const res = await llm.chat(
    {
      messages: [
        { role: 'system', content: ruleFor(entryType).systemPrompt },
        { role: 'user', content: buildUserMessage(rawContent) },
      ],
    },
    opts,
  );
  if (!res.content) throw new LlmPermanentError('LLM 响应缺少 content');
  const parsed = parseAndValidate(res.content, entryType);
  if (!parsed) throw new LlmPermanentError('LLM 返回内容无法解析为有效结果');
  return parsed;
}
