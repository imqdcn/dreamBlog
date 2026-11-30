import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { validateStoryRequest } from './story-request.js';

const refArb = fc.record({
  entryType: fc.oneof(fc.constant('dream'), fc.constant('mood'), fc.constant('diary'), fc.constant(undefined)),
  status: fc.oneof(fc.constant('confirmed'), fc.constant('pending'), fc.constant(undefined)),
});

const idsArb = fc.uniqueArray(fc.string({ minLength: 1, maxLength: 8 }), { minLength: 1, maxLength: 5 });

/** Property 14: Story 来源校验仅接受 dream 类型 */
describe('Property 14: Story 来源只接受 dream', () => {
  it('当且仅当每条来源都是 dream（或未标注）且非 pending 时接受', () => {
    fc.assert(
      fc.asyncProperty(idsArb, refArb, async (ids, ref) => {
        const map = new Map(ids.map((id) => [id, ref]));
        const r = await validateStoryRequest({ dreamIds: ids, style: 'poetic' }, (id) => map.get(id) ?? null);
        const expected =
          (ref.entryType ?? 'dream') === 'dream' && (ref.status === undefined || ref.status === 'confirmed');
        expect(r.ok).toBe(expected);
      }),
    );
  });

  it('混合来源中只要有一条非 dream 或 pending 就拒绝', () => {
    fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(fc.string({ minLength: 1, maxLength: 8 }), { minLength: 2, maxLength: 5 }),
        async (ids) => {
          const badId = ids[0]!;
          const map = new Map(ids.map((id) => [id, { entryType: 'dream', status: 'confirmed' }]));
          map.set(badId, { entryType: 'mood', status: 'confirmed' });
          const r = await validateStoryRequest({ dreamIds: ids, style: 'poetic' }, (id) => map.get(id) ?? null);
          expect(r.ok).toBe(false);
          if (!r.ok) expect(r.reason).toContain(badId);

          map.set(badId, { entryType: 'dream', status: 'pending' });
          const r2 = await validateStoryRequest({ dreamIds: ids, style: 'poetic' }, (id) => map.get(id) ?? null);
          expect(r2.ok).toBe(false);
        },
      ),
    );
  });

  it('找不到来源时拒绝', () => {
    fc.assert(
      fc.asyncProperty(idsArb, async (ids) => {
        const r = await validateStoryRequest({ dreamIds: ids, style: 'poetic' }, () => null);
        expect(r.ok).toBe(false);
      }),
    );
  });
});
