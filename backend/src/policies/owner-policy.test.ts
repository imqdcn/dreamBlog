import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { decideOwnerPolicy, MISSING_OWNER_MESSAGE } from './owner-policy';

const jwt = (userId: number) => ({ kind: 'jwt' as const, userId });

describe('decideOwnerPolicy', () => {
  it('api-token create without owner -> 400 (4.2)', () => {
    expect(decideOwnerPolicy({ action: 'create', identity: { kind: 'api-token' } })).toEqual({
      outcome: 'bad-request',
      message: MISSING_OWNER_MESSAGE,
    });
  });

  it('api-token create with owner passes', () => {
    expect(decideOwnerPolicy({ action: 'create', identity: { kind: 'api-token' }, bodyOwner: 3 })).toEqual({
      outcome: 'allow',
    });
  });

  it('no identity create -> 400', () => {
    expect(decideOwnerPolicy({ action: 'create', identity: { kind: 'none' } }).outcome).toBe('bad-request');
  });

  it('jwt findMany filters by self (4.3)', () => {
    expect(decideOwnerPolicy({ action: 'findMany', identity: jwt(1) })).toEqual({ outcome: 'allow', filterOwner: 1 });
  });

  it('jwt findOne own record allowed (4.4)', () => {
    expect(decideOwnerPolicy({ action: 'findOne', identity: jwt(1), existingOwner: 1 })).toEqual({ outcome: 'allow' });
  });

  it('api-token update with different owner ignores body owner (4.6)', () => {
    expect(
      decideOwnerPolicy({ action: 'update', identity: { kind: 'api-token' }, existingOwner: 1, bodyOwner: 2 }),
    ).toEqual({ outcome: 'allow', ignoreBodyOwner: true });
  });

  it('property: jwt create always forces self owner regardless of body', () => {
    fc.assert(
      fc.property(fc.nat(), fc.option(fc.nat(), { nil: undefined }), (uid, body) => {
        const d = decideOwnerPolicy({ action: 'create', identity: jwt(uid), bodyOwner: body });
        expect(d).toMatchObject({ outcome: 'allow', forceOwner: uid });
      }),
    );
  });

  it('property: jwt on another user\'s record -> not-found for read/update/delete (4.5)', () => {
    fc.assert(
      fc.property(
        fc.nat(),
        fc.nat(),
        fc.constantFrom('update', 'delete', 'findOne' as const),
        (uid, other, action) => {
          fc.pre(uid !== other);
          const d = decideOwnerPolicy({ action: action as 'update', identity: jwt(uid), existingOwner: other });
          expect(d).toEqual({ outcome: 'not-found' });
        },
      ),
    );
  });
});
