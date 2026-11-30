import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { DEDUPE_WINDOW_MS, findDuplicate, isDuplicate } from './dedupe.js';

const bindingArb = fc.string({ minLength: 1, maxLength: 12 });
const typeArb = fc.constantFrom('dream', 'mood', 'diary');
const contentArb = fc.string({ maxLength: 40 });
const atArb = fc.integer({ min: 0, max: 2_000_000_000 });

function rec(bindingId: string, type: string, content: string, at: number) {
  return { bindingId, type, content, at };
}

/** Property 5: 60 秒去重窗口 */
describe('Property 5: 60 秒去重窗口', () => {
  it('同一绑定、同类型、trim 后同内容且时间差在 [0, 60s] 内视为重复', () => {
    fc.assert(
      fc.property(bindingArb, typeArb, contentArb, atArb, fc.integer({ min: 0, max: DEDUPE_WINDOW_MS }), (b, t, c, at, delta) => {
        expect(isDuplicate(rec(b, t, c, at), rec(b, t, `  ${c}\t`, at + delta))).toBe(true);
      }),
    );
  });

  it('时间差为 60001ms 或为负时不重复', () => {
    fc.assert(
      fc.property(bindingArb, typeArb, contentArb, atArb, (b, t, c, at) => {
        expect(isDuplicate(rec(b, t, c, at), rec(b, t, c, at + DEDUPE_WINDOW_MS + 1))).toBe(false);
        expect(isDuplicate(rec(b, t, c, at), rec(b, t, c, at - 1))).toBe(false);
      }),
    );
  });

  it('绑定、类型或内容任一不同即不重复', () => {
    fc.assert(
      fc.property(bindingArb, typeArb, contentArb, atArb, (b, t, c, at) => {
        const base = rec(b, t, c, at);
        expect(isDuplicate(base, rec(b + 'x', t, c, at))).toBe(false);
        expect(isDuplicate(base, rec(b, t === 'dream' ? 'mood' : 'dream', c, at))).toBe(false);
        expect(isDuplicate(base, rec(b, t, c + 'x', at))).toBe(false);
      }),
    );
  });

  it('findDuplicate 返回窗口内最近的一条，忽略更早的重复', () => {
    fc.assert(
      fc.property(bindingArb, typeArb, contentArb, atArb, (b, t, c, at) => {
        const records = [rec(b, t, c, at - DEDUPE_WINDOW_MS - 1), rec(b, t, c, at - 10), rec(b, t, c, at - 20)];
        const found = findDuplicate(records, rec(b, t, c, at));
        expect(found?.at).toBe(at - 10);
      }),
    );
  });

  it('窗口内无记录时返回 undefined', () => {
    fc.assert(
      fc.property(bindingArb, typeArb, contentArb, atArb, (b, t, c, at) => {
        const records = [rec(b, t, c, at - DEDUPE_WINDOW_MS - 1), rec(b + 'x', t, c, at)];
        expect(findDuplicate(records, rec(b, t, c, at))).toBeUndefined();
      }),
    );
  });
});
