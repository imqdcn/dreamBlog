/**
 * device-binding 内部路由（服务间调用，auth: false，令牌在控制器内校验）。
 *
 * 文件名以 01- 开头，确保先于核心路由注册，避免 `/device-bindings/active`
 * 被核心路由的 `/device-bindings/:id` 抢先匹配。
 *
 * - MCP_Server（X-MCP-Service-Token）：active、state
 * - Studio_Service（X-Studio-Service-Token）：owner/:ownerUserId 的查询/创建/更换/停用/解除
 */
const route = (method: string, path: string, handler: string) => ({
  method,
  path,
  handler: `device-binding.${handler}`,
  config: { auth: false, policies: [], middlewares: [] },
});

export default {
  routes: [
    route('GET', '/device-bindings/active', 'active'),
    route('PUT', '/device-bindings/:id/state', 'reportState'),
    route('GET', '/device-bindings/owner/:ownerUserId', 'studioGet'),
    route('POST', '/device-bindings/owner/:ownerUserId', 'studioCreate'),
    route('PUT', '/device-bindings/owner/:ownerUserId', 'studioReplace'),
    route('POST', '/device-bindings/owner/:ownerUserId/disable', 'studioDisable'),
    route('DELETE', '/device-bindings/owner/:ownerUserId', 'studioUnbind'),
  ],
};
