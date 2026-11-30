/**
 * 每日加工额度纯函数（需求 13.1、13.2、13.3、13.5）。
 * 注意：mcp-server/src/quota/quota-rules.ts 是本文件的逐字副本，修改时需同步。
 */

export const DEFAULT_QUOTA_TIMEZONE = 'Asia/Shanghai';

/** 记录日期：'YYYY-MM-DD' 日期串，或时间戳（毫秒）/Date（按时区换算为自然日）。 */
export type QuotaDateInput = string | number | Date;

export interface QuotaCheckInput {
  /** 记录日期当天已加工次数 */
  count: number;
  /** 每日上限 */
  limit: number;
  /** 计数所属的日期 */
  recordedDate: QuotaDateInput;
  /** 当前时间 */
  now: QuotaDateInput;
  /** IANA 时区，默认 Asia/Shanghai */
  timezone?: string;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timezone: string): Intl.DateTimeFormat {
  let f = formatterCache.get(timezone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    formatterCache.set(timezone, f);
  }
  return f;
}

/** 返回指定时区下的自然日 'YYYY-MM-DD'。纯日期串原样返回。 */
export function toQuotaDay(
  value: QuotaDateInput,
  timezone: string = DEFAULT_QUOTA_TIMEZONE,
): string {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) throw new RangeError(`invalid date: ${String(value)}`);
  const parts = formatterFor(timezone).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** 跨自然日时计数视为 0。 */
export function effectiveCount(input: QuotaCheckInput): number {
  const tz = input.timezone ?? DEFAULT_QUOTA_TIMEZONE;
  const sameDay = toQuotaDay(input.recordedDate, tz) === toQuotaDay(input.now, tz);
  return sameDay ? input.count : 0;
}

/** 是否允许加工：（重置后的）计数 < 上限。 */
export function canEnrich(input: QuotaCheckInput): boolean {
  return effectiveCount(input) < input.limit;
}
