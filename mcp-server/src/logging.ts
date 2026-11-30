/**
 * 工具调用日志构造（需求 8.10、13.12）。
 * 入参不含 content，输出只含白名单字段，不会携带条目原文。
 */

export interface LogResult {
  status?: string;
  entryId?: string;
  errorCode?: string;
}

export interface BuildLogEntryInput {
  tool: string;
  type?: string;
  bindingId?: string;
  result?: LogResult;
}

export interface LogEntry {
  tool: string;
  type?: string;
  bindingId?: string;
  status?: string;
  entryId?: string;
  errorCode?: string;
}

const MAX_FIELD_LEN = 64;

function short(v: unknown): string | undefined {
  if (typeof v !== 'string' || v === '') return undefined;
  return v.length > MAX_FIELD_LEN ? v.slice(0, MAX_FIELD_LEN) : v;
}

export function buildLogEntry(input: BuildLogEntryInput): LogEntry {
  const entry: LogEntry = { tool: short(input.tool) ?? '' };
  const fields: Array<[keyof LogEntry, unknown]> = [
    ['type', input.type],
    ['bindingId', input.bindingId],
    ['status', input.result?.status],
    ['entryId', input.result?.entryId],
    ['errorCode', input.result?.errorCode],
  ];
  for (const [k, v] of fields) {
    const s = short(v);
    if (s !== undefined) entry[k] = s;
  }
  return entry;
}
