import { describe, expect, it } from 'vitest';
import { deriveEntryStatus } from './entry-status.js';
import { isDuplicate } from './dedupe.js';
import { isPendingCapReached, isRateLimited } from './limits.js';

describe('deriveEntryStatus', () => {
  it('non-dream without confirmed=true is pending', () => {
    expect(deriveEntryStatus('mood')).toBe('pending');
    expect(deriveEntryStatus('diary', false)).toBe('pending');
  });
  it('confirmed=true or dream is confirmed', () => {
    expect(deriveEntryStatus('mood', true)).toBe('confirmed');
    expect(deriveEntryStatus('dream', true)).toBe('confirmed');
    expect(deriveEntryStatus('dream')).toBe('confirmed');
  });
});

describe('isDuplicate', () => {
  const prev = { bindingId: 'b1', type: 'mood', content: 'hi', at: 1000 };
  it('matches within 60s after trimming', () => {
    expect(isDuplicate(prev, { ...prev, content: '  hi ', at: 61_000 })).toBe(true);
  });
  it('does not match after 60s, or on different type/binding/content', () => {
    expect(isDuplicate(prev, { ...prev, at: 61_001 })).toBe(false);
    expect(isDuplicate(prev, { ...prev, type: 'diary', at: 2000 })).toBe(false);
    expect(isDuplicate(prev, { ...prev, bindingId: 'b2', at: 2000 })).toBe(false);
    expect(isDuplicate(prev, { ...prev, content: 'ho', at: 2000 })).toBe(false);
  });
});

describe('limits', () => {
  it('rate limits at 60 calls in the window and releases as it slides', () => {
    const now = 10_000_000;
    const calls = Array.from({ length: 60 }, (_, i) => now - 1000 - i);
    expect(isRateLimited(calls.slice(1), now)).toBe(false);
    expect(isRateLimited(calls, now)).toBe(true);
    expect(isRateLimited(calls, now + 3_600_000)).toBe(false);
  });
  it('pending cap is 20', () => {
    expect(isPendingCapReached(19)).toBe(false);
    expect(isPendingCapReached(20)).toBe(true);
  });
});
