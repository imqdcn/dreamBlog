import { describe, it, expect } from 'vitest';
import { TOOL_DEFINITIONS } from './tools.js';

/**
 * record_dream 定义快照：inputSchema 必须与本特性之前（initial commit）一致。
 * Validates: Requirements 8.1, 9.1, 9.6
 */
describe('tools/list definitions', () => {
  it('record_dream inputSchema 与特性前基线一致（不比较 description）', () => {
    const tool = TOOL_DEFINITIONS.find((t) => t.name === 'record_dream');
    expect(tool).toBeDefined();
    expect(tool!.inputSchema).toEqual({
      type: 'object',
      properties: {
        content: {
          type: 'string',
          description: '用户口述的完整梦境内容',
        },
        dreamedAt: {
          type: 'string',
          description: '可选，梦境发生的时间（ISO 8601）。不传则使用当前时间。',
        },
      },
      required: ['content'],
    });
  });

  it('tools/list 包含 echo、record_dream、record_entry、confirm_entry、discard_entry', () => {
    const names = TOOL_DEFINITIONS.map((t) => t.name);
    for (const n of ['echo', 'record_dream', 'record_entry', 'confirm_entry', 'discard_entry']) {
      expect(names).toContain(n);
    }
  });
});
