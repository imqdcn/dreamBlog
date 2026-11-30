import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { ENTRY_TYPES, emotionSetFor, type EntryType } from './emotion-sets.js';
import { validateDreamWrite } from './dream.js';

const ALL_EMOTIONS = [...new Set(ENTRY_TYPES.flatMap((t) => [...emotionSetFor(t)]))];
const VALID_STATUSES = ['pending', 'confirmed'];

function throwsValidation(fn: () => unknown): boolean {
  try {
    fn();
    return false;
  } catch (e) {
    return (e as { name?: string }).name === 'ValidationError';
  }
}

/** Property 1: entryType/status/emotion/clarity 的联动校验 */
describe('Property 1: 写入校验联动', () => {
  const payloadArb = fc.record(
    {
      entryType: fc.oneof(fc.constantFrom(...ENTRY_TYPES), fc.constant('story'), fc.constant(undefined)),
      status: fc.oneof(fc.constantFrom(...VALID_STATUSES), fc.constant('archived'), fc.constant(undefined)),
      emotion: fc.oneof(fc.constantFrom(...ALL_EMOTIONS), fc.constant('unknown'), fc.constant(undefined)),
      clarity: fc.oneof(fc.constantFrom(1, 2, 3, 4, 5), fc.constant(null), fc.constant(undefined)),
    },
    { requiredKeys: [] },
  );

  it('与本地规则模型逐项一致：不合法必抛 ValidationError，合法不抛错', () => {
    fc.assert(
      fc.property(payloadArb, fc.constantFrom('create' as const, 'update' as const), (payload, action) => {
        const typeValid = payload.entryType === undefined || (ENTRY_TYPES as readonly string[]).includes(payload.entryType);
        const statusValid =
          payload.status === undefined || (VALID_STATUSES as readonly string[]).includes(payload.status);
        const et = (payload.entryType ?? 'dream') as EntryType;
        const clarityValid = payload.entryType === undefined || payload.entryType === 'dream' || payload.clarity == null;
        const emotionValid =
          payload.emotion === undefined ||
          payload.emotion === null ||
          !typeValid ||
          emotionSetFor(et).includes(payload.emotion);

        const shouldThrow = !typeValid || !statusValid || !clarityValid || !emotionValid;
        const got = throwsValidation(() => validateDreamWrite({ ...payload }, action));
        expect(got).toBe(shouldThrow);
      }),
    );
  });

  it('create 补默认 tags 与 isFavorite，且不覆盖显式值', () => {
    fc.assert(
      fc.property(fc.boolean(), fc.boolean(), (tagsGiven, favGiven) => {
        const input: Record<string, unknown> = { entryType: 'dream' };
        if (tagsGiven) input.tags = [' a '];
        if (favGiven) input.isFavorite = true;
        const out = validateDreamWrite(input, 'create');
        expect(Array.isArray(out.tags)).toBe(true);
        if (tagsGiven) expect(out.tags).toEqual(['a']);
        else expect(out.tags).toEqual([]);
        expect(out.isFavorite).toBe(favGiven ? true : false);
      }),
    );
  });

  it('update 不补默认 tags', () => {
    fc.assert(
      fc.property(fc.constantFrom(...ENTRY_TYPES), (entryType) => {
        const out = validateDreamWrite({ entryType }, 'update');
        expect('tags' in out).toBe(false);
      }),
    );
  });

  it('mood/diary 含 clarity 一律拒绝；dream 含 clarity 放行', () => {
    fc.assert(
      fc.property(fc.constantFrom('mood' as const, 'diary' as const), fc.integer({ min: 1, max: 5 }), (t, clarity) => {
        expect(throwsValidation(() => validateDreamWrite({ entryType: t, clarity }, 'create'))).toBe(true);
        expect(throwsValidation(() => validateDreamWrite({ entryType: 'dream', clarity }, 'create'))).toBe(false);
      }),
    );
  });

  it('bizarre 只允许 dream；其余类型必须拒绝', () => {
    expect(throwsValidation(() => validateDreamWrite({ entryType: 'mood', emotion: 'bizarre' }, 'create'))).toBe(true);
    expect(throwsValidation(() => validateDreamWrite({ entryType: 'diary', emotion: 'bizarre' }, 'create'))).toBe(true);
    expect(throwsValidation(() => validateDreamWrite({ entryType: 'dream', emotion: 'bizarre' }, 'create'))).toBe(false);
  });
});
