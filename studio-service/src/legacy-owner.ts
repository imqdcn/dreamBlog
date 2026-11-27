/**
 * 启动时校验 Legacy_Owner 是否存在（需求 7.5）。
 * 仅在 LEGACY_PASSPHRASE_LOGIN=true 时调用；超时或查不到都视为失败。
 */
export const LEGACY_OWNER_CHECK_TIMEOUT_MS = 5_000;

export class LegacyOwnerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LegacyOwnerError';
  }
}

export interface LegacyOwnerCheckOptions {
  strapiUrl: string;
  token: string;
  username: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/** 查到则正常返回；查不到或请求失败抛 LegacyOwnerError（信息不含令牌）。 */
export async function assertLegacyOwnerExists(opts: LegacyOwnerCheckOptions): Promise<void> {
  const f = opts.fetchImpl ?? fetch;
  const url = `${opts.strapiUrl}/api/users?filters[username][$eq]=${encodeURIComponent(opts.username)}`;
  let res: Response;
  try {
    res = await f(url, {
      headers: { Authorization: `Bearer ${opts.token}` },
      signal: AbortSignal.timeout(opts.timeoutMs ?? LEGACY_OWNER_CHECK_TIMEOUT_MS),
    });
  } catch {
    throw new LegacyOwnerError('无法在 Backend 查询 Legacy_Owner（请求失败或超时）');
  }
  if (!res.ok) throw new LegacyOwnerError(`查询 Legacy_Owner 失败（HTTP ${res.status}）`);
  const body = (await res.json().catch(() => null)) as unknown;
  const list = Array.isArray(body) ? body : (body as { data?: unknown } | null)?.data;
  if (!Array.isArray(list) || list.length === 0) {
    throw new LegacyOwnerError('在 Backend 查不到 LEGACY_OWNER_USERNAME 对应的用户');
  }
}
