import { loadConfig } from './config.js';
import { setLogLevel, logger } from './logger.js';
import { StrapiClient } from './strapi-client.js';
import { LlmProcessor } from './llm-processor.js';
import { EnrichmentQueue } from './enrichment-queue.js';
import { QuotaTracker } from './quota-tracker.js';
import { ToolHandlers, TOOL_DEFINITIONS } from './tools.js';
import { PollingBindingSource, type DeviceBindingView } from './binding-source.js';
import { ConnectionPool, createMcpServer, createWsTransportFactory } from './connection-pool.js';

/** 兼容绑定（MCP_ENDPOINT + LEGACY_OWNER_USERNAME）的固定 bindingId；不向 Backend 上报状态 */
const LEGACY_BINDING_ID = 'legacy-env';
const DRAIN_TIMEOUT_MS = 60_000;

async function main(): Promise<void> {
  const config = loadConfig();
  setLogLevel(config.logLevel);

  logger.info('=== Dream Blog MCP Server 启动 ===');
  logger.info(`Strapi: ${config.strapiUrl}`);
  logger.info(`LLM 加工: ${config.llm.enabled ? `启用（${config.llm.model}）` : '未启用（仅保存原文）'}`);

  const strapi = new StrapiClient({
    baseUrl: config.strapiUrl,
    token: config.strapiToken,
  });
  const llm = new LlmProcessor(config.llm);
  const quota = new QuotaTracker({
    client: strapi,
    dailyLimit: config.enrichmentQuotaDaily,
    timezone: config.quotaTimezone,
  });
  quota.start();
  const queue = new EnrichmentQueue(strapi, llm, quota);

  // 兼容绑定：解析 Legacy_Owner；找不到或解析失败只跳过该绑定，不影响其他绑定
  let legacyView: DeviceBindingView | null = null;
  if (config.legacyBinding) {
    const { endpoint, ownerUsername } = config.legacyBinding;
    try {
      const owner = await strapi.resolveOwnerByUsername(ownerUsername);
      if (owner) {
        legacyView = {
          bindingId: LEGACY_BINDING_ID,
          ownerUserId: owner.documentId,
          ownerBlocked: false,
          endpoint,
          disabled: false,
        };
      } else {
        logger.error(`未找到 Legacy_Owner 用户：${ownerUsername}，已跳过兼容绑定`);
      }
    } catch (err) {
      logger.error(`解析 Legacy_Owner 失败，已跳过兼容绑定：${(err as Error).message}`);
    }
  }

  // Strapi 连通性自检（不阻断启动）
  strapi.ping().then((ok) => {
    if (ok) logger.info('Strapi 连通性自检通过');
    else logger.warn('Strapi 连通性自检未通过，请检查 STRAPI_URL / STRAPI_TOKEN 及权限');
  });

  const source = new PollingBindingSource({
    baseUrl: config.strapiUrl,
    serviceToken: config.mcpServiceToken,
    pollIntervalMs: config.bindingPollIntervalMs,
  });

  // 每个绑定一个 ToolHandlers（owner 来自绑定；重连时复用以保留去重记录）
  const handlerCache = new Map<string, { owner: string; handlers: ToolHandlers }>();
  const handlersFor = (b: DeviceBindingView): ToolHandlers => {
    const hit = handlerCache.get(b.bindingId);
    if (hit && hit.owner === b.ownerUserId) return hit.handlers;
    const handlers = new ToolHandlers(strapi, queue, { ownerUserId: b.ownerUserId, bindingId: b.bindingId }, quota);
    handlerCache.set(b.bindingId, { owner: b.ownerUserId, handlers });
    return handlers;
  };

  const pool = new ConnectionPool({
    createTransport: createWsTransportFactory({
      reconnectBaseDelayMs: config.reconnectBaseDelayMs,
      reconnectMaxDelayMs: config.reconnectMaxDelayMs,
    }),
    createServer: (b, control) =>
      createMcpServer({
        tools: TOOL_DEFINITIONS,
        call: (name, args) => handlersFor(b).call(name, args),
        control,
        bindingId: b.bindingId,
      }),
    onState: (bindingId, state, category) => {
      if (bindingId === LEGACY_BINDING_ID) return;
      source.reportState(bindingId, state, category);
    },
    reconnectBaseDelayMs: config.reconnectBaseDelayMs,
    reconnectMaxDelayMs: config.reconnectMaxDelayMs,
  });

  const reconcile = (polled: DeviceBindingView[]) => {
    const all = legacyView ? [legacyView, ...polled.filter((p) => p.bindingId !== LEGACY_BINDING_ID)] : polled;
    for (const id of [...handlerCache.keys()]) {
      if (!all.some((b) => b.bindingId === id)) handlerCache.delete(id);
    }
    pool.reconcile(all);
  };

  // 兼容绑定在启动时立即注入；未配置任何绑定的用户不建立连接也不告警
  reconcile([]);
  source.start(reconcile);
  logger.info(`已注册工具：${TOOL_DEFINITIONS.map((t) => t.name).join(', ')}`);

  // 开机补偿扫描：补做上次未完成的加工（不阻塞服务）
  void queue.recover();

  // 优雅退出：先停止接收新调用，再尽量排空后台加工队列
  let shuttingDown = false;
  const shutdown = async (sig: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`收到 ${sig}，正在关闭……`);
    source.stop();
    await pool.closeAll().catch(() => {});
    if (queue.size > 0) {
      logger.info(`等待后台加工队列排空（剩余 ${queue.size} 条，最多 ${DRAIN_TIMEOUT_MS / 1000} 秒）……`);
    }
    await queue.drain(DRAIN_TIMEOUT_MS).catch(() => {});
    await quota.close().catch(() => {});
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.error('启动失败：', err);
  process.exit(1);
});
