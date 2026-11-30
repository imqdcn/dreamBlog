import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { RATE_LIMIT_MAX_CALLS, RATE_LIMIT_WINDOW_MS, isRateLimited, pruneTimestamps } from './limits.js';

const tsArb = fc.array(fc.integer({ min: 0, max: 10_000_000 }), { maxLength: 80 });
const nowArb = fc.integer({ min: 0, max: 10_000_000 });

/** Property 7: 60 分钟调用频率滑动窗口 */
describe('Property 7: 60 分钟滑动窗口', () => {
  it('当且仅当 (now-window, now] 内已有 max 次时拒绝', () => {
    fc.assert(
      fc.property(tsArb, nowArb, fc.integer({ min: 1, max: 100 }), (ts, now, max) => {
        const count = ts.filter((t) => t > now - RATE_LIMIT_WINDOW_MS && t <= now).length;
        expect(isRateLimited(ts, now, max)).toBe(count >= max);
      }),
    );
  });

  it('边界：now-window 恰好在窗口外，now 在窗口内', () => {
    fc.assert(
      fc.property(nowArb, (now) => {
        const max = 2;
        expect(isRateLimited([now - RATE_LIMIT_WINDOW_MS, now], now, max)).toBe(false);
        expect(isRateLimited([now - RATE_LIMIT_WINDOW_MS], now, max)).toBe(false);
        expect(isRateLimited([now, now], now, max)).toBe(true);
      }),
    );
  });

  it('未来时间戳不计入', () => {
    fc.assert(
      fc.property(nowArb, fc.integer({ min: 1, max: 10_000 }), (now, ahead) => {
        expect(isRateLimited([now + ahead], now, 1)).toBe(false);
      }),
    );
  });

  it('默认上限为 60 次', () => {
    const now = 1_000_000;
    const full = Array.from({ length: RATE_LIMIT_MAX_CALLS }, () => now);
    expect(isRateLimited(full, now)).toBe(true);
    expect(isRateLimited(full.slice(1), now)).toBe(false);
  });

  it('prune 只保留窗口内时间戳，且不修改入参', () => {
    fc.assert(
      fc.property(tsArb, nowArb, (ts, now) => {
        const before = [...ts];
        const kept = pruneTimestamps(ts, now);
        expect(kept).toEqual(ts.filter((t) => t > now - RATE_LIMIT_WINDOW_MS));
        expect(ts).toEqual(before);
      }),
    );
  });
});
