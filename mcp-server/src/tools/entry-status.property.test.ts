import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { deriveEntryStatus } from './entry-status.js';

const TYPES = ['dream', 'mood', 'diary'] as const;

/** Property 4: record_entry 的 pending/confirmed 判定 */
describe('Property 4: pending/confirmed 判定', () => {
  it('dream 恒为 confirmed；mood/diary 仅在 confirmed === true 时为 confirmed', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...TYPES),
        fc.oneof(fc.boolean(), fc.constant(null), fc.constant(undefined)),
        (type, confirmed) => {
          const expected = type === 'dream' || confirmed === true ? 'confirmed' : 'pending';
          expect(deriveEntryStatus(type, confirmed)).toBe(expected);
        },
      ),
    );
  });

  it('confirmed=true 对三种类型都产生 confirmed', () => {
    fc.assert(
      fc.property(fc.constantFrom(...TYPES), (type) => {
        expect(deriveEntryStatus(type, true)).toBe('confirmed');
      }),
    );
  });

  it('非 dream 且未明确确认时一律 pending，与其余参数无关', () => {
    fc.assert(
      fc.property(fc.constantFrom('mood' as const, 'diary' as const), (type) => {
        expect(deriveEntryStatus(type, false)).toBe('pending');
        expect(deriveEntryStatus(type)).toBe('pending');
        expect(deriveEntryStatus(type, null)).toBe('pending');
      }),
    );
  });
});
