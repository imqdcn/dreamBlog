/**
 * 集中配置 record_entry 各类型的适用场景与 Trigger_Phrase 示例（需求 8.3、8.4）。
 * 调整触发词只需修改本文件，无需改动工具处理逻辑。
 * 触发由云端 LLM 根据工具描述决定，属于 Best_Effort_Trigger。
 */
export type TriggerEntryType = 'dream' | 'mood' | 'diary';

export interface TriggerGuidanceItem {
  /** 类型的中文名称 */
  label: string;
  scenario: string;
  phrases: readonly string[];
}

export const TRIGGER_GUIDANCE: Readonly<Record<TriggerEntryType, TriggerGuidanceItem>> = {
  dream: {
    label: '梦境',
    scenario: '用户口述一段梦境内容',
    phrases: ['帮我记录一个梦', '我做了个梦'],
  },
  mood: {
    label: '心情',
    scenario: '用户表达某一时刻的情绪及其原因',
    phrases: ['记一下今天的心情', '我现在很焦虑，因为……'],
  },
  diary: {
    label: '日记',
    scenario: '用户想记录当天的碎碎念或口头日记',
    phrases: ['写日记', '记一下今天发生的事'],
  },
};

/** 由触发词配置生成 record_entry 的工具描述 */
export function buildRecordEntryDescription(
  guidance: Readonly<Record<string, TriggerGuidanceItem>> = TRIGGER_GUIDANCE
): string {
  const lines = Object.entries(guidance).map(
    ([type, g]) =>
      `- type=${type}（${g.label}）：${g.scenario}。示例：${g.phrases.map((p) => `「${p}」`).join('')}`
  );
  return (
    '记录一条梦境、心情或日记。根据用户的话选择 type：\n' +
    lines.join('\n') +
    '\n' +
    'content 必须保留用户口述的原话，不要改写、总结或润色。' +
    '仅当用户明确要求记录时才把 confirmed 设为 true；否则不要设置（默认 false），记录会先暂存等待用户确认。'
  );
}
