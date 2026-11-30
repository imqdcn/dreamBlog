import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { maskEndpoint } from './endpoint.js';

/** Property 3: 接入点掩码不泄露完整地址 */
describe('Property 3: 接入点掩码', () => {
  it('只返回末尾至多 4 个字符', () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const m = maskEndpoint(s);
        expect(m.length).toBe(Math.min(4, [...s].length));
        expect(s.endsWith(m)).toBe(true);
      }),
    );
  });

  it('长度超过 4 时不等于原文，因而不泄露完整地址', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 5 }), (s) => {
        expect(maskEndpoint(s)).not.toBe(s);
        expect(s.length - maskEndpoint(s).length).toBeGreaterThanOrEqual(1);
      }),
    );
  });

  it('非字符串输入按空串处理', () => {
    expect(maskEndpoint(undefined as unknown as string)).toBe('');
    expect(maskEndpoint(null as unknown as string)).toBe('');
    expect(maskEndpoint(123 as unknown as string)).toBe('');
  });
});
