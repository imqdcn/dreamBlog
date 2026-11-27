import 'dotenv/config';

/**
 * 从环境变量读取配置，集中校验。
 * 敏感信息（接入点 token、Strapi token、LLM key）全部走环境变量，不入库。
 */
export interface AppConfig {
  /** 兼容用的单一 MCP 接入点（可选）；仅与 Legacy_Owner 同时配置时生效，见 legacyBinding */
  mcpEndpoint?: string;
  /** Legacy_Owner 用户名（可选） */
  legacyOwnerUsername?: string;
  /** MCP_ENDPOINT 与 Legacy_Owner 同时配置时，视为绑定到 Legacy_Owner 的兼容绑定 */
  legacyBinding?: { endpoint: string; ownerUsername: string };
  /** 调用 Backend 内部 device-bindings 路由的服务令牌（可选，未配置则不轮询绑定） */
  mcpServiceToken?: string;
  /** 轮询绑定变化的间隔（毫秒），默认 15000 */
  bindingPollIntervalMs: number;
  /** 每个 User 每个自然日的加工次数上限，默认 30 */
  enrichmentQuotaDaily: number;
  /** 自然日时区（IANA），默认 Asia/Shanghai */
  quotaTimezone: string;
  /** Strapi 基地址，例如 http://localhost:1337 */
  strapiUrl: string;
  /** Strapi API Token（具备 dream 的 create 权限） */
  strapiToken: string;
  /** LLM 加工相关配置 */
  llm: {
    enabled: boolean;
    baseUrl: string;
    apiKey: string;
    model: string;
  };
  /** 断线重连基准延迟（毫秒） */
  reconnectBaseDelayMs: number;
  /** 断线重连最大延迟（毫秒） */
  reconnectMaxDelayMs: number;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
}

function required(name: string, value: string | undefined): string {
  if (!value || value.trim() === '') {
    throw new Error(`缺少必需的环境变量：${name}`);
  }
  return value.trim();
}

function optional(value: string | undefined): string | undefined {
  const v = value?.trim();
  return v ? v : undefined;
}

function positiveInt(name: string, value: string | undefined, fallback: number): number {
  const v = value?.trim();
  if (!v) return fallback;
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error(`环境变量 ${name} 必须是正整数，当前值：${v}`);
  }
  return n;
}

function timezone(name: string, value: string | undefined, fallback: string): string {
  const v = value?.trim() || fallback;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: v });
  } catch {
    throw new Error(`环境变量 ${name} 不是合法的 IANA 时区：${v}`);
  }
  return v;
}

export function loadConfig(): AppConfig {
  const llmApiKey = process.env.LLM_API_KEY?.trim() ?? '';
  const mcpEndpoint = optional(process.env.MCP_ENDPOINT);
  const legacyOwnerUsername = optional(process.env.LEGACY_OWNER_USERNAME);
  return {
    mcpEndpoint,
    legacyOwnerUsername,
    legacyBinding:
      mcpEndpoint && legacyOwnerUsername
        ? { endpoint: mcpEndpoint, ownerUsername: legacyOwnerUsername }
        : undefined,
    mcpServiceToken: optional(process.env.MCP_SERVICE_TOKEN),
    bindingPollIntervalMs: positiveInt('BINDING_POLL_INTERVAL_MS', process.env.BINDING_POLL_INTERVAL_MS, 15000),
    enrichmentQuotaDaily: positiveInt('ENRICHMENT_QUOTA_DAILY', process.env.ENRICHMENT_QUOTA_DAILY, 30),
    quotaTimezone: timezone('QUOTA_TIMEZONE', process.env.QUOTA_TIMEZONE, 'Asia/Shanghai'),
    strapiUrl: (process.env.STRAPI_URL?.trim() || 'http://localhost:1337').replace(/\/$/, ''),
    strapiToken: required('STRAPI_TOKEN', process.env.STRAPI_TOKEN),
    llm: {
      // 未提供 LLM key 时自动降级为「不加工」，仍可保存原文
      enabled: llmApiKey.length > 0 && process.env.LLM_ENABLED !== 'false',
      baseUrl: (process.env.LLM_BASE_URL?.trim() || 'https://api.openai.com/v1').replace(/\/$/, ''),
      apiKey: llmApiKey,
      model: process.env.LLM_MODEL?.trim() || 'gpt-4o-mini',
    },
    reconnectBaseDelayMs: Number(process.env.RECONNECT_BASE_DELAY_MS ?? 1000),
    reconnectMaxDelayMs: Number(process.env.RECONNECT_MAX_DELAY_MS ?? 30000),
    logLevel: (process.env.LOG_LEVEL as AppConfig['logLevel']) || 'info',
  };
}
