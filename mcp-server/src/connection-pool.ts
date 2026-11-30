import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { logger as defaultLogger } from './logger.js';
import { WebSocketClientTransport } from './ws-transport.js';
import type { DeviceBindingView, FailureCategory, ReportableState } from './binding-source.js';

/** 连接池使用的传输：Transport + 连接建立钩子（WebSocketClientTransport 满足） */
export type PoolTransport = Transport & { onopen?: () => void };

/** 连接池使用的 Server 最小接口（SDK 的 Server 满足） */
export interface PoolServer {
  connect(transport: Transport): Promise<void>;
  close(): Promise<void>;
}

export interface ServerControl {
  /** 连接已被池关闭/所属用户不可用时为 false；此时 tools/call 必须拒绝 */
  isActive(): boolean;
}

export interface ConnectionPoolOptions {
  /** 为绑定创建独立的传输（默认实现见 createWsTransportFactory） */
  createTransport: (binding: DeviceBindingView) => PoolTransport;
  /** 为绑定创建独立的 Server（默认实现见 createMcpServer） */
  createServer: (binding: DeviceBindingView, control: ServerControl) => PoolServer;
  /** Connection_State 变化回调（对接 BindingSource.reportState） */
  onState?: (bindingId: string, state: ReportableState, failureCategory?: FailureCategory) => void;
  /** 首次连接失败后的重试退避 */
  reconnectBaseDelayMs?: number;
  reconnectMaxDelayMs?: number;
  /** 可注入的定时器，便于测试 */
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (handle: unknown) => void;
  logger?: { info: (...a: unknown[]) => void; warn: (...a: unknown[]) => void };
}

interface Connection {
  binding: DeviceBindingView;
  active: boolean;
  transport?: PoolTransport;
  server?: PoolServer;
  retryTimer?: unknown;
  attempts: number;
  lastKey?: string;
}

/** 把底层错误归类为失败类别（不依赖也不输出含 token 的 URL） */
export function classifyFailure(err: unknown): FailureCategory {
  const e = err as { message?: string; code?: string } | undefined;
  const text = `${e?.code ?? ''} ${e?.message ?? ''}`;
  if (/\b(401|403)\b|unauthori[sz]ed|forbidden/i.test(text)) return 'auth_rejected';
  if (/ETIMEDOUT|timed? ?out|timeout/i.test(text)) return 'timeout';
  if (/ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|ENETUNREACH|ECONNRESET|EAI_AGAIN/i.test(text)) return 'unreachable';
  return 'unknown';
}

/** 默认传输工厂：复用 WebSocketClientTransport 的重连与退避 */
export function createWsTransportFactory(opts: { reconnectBaseDelayMs?: number; reconnectMaxDelayMs?: number }) {
  return (b: DeviceBindingView): PoolTransport =>
    new WebSocketClientTransport({
      url: b.endpoint,
      reconnectBaseDelayMs: opts.reconnectBaseDelayMs,
      reconnectMaxDelayMs: opts.reconnectMaxDelayMs,
    });
}

/** 与 index.ts 现有接线一致的 Server 构造；call 为该绑定专属的工具执行函数 */
export function createMcpServer(params: {
  tools: unknown[];
  call: (name: string, args: Record<string, unknown>) => Promise<unknown>;
  control: ServerControl;
  bindingId: string;
}): PoolServer {
  const server = new Server({ name: 'DreamBlog', version: '0.1.0' }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: params.tools as any }));
  server.setRequestHandler(CallToolRequestSchema, (async (request: {
    params: { name: string; arguments?: Record<string, unknown> };
  }) => {
    if (!params.control.isActive()) {
      return { content: [{ type: 'text', text: '该连接已不可用，无法执行工具' }], isError: true };
    }
    const { name, arguments: args } = request.params;
    try {
      return await params.call(name, args ?? {});
    } catch (err) {
      defaultLogger.error(`工具 ${name} 执行异常（绑定 ${params.bindingId}）：`, (err as Error).message);
      return {
        content: [{ type: 'text', text: `工具执行出错：${(err as Error).message}` }],
        isError: true,
      };
    }
  }) as Parameters<typeof server.setRequestHandler>[1]);
  return server;
}

export class ConnectionPool {
  private readonly conns = new Map<string, Connection>();
  /** 已因用户不可用而告警过的绑定，避免每轮轮询重复刷警告 */
  private readonly warned = new Set<string>();
  private readonly baseDelay: number;
  private readonly maxDelay: number;
  private readonly setT: (fn: () => void, ms: number) => unknown;
  private readonly clearT: (h: unknown) => void;
  private readonly log: Required<ConnectionPoolOptions>['logger'];
  private closed = false;

  constructor(private readonly opts: ConnectionPoolOptions) {
    this.baseDelay = opts.reconnectBaseDelayMs ?? 1000;
    this.maxDelay = opts.reconnectMaxDelayMs ?? 30000;
    this.setT = opts.setTimeout ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearT = opts.clearTimeout ?? ((h) => clearTimeout(h as NodeJS.Timeout));
    this.log = opts.logger ?? defaultLogger;
  }

  get size(): number {
    return this.conns.size;
  }

  has(bindingId: string): boolean {
    return this.conns.has(bindingId);
  }

  /** 同步比对：不等待任何连接建立完成，单条失败不影响其他连接 */
  reconcile(bindings: DeviceBindingView[]): void {
    if (this.closed) return;
    const byId = new Map(bindings.map((b) => [b.bindingId, b]));

    // 清理已不存在绑定的告警记录
    for (const id of this.warned) if (!byId.has(id)) this.warned.delete(id);

    // 1. 关闭已删除/已停用/地址变更/用户不可用的连接
    for (const [id, conn] of [...this.conns]) {
      const next = byId.get(id);
      if (!next || next.disabled || next.endpoint !== conn.binding.endpoint) {
        this.closeConn(id, conn);
      } else if (!this.ownerUsable(next)) {
        this.closeConn(id, conn);
        this.warnUnusable(next);
      }
    }

    // 2. 为新增/变更的绑定建立独立连接
    for (const b of bindings) {
      if (b.disabled) continue;
      if (!this.ownerUsable(b)) {
        this.warnUnusable(b);
        continue;
      }
      this.warned.delete(b.bindingId);
      if (this.conns.has(b.bindingId)) continue;
      const conn: Connection = { binding: b, active: true, attempts: 0 };
      this.conns.set(b.bindingId, conn);
      this.attach(conn);
    }
  }

  async closeAll(): Promise<void> {
    this.closed = true;
    const all = [...this.conns];
    this.conns.clear();
    await Promise.all(all.map(([, c]) => this.shutdown(c)));
  }

  private ownerUsable(b: DeviceBindingView): boolean {
    return typeof b.ownerUserId === 'string' && b.ownerUserId.length > 0 && !b.ownerBlocked;
  }

  private warnUnusable(b: DeviceBindingView): void {
    if (this.warned.has(b.bindingId)) return;
    this.warned.add(b.bindingId);
    this.log.warn(`绑定 ${b.bindingId} 的所属用户不存在或已被禁用，已关闭/拒绝建立连接`);
  }

  private closeConn(id: string, conn: Connection): void {
    this.conns.delete(id);
    void this.shutdown(conn);
  }

  private async shutdown(conn: Connection): Promise<void> {
    conn.active = false;
    if (conn.retryTimer !== undefined) {
      this.clearT(conn.retryTimer);
      conn.retryTimer = undefined;
    }
    const { server, transport } = conn;
    conn.server = undefined;
    conn.transport = undefined;
    try {
      if (server) await server.close();
    } catch {
      /* ignore */
    }
    try {
      if (transport) await transport.close();
    } catch {
      /* ignore */
    }
  }

  private report(conn: Connection, state: ReportableState, category?: FailureCategory): void {
    if (!conn.active) return;
    const key = `${state}:${category ?? ''}`;
    if (conn.lastKey === key) return;
    conn.lastKey = key;
    try {
      this.opts.onState?.(conn.binding.bindingId, state, category);
    } catch {
      /* 回调异常不影响连接 */
    }
  }

  /** 创建新的 Server/传输并连接；首次连接失败时自行退避重试（传输层只负责已连上之后的重连） */
  private attach(conn: Connection): void {
    if (!conn.active) return;
    const b = conn.binding;
    this.report(conn, 'connecting');

    let transport: PoolTransport;
    let server: PoolServer;
    try {
      transport = this.opts.createTransport(b);
      server = this.opts.createServer(b, { isActive: () => conn.active });
    } catch {
      this.report(conn, 'failed', 'unknown');
      this.scheduleRetry(conn);
      return;
    }
    conn.transport = transport;
    conn.server = server;

    transport.onopen = () => {
      conn.attempts = 0;
      this.report(conn, 'connected');
    };
    transport.onerror = (err) => {
      this.report(conn, 'failed', classifyFailure(err));
    };
    transport.onclose = () => {
      // 传输层会自行重连，期间视为 connecting
      if (conn.active) this.report(conn, 'connecting');
    };

    server.connect(transport).catch((err) => {
      if (!conn.active) return;
      this.report(conn, 'failed', classifyFailure(err));
      const dead = { server: conn.server, transport: conn.transport };
      conn.server = undefined;
      conn.transport = undefined;
      void dead.server?.close().catch(() => {});
      void dead.transport?.close().catch(() => {});
      this.scheduleRetry(conn);
    });
  }

  private scheduleRetry(conn: Connection): void {
    if (!conn.active) return;
    conn.attempts += 1;
    const delay = Math.min(this.maxDelay, this.baseDelay * 2 ** (conn.attempts - 1));
    conn.retryTimer = this.setT(() => {
      conn.retryTimer = undefined;
      this.attach(conn);
    }, delay);
  }
}
