import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { EMOTION_SETS, ENTRY_TYPES, type EntryType } from './enrichment-rules.js';
import { LlmProcessor } from './llm-processor.js';

const processor = new LlmProcessor({ enabled: false, baseUrl: 'http://llm', apiKey: 'k', model: 'm' });
const ALL_EMOTIONS = [...new Set(ENTRY_TYPES.flatMap((t) => [...EMOTION_SETS[t]]))];

const payloadArb = fc.record({
  title: fc.string({ minLength: 1, maxLength: 40 }),
  summary: fc.string({ maxLength: 80 }),
  keywords: fc.array(fc.string({ maxLength: 10 }), { maxLength: 6 }),
  emotion: fc.oneof(fc.constantFrom(...ALL_EMOTIONS), fc.string({ maxLength: 10 }), fc.constant(undefined)),
  emotionScore: fc.oneof(
    fc.double({ min: -1e6, max: 1e6, noNaN: true }),
    fc.constant(undefined),
    fc.constant(null),
    fc.constant('0.5'),
  ),
  clarity: fc.oneof(fc.double({ min: -10, max: 10, noNaN: true }), fc.constant(undefined)),
});

/** Property 12: LLM 输出的情绪与分数始终落在合法范围（按类型参数化） */
describe('Property 12: LLM 输出规整', () => {
  it('任意输出经 parseAndValidate 后：emotion ∈ 该类型集合，score ∈ [-1,1]', () => {
    fc.assert(
      fc.property(fc.constantFrom(...ENTRY_TYPES), payloadArb, (entryType, payload) => {
        const parsed = processor.parseAndValidate(JSON.stringify(payload), entryType);
        if (!parsed) return;
        expect(EMOTION_SETS[entryType]).toContain(parsed.emotion);
        expect(parsed.emotionScore).toBeGreaterThanOrEqual(-1);
        expect(parsed.emotionScore).toBeLessThanOrEqual(1);
      }),
    );
  });

  it('缺省 entryType 按 dream 的集合校验（允许 bizarre）', () => {
    fc.assert(
      fc.property(fc.constantFrom(...ALL_EMOTIONS), (emotion) => {
        const parsed = processor.parseAndValidate(JSON.stringify({ title: 't', emotion, emotionScore: 0 }));
        expect(parsed).not.toBeNull();
        expect(EMOTION_SETS.dream).toContain(parsed!.emotion);
      }),
    );
  });

  it('非 dream 类型永不输出 clarity；dream 的 clarity 为 1–5 的整数', () => {
    fc.assert(
      fc.property(fc.constantFrom(...ENTRY_TYPES), payloadArb, (entryType: EntryType, payload) => {
        const parsed = processor.parseAndValidate(JSON.stringify(payload), entryType);
        if (!parsed) return;
        if (entryType !== 'dream') expect(parsed.clarity).toBeUndefined();
        else if (parsed.clarity !== undefined) {
          expect(Number.isInteger(parsed.clarity)).toBe(true);
          expect(parsed.clarity).toBeGreaterThanOrEqual(1);
          expect(parsed.clarity).toBeLessThanOrEqual(5);
        }
      }),
    );
  });

  it('无法解析或缺少有效字段时返回 null，不产生越界输出', () => {
    fc.assert(
      fc.property(fc.string().filter((s) => {
        try {
          JSON.parse(s);
          return false;
        } catch {
          return true;
        }
      }), (s) => {
        expect(processor.parseAndValidate(s)).toBeNull();
      }),
    );
  });
});
