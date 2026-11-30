import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { ENDPOINT_MAX_LENGTH, validateEndpointFormat } from './endpoint.js';

/** Property 2: Endpoint_Format_Rule 是纯函数且与长度/协议/可解析性严格对应 */
describe('Property 2: Endpoint_Format_Rule', () => {
  it('对任意字符串都返回确定的合法值或原因类别，且不抛错', () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const a = validateEndpointFormat(s);
        const b = validateEndpointFormat(s);
        expect(a).toEqual(b);
        if (!a.valid) expect(['non_wss', 'too_long', 'unparsable']).toContain(a.reason);
      }),
    );
  });

  it('忽略首尾空白：validate(s) === validate(s.trim())', () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (a, b) => {
        const s = `  ${a}${b}  \n`;
        expect(validateEndpointFormat(s)).toEqual(validateEndpointFormat(s.trim()));
      }),
    );
  });

  it('合法当且仅当：wss 协议、长度不超限、URL 可解析且 host 非空', () => {
    fc.assert(
      fc.property(fc.string(), (raw) => {
        const s = raw.trim();
        const r = validateEndpointFormat(raw);
        let expected: boolean;
        if (!s.startsWith('wss://')) expected = false;
        else if (s.length > ENDPOINT_MAX_LENGTH) expected = false;
        else {
          try {
            const u = new URL(s);
            expected = u.protocol === 'wss:' && u.hostname !== '';
          } catch {
            expected = false;
          }
        }
        expect(r.valid).toBe(expected);
      }),
    );
  });

  it('原因类别与失败条件严格对应', () => {
    fc.assert(
      fc.property(fc.string(), (raw) => {
        const s = raw.trim();
        const r = validateEndpointFormat(raw);
        if (r.valid) return;
        if (!s.startsWith('wss://')) expect(r.reason).toBe('non_wss');
        else if (s.length > ENDPOINT_MAX_LENGTH) expect(r.reason).toBe('too_long');
        else expect(r.reason).toBe('unparsable');
      }),
    );
  });

  it('生成的 wss 地址一律合法', () => {
    const host = fc.domain({ maxLength: 30 }).filter((h) => h.length > 0);
    fc.assert(
      fc.property(host, fc.string({ maxLength: 40 }), (h, path) => {
        const p = path.replace(/[^a-zA-Z0-9/_-]/g, '');
        expect(validateEndpointFormat(`wss://${h}/${p}`)).toEqual({ valid: true });
      }),
    );
  });

  it('超长但以 wss:// 开头的字符串判为 too_long', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 500 }), (extra) => {
        const s = 'wss://' + 'a'.repeat(ENDPOINT_MAX_LENGTH - 6 + extra);
        const r = validateEndpointFormat(s);
        expect(r.valid).toBe(false);
        if (!r.valid) expect(r.reason).toBe('too_long');
      }),
    );
  });
});
