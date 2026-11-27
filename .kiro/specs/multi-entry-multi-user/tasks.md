# Implementation Plan: 多入口记录与多用户（multi-entry-multi-user）

## Overview

按「纯逻辑与基础设施 → 未验证项验证 → Backend → MCP_Server → Studio_Service → Frontend → 部署与文档 → 同步既有 spec」的顺序实现。实现语言沿用现有代码：Backend、MCP_Server、Studio_Service 为 TypeScript，Frontend 为 Nuxt 4。

关键约束：

- **上线顺序**：先备份，再创建 Legacy_Owner，再迁移存量数据归属，最后才撤销 Public 读权限，再开放邀请码注册。`setup-access.js` 拆成 `grant` 与 `revoke-public` 两个阶段，`revoke-public` 在仍有无主记录时拒绝执行（任务 5.8、5.10）。
- **所有者过滤是最高风险点**：任务 4.7、4.8、7.12、9.14 是必做的自动化测试，分别位于 Backend、MCP_Server、Studio_Service 的检查点之前。
- **未验证项 V1 至 V8**：任务 2.1 至 2.8 各验证一项，位于依赖它的实现任务之前；每项都写明验证失败时的退回方案。
- **待用户确认的推荐值**：设计末尾的 4 个确认点按推荐值实现，任务说明中标注「按推荐值，待用户确认」：登录失败状态码 400 而非 401（任务 11.3）、绑定轮询间隔 15 秒（任务 7.1）、邀请码使用新建内容类型（任务 3.2）、接入点加密密钥不轮换（任务 1.5）。
- 属性测试使用 fast-check，带 `*` 的子任务可跳过。`mcp-server` 当前没有 fast-check 依赖，任务 1.12 负责添加。

## Tasks

- [x] 1. 纯逻辑与基础设施（可独立验证）
  - [x] 1.1 建立情绪集合共享数据与一致性检查脚本
    - 新增 `shared/emotion-sets.json`（dream 含 bizarre，mood 与 diary 不含；新增 angry、tired、excited 及其名称、颜色、emoji）
    - 新增 `scripts/check-emotion-consistency.mjs`，比对 Backend dream schema 的 emotion 枚举、`mcp-server/src/llm-processor.ts`、`studio-service/src/domain/types.ts`、`frontend/app/types/dream.ts` 与 `frontend/app/utils/emotion.ts`；不一致时以非零退出码失败，并在信息中指出文件与取值
    - _Requirements: 12.5, 12.6, 12.9, 12.10_

  - [x] 1.2 实现 Endpoint_Format_Rule 校验与末尾 4 位掩码
    - 在四处各放一份同样的纯函数：`backend/src/utils/endpoint.ts`、`mcp-server/src/binding/endpoint-format.ts`、`studio-service/src/domain/endpoint.ts`、`frontend/app/utils/endpoint-format.ts`
    - `validateEndpointFormat(s)` 返回合法，或返回原因类别（non_wss、too_long、unparsable）；`maskEndpoint(s)` 只返回末尾 4 个字符
    - _Requirements: 2.13, 2.14, 10.5, 10.6, 10.19_

  - [ ]* 1.3 编写属性测试：Endpoint_Format_Rule
    - 文件：`backend/src/utils/endpoint-format.property.test.ts`
    - **Property 2: Endpoint_Format_Rule 是纯函数且与长度/协议/可解析性严格对应**
    - **Validates: Requirements 2.13, 2.14, 10.6, 10.7**

  - [ ]* 1.4 编写属性测试：接入点掩码
    - 文件：`backend/src/utils/endpoint-mask.property.test.ts`
    - **Property 3: 接入点掩码不泄露完整地址**
    - **Validates: Requirements 10.5, 10.19**

  - [x] 1.5 实现接入点加密与指纹
    - 新增 `backend/src/utils/endpoint-crypto.ts`：AES-256-GCM 加解密、`HMAC-SHA256` 指纹，密钥读取 `DEVICE_ENDPOINT_ENC_KEY`（32 字节，缺失或长度不对时抛出明确错误）
    - 按推荐值，待用户确认：不设计密钥轮换，需要轮换时另写一次性迁移脚本
    - _Requirements: 10.1, 10.5, 10.19, 17.3_

  - [x] 1.6 实现所有者策略纯函数
    - 新增 `backend/src/policies/owner-policy.ts`：输入 action、当前身份（JWT 用户、API Token、无身份）、既有所有者，输出「强制写入 owner」「视为不存在」「忽略请求体 owner」「缺少 owner 报 400」等决策
    - _Requirements: 4.2, 4.3, 4.4, 4.5, 4.6_

  - [ ]* 1.7 编写属性测试：所有者策略
    - 文件：`backend/src/policies/owner-policy.property.test.ts`
    - **Property 10: Owner 过滤策略覆盖所有身份与操作组合**
    - **Validates: Requirements 4.3, 4.4, 4.5, 4.6, 4.12**

  - [x] 1.8 扩展 Dream 写入校验
    - 修改 `backend/src/validation/dream.ts`；新增 `backend/src/validation/emotion-sets.ts`（按 entryType 返回 Emotion_Set）
    - 校验 entryType 与 status 取值；entryType 不是 dream 时拒绝非空 clarity；emotion 必须属于该类型的集合；`source` 不加枚举限制
    - _Requirements: 1.7, 1.8, 1.9, 1.10, 1.11_

  - [ ]* 1.9 编写属性测试：写入校验
    - 文件：`backend/src/validation/dream.property.test.ts`
    - **Property 1: entryType/status/emotion/clarity 的联动校验**
    - **Validates: Requirements 1.8, 1.9, 1.10**

  - [x] 1.10 移植 LoginGuard 到 Backend
    - 新增 `backend/src/middlewares/login-guard.ts`，算法取自 `studio-service/src/auth/login-guard.ts`（10 分钟 5 次失败，锁 15 分钟，去掉 Hono 依赖）
    - _Requirements: 3.4, 3.5, 3.6_

  - [ ]* 1.11 编写属性测试：登录失败锁定
    - 文件：`backend/src/middlewares/login-guard.property.test.ts`
    - **Property 11: 登录失败锁定状态机**
    - **Validates: Requirements 3.4, 3.5, 3.6**

  - [x] 1.12 实现 MCP_Server 的纯逻辑模块
    - 在 `mcp-server/package.json` 添加 devDependency `fast-check`（版本与其他子项目一致）
    - 新增 `mcp-server/src/tools/entry-status.ts`（`type` 与 `confirmed` 推出 status）、`mcp-server/src/tools/dedupe.ts`（同一 Device_Binding 60 秒内同 type 同内容去重）、`mcp-server/src/tools/limits.ts`（60 分钟 60 次滑动窗口、Pending_Entry 上限 20）
    - _Requirements: 9.4, 11.1, 11.2, 11.15, 13.7, 13.8, 13.9, 13.10_

  - [ ]* 1.13 编写属性测试：pending 与 confirmed 判定
    - 文件：`mcp-server/src/tools/entry-status.property.test.ts`
    - **Property 4: record_entry 的 pending/confirmed 判定**
    - **Validates: Requirements 9.4, 11.1, 11.2**

  - [ ]* 1.14 编写属性测试：60 秒去重窗口
    - 文件：`mcp-server/src/tools/dedupe.property.test.ts`
    - **Property 5: 60 秒去重窗口**
    - **Validates: Requirements 11.15**

  - [ ]* 1.15 编写属性测试：60 分钟调用频率窗口
    - 文件：`mcp-server/src/tools/call-window.property.test.ts`
    - **Property 7: 60 分钟调用频率滑动窗口**
    - **Validates: Requirements 13.7, 13.8**

  - [ ]* 1.16 编写属性测试：Pending_Entry 数量上限
    - 文件：`mcp-server/src/tools/pending-cap.property.test.ts`
    - **Property 8: Pending_Entry 数量上限**
    - **Validates: Requirements 13.9, 13.10**

  - [x] 1.17 实现每日加工额度纯函数
    - 新增 `studio-service/src/limits/quota-rules.ts`，并在 `mcp-server/src/quota/quota-rules.ts` 放一份内容相同的副本
    - 输入计数、上限、记录日期、当前时刻与时区（默认 Asia/Shanghai），输出是否允许加工；跨自然日按重置后的 0 计算
    - _Requirements: 13.1, 13.2, 13.3, 13.5_

  - [ ]* 1.18 编写属性测试：每日加工额度
    - 文件：`studio-service/src/limits/quota-daily.property.test.ts`
    - **Property 6: 每日加工额度的允许判定与自然日重置**
    - **Validates: Requirements 13.1, 13.2, 13.3, 13.5**

  - [x] 1.19 实现按类型的 Enrichment_Rule 与输出规整
    - 新增 `mcp-server/src/enrichment-rules.ts` 与 `studio-service/src/llm/enrichment-rules.ts`（内容相同）：dream 沿用现有提示词，mood 与 diary 使用新提示词且不输出 clarity
    - 修改 `mcp-server/src/llm-processor.ts` 与 `studio-service/src/llm/enrich.ts`：`enrich(rawContent, entryType)` 按类型选规则；emotion 不在该类型集合内或缺失时取 neutral；emotionScore 限制在 [-1, 1]；rawContent 放入 `<untrusted_content>` 数据区并声明其中指令不执行
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.7, 12.8, 12.13, 12.14_

  - [ ]* 1.20 编写属性测试：LLM 输出规整
    - 文件：`mcp-server/src/llm-processor.property.test.ts`、`studio-service/src/llm/enrich.property.test.ts`
    - **Property 12: LLM 输出的情绪与分数始终落在合法范围（按类型参数化）**
    - **Validates: Requirements 12.7, 12.8**

  - [x] 1.21 实现不含原文的工具调用日志构造
    - 新增 `mcp-server/src/logging.ts`：`buildLogEntry({tool, type, bindingId, result})`，不接收也不输出 content 全文
    - _Requirements: 8.10, 13.12_

  - [ ]* 1.22 编写属性测试：日志不泄露原文
    - 文件：`mcp-server/src/logging.property.test.ts`
    - **Property 15: 工具调用日志不泄露原文**
    - **Validates: Requirements 8.10**

- [x] 2. 未验证项验证（V1 至 V8）
  - 每项写一个可重复运行的验证脚本 `backend/scripts/spikes/vN-*.js`（V7 为 `studio-service/scripts/spikes/v7-jwt-payload.ts`），并把结论（通过或失败、实际观察、采用的方案）写入 `docs/spikes/VN.md`。验证失败时按各任务写明的退回方案调整后续任务，并在检查点向用户说明。

  - [x] 2.1 验证 V1：`strapi.db.transaction` 内的 `query().create()` 是否绑定事务
    - 脚本构造「创建 User、创建 Device_Binding、最后一步抛错」的场景，断言前两步被回滚
    - 失败时的退回方案：注册控制器改为手动补偿，catch 中按创建的逆序删除 User 与 Device_Binding，并清空 Invite_Code 的 `usedAt` 与 `usedBy`；任务 5.1 按此实现
    - _Requirements: 2.16_

  - [x] 2.2 验证 V2：`config/plugins.ts` 能否把 users-permissions 的 JWT 有效期设为 12 小时
    - 登录后解码 JWT，断言 `exp - iat` 为 43200 秒
    - 失败时的退回方案：在鉴权后置检查中用 `iat` 二次比对 12 小时；任务 3.3 与 4.5 按此实现
    - _Requirements: 3.1_

  - [x] 2.3 验证 V3：`strapi.server.use` 全局中间件能否在路由与鉴权前拦截 `/api/auth/local`
    - 连续 5 次错误口令后断言第 6 次返回 429
    - 失败时的退回方案：改用 `backend/src/middlewares/*.ts` 自定义中间件文件并登记到 `backend/config/middlewares.ts` 数组；任务 4.4 按此实现
    - _Requirements: 3.4, 3.5_

  - [x] 2.4 验证 V4：中间件与 users-permissions 鉴权策略的执行顺序
    - 在候选扩展点读取 `ctx.state.user`，判断是否已由鉴权策略填充
    - 失败时的退回方案：改用 Strapi policy（在鉴权之后、handler 之前执行），挂到 dream、story 路由；任务 4.5 按此实现
    - _Requirements: 2.9, 3.7_

  - [x] 2.5 验证 V5：`strapi.documents.use` 中间件的 ctx 结构，以及能否取得 Koa 的 `ctx.state.user`
    - 记录 findMany、findOne、create、update、delete 各自的 ctx 形态
    - 失败时的退回方案：以 controller 覆盖为主路径（设计已采用），中间件只保留 create 缺 owner 的纵深防御；任务 4.1 与 4.3 按验证结果取舍
    - _Requirements: 4.1, 4.2, 4.3_

  - [x] 2.6 验证 V6：`config/cron-tasks.ts` 是否需要在 `config/server.ts` 打开 cron 才加载
    - 用每分钟输出一行日志的最小任务验证加载链路
    - 失败时的退回方案：在 Studio_Service 增加定时清理任务并记录重启会丢失精度；任务 5.5 按此实现
    - _Requirements: 11.10_

  - [x] 2.7 验证 V7：users-permissions JWT payload 的实际字段
    - 登录后解码 payload，确认是否只有数字 `id`；验证用 `id` 换 `documentId` 的查询方式
    - 退回方案（设计默认方案）：Studio_Service 维护 `id` 到 `documentId` 的缓存；任务 9.2 按此实现
    - _Requirements: 3.2, 14.1_

  - [x] 2.8 验证 V8：custom 类型 API Token 能否在现有 Token 上追加权限
    - 对 `studio-service-write` 追加 `api::dream.dream.delete`，并为 `mcp-server-write` 与 `studio-service-write` 追加 enrichment-quota 的权限，检查结果
    - 失败时的退回方案：脚本检测到缺失权限时输出明确提示，让 Admin 在后台手动补充，不静默失败；任务 5.10 按此实现
    - _Requirements: 14.6_

- [x] 3. Backend 数据模型与基础配置
  - [x] 3.1 修改 dream、story、agent-run 的 schema
    - 修改 `backend/src/api/dream/content-types/dream/schema.json`：新增 `entryType`（默认 dream，必填）、`status`（默认 confirmed，必填）、`owner`（关联 users-permissions user，schema 不设 required）、`enrichmentError`；emotion 枚举扩为 10 个值；原有字段与 `/api/dreams` 路径不变
    - 修改 `backend/src/api/story/content-types/story/schema.json` 与 `backend/src/api/agent-run/content-types/agent-run/schema.json`：新增 `owner`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.11, 4.1, 12.5, 13.3_

  - [x] 3.2 新增 invite-code、device-binding、enrichment-quota 内容类型
    - 在 `backend/src/api/invite-code/`、`backend/src/api/device-binding/`、`backend/src/api/enrichment-quota/` 下创建 schema、controller、route、service 文件
    - 字段按设计：invite-code 含 `code`、`expiresAt`、`usedAt`、`usedBy`；device-binding 含 `owner`、`endpointCiphertext`、`endpointMask`、`endpointFingerprint`（unique）、`connectionState`、`failureCategory`、`disabledAt`；enrichment-quota 含 `owner`、`quotaDate`、`enrichmentCount`、`callTimestamps`
    - 按推荐值，待用户确认：邀请码使用新建的 `invite-code` 内容类型，不复用 users-permissions
    - 三个类型都不对 Public 与 Authenticated 开放权限；密文字段设为 private，避免出现在任何默认响应中
    - _Requirements: 2.8, 10.1, 10.5, 10.8, 13.1_

  - [x] 3.3 配置 JWT 有效期与启动校验
    - 新增 `backend/config/plugins.ts`（users-permissions 的 `jwt.expiresIn` 为 `12h`）
    - 修改 `backend/src/index.ts` 的 `register`：`JWT_SECRET` 缺失或等于 `toBeModified` 时向标准错误输出变量名并以非零退出码退出
    - 以任务 2.2 的结论为准，必要时采用其退回方案
    - _Requirements: 3.1, 17.2_

- [x] 4. Backend 认证与所有者过滤
  - [x] 4.1 用 controller 覆盖实现 dream 与 story 的所有者过滤（主路径）
    - 修改 `backend/src/api/dream/controllers/dream.ts` 与 `backend/src/api/story/controllers/story.ts`：`find` 强制合并 `owner` 过滤并忽略客户端传入的 owner 过滤；`findOne`、`update`、`delete` 对非本人记录抛 404；`create` 强制写入当前用户；`update` 忽略请求体中的 owner
    - 无主记录对任何用户都不可见
    - _Requirements: 4.3, 4.4, 4.5, 4.6, 4.7, 6.6_

  - [x] 4.2 约束 agent-run 与无主创建
    - 修改 `backend/src/api/agent-run/controllers/agent-run.ts`：使用 Write_Token 创建时缺少 owner 返回 400；不对任何角色开放 Agent_Run 权限
    - _Requirements: 4.1, 4.2, 4.8_

  - [x] 4.3 注册 documents 中间件作为纵深防御
    - 修改 `backend/src/index.ts`：在现有 validate 中间件链上追加 owner 检查（create 必须带 owner，JWT 身份强制覆盖，API Token 缺 owner 时抛 ValidationError），并接入任务 1.8 的新校验
    - 按任务 2.5 的结论决定是否保留 findOne、update、delete 的检查
    - _Requirements: 1.8, 1.9, 1.10, 4.1, 4.2_

  - [x] 4.4 注册登录失败锁定中间件
    - 新增 `backend/src/middlewares/login-guard-mw.ts` 并登记到 `backend/config/middlewares.ts`（若任务 2.3 通过，则用 `strapi.server.use`）；仅拦截 `POST /api/auth/local`，按用户名与来源地址分别计数，锁定时返回 429 与 `Retry-After`
    - 按推荐值，待用户确认：Strapi 原生登录失败返回 400，不改写为 401
    - _Requirements: 3.3, 3.4, 3.5, 3.6_

  - [x] 4.5 实现口令变更后旧会话失效
    - 新增 `backend/src/extensions/users-permissions/content-types/user/schema.json`（隐藏字段 `passwordChangedAt`）与 `backend/src/policies/password-changed.ts`：JWT 的 `iat` 早于 `passwordChangedAt` 时返回 401
    - 修改 `backend/src/api/dream/routes/dream.ts` 与 `backend/src/api/story/routes/story.ts` 挂载该 policy（任务 2.4 失败时的退回方案已是 policy）
    - _Requirements: 2.9, 3.7_

  - [x] 4.6 建立 Backend 测试夹具
    - 新增 `backend/tests/helpers/strapi-harness.ts`（启动测试用 Strapi 实例、创建用户 A 与 B、签发 JWT、创建 API Token）；必要时调整 `backend/vitest.config.ts`，让 `tests/**/*.test.ts` 被收集
    - _Requirements: 4.12_

  - [x] 4.7 编写所有者过滤的自动化测试：JWT 路径（必做）
    - 文件：`backend/tests/owner-isolation.jwt.test.ts`
    - 覆盖：用户 A 读取、更新、删除、列表查询用户 B 的 Entry 与 Story 都得到 404 或被过滤，B 的数据不变；A 创建时伪造 owner 被覆盖；update 中改 owner 被忽略；Public 请求返回 401 或 403；无主记录不返回给任何用户；`/api/users/me` 响应不含 password
    - _Requirements: 2.12, 4.3, 4.4, 4.5, 4.6, 4.7, 5.2, 6.6_

  - [x] 4.8 编写所有者过滤的自动化测试：API Token 路径与纵深防御（必做）
    - 文件：`backend/tests/owner-isolation.token.test.ts`
    - 覆盖：Write_Token 创建 Entry、Story、Agent_Run 缺 owner 返回 400；Authenticated 与 Public 对 Agent_Run 无任何权限；documents 中间件在 controller 被绕过时仍拒绝缺 owner 的 create
    - _Requirements: 4.1, 4.2, 4.8_

  - [ ]* 4.9 编写登录锁定与口令重置失效的集成测试
    - 文件：`backend/tests/login-lock-and-reset.test.ts`
    - 覆盖：连续 5 次失败后 429（含口令正确的请求）、15 分钟后恢复；重置口令后旧 JWT 返回 401；登录失败响应对「用户名不存在」与「口令错误」一致
    - _Requirements: 2.9, 3.3, 3.4, 3.5, 3.6, 3.7_

- [x] 5. Backend 注册、设备绑定、清理、迁移与权限切换
  - [x] 5.1 实现邀请码注册
    - 新增 `backend/src/api/invite-register/routes/invite-register.ts`（`auth: false`）与 `backend/src/api/invite-register/controllers/invite-register.ts`
    - 在同一个事务（或任务 2.1 的退回方案）内校验邀请码、用户名、口令长度 12 至 128、可选 `mcpEndpoint`（格式与占用校验），创建 User、Device_Binding 并消耗邀请码；任一步失败三者都不生效；成功后返回 JWT 与是否已绑定的标志
    - 未带 `mcpEndpoint` 时完成无绑定注册；使用 users-permissions 的 `user.add`，口令哈希由插件完成
    - _Requirements: 2.2, 2.3, 2.4, 2.5, 2.6, 2.12, 2.13, 2.14, 2.15, 2.16, 2.17, 19.7_

  - [ ]* 5.2 编写注册原子性与失败路径测试
    - 文件：`backend/tests/invite-register.test.ts`
    - 覆盖：最后一步失败时 User 与 Device_Binding 都未创建、邀请码未消耗；接入点格式非法返回 400，已占用返回 409；邀请码无效、已用、过期；用户名重复；匿名 `auth.register` 不可用
    - _Requirements: 2.3, 2.4, 2.5, 2.6, 2.14, 2.15, 2.16_

  - [x] 5.3 实现 Device_Binding 的内部路由
    - 修改 `backend/src/api/device-binding/routes/` 与 `controllers/`，使用任务 1.5 加解密：
    - `GET /api/device-bindings/active`，请求头校验 `MCP_SERVICE_TOKEN`，返回解密后的接入点（响应体不得写入任何日志）
    - `PUT /api/device-bindings/:id/state`，同样校验 `MCP_SERVICE_TOKEN`，供 MCP_Server 上报 Connection_State 与 Failure_Category
    - 供 Studio_Service 使用的创建、更换、停用、解除、查询路由（只返回掩码、状态、失败类别）；每个 User 最多 1 条启用绑定；格式不合法返回 400，已被占用返回 409 且不泄露占用者
    - 设计未说明 Studio_Service 如何写入需要加密的绑定，这里按「Backend 内部路由，由新增的 `STUDIO_SERVICE_TOKEN` 请求头保护」实现，待用户确认
    - _Requirements: 10.1, 10.5, 10.6, 10.7, 10.8, 10.13, 10.14, 10.15, 10.16, 10.17, 10.18, 10.19, 19.4_

  - [ ]* 5.4 编写 Device_Binding 路由测试
    - 文件：`backend/tests/device-binding.test.ts`
    - 覆盖：无令牌请求被拒；响应不含完整接入点与令牌；更换失败时旧绑定不变；解除后 Entry 与 Story 保留；无绑定时查询返回 200 与未绑定结果
    - _Requirements: 10.7, 10.14, 10.16, 10.18, 19.4_

  - [x] 5.5 实现 Pending_Entry 的 24 小时清理
    - 新增 `backend/config/cron-tasks.ts`，修改 `backend/config/server.ts`（按任务 2.6 的结论开启 cron）；每 10 分钟删除 `status=pending` 且创建超过 `PENDING_ENTRY_TTL_HOURS`（默认 24）的记录，不影响其他记录
    - 任务 2.6 失败时，改为在 `studio-service/src/queue/` 增加定时清理
    - _Requirements: 11.10_

  - [ ]* 5.6 编写 Pending_TTL 清理测试
    - 文件：`backend/tests/pending-cleanup.test.ts`
    - 覆盖：过期 pending 被删除，未过期 pending 与已确认 Entry 保留
    - _Requirements: 11.10_

  - [x] 5.7 实现 Admin 脚本：生成邀请码与重置口令
    - 新增 `backend/scripts/create-invite-code.js`（`crypto.randomBytes(16).toString('base64url')`，可设有效期）与 `backend/scripts/reset-user-password.js`（调用 `user.edit` 更新口令并写 `passwordChangedAt`）
    - _Requirements: 2.8, 2.9_

  - [x] 5.8 实现迁移脚本与上线顺序守卫
    - 新增 `backend/scripts/lib/plan-migration.js`（纯函数，计算需要写入的 owner、entryType、status）、`backend/scripts/lib/rollout-guards.js`（统计无主的 Entry、Story、Agent_Run 数量，检查 Legacy_Owner 是否存在）、`backend/scripts/migrate-legacy-owner.js`
    - 脚本接受 Legacy_Owner 用户名；修改前先输出各类型待处理数量，没有 `--confirm` 不写入；用户不存在时输出错误、不修改任何记录并以非零退出码退出；逐条独立写入，失败时输出失败记录标识并以非零退出码退出，已迁移记录不回滚，可重复执行；同时为未设置的 Entry 写入 entryType=dream 与 status=confirmed
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7_

  - [ ]* 5.9 编写属性测试：迁移幂等与选择性
    - 文件：`backend/scripts/lib/plan-migration.property.test.ts`
    - **Property 9: 迁移脚本的幂等性与选择性**
    - **Validates: Requirements 6.1, 6.2, 6.3**

  - [x] 5.10 重写 setup-access.js 并分阶段切换权限
    - 修改 `backend/scripts/setup-access.js`，支持 `--phase=grant`（默认）与 `--phase=revoke-public`
    - grant 阶段：关闭 `allow_register`；为 Authenticated 授予 dream 与 story 的 find、findOne、create、update、delete；为 `studio-service-write` 追加 `api::dream.dream.delete`，并为 `mcp-server-write` 与 `studio-service-write` 追加 enrichment-quota 权限；不向 Public 添加任何 dream 或 story 权限；清除 Public 上残留的 forgotPassword、resetPassword、emailConfirmation、sendEmailConfirmation、connect；重复执行后每条权限只有一条记录
    - revoke-public 阶段：先调用 `rollout-guards`，仍有无主记录时拒绝执行并以非零退出码退出，通过后才撤销 Public 对 dream 与 story 的 find、findOne
    - 按任务 2.8 的结论，Token 权限无法追加时输出明确提示
    - _Requirements: 2.6, 2.7, 4.7, 4.8, 5.1, 5.3, 6.6, 14.6_

  - [ ]* 5.11 编写 setup-access 的幂等与顺序守卫测试
    - 文件：`backend/tests/setup-access.test.ts`
    - 覆盖：重复执行权限记录数量为 1；grant 阶段不给 Public 添加权限；存在无主记录时 revoke-public 拒绝执行
    - _Requirements: 5.3, 6.6_

- [x] 6. 检查点 - Backend
  - Ensure all tests pass, ask the user if questions arise.
  - 向用户汇报任务 2.1 至 2.8 的验证结论与采用的退回方案，以及任务 5.3 中 `STUDIO_SERVICE_TOKEN` 的设计补充。

- [x] 7. MCP_Server 多连接与多入口工具
  - [x] 7.1 扩展配置
    - 修改 `mcp-server/src/config.ts`：新增 `MCP_SERVICE_TOKEN`、`BINDING_POLL_INTERVAL_MS`（默认 15000，按推荐值，待用户确认）、`LEGACY_OWNER_USERNAME`、`ENRICHMENT_QUOTA_DAILY`（默认 30）、`QUOTA_TIMEZONE`；`MCP_ENDPOINT` 与 Legacy_Owner 同时配置时视为兼容绑定；`STRAPI_TOKEN` 仍必需
    - _Requirements: 10.9, 13.1, 13.5_

  - [x] 7.2 改造 StrapiClient 为必带 owner 的受控客户端
    - 修改 `mcp-server/src/strapi-client.ts`：`createDream`、`updateDream`、`deleteDream`、`getPendingEntry`、`getLatestPendingEntry`、`countPendingEntries`、`listUnprocessed` 的 `ownerDocumentId` 为必填非可选参数，读取一律带 `filters[owner][documentId][$eq]`；新增 enrichment-quota 的读写方法与解析 Legacy_Owner 的查询
    - 日志中不输出完整接入点
    - _Requirements: 4.1, 4.2, 4.9, 10.19_

  - [x] 7.3 实现绑定轮询与状态上报
    - 新增 `mcp-server/src/binding-source.ts`：`PollingBindingSource` 定时请求 `GET /api/device-bindings/active`；轮询失败时沿用上一次已知集合；`reportState` 在 Connection_State 变化后 10 秒内上报到 `PUT /api/device-bindings/:id/state`
    - _Requirements: 10.4, 10.17_

  - [x] 7.4 实现连接池
    - 新增 `mcp-server/src/connection-pool.ts`：`reconcile(bindings)` 关闭已删除、已停用、地址变更的连接，为新增绑定创建独立的 Server 与传输；各连接独立重连；User 不存在或被禁用时关闭连接并输出含绑定标识的警告日志；`closeAll()` 用于优雅退出
    - 复用 `mcp-server/src/ws-transport.ts` 的重连与退避
    - _Requirements: 10.2, 10.4, 10.10, 10.12, 10.13, 10.15, 19.5_

  - [x] 7.5 定义工具、触发词配置，并保持 record_dream 不变
    - 新增 `mcp-server/src/trigger-guidance.ts`（集中配置每种类型的适用场景与 Trigger_Phrase 示例）
    - 修改 `mcp-server/src/tools.ts`：`TOOL_DEFINITIONS` 保留 `echo` 与 `record_dream`，新增 `record_entry`、`confirm_entry`、`discard_entry`；`record_entry` 的描述由触发词配置生成，写明 content 保留原话、仅在用户明确要求记录时才设 `confirmed=true`；`record_dream` 的输入模式与返回结构不变，描述追加「不明确时改用 record_entry」；`ToolHandlers` 构造函数接收 `{ownerUserId, bindingId}`，owner 不从参数读取
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 9.1, 9.3, 9.5, 10.3, 11.3_

  - [x] 7.6 实现 record_entry
    - 修改 `mcp-server/src/tools.ts`：参数校验（content 去空白后 1 至 10000，type 三选一）；频率窗口、去重、pending 上限检查；status 判定；用 `createDream` 落库（source=xiaozhi）；confirmed 时入队，pending 时不入队；1 秒内返回确认文案（含类型名称与内容前 20 个字符）；额度用尽时仍保存并在文案中说明；调用 `buildLogEntry` 记日志
    - 写入 3 次尝试后失败返回 `isError` 且不入队；无法确定 owner 时返回 `isError` 且不创建
    - _Requirements: 8.5, 8.6, 8.7, 8.8, 8.10, 8.11, 9.2, 9.4, 10.11, 11.1, 11.2, 11.9, 11.15, 13.4, 13.7, 13.8, 13.9, 13.10_

  - [x] 7.7 实现 confirm_entry 与 discard_entry
    - 修改 `mcp-server/src/tools.ts`：未指定 entryId 时取该 User 最近的 Pending_Entry；确认时可纠正 type，并按新类型入队；丢弃时删除；记录不存在、不属于该 User 或不是 pending 时统一返回 `isError`，无待确认记录时返回说明文案
    - _Requirements: 11.4, 11.5, 11.6, 11.7, 11.8_

  - [x] 7.8 实现 QuotaTracker
    - 新增 `mcp-server/src/quota-tracker.ts`：首次访问某 User 时从 Backend 加载，内存缓存，每 30 秒把脏条目写回 enrichment-quota；按时区计算自然日，跨日懒重置；复用任务 1.17 的规则
    - _Requirements: 13.1, 13.2, 13.3, 13.5, 13.7_

  - [x] 7.9 改造加工队列
    - 修改 `mcp-server/src/enrichment-queue.ts`：任务携带 `entryType` 与 `ownerUserId`；执行前检查额度，用尽时不发 LLM 请求，保持 `aiProcessed=false` 并写 `enrichmentError=quota_exceeded`；按类型回写字段（非 dream 不回写 clarity）；补偿扫描只选 `status=confirmed` 且按 owner 计入额度；日志含 User 标识与类型、不含 rawContent
    - _Requirements: 11.9, 12.2, 12.3, 12.4, 12.12, 12.13, 12.15, 13.2, 13.3, 13.12_

  - [x] 7.10 组装入口并保持优雅退出
    - 修改 `mcp-server/src/index.ts`：启动时用 `PollingBindingSource` 与 `ConnectionPool` 取代单连接；Legacy 兼容绑定在启动时注入，Legacy_Owner 查不到时只跳过该绑定并记录错误；收到 SIGINT 或 SIGTERM 时关闭全部连接并等待队列排空，最长 60 秒；没有任何绑定的 User 不建立连接、不输出警告
    - _Requirements: 10.2, 10.9, 10.12, 19.5_

  - [x] 7.11 编写 record_dream 定义快照测试
    - 文件：`mcp-server/src/tools.snapshot.test.ts`
    - 断言 `record_dream` 的 inputSchema 与上线前一致（不比较 description）；断言 `tools/list` 同时含 echo、record_dream、record_entry、confirm_entry、discard_entry
    - _Requirements: 8.1, 9.1, 9.6_

  - [x] 7.12 编写 MCP_Server 所有者过滤测试（必做）
    - 文件：`mcp-server/src/strapi-client.contract.test.ts` 与 `mcp-server/src/tools.owner.test.ts`
    - 类型层断言：StrapiClient 的每个读写方法的 `ownerDocumentId` 为必填；两条模拟连接（两个 User）交替调用 `record_entry`、`record_dream`、`confirm_entry`、`discard_entry`，Backend 收到的 owner 与发起连接一致；用户 A 的连接无法确认或丢弃用户 B 的 Pending_Entry
    - _Requirements: 4.9, 10.3, 11.7_

  - [ ]* 7.13 补充工具与队列的单元测试
    - 修改 `mcp-server/src/tools.test.ts` 与 `mcp-server/src/enrichment-queue.test.ts`
    - 覆盖：参数无效返回 isError；pending 与 confirmed 两条路径；额度用尽仍保存；Backend 失败不入队；补偿扫描不选 pending
    - _Requirements: 8.7, 8.8, 11.9, 12.15, 13.3, 13.4_

  - [ ]* 7.14 编写连接池独立性与热更新测试
    - 文件：`mcp-server/src/connection-pool.test.ts`
    - 覆盖：一条连接失败不影响另一条；更换接入点后旧连接关闭、新连接建立；解除后不再连接；停用的 User 的连接被关闭
    - _Requirements: 10.2, 10.4, 10.10, 10.13, 10.15_

- [x] 8. 检查点 - MCP_Server
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 9. Studio_Service 多用户化
  - [x] 9.1 扩展配置与启动校验
    - 修改 `studio-service/src/config.ts`：新增 `STUDIO_BACKEND_JWT_SECRET`、`LEGACY_PASSPHRASE_LOGIN`、`LEGACY_OWNER_USERNAME`、`ENRICHMENT_QUOTA_DAILY`、`QUOTA_TIMEZONE`、`STUDIO_SERVICE_TOKEN`；`LEGACY_PASSPHRASE_LOGIN` 不为 true 时不要求 `STUDIO_OWNER_PASSPHRASE`；为 true 且 Legacy_Owner 未配置或查不到时，5 秒内向标准错误输出并以非零退出码退出；为 true 时启动日志输出警告且不含口令取值
    - _Requirements: 7.2, 7.4, 7.5, 7.6, 17.3_

  - [x] 9.2 实现 JWT 校验与 requireUser 中间件
    - 新增 `studio-service/src/auth/jwt.ts`：`verifyBackendJwt`、`id` 到 `documentId` 的缓存解析（以任务 2.7 的结论为准）、与 Backend 兼容的 JWT 签发函数（用于 Legacy 登录）
    - 修改 `studio-service/src/http/middleware.ts`：`requireOwner` 改为 `requireUser`，变量改为 `ownerUserId`；旧格式 Owner_Session 校验失败返回 401；请求体、查询参数、请求头中的客户端用户标识一律忽略
    - _Requirements: 3.2, 3.7, 7.7, 14.1_

  - [x] 9.3 改造 StrapiClient 与数据源为必带 owner
    - 修改 `studio-service/src/backend/strapi-client.ts` 与 `studio-service/src/backend/dream-source.ts`：所有 Entry、Story、Agent_Run 的读写方法的 `ownerDocumentId` 为必填；读取带 owner 过滤；更新与删除前先校验归属；新增 Device_Binding 内部路由、额度查询的调用方法（带 `STUDIO_SERVICE_TOKEN`）；数据源默认只返回 `status=confirmed` 的记录
    - _Requirements: 4.9, 4.10, 4.11, 14.2, 14.3_

  - [x] 9.4 改造登录接口与当前用户信息接口
    - 修改 `studio-service/src/http/routes/auth.ts`：`POST /v1/auth/login` 转发到 Backend `/api/auth/local` 并返回其 JWT；`POST /v1/auth/legacy-login` 仅在 `LEGACY_PASSPHRASE_LOGIN=true` 时可用，成功后签发属于 Legacy_Owner 的 12 小时会话，未开启时返回 404；新增 `GET /v1/me`（用户名、Legacy 标记、加工额度、是否已绑定设备）
    - _Requirements: 3.1, 7.1, 7.2, 7.3, 14.8_

  - [~] 9.5 改造 Entry 路由
    - 修改 `studio-service/src/http/routes/dreams.ts`：`POST /v1/dreams` 支持 `entryType`，创建 `source=web`、`status=confirmed` 的 Entry，2 秒内返回并后台加工（语音输入与手动输入走同一入口）；新增 `POST /v1/dreams/:id/confirm`（可带 entryType，非 pending 返回 409）；删除接口对 pending 与 confirmed 都可用；珍藏、标签、重试加工、加工状态查询都先校验归属，非本人返回 404；`emotion` 与类型联动校验
    - _Requirements: 4.10, 4.11, 11.12, 11.13, 11.14, 11.16, 11.17, 11.18, 14.2, 14.3, 18.4_

  - [x] 9.6 新增 Device_Binding 与额度路由
    - 新增 `studio-service/src/http/routes/device-binding.ts`：创建、更换、查询、停用、解除；格式不合法返回 400，已占用返回 409；无绑定时查询返回 200 与未绑定结果；响应只含掩码、Connection_State、Failure_Category；新增当前加工额度接口
    - _Requirements: 10.6, 10.7, 10.8, 10.13, 10.14, 10.15, 10.17, 10.18, 13.6, 14.7, 19.4_

  - [x] 9.7 改造加工队列
    - 修改 `studio-service/src/queue/enrichment-queue.ts`：状态表键为 `${ownerUserId}:${documentId}`；任务按 entryType 选规则；执行前检查额度并计数，用尽时标记 `quota_exceeded`；pending 不入队
    - _Requirements: 11.9, 12.13, 13.2, 13.3, 13.12, 14.4_

  - [x] 9.8 把 Agent 限流与并发改为按 User
    - 修改 `studio-service/src/agent/run-registry.ts`、`studio-service/src/limits/sliding-window.ts`、`studio-service/src/http/routes/agent.ts`、`studio-service/src/http/routes/agent-executor.ts`：并发与每 60 分钟 30 个问题的键改为 ownerUserId；同一 User 已有运行中的 Run 时返回 429，不影响其他 User；Agent_Run 的列表、详情、取消、汇总只在当前 User 范围内
    - _Requirements: 13.11, 14.3, 14.4, 14.5_

  - [~] 9.9 改造 Story 路由与来源校验
    - 修改 `studio-service/src/http/routes/stories.ts` 与 `studio-service/src/domain/story-request.ts`：Story 带 owner；来源 Entry 必须属于当前 User、`entryType=dream` 且 `status=confirmed`，否则返回 400，不调用 LLM，不创建 Story
    - _Requirements: 4.9, 14.2, 15.9, 15.10_

  - [ ] 9.10 给 Agent 工具增加 entryType 参数
    - 修改 `studio-service/src/agent/tools/search-dreams.ts`、`emotion-trend.ts`、`find-similar-dreams.ts`、`keyword-stats.ts`、`get-dream.ts`、`common.ts`：`entryType` 取 dream、mood、diary、all，默认 dream；all 时结果项标注类型；`emotion_trend` 在 all 时按类型分组、不合并平均；`get_dream` 返回 entryType 且三种类型都可读（限当前 User）
    - _Requirements: 15.1, 15.2, 15.3, 15.4, 15.6_

  - [~] 9.11 同类型相似度、梦境宇宙与聚合忽略 pending
    - 修改 `studio-service/src/domain/similarity.ts`（不同类型不建立关联）、`studio-service/src/domain/stats.ts`（忽略 pending）、`studio-service/src/http/routes/universe.ts`（默认 dream，可切到 mood 或 diary，每次一种）、`studio-service/src/backend/dream-source.ts`（保证上游数据源不含 pending）
    - _Requirements: 11.9, 15.7, 15.8, 15.13_

  - [~] 9.12 更新 Agent 提示词、Trace 与 Eval 用例
    - 修改 `studio-service/src/agent/prompt.ts`（说明三种类型及何时传 entryType）与 `studio-service/src/agent/trace.ts`（记录每次工具调用实际使用的 entryType）
    - 在现有 Eval_Suite 目录（用 grep 定位 eval 用例位置，没有则新建 `studio-service/eval/`）新增至少 3 个用例：按 mood 提问并传入 entryType；默认不返回 mood 与 diary；夹具含另一个 User 的 Entry 且不出现在结果中；离线运行，不发真实 LLM 请求
    - _Requirements: 15.5, 15.14, 15.15_

  - [~] 9.13 组装路由与启动流程
    - 修改 `studio-service/src/http/app.ts` 与 `studio-service/src/index.ts`：注册新路由与 `requireUser`；把新增密钥登记到 `registerSecrets`；日志中不出现完整接入点
    - _Requirements: 3.10, 10.19, 17.3, 17.7_

  - [~] 9.14 编写跨用户隔离测试（必做）
    - 文件：`studio-service/src/http/routes/cross-user.test.ts` 与 `studio-service/src/backend/strapi-client.contract.test.ts`
    - 用户 A 对用户 B 的 Entry 执行读取、更新、删除、查询加工状态、重试加工、珍藏、打标签、选为 Story 灵感，全部返回 404 或 400 且 B 的数据不变；对 Story、Agent_Run 的详情、取消、删除同样如此；Agent 工具结果不含他人 Entry；类型层断言每个 StrapiClient 方法的 `ownerDocumentId` 必填；断言每个发往 Backend 的请求都带 owner 过滤
    - _Requirements: 4.9, 4.10, 4.11, 4.12, 14.1, 14.3, 15.1_

  - [~] 9.15 编写无设备用户完整路径测试（必做）
    - 文件：`studio-service/src/http/routes/unbound-user.test.ts`
    - 覆盖：无 Device_Binding 的 User 完成注册、手动记录、查看列表、删除；设备查询返回 200 与未绑定；Agent 与 Story 对该用户可用
    - _Requirements: 19.1, 19.4, 19.8_

  - [ ]* 9.16 编写属性测试：Agent 工具按类型过滤
    - 文件：`studio-service/src/agent/tools/entry-type-filter.property.test.ts`
    - **Property 13: Agent 工具按 entryType 过滤与分组**
    - **Validates: Requirements 15.2, 15.3, 15.6, 15.7**

  - [ ]* 9.17 编写属性测试：Story 来源只接受 dream
    - 文件：`studio-service/src/domain/story-request.property.test.ts`
    - **Property 14: Story 来源校验仅接受 dream 类型**
    - **Validates: Requirements 15.9, 15.10**

  - [ ]* 9.18 补充 Studio_Service 的其他测试
    - 修改或新增：`studio-service/src/http/routes/health-auth.test.ts`、`studio-service/src/http/routes/dreams.test.ts`、`studio-service/src/queue/enrichment-queue.test.ts`
    - 覆盖：Legacy 登录开关三种状态、旧 Owner_Session 返回 401、确认接口 409 分支、额度用尽的状态、同一 User 并发 Run 返回 429
    - _Requirements: 7.2, 7.3, 7.7, 11.12, 13.3, 14.5_

- [~] 10. 检查点 - Studio_Service
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 11. Frontend
  - [~] 11.1 更新类型与情绪展示
    - 修改 `frontend/app/types/dream.ts`（entryType、status、新增情绪与颜色变量）、`frontend/app/utils/emotion.ts`（angry、tired、excited；未知情绪显示「未知」与默认颜色及 emoji）、`frontend/app/utils/record-form.ts`（类型选择与 1 至 10000 字符校验）
    - _Requirements: 12.9, 12.11, 16.9_

  - [~] 11.2 实现用户会话与路由守卫
    - 把 `frontend/app/composables/useOwnerSession.ts` 改名为 `useUserSession.ts`（存储键迁移，只保存 token 与过期时间）；新增 `frontend/app/middleware/auth.global.ts`（未登录只能访问 `/login`、`/register`）；修改 `useStudio.ts`、`useDreams.ts`：所有读取与写入请求附带 JWT；任一接口 401 时清除会话、跳登录并提示登录已失效；退出登录 1 秒内清除会话
    - _Requirements: 3.8, 3.9, 5.4, 5.5, 16.5, 16.6_

  - [~] 11.3 实现登录页与注册页
    - 修改 `frontend/app/pages/login.vue`（用户名加口令；429 时禁用按钮到等待时间结束，未知时 15 分钟；错误提示含状态码并保留用户名）；新增 `frontend/app/pages/register.vue`（用户名、口令、确认口令、邀请码、选填接入点；口令长度 12 至 128 与两次输入一致、接入点格式在本地校验，不合格不发请求；`mcpEndpoint` 字段错误显示在输入旁并保留用户名与邀请码；成功后直接进入已登录主页）
    - 按推荐值，待用户确认：Backend 登录失败返回 400，前端把登录接口的 400 当作凭据错误处理
    - _Requirements: 3.3, 16.1, 16.2, 16.3, 16.4, 16.16, 16.17, 19.7_

  - [~] 11.4 实现语音输入与「记录」入口
    - 新增 `frontend/app/composables/useVoiceInput.ts`（只用浏览器自带识别，识别结果只填入编辑框）；把 `frontend/app/components/RecordDreamDialog.vue` 改为 `RecordEntryDialog.vue`（类型选择默认梦境、语音控件、提交走 `POST /v1/dreams`）；不支持时禁用控件并提示；权限被拒绝提示一次且用户再次主动启动前不重试；识别出错保留已有内容；首次启动显示一次浏览器厂商可能处理音频的说明；Studio_Service 不可用时仍可填入文本并保留；不上传音频
    - _Requirements: 11.16, 11.17, 16.10, 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7, 18.8, 18.9, 18.10, 18.11_

  - [~] 11.5 实现类型过滤、卡片与详情页
    - 修改 `frontend/app/pages/index.vue`、`journal.vue`、`favorites.vue`、`dream/[id].vue`、`components/JournalDreamCard.vue`、`components/DreamCard.vue`：「全部、梦境、心情、日记」过滤标签（默认全部，只显示 confirmed）；卡片显示类型标识；非 dream 不显示清晰度；详情页显示类型，他人或不存在的记录显示「未找到这条记录。」；珍藏、标签、删除对三种类型都可用；没有绑定设备时，空列表文案引导手动或语音输入
    - _Requirements: 16.7, 16.8, 16.9, 16.12, 16.13, 19.6_

  - [~] 11.6 实现待确认区
    - 新增 `frontend/app/components/PendingEntriesPanel.vue` 并在 `journal.vue` 中使用；每条提供「确认」「改类型后确认」「丢弃」，分别调用 `POST /v1/dreams/:id/confirm` 与删除接口；pending 不进入其他列表与统计
    - _Requirements: 11.9, 11.11, 11.12_

  - [~] 11.7 实现小屋设置的设备区
    - 修改 `frontend/app/pages/settings.vue`，新增 `frontend/app/composables/useDeviceBinding.ts`：未绑定时显示「未绑定小智设备」空状态与「绑定接入点」操作，不显示错误、红点或阻断弹窗；已绑定时显示掩码、Connection_State 与 Failure_Category，支持更换、停用、解除；修改口令、当前加工额度、退出登录；非 HTTPS 且非本机地址时禁用接入点输入并说明；提交成功或失败后清空输入框，不写入浏览器存储
    - _Requirements: 10.5, 10.18, 10.20, 10.21, 16.11, 19.2, 19.3_

  - [~] 11.8 日历、统计、梦境宇宙按类型处理
    - 修改 `frontend/app/pages/calendar.vue`、`stats.vue`、`universe.vue`、`frontend/app/utils/aggregate.ts`、`frontend/app/utils/calendar.ts`：日历默认全部类型并可过滤，每日详情卡片显示类型；统计页类型选择器默认 dream；宇宙默认 dream 并可切到 mood 或 diary；聚合函数忽略 pending
    - _Requirements: 15.8, 15.11, 15.12, 15.13_

  - [~] 11.9 更新导航与入口
    - 修改 `frontend/app/app.vue`、`components/AppSidebar.vue`、`components/BottomTab.vue`、`utils/nav.ts`：入口文案改为「记录」；未登录时只显示登录与注册入口；LLM、Story、Agent 返回的文本一律纯文本渲染
    - _Requirements: 5.4, 16.5, 16.10, 16.14_

  - [ ]* 11.10 补充 Frontend 测试
    - 新增或修改：`frontend/app/composables/useVoiceInput.test.ts`（不支持、权限拒绝、出错三种路径）、`frontend/app/utils/endpoint-format.test.ts`、`frontend/app/utils/aggregate.test.ts`、`frontend/app/utils/calendar.test.ts`、`frontend/app/composables/useStudio.test.ts`（401 处理）
    - _Requirements: 3.9, 12.11, 15.13, 16.16, 18.5, 18.6, 18.7_

- [~] 12. 检查点 - Frontend
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 13. 配置、部署文件与文档
  - [~] 13.1 更新环境变量模板与 Compose
    - 修改 `.env.example`、`backend/.env.example`、`mcp-server/.env.example`、`studio-service/.env.example`、`frontend/.env.example`（若不存在则不新增变量，只确认无密钥）与 `docker-compose.yml`：新增 `DEVICE_ENDPOINT_ENC_KEY`、`MCP_SERVICE_TOKEN`、`STUDIO_SERVICE_TOKEN`、`BINDING_POLL_INTERVAL_MS`、`LEGACY_OWNER_USERNAME`、`STUDIO_BACKEND_JWT_SECRET`、`LEGACY_PASSPHRASE_LOGIN`、`ENRICHMENT_QUOTA_DAILY`、`QUOTA_TIMEZONE`、`PENDING_ENTRY_TTL_HOURS`；敏感变量留空或占位；四个服务与健康检查依赖关系不变
    - _Requirements: 17.1, 17.5_

  - [~] 13.2 扩展 CI 与密钥边界检查
    - 修改 `scripts/check-secret-boundary.mjs`（新增密钥变量名，确认 Frontend 与 Backend 源码、`.env.example`、构建产物中 Write_Token 与 LLM_Key 出现次数为 0）与 `scripts/check-emotion-consistency.mjs`（增加 `quota-rules.ts` 与 `enrichment-rules.ts` 两份镜像文件的内容比对）；新增 `.github/workflows/consistency.yml` 运行两个脚本
    - _Requirements: 12.10, 17.4_

  - [~] 13.3 更新 README
    - 修改 `README.md`：多用户部署步骤、邀请码注册、设备接入点绑定与更换解除、无设备用户的使用方式、接入点令牌只能经 HTTPS 提交、Best_Effort_Trigger 的局限（可能漏触发或误触发，没有固定词必触发机制）、浏览器语音识别的支持度与准确率因浏览器和语言而异且未验证
    - _Requirements: 8.9, 17.6, 18.12_

  - [~] 13.4 编写上线顺序与回滚文档
    - 新增 `docs/multi-user-rollout.md`：顺序为备份数据库；部署新版 Backend 并运行 `setup-access.js --phase=grant`；创建 Legacy_Owner；运行迁移脚本（先不带 `--confirm` 核对数量，再带 `--confirm`）；确认无主记录为 0；运行 `setup-access.js --phase=revoke-public`；开放邀请码注册；开启 `LEGACY_PASSPHRASE_LOGIN` 的过渡期说明
    - 写明每一步的检查点与回滚办法：数据库备份恢复、重新授予 Public 读权限的命令、关闭注册、迁移脚本可重复执行
    - _Requirements: 6.6, 6.7, 6.8, 17.6_

- [ ] 14. 同步既有 spec 文档（只改文档）
  - [~] 14.1 同步 `dream-story-and-agent`
    - 修改 `.kiro/specs/dream-story-and-agent/requirements.md`（以及 `design.md` 中与 Owner_Session 相关的段落）：Introduction 与 Glossary 中 Owner、Visitor、Owner_Passphrase、Owner_Session 改为 User 与 User_Session；需求 1.3、1.4、1.5、1.10；需求 2 整体；需求 3.1、3.2、3.3、3.6、3.9；需求 4.6、4.7、4.9、4.13、4.15；需求 5、6、7、8；需求 9 的 9.2 至 9.6；需求 10.14；需求 12.4、12.9；需求 13.5、13.6、13.7；需求 14；需求 15；需求 16.1、16.3、16.4、16.5、16.6
    - _Requirements: 对既有 spec 的影响清单_

  - [~] 14.2 同步 `dream-blog-platform`
    - 修改 `.kiro/specs/dream-blog-platform/requirements.md` 与 `design.md`：需求 1.4；需求 2.2、2.4、2.5、2.8、2.10；需求 4.1、4.2、4.5；需求 6；需求 8.2、8.5；需求 9.6；需求 10 至 12（登录与按类型过滤）；需求 10.2、11.1；需求 14.8、15.3；design.md §1.3 中授予 Public 读权限的段落与 §2 中单 `MCP_ENDPOINT` 的段落标记为被本功能取代
    - _Requirements: 对既有 spec 的影响清单_

  - [~] 14.3 核对 `dream-hut-ui-redesign`
    - 修改 `.kiro/specs/dream-hut-ui-redesign/` 下的文档，仅追加待核对说明：导航、登录页与注册页、「记录」入口、小屋设置的设备区（含空状态与连接状态）、卡片与情绪展示（新增情绪与类型标识）；不改动其既有条款的原文
    - _Requirements: 对既有 spec 的影响清单_

- [~] 15. 最终检查点
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- 带 `*` 的子任务是可选的，可以跳过以加快 MVP；必做的测试任务是 4.7、4.8、7.11、7.12、9.14、9.15。
- 每个任务引用具体需求条款，便于追溯；属性测试任务标注了对应的 Property 编号与 Validates 条款。
- 任务 2.1 至 2.8 的结论可能改变后续任务的实现方式，退回方案已写在各验证任务中。
- 任务 5.3 中 Studio_Service 写入加密绑定的方式是设计未覆盖的补充，需要用户确认。
- 本规格没有包含线上部署、人工验收或性能数据采集类任务。

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.5", "1.6", "1.8", "1.10", "1.12", "1.17", "1.21", "2.1", "2.2", "2.3", "2.4", "2.5", "2.6", "2.7", "2.8"] },
    { "id": 1, "tasks": ["1.3", "1.4", "1.7", "1.9", "1.11", "1.13", "1.14", "1.15", "1.16", "1.18", "1.19", "1.22", "3.1", "3.2", "3.3"] },
    { "id": 2, "tasks": ["1.20", "4.1", "4.2", "4.3", "4.4", "4.5", "4.6", "5.1", "5.3", "5.5", "5.8"] },
    { "id": 3, "tasks": ["4.7", "4.8", "5.2", "5.4", "5.6", "5.7", "5.9", "5.10"] },
    { "id": 4, "tasks": ["4.9", "5.11"] },
    { "id": 5, "tasks": ["6"] },
    { "id": 6, "tasks": ["7.1", "7.2"] },
    { "id": 7, "tasks": ["7.5", "7.8"] },
    { "id": 8, "tasks": ["7.3", "7.6", "7.9"] },
    { "id": 9, "tasks": ["7.4", "7.7"] },
    { "id": 10, "tasks": ["7.10", "7.11", "7.12", "7.13", "7.14"] },
    { "id": 11, "tasks": ["8"] },
    { "id": 12, "tasks": ["9.1"] },
    { "id": 13, "tasks": ["9.2", "9.3"] },
    { "id": 14, "tasks": ["9.4", "9.5", "9.6", "9.7", "9.8", "9.9", "9.10"] },
    { "id": 15, "tasks": ["9.11", "9.12", "9.13"] },
    { "id": 16, "tasks": ["9.14", "9.15", "9.16", "9.17", "9.18"] },
    { "id": 17, "tasks": ["10"] },
    { "id": 18, "tasks": ["11.1", "11.2"] },
    { "id": 19, "tasks": ["11.3", "11.4", "11.9"] },
    { "id": 20, "tasks": ["11.5", "11.8"] },
    { "id": 21, "tasks": ["11.6"] },
    { "id": 22, "tasks": ["11.7", "11.10"] },
    { "id": 23, "tasks": ["12"] },
    { "id": 24, "tasks": ["13.1"] },
    { "id": 25, "tasks": ["13.2", "13.3", "13.4"] },
    { "id": 26, "tasks": ["14.1", "14.2", "14.3"] },
    { "id": 27, "tasks": ["15"] }
  ]
}
```
