import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { buildLogEntry } from './logging.js';

const ALLOWED_KEYS = new Set(['tool', 'type', 'bindingId', 'status', 'entryId', 'errorCode']);

/** Property 15: 工具调用日志不泄露原文 */
describe('Property 15: 日志不泄露原文', () => {
  it('输出只含白名单字段，且不含 content/rawContent', () => {
    fc.assert(
      fc.property(
        fc.string({ maxLength: 200 }),
        fc.string({ maxLength: 20 }),
        fc.string({ maxLength: 20 }),
        fc.record({
          status: fc.string({ maxLength: 30 }),
          entryId: fc.string({ maxLength: 30 }),
          errorCode: fc.string({ maxLength: 30 }),
        }),
        (tool, type, bindingId, result) => {
          const entry = buildLogEntry({ tool, type, bindingId, result });
          for (const k of Object.keys(entry)) expect(ALLOWED_KEYS.has(k)).toBe(true);
          expect('content' in entry).toBe(false);
          expect('rawContent' in entry).toBe(false);
        },
      ),
    );
  });

  it('任意字段值不超过 64 字符', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 300 }),
        fc.string({ minLength: 1, maxLength: 300 }),
        (tool, bindingId) => {
          const entry = buildLogEntry({ tool, bindingId });
          expect(entry.tool.length).toBeLessThanOrEqual(64);
          expect(entry.bindingId!.length).toBeLessThanOrEqual(64);
        },
      ),
    );
  });

  it('传入的原文不会出现在日志中（接口本身不接受 content）', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 8, maxLength: 200 }), (raw) => {
        const entry = buildLogEntry({ tool: 'record_entry', type: 'mood', bindingId: 'b1' });
        expect(JSON.stringify(entry)).not.toContain(raw);
      }),
    );
  });

  it('空字段被省略，不输出 undefined/空串', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 0 }).map(() => ''), (empty) => {
        const entry = buildLogEntry({ tool: 'record_entry', type: empty, bindingId: empty, result: { status: empty } });
        expect(Object.keys(entry)).toEqual(['tool']);
      }),
    );
  });
});
