/**
 * Device_Binding 管理与当日加工额度路由（需求 10.6–10.8、10.13–10.15、10.17、10.18、13.6、14.7、19.4）。
 *
 * GET    /v1/device-binding          查询（未绑定 → 200 {bound:false}）
 * POST   /v1/device-binding          创建 { mcpEndpoint }
 * PUT    /v1/device-binding          更换 { mcpEndpoint }
 * POST   /v1/device-binding/disable  停用
 * DELETE /v1/device-binding          解除
 * GET    /v1/quota                   今日加工额度 { used, limit, date }
 *
 * 响应只含 endpointMask / connectionState / failureCategory；完整接入点不回显、不入日志。
 * Backend 的错误正文可能含接入点，因此这里捕获 StrapiError，只记录状态码。
 */
import type { Context } from 'hono';
import { z } from 'zod';
import { StrapiError, type DeviceBindingView } from '../../backend/strapi-client.js';
import { validateEndpointFormat } from '../../domain/endpoint.js';
import { effectiveCount, toQuotaDay } from '../../limits/quota-rules.js';
import { logger } from '../../logger.js';
import type { RouteRegistrar } from '../app.js';
import {
  ApiError,
  conflict,
  errorBody,
  invalidArgument,
  notFound,
  requireUser,
  upstreamFailed,
} from '../middleware.js';

const EndpointBody = z.object({ mcpEndpoint: z.string() });

/** 只放行安全字段，丢弃 Backend 返回的其余内容。 */
function safeView(v: DeviceBindingView): Record<string, unknown> {
  if (!v.bound) return { bound: false };
  return {
    bound: true,
    endpointMask: v.endpointMask,
    connectionState: v.connectionState,
    failureCategory: v.failureCategory ?? null,
  };
}

/** 调用 Backend；错误统一映射且不泄露正文（可能含接入点或占用方信息）。 */
async function guarded<T>(label: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ApiError) throw err;
    const status = err instanceof StrapiError ? err.status : undefined;
    logger.warn('device binding call failed', undefined, { op: label, status });
    if (status === 409) throw conflict('该接入点不可用于绑定');
    if (status === 404) throw notFound('尚未绑定接入点');
    throw upstreamFailed('设备绑定服务调用失败');
  }
}

type EndpointInput = { endpoint: string } | { response: Response };

async function readEndpoint(c: Context): Promise<EndpointInput> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw invalidArgument('请求体不是合法的 JSON');
  }
  const parsed = EndpointBody.safeParse(raw);
  if (!parsed.success) throw invalidArgument('请求参数无效', ['mcpEndpoint']);
  const endpoint = parsed.data.mcpEndpoint.trim();
  const check = validateEndpointFormat(endpoint);
  if (!check.valid) {
    // 只返回字段名与原因类别，不回显取值
    const body = errorBody('invalid_argument', '接入点格式无效', ['mcpEndpoint']);
    return { response: c.json({ error: { ...body.error, reason: check.reason } }, 400) };
  }
  return { endpoint };
}

export const registerDeviceBindingRoutes: RouteRegistrar = (app, deps) => {
  const owner = requireUser(deps);

  app.get('/v1/device-binding', owner, async (c) => {
    const view = await guarded('get', () => deps.strapi.getDeviceBinding(c.get('ownerUserId')));
    return c.json(safeView(view));
  });

  app.post('/v1/device-binding', owner, async (c) => {
    const input = await readEndpoint(c);
    if ('response' in input) return input.response;
    const view = await guarded('create', () => deps.strapi.createDeviceBinding(c.get('ownerUserId'), input.endpoint));
    return c.json(safeView(view), 201);
  });

  app.put('/v1/device-binding', owner, async (c) => {
    const input = await readEndpoint(c);
    if ('response' in input) return input.response;
    const view = await guarded('replace', () => deps.strapi.replaceDeviceBinding(c.get('ownerUserId'), input.endpoint));
    return c.json(safeView(view));
  });

  app.post('/v1/device-binding/disable', owner, async (c) => {
    const view = await guarded('disable', () => deps.strapi.disableDeviceBinding(c.get('ownerUserId')));
    return c.json(safeView(view));
  });

  app.delete('/v1/device-binding', owner, async (c) => {
    const view = await guarded('unbind', () => deps.strapi.deleteDeviceBinding(c.get('ownerUserId')));
    return c.json(safeView(view));
  });

  app.get('/v1/quota', owner, async (c) => {
    const tz = deps.config.quotaTimezone;
    const nowMs = deps.clock.now();
    const date = toQuotaDay(nowMs, tz);
    const record = await deps.strapi.getEnrichmentQuota(c.get('ownerUserId'), date);
    const limit = deps.config.enrichmentQuotaDaily;
    const used = record
      ? effectiveCount({
          count: record.enrichmentCount ?? 0,
          limit,
          recordedDate: record.quotaDate ?? date,
          now: nowMs,
          timezone: tz,
        })
      : 0;
    return c.json({ used, limit, date });
  });
};
