import { logger as defaultLogger } from './logger.js';

/** Backend `GET /api/device-bindings/active` 返回项（见 device-binding 控制器）。 */
export interface DeviceBindingView {
  bindingId: string;
  ownerUserId: string;
  ownerBlocked: boolean;
  /** 解密后的完整接入点，只在内存中持有；绝不写日志 */
  endpoint: string;
  disabled: boolean;
}

export type ReportableState = 'connecting' | 'connected' | 'failed';
export type FailureCategory = 'auth_rejected' | 'unreachable' | 'timeout' | 'unknown';

export interface BindingSource {
  start(onChange: (bindings: DeviceBindingView[]) => void): void;
  stop(): void;
  reportState(bindingId: string, state: ReportableState, failureCategory?: FailureCategory): void;
}

type FetchFn = (url: string, init?: any) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface Clock {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface PollingBindingSourceOptions {
  /** Backend 基地址，例如 http://localhost:1337 */
  baseUrl: string;
  /** X-MCP-Service-Token 的值；缺失时不轮询也不上报 */
  serviceToken?: string;
  pollIntervalMs?: number;
  fetch?: FetchFn;
  clock?: Clock;
  logger?: Pick<typeof defaultLogger, 'info' | 'warn' | 'debug'>;
  /** 状态变化后合并等待时间，默认 500ms */
  reportDebounceMs?: number;
  /** 上报失败后的重试间隔，默认 2000ms（保证 10 秒内至少多次尝试） */
  reportRetryMs?: number;
  /** 单次请求超时，默认 4000ms */
  requestTimeoutMs?: number;
}

interface PendingReport {
  state: ReportableState;
  failureCategory?: FailureCategory;
  timer?: unknown;
  inFlight: boolean;
  /** 在途期间又有新状态进来 */
  dirty: boolean;
}

const realClock: Clock = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

function isView(x: any): x is DeviceBindingView {
  return (
    x &&
    typeof x.bindingId === 'string' &&
    typeof x.ownerUserId === 'string' &&
    typeof x.endpoint === 'string' &&
    x.endpoint !== ''
  );
}

export class PollingBindingSource implements BindingSource {
  private readonly baseUrl: string;
  private readonly token?: string;
  private readonly intervalMs: number;
  private readonly fetchFn: FetchFn;
  private readonly clock: Clock;
  private readonly log: Required<PollingBindingSourceOptions>['logger'];
  private readonly debounceMs: number;
  private readonly retryMs: number;
  private readonly timeoutMs: number;

  private pollTimer: unknown;
  private running = false;
  private lastSnapshot: string | null = null;
  private lastKnown: DeviceBindingView[] = [];
  private readonly reports = new Map<string, PendingReport>();

  constructor(opts: PollingBindingSourceOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/$/, '');
    this.token = opts.serviceToken;
    this.intervalMs = opts.pollIntervalMs ?? 15_000;
    this.fetchFn = opts.fetch ?? ((url, init) => fetch(url, init) as any);
    this.clock = opts.clock ?? realClock;
    this.log = opts.logger ?? defaultLogger;
    this.debounceMs = opts.reportDebounceMs ?? 500;
    this.retryMs = opts.reportRetryMs ?? 2000;
    this.timeoutMs = opts.requestTimeoutMs ?? 4000;
  }

  /** 最近一次成功轮询得到的集合（轮询失败时保持不变）。 */
  getLastKnown(): DeviceBindingView[] {
    return this.lastKnown;
  }

  start(onChange: (bindings: DeviceBindingView[]) => void): void {
    if (this.running) return;
    if (!this.token) {
      this.log.warn('MCP_SERVICE_TOKEN 未配置，不轮询设备绑定');
      return;
    }
    this.running = true;
    const tick = async () => {
      try {
        const bindings = await this.fetchActive();
        const snapshot = JSON.stringify(bindings);
        if (snapshot !== this.lastSnapshot) {
          this.lastSnapshot = snapshot;
          this.lastKnown = bindings;
          onChange(bindings);
        }
      } catch (err) {
        // 沿用上一次已知状态；错误信息只取 message，不含请求头/地址
        this.log.warn('绑定轮询失败，沿用上一次已知状态：', (err as Error)?.message ?? 'unknown');
      }
      if (this.running) this.pollTimer = this.clock.setTimeout(tick, this.intervalMs);
    };
    void tick();
  }

  stop(): void {
    this.running = false;
    if (this.pollTimer !== undefined) this.clock.clearTimeout(this.pollTimer);
    this.pollTimer = undefined;
    for (const r of this.reports.values()) {
      if (r.timer !== undefined) this.clock.clearTimeout(r.timer);
    }
    this.reports.clear();
  }

  /** 状态变化后在 debounce 窗口内合并，随后上报；失败按固定间隔重试直到成功、被新状态取代或 stop。 */
  reportState(bindingId: string, state: ReportableState, failureCategory?: FailureCategory): void {
    if (!this.token) return;
    const category = state === 'failed' ? (failureCategory ?? 'unknown') : undefined;
    const existing = this.reports.get(bindingId);
    if (existing) {
      existing.state = state;
      existing.failureCategory = category;
      if (existing.inFlight) {
        existing.dirty = true;
        return;
      }
      if (existing.timer !== undefined) this.clock.clearTimeout(existing.timer);
      existing.timer = this.clock.setTimeout(() => void this.flush(bindingId), this.debounceMs);
      return;
    }
    const entry: PendingReport = { state, failureCategory: category, inFlight: false, dirty: false };
    entry.timer = this.clock.setTimeout(() => void this.flush(bindingId), this.debounceMs);
    this.reports.set(bindingId, entry);
  }

  private headers(): Record<string, string> {
    return { 'X-MCP-Service-Token': this.token as string, 'Content-Type': 'application/json' };
  }

  private signal(): AbortSignal | undefined {
    return typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
      ? AbortSignal.timeout(this.timeoutMs)
      : undefined;
  }

  private async fetchActive(): Promise<DeviceBindingView[]> {
    const res = await this.fetchFn(`${this.baseUrl}/api/device-bindings/active`, {
      method: 'GET',
      headers: this.headers(),
      signal: this.signal(),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as { data?: unknown };
    if (!body || !Array.isArray(body.data)) throw new Error('unexpected response shape');
    return body.data.filter(isView).map((x) => ({
      bindingId: x.bindingId,
      ownerUserId: x.ownerUserId,
      ownerBlocked: Boolean(x.ownerBlocked),
      endpoint: x.endpoint,
      disabled: Boolean(x.disabled),
    }));
  }

  private async flush(bindingId: string): Promise<void> {
    const entry = this.reports.get(bindingId);
    if (!entry) return;
    entry.timer = undefined;
    entry.inFlight = true;
    entry.dirty = false;
    const sent = { state: entry.state, failureCategory: entry.failureCategory };
    let retry = false;
    try {
      const res = await this.fetchFn(`${this.baseUrl}/api/device-bindings/${encodeURIComponent(bindingId)}/state`, {
        method: 'PUT',
        headers: this.headers(),
        body: JSON.stringify({
          connectionState: sent.state,
          ...(sent.failureCategory ? { failureCategory: sent.failureCategory } : {}),
        }),
        signal: this.signal(),
      });
      if (!res.ok) {
        // 4xx（除 408/429）表示绑定已不存在/被停用/参数非法，重试无意义
        if (res.status >= 500 || res.status === 408 || res.status === 429) retry = true;
        else this.log.warn(`绑定 ${bindingId} 状态上报被拒绝：HTTP ${res.status}`);
      }
    } catch (err) {
      retry = true;
      this.log.warn(`绑定 ${bindingId} 状态上报失败：`, (err as Error)?.message ?? 'unknown');
    }
    // stop() 会清空 reports
    if (this.reports.get(bindingId) !== entry) return;
    entry.inFlight = false;
    if (entry.dirty) {
      entry.timer = this.clock.setTimeout(() => void this.flush(bindingId), this.debounceMs);
    } else if (retry) {
      entry.timer = this.clock.setTimeout(() => void this.flush(bindingId), this.retryMs);
    } else {
      this.reports.delete(bindingId);
    }
  }
}
