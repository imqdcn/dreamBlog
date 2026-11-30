import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  FAILURE_WINDOW_MS,
  LOCK_DURATION_MS,
  MAX_FAILURES,
  LoginGuard,
} from './login-guard.js';

function makeGuard() {
  let now = 1_700_000_000_000;
  const guard = new LoginGuard({ now: () => now });
  return {
    guard,
    advance(ms: number) {
      now += ms;
    },
    get now() {
      return now;
    },
  };
}

/** Property 11: 登录失败锁定状态机 */
describe('Property 11: 登录失败锁定', () => {
  it('连续 n 次失败：n < 5 不锁，n >= 5 锁定，锁定后再失败仍为锁定', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 12 }), (n) => {
        const { guard } = makeGuard();
        let last = { locked: false } as { locked: boolean; retryAfterMs?: number };
        for (let i = 0; i < n; i++) last = guard.recordFailure('u');
        if (n < MAX_FAILURES) {
          expect(last.locked).toBe(false);
          expect(guard.check('u').locked).toBe(false);
        } else {
          expect(last.locked).toBe(true);
          const c = guard.check('u');
          expect(c.locked).toBe(true);
          if (c.locked) expect(c.retryAfterMs).toBeGreaterThan(0);
        }
      }),
    );
  });

  it('锁定持续 15 分钟：期间内始终锁定，到期后解除并清零', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: LOCK_DURATION_MS - 1 }), (elapsed) => {
        const env = makeGuard();
        for (let i = 0; i < MAX_FAILURES; i++) env.guard.recordFailure('u');
        env.advance(elapsed);
        const c = env.guard.check('u');
        expect(c.locked).toBe(true);
        if (c.locked) expect(c.retryAfterMs).toBe(LOCK_DURATION_MS - elapsed);

        env.advance(LOCK_DURATION_MS - elapsed);
        expect(env.guard.check('u').locked).toBe(false);
        // 解除后重新计数
        expect(env.guard.recordFailure('u').locked).toBe(false);
      }),
    );
  });

  it('登录成功清零已有失败计数', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: MAX_FAILURES - 1 }), (n) => {
        const { guard } = makeGuard();
        for (let i = 0; i < n; i++) guard.recordFailure('u');
        guard.recordSuccess('u');
        for (let i = 0; i < MAX_FAILURES - 1; i++) expect(guard.recordFailure('u').locked).toBe(false);
        expect(guard.recordFailure('u').locked).toBe(true);
      }),
    );
  });

  it('失败间隔达到窗口长度时不累计（每次都是第 1 次）', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 20 }), (n) => {
        const env = makeGuard();
        for (let i = 0; i < n; i++) {
          env.advance(FAILURE_WINDOW_MS);
          expect(env.guard.recordFailure('u').locked).toBe(false);
        }
      }),
    );
  });

  it('不同键互不影响', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1 }).filter((k) => k !== 'u'),
        (other) => {
        const { guard } = makeGuard();
        for (let i = 0; i < MAX_FAILURES; i++) guard.recordFailure('u');
        expect(guard.check('u').locked).toBe(true);
        expect(guard.check(other).locked).toBe(false);
        },
      ),
    );
  });
});
