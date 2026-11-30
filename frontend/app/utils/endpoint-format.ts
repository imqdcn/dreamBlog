// Endpoint_Format_Rule: trimmed, starts with wss://, non-empty host,
// parsable as URL, total length <= 2048.
// NOTE: this file is duplicated verbatim in four packages; keep them identical.

export const ENDPOINT_MAX_LENGTH = 2048;

export type EndpointFormatReason = 'non_wss' | 'too_long' | 'unparsable';

export type EndpointFormatResult =
  | { valid: true }
  | { valid: false; reason: EndpointFormatReason };

export function validateEndpointFormat(s: string): EndpointFormatResult {
  const t = typeof s === 'string' ? s.trim() : '';
  if (!t.startsWith('wss://')) return { valid: false, reason: 'non_wss' };
  if (t.length > ENDPOINT_MAX_LENGTH) return { valid: false, reason: 'too_long' };
  // The WHATWG URL parser skips extra slashes for special schemes (wss:///x
  // parses with host "x"), so check the raw authority is non-empty ourselves.
  const authority = t.slice('wss://'.length).split(/[/?#\\]/, 1)[0];
  const hostPart = authority.slice(authority.lastIndexOf('@') + 1);
  if (hostPart === '' || hostPart.startsWith(':')) {
    return { valid: false, reason: 'unparsable' };
  }
  try {
    const u = new URL(t);
    if (u.protocol !== 'wss:' || u.hostname === '') {
      return { valid: false, reason: 'unparsable' };
    }
  } catch {
    return { valid: false, reason: 'unparsable' };
  }
  return { valid: true };
}

/** Returns only the last 4 characters of the endpoint (whole string if shorter). */
export function maskEndpoint(s: string): string {
  const t = typeof s === 'string' ? s : '';
  return t.slice(-4);
}
