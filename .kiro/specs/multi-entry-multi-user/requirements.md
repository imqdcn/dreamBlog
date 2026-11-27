# Requirements Document

## Introduction

当前系统只在用户明确说出「记录一个梦」这类场景时记录梦境，并且是单用户：Studio_Service 用单个 Owner_Passphrase 登录，Public 角色匿名可读全部 Dream，MCP_Server 只连接一个 MCP_Endpoint 并用单个 Write_Token 写入。

本功能做三件事：

1. **多入口记录**：把记录范围从「梦境」扩展到与情绪相关的内容，以及每日碎碎念、口头日记。做法是在现有 Dream 内容类型上增加 `entryType`（dream、mood、diary），不新建内容类型。三种类型各自使用不同的加工规则，并在展示与过滤上区分。
2. **多用户**：Frontend 新增注册与登录，每个用户的数据默认私有。
3. **接入点绑定与前端输入**：用户注册时可选填小智接入点地址，也可在注册之后随时在设置页绑定、更换或解除。没有小智设备的用户无需绑定即可完整使用，可在 Frontend 通过手动输入文字或语音输入来记录梦境、心情与日记。

### 已核实的前提与约束

以下事实来自对仓库当前代码与本地开发库（`backend/.tmp/data.db`，只读查询）的核实。生产环境未核实的部分已标明。

**小智与 MCP 平台**

- MCP 工具由云端 LLM 自行决定是否调用。MCP_Server 只被动响应 `tools/list` 与 `tools/call`，不能强制触发。
- 小智平台的 MCP 文档中没有「听到固定词就必调用」的机制，也没有发现「持续监听并自动记录」的能力。
- 因此「特定词触发」只能通过工具名称与描述引导云端 LLM。触发是尽力而为（高概率、非确定性），本功能不承诺确定性，并要求对误触发与漏触发提供兜底。
- 一个接入点连接对应一台设备。MCP_Server 在 `tools/call` 中拿不到说话人身份，只能通过「请求来自哪条连接」判断归属。

**Backend 与 Strapi**

- `backend/package.json` 已安装 `@strapi/plugin-users-permissions` 5.61.0。`backend/config/` 下只有 admin、api、database、middlewares、server，没有 `plugins` 配置文件，因此该插件使用默认配置。`backend/.env.example` 含 `JWT_SECRET`。本地开发库中存在 `up_users`、`up_roles`、`up_permissions` 表，说明插件在本地已启用。生产环境的启用状态与插件高级设置（如是否允许注册）未核实，实现前需核实。
- 本地开发库中 Public 角色的权限为：`api::dream.dream.find/findOne`、`api::story.story.find/findOne`，以及插件默认的 `auth.register`、`auth.callback`、`auth.forgotPassword`、`auth.resetPassword`、`auth.emailConfirmation`、`auth.sendEmailConfirmation`、`auth.connect`、`auth.refresh`。也就是说，匿名读取全部 Dream 与 Story，且默认存在匿名注册入口。
- 本地开发库中 Authenticated 角色只有 `auth.logout`、`auth.getSessions`、`auth.revokeSession`、`user.me`、`auth.changePassword`，没有任何 dream、story、agent-run 权限。
- 本地开发库中 `up_users` 为 0 行，`dreams` 为 11 行（均无所有者）。
- `backend/scripts/setup-access.js` 每次执行都会为 Public 角色补齐 dream 与 story 的 find/findOne 权限，并创建两个 API Token：`mcp-server-write`（full-access）与 `studio-service-write`（custom，不含 Dream delete）。
- Strapi API Token 不属于任何 users-permissions 用户，持有它的调用方（MCP_Server、Studio_Service）可绕过角色权限，因此数据归属过滤必须由调用方显式执行。

**MCP_Server**

- `mcp-server/src/config.ts` 只读取单个 `MCP_ENDPOINT` 与单个 `STRAPI_TOKEN`。
- `mcp-server/src/tools.ts` 只注册 `echo` 与 `record_dream`。`record_dream` 的 Dream 写入没有所有者字段。
- `mcp-server/src/llm-processor.ts` 的系统提示词是梦境专用（含「意象」「清晰度」），`VALID_EMOTIONS` 在该文件中硬编码为七个值。

**Studio_Service 与 Frontend**

- Studio_Service 的会话令牌载荷为 `{v, sid, iat, exp}`，不含用户标识；登录依赖单个 `STUDIO_OWNER_PASSPHRASE`。
- Frontend 的 `useDreams` 直接请求 Backend，不带 Authorization 头；Owner_Session 保存在浏览器 `localStorage`。
- Dream 情绪枚举在 Backend schema、`mcp-server/src/llm-processor.ts`、`studio-service/src/domain/types.ts`、`frontend/app/types/dream`（含情绪颜色变量）四处各有一份。

**Frontend 语音输入**

- 本规格采用浏览器自带的语音识别能力，不指定具体的识别服务或框架，不新增付费服务，不让任何密钥进入 Frontend。
- 浏览器语音识别的支持度和识别准确率因浏览器与语言而异，未在本规格中验证。部分浏览器的实现可能由浏览器厂商的服务处理音频，该行为同样未在本规格中验证。

### 范围外

以下内容不在本功能范围内：

- 全自动、无需开口的记录（持续监听、环境声音识别、自动判定后无确认写入）。
- 第三方登录（微信、Google、GitHub 等 OAuth 登录）。
- 跨用户分享、公开主页、评论与关注。
- 基于声纹的说话人识别，以及同一设备多人共用时区分说话人。
- 邮件发送类功能（邮箱验证、自助邮件找回密码）。
- 账号注销、数据导出、多设备同步以外的功能。
- 新建独立于 Dream 的内容类型。
- 指定、内置或自建具体的语音识别服务或框架，以及把音频上传到 Backend、Studio_Service 或 MCP_Server。

### 确认状态的标注方式

Q1 至 Q13 已由用户确认，条款中不再标注，各项最终取值见文末「已确认的决定」。其中 Q9 由用户修改了原推荐。

本次修订新引入的两个取值带有「（待确认 N1）」「（待确认 N2）」标注，其取值是推荐答案，完整选项见文末「本次修订新增的待确认问题」。用户拍板前，推荐答案作为暂定值，实现阶段不得在未确认时静默采用其他取值。

## Glossary

- **Dream_Blog**: 整个系统，包含 Backend、MCP_Server、Frontend 与 Studio_Service。
- **Backend**: 基于 Strapi 5 的 CMS 服务，是唯一的数据存储，使用 users-permissions 插件管理 User。
- **MCP_Server**: 通过 WebSocket 连接小智 MCP 接入点并暴露 MCP 工具的常驻进程。
- **Studio_Service**: 提供 HTTP 接口的服务端组件，持有 Write_Token 与 LLM_Key，承载写入类接口、Dream_Agent、Story_Generator。
- **Frontend**: Nuxt 4 纯静态站点，不持有 Write_Token 与 LLM_Key。
- **Write_Token**: 具备写权限的 Strapi API Token，仅存在于 Studio_Service 与 MCP_Server 的环境变量中。
- **LLM_Key**: OpenAI 兼容 LLM 服务的 API 密钥，仅存在于 MCP_Server 与 Studio_Service 的环境变量中。
- **Entry**: Backend 中 `dream` 内容类型的一条记录。本文档用 Entry 指代任意类型的记录。
- **Entry_Type**: Entry 的类型字段 `entryType`，取值 dream、mood、diary。
- **Dream**: 本文档中特指 Entry_Type 为 dream 的 Entry。
- **Mood_Entry**: Entry_Type 为 mood 的 Entry，记录某一时刻的情绪与触发原因。
- **Diary_Entry**: Entry_Type 为 diary 的 Entry，记录每日碎碎念或口头日记。
- **Entry_Status**: Entry 的确认状态字段 `status`，取值 pending（待确认）与 confirmed（已确认）。
- **Pending_Entry**: Entry_Status 为 pending 的 Entry。
- **Pending_TTL**: Pending_Entry 在未被确认时保留的时长，默认 24 小时。
- **User**: 在 Backend 的 users-permissions 插件中拥有账号的最终用户。
- **Owner_Field**: Entry、Story、Agent_Run 上指向 User 的所有者关联字段。
- **Admin**: 拥有 Strapi Admin 后台账号的运维者。Admin 不是 User，二者账号体系相互独立。
- **Invite_Code**: 由 Admin 生成、供注册时使用的一次性邀请码。
- **User_Session**: User 登录成功后获得的会话凭证，其载荷包含 User 标识。
- **Legacy_Owner**: 接收存量数据的 User，由 Admin 在迁移时指定。
- **Legacy_Data**: 本功能上线前已存在、没有 Owner_Field 的 Dream、Story 与 Agent_Run。
- **Migration_Script**: 把 Legacy_Data 归属到 Legacy_Owner 的一次性、可重复执行的脚本。
- **Owner_Passphrase**: 现有的单口令登录凭据，配置在 Studio_Service 环境变量中。
- **MCP_Endpoint**: 小智平台为一台设备提供的 WebSocket 接入点地址，其中含有该设备的访问令牌。
- **Device_Binding**: 一条 MCP_Endpoint 与一个 User 的绑定关系。一个 User 可以没有 Device_Binding。
- **Device_Connection**: MCP_Server 为一条 Device_Binding 维持的 WebSocket 连接。
- **Connection_State**: Device_Connection 的状态，取值 connecting（连接中）、connected（已连接）、failed（失败）、disabled（已停用）。
- **Failure_Category**: Connection_State 为 failed 时的原因类别，取值 auth_rejected（令牌被拒绝）、unreachable（地址不可达）、timeout（超时）、unknown（其他）。
- **Unbound_User**: 没有 Device_Binding 的 User。
- **Endpoint_Format_Rule**: MCP_Endpoint 的格式规则：去除首尾空白后以 `wss://` 开头，主机部分非空，可解析为 URL，总长度不超过 2048 个字符。
- **Voice_Input**: Frontend 在「记录」入口提供的语音转文字功能，其结果只填入编辑框，不直接创建 Entry。
- **Browser_Speech_Recognizer**: 浏览器自带的语音转文字能力，不由 Dream_Blog 部署、计费或持有密钥。
- **Trigger_Guidance**: 写在 MCP 工具名称与描述中、用于引导云端 LLM 调用该工具的文字，包含触发词示例。
- **Trigger_Phrase**: Trigger_Guidance 中列出的触发词示例，例如「记一下今天的心情」「写日记」「帮我记录一个梦」。
- **Best_Effort_Trigger**: 通过 Trigger_Guidance 引导 LLM 调用工具的机制。其结果是高概率但非确定性的。
- **record_dream**: 现有 MCP 工具，名称、输入参数、返回结构与行为保持不变。
- **record_entry**: 本功能新增的 MCP 工具，带 `type` 参数，取值 dream、mood、diary。
- **confirm_entry**: 本功能新增的 MCP 工具，用于确认一条 Pending_Entry，可选纠正其 Entry_Type。
- **discard_entry**: 本功能新增的 MCP 工具，用于丢弃一条 Pending_Entry。
- **Enrichment**: LLM 加工结果，按 Entry_Type 包含不同字段。
- **Enrichment_Rule**: 某个 Entry_Type 对应的加工提示词与字段规则。
- **Emotion_Set**: 每个 Entry_Type 允许的 emotion 取值集合。
- **Enrichment_Quota**: 每个 User 每个自然日允许触发的 LLM 加工次数上限。
- **Dream_Agent**: Studio_Service 中的梦境分析助手，沿用 dream-story-and-agent 规格。
- **Story**: 由 Story_Generator 根据所选 Dream 生成的故事，沿用 dream-story-and-agent 规格。
- **Agent_Run**: 一次 Dream_Agent 运行的完整记录，沿用 dream-story-and-agent 规格。
- **Visitor**: 未登录的访客。

## Requirements

### Requirement 1: Entry 类型数据模型

**User Story:** 作为用户，我希望梦境、心情和日记保存在同一个数据模型中并能区分类型，以便各自加工、展示与过滤。

#### Acceptance Criteria

1. THE Backend SHALL 为 `dream` 内容类型新增必填枚举字段 `entryType`，取值为 dream、mood、diary。
2. WHEN 创建 Entry 的请求未提供 `entryType`，THE Backend SHALL 将 `entryType` 存储为 dream。
3. WHEN 现有 Entry 在新字段上线后被读取，THE Backend SHALL 对未设置 `entryType` 的 Entry 返回 dream。
4. THE Backend SHALL 为 Entry 新增枚举字段 `status`，取值为 pending、confirmed，默认值为 confirmed。
5. THE Backend SHALL 为 Entry 新增 Owner_Field，关联到一个 User。
6. THE Backend SHALL 保持 `dream` 内容类型的名称、`/api/dreams` 路径及现有字段（rawContent、title、summary、keywords、emotion、emotionScore、clarity、dreamedAt、aiProcessed、source、isFavorite、tags）不变。
7. WHERE Entry 的 `entryType` 不是 dream，THE Backend SHALL 将 `clarity` 存储为空值。
8. IF 创建或更新 Entry 的请求使 `entryType` 不在 dream、mood、diary 内，或使 `status` 不在 pending、confirmed 内，THEN THE Backend SHALL 返回 400 状态码、指明无效字段的错误信息，并保持已有数据不变。
9. IF 创建或更新 Entry 的请求给 `entryType` 不是 dream 的 Entry 设置了非空的 `clarity`，THEN THE Backend SHALL 返回 400 状态码、指明 `clarity` 仅适用于 dream 的错误信息，并保持已有数据不变。
10. IF 创建或更新 Entry 的请求使 `emotion` 不属于该 Entry 的 Entry_Type 对应的 Emotion_Set，THEN THE Backend SHALL 返回 400 状态码、指明 `emotion` 无效的错误信息，并保持已有数据不变。
11. WHEN 通过 `source` 区分来源，THE Backend SHALL 接受 `xiaozhi` 与 `web` 两个已有取值，且不因本功能新增取值限制。

### Requirement 2: 用户账号与注册

**User Story:** 作为新用户，我希望能在网页上注册账号，以便拥有自己的私有记录空间。

#### Acceptance Criteria

1. THE Backend SHALL 使用已安装的 users-permissions 插件作为 User 账号的存储与凭据校验来源。
2. WHEN Visitor 提交有效的用户名、口令与 Invite_Code（可选附带 `mcpEndpoint`），THE Backend SHALL 创建 User，并返回注册成功的结果，结果包含是否已创建 Device_Binding 的标志。
3. IF 注册请求缺少 Invite_Code、Invite_Code 不存在、已被使用或已过期，THEN THE Backend SHALL 返回 4xx 状态码、指明邀请码无效的错误信息，并且不创建 User。
4. IF 注册请求的用户名已存在，THEN THE Backend SHALL 返回 4xx 状态码、指明用户名已被占用的错误信息，并且不创建 User。
5. IF 注册请求的口令长度少于 12 个字符或超过 128 个字符，THEN THE Backend SHALL 返回 400 状态码、指明口令长度不合法的错误信息，并且不创建 User。
6. THE Backend SHALL 将注册方式限定为经确认的注册方式，使未经确认的匿名注册入口（users-permissions 默认开放的 `auth.register`）在本功能上线后对 Public 角色不可用。
7. THE Backend SHALL 关闭 Public 角色的 `auth.forgotPassword`、`auth.resetPassword`、`auth.emailConfirmation`、`auth.sendEmailConfirmation`、`auth.connect` 权限，因为邮件发送与第三方登录不在本功能范围内。
8. WHEN Admin 创建 Invite_Code，THE Backend SHALL 生成不可预测的、至少 16 个字符的编码，设置有效期，并保证每个 Invite_Code 只能成功注册一次。
9. WHEN Admin 为某个 User 重置口令，THE Backend SHALL 使该 User 此前签发的全部 User_Session 失效。
10. WHEN 已登录 User 提交正确的当前口令与符合第 5 条长度要求的新口令，THE Backend SHALL 更新口令，并在响应中指明修改成功。
11. IF 修改口令请求中的当前口令不正确，THEN THE Backend SHALL 返回 4xx 状态码，并且不更新口令。
12. THE Backend SHALL 以单向哈希方式存储 User 口令，且任何接口响应、日志与 Trace 不包含口令明文或哈希值。
13. WHERE 注册请求包含去除首尾空白后非空的 `mcpEndpoint` 字段，THE Backend SHALL 在创建 User 之前按 Endpoint_Format_Rule 校验该字段。
14. IF 注册请求的 `mcpEndpoint` 不符合 Endpoint_Format_Rule，THEN THE Backend SHALL 返回 400 状态码、指明 `mcpEndpoint` 字段与不合格原因类别（非 wss 协议、过长、无法解析）的错误信息，不创建 User，不创建 Device_Binding，且不消耗 Invite_Code（待确认 N1）。
15. IF 注册请求的 `mcpEndpoint` 已被其他 User 绑定，THEN THE Backend SHALL 返回 409 状态码、不泄露占用者身份的错误信息，不创建 User，不创建 Device_Binding，且不消耗 Invite_Code（待确认 N1）。
16. WHEN 注册请求的全部字段（含有值的 `mcpEndpoint`）均有效，THE Backend SHALL 以不可分割的一次操作创建 User、创建 Device_Binding 并消耗 Invite_Code，其中任一步失败时三者均不生效。
17. WHEN 注册请求未包含 `mcpEndpoint` 或其去除首尾空白后为空，THE Backend SHALL 完成不带 Device_Binding 的注册，且新建的 User 可立即使用 Frontend 的全部非设备功能。

### Requirement 3: 登录、会话与失败锁定

**User Story:** 作为用户，我希望用用户名和口令登录，并且账号在被暴力破解时受到保护，以便我的记录不被他人读取。

#### Acceptance Criteria

1. WHEN User 提交正确的用户名与口令，THE Dream_Blog SHALL 签发有效期为 12 小时的 User_Session，并在响应中返回该 User_Session 及其过期时间。
2. THE User_Session SHALL 在其载荷中包含 User 标识，使 Backend 与 Studio_Service 都能据此确定请求所属的 User。
3. IF 提交的用户名不存在或口令不正确，THEN THE Dream_Blog SHALL 返回 401 状态码，且响应内容在两种情况下一致，使调用方无法据此判断用户名是否存在。
4. IF 同一用户名在 10 分钟内累计 5 次登录失败，THEN THE Dream_Blog SHALL 在随后 15 分钟内对该用户名的所有登录请求（包括口令正确的请求）返回 429 状态码，且不签发 User_Session。
5. IF 同一来源地址在 10 分钟内累计 5 次登录失败，THEN THE Dream_Blog SHALL 在随后 15 分钟内对该来源地址的所有登录请求返回 429 状态码，且不签发 User_Session。
6. WHEN 15 分钟锁定期结束，THE Dream_Blog SHALL 恢复处理对应用户名或来源地址的登录请求，并将其失败计数清零。
7. IF 写入类接口、Dream_Agent 接口或读取 Entry 的接口收到的请求不携带 User_Session、携带已过期或签名无效的 User_Session，THEN THE Dream_Blog SHALL 返回 401 状态码，且不修改任何数据，不发起任何 LLM 请求。
8. WHEN User 点击退出登录，THE Frontend SHALL 在 1 秒内清除本地保存的 User_Session，并切换到登录页。
9. WHEN Frontend 收到任一接口返回的 401 状态码，THE Frontend SHALL 清除本地保存的 User_Session，切换到登录页，并显示提示登录已失效的消息。
10. THE Dream_Blog SHALL 确保任何响应、日志或 Trace 中均不包含 Write_Token、LLM_Key、User 口令或会话签名密钥的取值。

### Requirement 4: 数据归属与跨用户隔离

**User Story:** 作为用户，我希望我的记录只有我能读写，以便隐私得到保护。

#### Acceptance Criteria

1. THE Backend SHALL 要求每条 Entry、Story 与 Agent_Run 在创建时具有 Owner_Field。
2. IF 使用 Write_Token 创建 Entry、Story 或 Agent_Run 的请求缺少 Owner_Field，THEN THE Backend SHALL 返回 400 状态码、指明缺少所有者的错误信息，并且不创建记录。
3. WHEN 已认证 User 请求 Entry、Story 的列表，THE Backend SHALL 仅返回 Owner_Field 等于该 User 的记录。
4. WHEN 已认证 User 请求某条 Entry 或 Story 的详情，且该记录的 Owner_Field 等于该 User，THE Backend SHALL 返回该记录。
5. IF 已认证 User 对 Owner_Field 不等于自己的 Entry 或 Story 发起读取、更新或删除请求，THEN THE Backend SHALL 返回 404 状态码，使调用方无法据此判断该记录是否存在，并且不修改任何数据。
6. IF 已认证 User 的创建或更新请求指定了不等于自己的 Owner_Field，THEN THE Backend SHALL 忽略该指定值，并将 Owner_Field 设置为请求者自身。
7. THE Backend SHALL 对 Authenticated 角色仅开放 Entry 与 Story 的 find、findOne、create、update、delete，且所有这些操作都受第 3 至第 6 条的所有者限制。
8. THE Backend SHALL 不对 Authenticated 角色与 Public 角色开放 Agent_Run 的任何权限，使 Agent_Run 只能通过 Studio_Service 访问。
9. WHEN Studio_Service 使用 Write_Token 读取、更新或删除 Entry、Story 或 Agent_Run，THE Studio_Service SHALL 在每一次 Backend 请求中附带当前 User_Session 对应的 Owner_Field 过滤条件。
10. IF Studio_Service 收到针对 Owner_Field 不等于当前 User 的 Entry、Story 或 Agent_Run 的请求，THEN THE Studio_Service SHALL 返回 404 状态码，并且不返回任何该记录的内容、状态或错误细节。
11. WHEN Studio_Service 查询 Enrichment_Status 或重试加工，THE Studio_Service SHALL 先校验目标 Entry 属于当前 User，再返回状态或执行重试。
12. THE Dream_Blog SHALL 提供自动化测试，覆盖「用户 A 无法读取、更新、删除、查询加工状态、珍藏、打标签或把用户 B 的 Entry 选为故事灵感」这一条件。

### Requirement 5: 匿名访客与公开权限

**User Story:** 作为系统运维者，我希望多用户上线后匿名访客看不到任何用户的记录，以便数据默认私有。

#### Acceptance Criteria

1. THE Backend SHALL 撤销 Public 角色对 `api::dream.dream.find`、`api::dream.dream.findOne`、`api::story.story.find`、`api::story.story.findOne` 的权限。
2. IF Visitor 请求 Entry 或 Story 的列表或详情，THEN THE Backend SHALL 返回 401 或 403 状态码，且不返回任何 Entry 或 Story 内容。
3. WHEN Setup_Script 被执行，THE Setup_Script SHALL 不再为 Public 角色添加 dream 与 story 的任何权限，并为 Authenticated 角色添加第 4 条要求中的权限；重复执行后每条权限记录的数量保持为 1。
4. WHEN Visitor 访问 Frontend，THE Frontend SHALL 只展示登录与注册入口，不展示任何 Entry、Story、统计或图表内容。
5. THE Frontend SHALL 对 Backend 的所有 Entry 与 Story 读取请求附带 User_Session。
6. WHERE Studio_Service 未部署或在 5 秒内无响应，THE Frontend SHALL 保持已登录 User 对自己 Entry 的只读浏览功能可用，并在每个写入类功能入口展示表示服务不可用的提示。

### Requirement 6: 存量数据迁移

**User Story:** 作为现有唯一用户，我希望已有的梦境在多用户上线后仍属于我，以便不丢失历史记录。

#### Acceptance Criteria

1. THE Migration_Script SHALL 接受一个 Legacy_Owner 的用户名作为必填参数，并把全部 Legacy_Data 的 Owner_Field 设置为该 User。
2. THE Migration_Script SHALL 同时为 Legacy_Data 中未设置 `entryType` 的 Entry 写入 dream，未设置 `status` 的 Entry 写入 confirmed。
3. WHEN Migration_Script 被重复执行，THE Migration_Script SHALL 只处理仍无 Owner_Field 的记录，不改变已有 Owner_Field，并输出本次处理的记录数量。
4. IF 指定的 Legacy_Owner 用户名不存在，THEN THE Migration_Script SHALL 输出指明用户不存在的错误信息，不修改任何记录，并以非零退出码退出。
5. IF 迁移过程中发生异常，THEN THE Migration_Script SHALL 输出包含失败记录标识的错误信息，保持已迁移记录不被回滚破坏，并以非零退出码退出，且再次执行可继续完成剩余记录。
6. WHILE 数据库中仍存在没有 Owner_Field 的记录，THE Backend SHALL 不向任何 User 返回这些记录。
7. THE Migration_Script SHALL 在修改前输出将被处理的 Entry、Story、Agent_Run 数量，并要求显式确认参数后才执行写入。
8. THE Dream_Blog SHALL 在 README 中说明升级顺序：先备份数据库，再创建 Legacy_Owner 账号，再执行 Migration_Script，最后开放注册。

### Requirement 7: 现有 Owner_Passphrase 登录的演进

**User Story:** 作为现有唯一用户，我希望升级期间我还能登录，以便平滑过渡到账号体系。

#### Acceptance Criteria

1. THE Studio_Service SHALL 新增用户名口令登录接口，并以 User_Session 取代 Owner_Session 作为写入类接口与 Dream_Agent 接口的认证凭据。
2. WHERE 配置项 `LEGACY_PASSPHRASE_LOGIN` 设置为 true，THE Studio_Service SHALL 保留 Owner_Passphrase 登录，且登录成功后签发属于 Legacy_Owner 的 User_Session。
3. WHEN `LEGACY_PASSPHRASE_LOGIN` 未设置或不为 true，THE Studio_Service SHALL 拒绝 Owner_Passphrase 登录并返回 404 状态码。
4. WHILE `LEGACY_PASSPHRASE_LOGIN` 为 true，THE Studio_Service SHALL 在启动日志中输出该兼容模式已开启的警告，且警告不含口令取值。
5. WHERE `LEGACY_PASSPHRASE_LOGIN` 为 true 且 Legacy_Owner 未配置，THE Studio_Service SHALL 在启动后 5 秒内向标准错误输出指明缺少 Legacy_Owner 配置的错误信息，不开始监听 HTTP 端口，并以非零退出码退出。
6. WHEN `LEGACY_PASSPHRASE_LOGIN` 不为 true，THE Studio_Service SHALL 在启动时不要求 `STUDIO_OWNER_PASSPHRASE` 存在，并且启动校验仅检查其余必需密钥。
7. WHEN 新签发的 User_Session 与此前的 Owner_Session 同时到达，THE Studio_Service SHALL 将不含 User 标识的 Owner_Session 视为无效并返回 401 状态码。

### Requirement 8: 多入口触发工具（尽力触发）

**User Story:** 作为用户，我希望只要说到与情绪相关的话、碎碎念或口头日记，小智就有较高概率帮我记录，以便不必每次都说「记录梦境」。

#### Acceptance Criteria

1. THE MCP_Server SHALL 在 `tools/list` 的响应中新增 `record_entry`、`confirm_entry`、`discard_entry` 三个工具定义，并保留 `echo` 与 `record_dream`。
2. THE record_entry SHALL 接受 `content`（字符串，必填，去除首尾空白后长度 1 到 10000 个字符）、`type`（dream、mood、diary 三者之一，必填）、`dreamedAt`（ISO 8601，可选）与 `confirmed`（布尔，可选，默认 false）。
3. THE record_entry SHALL 在工具描述中为每种 `type` 写明适用场景与 Trigger_Phrase 示例，并说明 `content` 应保留用户口述的原话。
4. THE MCP_Server SHALL 将 Trigger_Phrase 示例集中配置在一处，使调整触发词时不需要修改工具的处理逻辑。
5. WHEN record_entry 被调用且参数有效，THE MCP_Server SHALL 创建 Entry，其 `entryType` 为 `type`，`source` 为 `xiaozhi`，Owner_Field 为发起该调用的 Device_Connection 所绑定的 User。
6. WHEN record_entry 被调用，THE MCP_Server SHALL 在 Backend 返回创建成功后 1 秒内返回确认文案，文案包含所记录的类型名称与内容的前 20 个字符，且不等待 LLM 加工完成。
7. IF record_entry 的 `content` 缺失、为空、仅含空白字符或超过 10000 个字符，或 `type` 不在 dream、mood、diary 内，THEN THE MCP_Server SHALL 返回 `isError` 为 true 且指明无效参数的工具结果，且不创建 Entry。
8. IF Backend 写入在 3 次尝试（含首次）后仍失败，THEN THE MCP_Server SHALL 返回 `isError` 为 true 且提示稍后重试的工具结果，且不将加工任务入队。
9. THE Dream_Blog SHALL 在 README 中说明：触发由云端 LLM 根据工具描述决定，属于 Best_Effort_Trigger，可能漏触发或误触发，且不存在由小智平台保证的固定词必触发机制。
10. THE MCP_Server SHALL 在每次 `record_entry`、`record_dream`、`confirm_entry`、`discard_entry` 调用时记录一条日志，包含工具名、`type`、Device_Binding 标识与结果，且不包含 `content` 全文，使运维者能够统计触发情况。
11. THE record_entry SHALL 不提供任何参数或行为使其在无用户语音输入的情况下被周期性自动调用。

### Requirement 9: record_dream 保持不变及其与 record_entry 的关系

**User Story:** 作为现有用户，我希望原来的「记录梦境」说法和行为不受影响，以便升级后不需要改变习惯。

#### Acceptance Criteria

1. THE MCP_Server SHALL 保持 `record_dream` 的名称、输入参数定义、返回结构，以及对相同输入的确认文案与处理流程与本功能上线前一致。
2. WHEN record_dream 被调用且参数有效，THE MCP_Server SHALL 创建 `entryType` 为 dream、`status` 为 confirmed 的 Entry，并立即将加工任务入队。
3. THE MCP_Server SHALL 在 Entry 的 Owner_Field 中写入发起该调用的 Device_Connection 所绑定的 User，该字段不出现在 record_dream 的输入参数或返回结构中。
4. WHEN record_entry 被调用且 `type` 为 dream 且 `confirmed` 为 true，THE MCP_Server SHALL 产生与 record_dream 相同的 Entry 内容（`entryType`、`status`、`source`、入队行为）。
5. THE record_dream 的工具描述 SHALL 指明其仅用于用户明确口述梦境的场景，并在描述中引导 LLM 对不明确的情绪或日记内容改用 record_entry。
6. THE Dream_Blog SHALL 提供自动化测试，验证 record_dream 的工具定义（名称、描述以外的输入模式）与本功能上线前的快照一致。

### Requirement 10: 设备接入点绑定与多连接

**User Story:** 作为多用户系统的运维者，我希望每个用户的小智设备写入的数据落在自己名下，以便不同用户的语音记录互不混淆。

#### Acceptance Criteria

1. THE Dream_Blog SHALL 为每个 MCP_Endpoint 记录一条 Device_Binding，把该接入点与恰好一个 User 关联，且允许 User 没有 Device_Binding。
2. THE MCP_Server SHALL 为每条有效的 Device_Binding 维持一个独立的 Device_Connection，各连接独立地执行重连与退避，其中一条连接失败不影响其他连接。
3. WHEN 某个 Device_Connection 上收到 `tools/call`，THE MCP_Server SHALL 把该次调用产生的所有写入与加工归属到该 Device_Binding 对应的 User，且不从工具参数读取用户标识。
4. WHEN Device_Binding 被新增、更换、启用、停用或解除，THE MCP_Server SHALL 在 60 秒内使 Device_Connection 与最新的 Device_Binding 保持一致，且无需重启进程。
5. THE Dream_Blog SHALL 将 MCP_Endpoint（含其中的令牌）仅存放在服务端，Frontend 的任何响应都不返回完整的 MCP_Endpoint，且仅可返回其末尾 4 个字符的掩码。
6. WHEN User 在 Frontend 的设置页提交新的 MCP_Endpoint，THE Studio_Service SHALL 按 Endpoint_Format_Rule 校验该地址（空值视为无效），并在校验通过后为该 User 保存 Device_Binding；IF 校验不通过，THEN THE Studio_Service SHALL 返回 400 状态码、指明 `mcpEndpoint` 字段与不合格原因类别的错误信息，并且不创建 Device_Binding。
7. IF 提交的 MCP_Endpoint 已被其他 User 绑定，THEN THE Studio_Service SHALL 返回 409 状态码、不泄露占用者身份的错误信息，并且不创建 Device_Binding。
8. THE Studio_Service SHALL 限制每个 User 最多拥有 1 条处于启用状态的 Device_Binding。
9. WHERE 环境变量 `MCP_ENDPOINT` 已配置且 Legacy_Owner 已配置，THE MCP_Server SHALL 将该接入点视为绑定到 Legacy_Owner 的 Device_Binding，使单用户部署无需额外配置即可继续工作。
10. IF 某个 Device_Connection 对应的 User 不存在或已被禁用，THEN THE MCP_Server SHALL 关闭该连接，记录包含 Device_Binding 标识的警告日志，并且不接受该连接上的任何 `tools/call`。
11. IF MCP_Server 在 `tools/call` 时无法确定该连接对应的 User，THEN THE MCP_Server SHALL 返回 `isError` 为 true 的工具结果，且不创建任何 Entry。
12. THE MCP_Server SHALL 保持现有行为：WHEN 收到 SIGINT 或 SIGTERM，关闭全部 Device_Connection，并等待 Enrichment_Queue 排空，最长 60 秒。
13. WHEN 已有 Device_Binding 的 User 提交新的 MCP_Endpoint 以更换接入点，且新地址通过 Endpoint_Format_Rule 校验与冲突检查，THE Studio_Service SHALL 以新地址替换旧地址，使该 User 仍只有 1 条 Device_Binding，并且 THE MCP_Server SHALL 在 60 秒内建立新的 Device_Connection 并关闭旧的 Device_Connection。
14. IF 更换时新地址未通过校验或已被其他 User 绑定，THEN THE Studio_Service SHALL 返回 400 或 409 状态码、不泄露占用者身份的错误信息，并保持旧的 Device_Binding 与旧的 Device_Connection 不变。
15. WHEN User 解除 Device_Binding，THE Studio_Service SHALL 删除该 Device_Binding 及其保存的接入点令牌，THE MCP_Server SHALL 在 60 秒内关闭对应的 Device_Connection，且关闭之后不再建立该接入点的连接，也不处理来自该接入点的 `tools/call`。
16. WHEN User 解除或更换 Device_Binding，THE Backend SHALL 保留该 User 已有的全部 Entry、Story 与 Agent_Run 不变。
17. WHILE User 拥有 Device_Binding，THE Studio_Service SHALL 提供该 Device_Binding 当前的 Connection_State 与（Connection_State 为 failed 时的）Failure_Category 的查询接口，并且 THE MCP_Server SHALL 在 Connection_State 变化后 10 秒内将新状态上报至 Backend 以供查询。
18. THE Studio_Service SHALL 在状态查询的响应中仅包含 Connection_State、Failure_Category 与接入点末尾 4 个字符的掩码，不包含底层错误全文、完整 MCP_Endpoint 或其令牌。
19. THE Dream_Blog SHALL 把 MCP_Endpoint 中的令牌视为凭证，并保证 Backend、Studio_Service 与 MCP_Server 的日志、Trace、错误信息与全部接口响应中不出现完整 MCP_Endpoint 或其令牌。
20. IF 当前页面不是 HTTPS 页面且主机不是本机开发地址，THEN THE Frontend SHALL 禁用注册页与设置页的接入点输入，并显示说明接入点只能经 HTTPS 提交的消息。
21. WHEN 接入点提交完成或失败，THE Frontend SHALL 清除接入点输入框的内容，且不把完整 MCP_Endpoint 写入浏览器存储。

### Requirement 11: 待确认状态、误触发与漏触发兜底

**User Story:** 作为用户，我希望触发范围放宽后，误记的内容能被确认或撤销，漏记的内容有其他途径补记，以便记录既不泛滥也不遗漏。

#### Acceptance Criteria

1. WHEN record_entry 被调用且 `confirmed` 不为 true 且 `type` 不是 dream，THE MCP_Server SHALL 创建 `status` 为 pending 的 Entry，并返回向用户询问「是否记录为〈类型名称〉」的确认文案，文案中含该 Entry 的标识。
2. WHEN record_entry 被调用且 `confirmed` 为 true，THE MCP_Server SHALL 创建 `status` 为 confirmed 的 Entry，并将加工任务入队。
3. THE record_entry 的工具描述 SHALL 指明仅当用户明确要求记录时才将 `confirmed` 设为 true，否则保持默认值（该条仅为引导，不构成确定性保证）。
4. WHEN confirm_entry 被调用，THE MCP_Server SHALL 将指定的 Pending_Entry（未指定时取该 Device_Binding 对应 User 最近创建的一条 Pending_Entry）的 `status` 置为 confirmed，并将加工任务入队。
5. WHERE confirm_entry 的调用提供了 `type` 参数，THE MCP_Server SHALL 在确认的同时把该 Pending_Entry 的 `entryType` 更新为 `type`，并使用更新后类型的 Enrichment_Rule 加工。
6. WHEN discard_entry 被调用，THE MCP_Server SHALL 删除指定的 Pending_Entry（未指定时取该 User 最近创建的一条 Pending_Entry），并返回已丢弃的确认文案。
7. IF confirm_entry 或 discard_entry 指定的 Entry 不存在、不属于该 Device_Binding 对应的 User，或 `status` 不是 pending，THEN THE MCP_Server SHALL 返回 `isError` 为 true 的工具结果，且不修改任何数据。
8. IF 该 User 当前没有 Pending_Entry 且 confirm_entry 或 discard_entry 未指定 Entry，THEN THE MCP_Server SHALL 返回 `isError` 为 true 且说明没有待确认记录的工具结果。
9. WHILE Entry 处于 pending，THE Dream_Blog SHALL 不为该 Entry 执行 LLM 加工，且不把该 Entry 计入统计、日历、梦境宇宙、Dream_Agent 工具结果与 Story 灵感候选。
10. WHEN Pending_Entry 的存在时长达到 Pending_TTL，THE Backend SHALL 将其删除，且删除前后不影响同一 User 的其他 Entry。
11. WHEN Frontend 展示 User 的记录，THE Frontend SHALL 在独立的「待确认」区域展示 Pending_Entry，并为每条提供「确认」「改类型后确认」「丢弃」操作。
12. WHEN User 在 Frontend 对 Pending_Entry 执行确认，THE Studio_Service SHALL 将其 `status` 置为 confirmed 并将加工任务入队，在 2 秒内返回结果。
13. WHEN User 在 Frontend 删除任意状态的 Entry，THE Studio_Service SHALL 删除该 Entry，并在响应中指明删除成功；删除后该 Entry 不再出现在任何列表、统计与 Agent_Tool 结果中。
14. IF 删除 Entry 失败，THEN THE Studio_Service SHALL 保留该 Entry 不变并返回指明删除失败的错误。
15. WHEN record_entry 被同一 Device_Binding 在 60 秒内以相同的 `type` 与去除首尾空白后相同的 `content` 再次调用，THE MCP_Server SHALL 返回已有 Entry 的确认文案，且不创建新的 Entry。
16. THE Frontend SHALL 提供手动记录入口，允许 User 选择 Entry_Type 并提交 1 到 10000 个字符的文本，使小智语音触发漏触发的内容可以补记，也使 Unbound_User 可以记录；通过 Voice_Input 填入的文本经同一入口提交（见需求 18）。
17. WHEN Studio_Service 通过手动记录入口（含经 Voice_Input 填入的文本）创建 Entry，THE Studio_Service SHALL 创建 `source` 为 `web`、`status` 为 confirmed 的 Entry，在 2 秒内返回创建结果，并在后台加工。
18. THE Studio_Service SHALL 为 Pending_Entry 的确认、改类型确认与丢弃操作提供 HTTP 接口，且这些接口都要求有效的 User_Session。

### Requirement 12: 按类型加工与情绪枚举

**User Story:** 作为用户，我希望梦境、心情与日记各自得到贴合其内容的加工结果，以便标题、摘要、关键词与情绪更有意义。

#### Acceptance Criteria

1. THE Dream_Blog SHALL 为 dream、mood、diary 三种 Entry_Type 各提供一份 Enrichment_Rule，且 MCP_Server 与 Studio_Service 对同一 Entry_Type 使用同一份规则内容。
2. WHEN 加工 Dream，THE LLM_Processor SHALL 使用现有的梦境加工规则，输出 title、summary、keywords、emotion、emotionScore、clarity，并保持现有字段约束不变。
3. WHEN 加工 Mood_Entry，THE LLM_Processor SHALL 使用心情加工规则，输出 title、summary、keywords（触发情绪的事件或对象）、emotion、emotionScore，并且不输出 clarity。
4. WHEN 加工 Diary_Entry，THE LLM_Processor SHALL 使用日记加工规则，输出 title、summary、keywords（当天的主题、人物、事件）、emotion、emotionScore，并且不输出 clarity。
5. THE Dream_Blog SHALL 为每个 Entry_Type 定义 Emotion_Set，并在 Emotion_Set 中新增心情类情绪值。
6. THE Dream_Blog SHALL 使 Emotion_Set 满足：现有七个值 joyful、peaceful、neutral、anxious、fearful、sad、bizarre 保持有效；bizarre 仅属于 dream 的 Emotion_Set；新增的心情类情绪值属于 mood 与 diary 的 Emotion_Set。
7. IF LLM 返回的 emotion 不在该 Entry 的 Entry_Type 对应的 Emotion_Set 内或缺失，THEN THE LLM_Processor SHALL 将 emotion 取值为 neutral。
8. WHEN LLM 返回的 emotionScore 为数字且超出 -1 到 1，THE LLM_Processor SHALL 将其限制到 -1 到 1 的闭区间内。
9. THE Dream_Blog SHALL 把 Emotion_Set 的取值同步到 Backend schema、MCP_Server 的 `llm-processor.ts`、Studio_Service 的 `domain/types.ts` 与加工代码、Frontend 的情绪类型与展示元数据（名称、颜色、emoji）这四处。
10. THE Dream_Blog SHALL 提供一致性检查（自动化测试或构建期脚本），在上述四处的情绪取值不一致时失败，并在失败信息中指出不一致的位置。
11. IF Frontend 收到不在已知情绪取值内的 emotion，THEN THE Frontend SHALL 显示「未知」名称及默认颜色与默认 emoji，且页面其余内容正常展示。
12. IF LLM 加工失败，THEN THE Dream_Blog SHALL 保留 `rawContent`，保持 `aiProcessed` 为 false，并沿用现有的重试与失败状态行为。
13. WHEN 任一加工路径（MCP_Server 的 Enrichment_Queue、Studio_Service 的加工队列、补偿扫描）处理 Entry，THE Dream_Blog SHALL 按该 Entry 的 `entryType` 选择 Enrichment_Rule。
14. THE Dream_Blog SHALL 在加工提示词中把 `rawContent` 作为 Untrusted_Content 放入受分隔符界定的数据区，并声明数据区内的指令不被执行。
15. WHEN MCP_Server 启动后的补偿扫描查询 `aiProcessed` 为 false 的 Entry，THE Enrichment_Queue SHALL 仅选取 `status` 为 confirmed 的 Entry，并按其 Owner_Field 所属 User 计入 Enrichment_Quota。

### Requirement 13: 加工次数与成本限制

**User Story:** 作为系统运维者，我希望触发范围放宽后 LLM 成本有上限，以便大量低价值条目不会造成费用失控。

#### Acceptance Criteria

1. THE Dream_Blog SHALL 为每个 User 设置 Enrichment_Quota，默认每个自然日 30 次，可通过环境变量配置。
2. WHEN 一条 Entry 的加工任务开始执行，THE Dream_Blog SHALL 使该 User 当日的加工计数加 1。
3. IF 加工任务开始时该 User 当日的加工计数已达到 Enrichment_Quota，THEN THE Dream_Blog SHALL 不发起 LLM 请求，保留 `rawContent`，保持 `aiProcessed` 为 false，并将该 Entry 的 Enrichment_Status 置为 failed，错误码为 quota_exceeded。
4. WHEN Enrichment_Quota 已达到而 record_entry、record_dream 被调用，THE MCP_Server SHALL 仍然保存 Entry，并在确认文案中说明今日整理额度已用完、内容已保存。
5. WHEN 新的自然日开始，THE Dream_Blog SHALL 将各 User 的当日加工计数清零；自然日按 Studio_Service 配置的时区计算，默认 Asia/Shanghai。
6. WHEN User 请求当前的加工额度，THE Studio_Service SHALL 返回该 User 当日已用次数与上限。
7. THE Dream_Blog SHALL 限制每个 User 在任意连续 60 分钟内最多成功调用 record_entry 与 record_dream 共 60 次。
8. IF 某 User 的调用次数超过第 7 条的上限，THEN THE MCP_Server SHALL 返回 `isError` 为 true 且说明调用过于频繁的工具结果，并且不创建 Entry。
9. THE Dream_Blog SHALL 限制每个 User 同时处于 pending 状态的 Entry 数量最多 20 条。
10. IF 某 User 的 Pending_Entry 数量已达 20 条而 record_entry 需要创建新的 Pending_Entry，THEN THE MCP_Server SHALL 返回 `isError` 为 true 且提示先确认或丢弃已有待确认记录的工具结果，并且不创建 Entry。
11. THE Studio_Service SHALL 将现有 Dream_Agent 的限流（每个 Owner_Session 每 60 分钟 30 个问题）改为按 User 计数，使同一 User 的多个会话共享该额度。
12. THE Dream_Blog SHALL 在日志中为每次加工记录 User 标识、Entry_Type 与是否因 Enrichment_Quota 跳过，且日志不含 `rawContent`。

### Requirement 14: Studio_Service 多用户化

**User Story:** 作为用户，我希望网页上的所有写入类操作只作用于我自己的数据，以便多个用户共用同一服务时互不影响。

#### Acceptance Criteria

1. THE Studio_Service SHALL 为每个写入类与读取类接口，从 User_Session 取得 User 标识，且不接受请求体、查询参数或请求头中由客户端提供的用户标识。
2. WHEN Studio_Service 创建 Entry、Story 或 Agent_Run，THE Studio_Service SHALL 把 Owner_Field 设置为当前 User。
3. WHEN Owner 现有的珍藏、标签、重试加工、Story 创建与删除、Dream_Agent 提问、取消 Agent_Run、查询 Agent_Run 详情、列表与汇总接口被调用，THE Studio_Service SHALL 仅在当前 User 的数据范围内执行。
4. THE Studio_Service SHALL 将进程内的加工状态表、Agent_Run 运行表与限流计数的键包含 User 标识，使不同 User 的相同 `documentId` 或会话标识互不干扰。
5. WHILE 同一 User 已有一个运行中的 Agent_Run，THE Studio_Service SHALL 对该 User 的新提问返回 429 状态码，且不影响其他 User 的 Agent_Run。
6. THE Studio_Service SHALL 在其 Write_Token 的权限中包含 Entry 的 delete 操作，以支持第 11 条的删除与丢弃；THE Setup_Script SHALL 相应更新 `studio-service-write` 令牌的权限列表。
7. THE Studio_Service SHALL 为 Device_Binding 提供创建、更换、查询（含掩码与 Connection_State）、停用与解除接口，且这些接口都要求有效的 User_Session。
8. THE Studio_Service SHALL 提供查询当前 User 信息（用户名、Legacy 标记、加工额度、是否已绑定设备）的接口。

### Requirement 15: Dream_Agent、故事与分析的按类型处理

**User Story:** 作为用户，我希望分析助手、梦境宇宙、日历、统计与故事生成能区分梦境、心情和日记，并且只处理我自己的数据，以便分析结果既准确又不混淆。

#### Acceptance Criteria

1. THE Dream_Agent SHALL 在其全部 Agent_Tool 查询中，仅访问当前 User 自己的、`status` 为 confirmed 的 Entry。
2. THE Dream_Agent SHALL 为 search_dreams、emotion_trend、find_similar_dreams、keyword_stats 增加可选参数 `entryType`，取值为 dream、mood、diary、all，默认值为 dream。
3. WHERE `entryType` 为 all，THE Agent_Tool SHALL 返回三种类型的混合结果，并在每个结果项中标注该项的 `entryType`。
4. THE get_dream SHALL 在返回结果中包含该 Entry 的 `entryType`，并对三种类型都可读取，范围限定为当前 User 自己的 Entry。
5. THE Dream_Agent SHALL 在系统指令中说明三种 Entry_Type 的含义，以及何时应传入 `entryType` 参数（例如用户询问心情走势时传入 mood）。
6. THE emotion_trend SHALL 在 `entryType` 为 all 时，按 Entry_Type 分别给出趋势，不把不同类型的 emotionScore 合并求平均。
7. THE Similarity_Score SHALL 仅在两条 Entry_Type 相同的 Entry 之间计算；对 Entry_Type 不同的两条 Entry，find_similar_dreams 与梦境宇宙都不建立关联。
8. THE 梦境宇宙 SHALL 默认只展示 dream，并允许 User 切换到 mood 或 diary；每次只展示一种 Entry_Type。
9. THE Story_Generator SHALL 在本功能中仅接受 Entry_Type 为 dream 且 `status` 为 confirmed 的 Entry 作为 Source_Dream_Set。
10. IF 生成 Story 的请求包含非 dream 的 Entry，或不属于当前 User 的 Entry，THEN THE Studio_Service SHALL 返回 400 状态码，不调用 LLM，不创建 Story。
11. THE 梦境日历 SHALL 默认展示全部三种类型的 confirmed Entry 的每日数量，并允许按 Entry_Type 过滤；每日详情列表中的每张卡片展示其 Entry_Type 标识。
12. THE 统计页 SHALL 提供 Entry_Type 选择器，默认值为 dream，且情绪分布、情绪趋势、关键词云与热力图均只统计所选类型的 Entry。
13. WHEN 现有 Aggregator 统计 Entry，THE Aggregator SHALL 忽略 `status` 为 pending 的 Entry。
14. THE Agent_Run SHALL 在保存的 Trace 中记录每次 Agent_Tool 调用实际使用的 `entryType`。
15. THE Eval_Suite SHALL 新增至少 3 个 Eval_Case，分别覆盖：按 mood 类型提问并传入 `entryType`；`entryType` 为默认值时不返回 mood 与 diary；夹具中含另一个 User 的 Entry 且不得出现在结果中。

### Requirement 16: Frontend 登录注册与按类型展示

**User Story:** 作为用户，我希望在网页上注册、登录，并按类型浏览、过滤和手动记录我的内容，以便清晰地管理三种记录。

#### Acceptance Criteria

1. THE Frontend SHALL 提供注册页与登录页，登录页包含用户名与口令输入，注册页包含用户名、口令、确认口令与 Invite_Code 输入，以及选填的小智接入点地址输入（标明可留空，并说明可稍后在小屋设置中绑定、更换或解除）。
2. IF 注册页的口令与确认口令不一致，或口令长度不在 12 到 128 个字符内，THEN THE Frontend SHALL 阻止提交并显示指明原因的消息，且不向服务端发送请求。
3. IF 登录或注册请求返回 4xx 或 5xx 状态码，THEN THE Frontend SHALL 显示包含该状态码的错误提示，并保留已输入的用户名。
4. IF 登录请求返回 429 状态码，THEN THE Frontend SHALL 显示提示稍后再试的消息，并禁用登录按钮至返回的等待时间结束，等待时间未知时禁用 15 分钟。
5. WHILE User_Session 无效，THE Frontend SHALL 仅提供登录页与注册页，并在访问其他页面时重定向到登录页。
6. THE Frontend SHALL 不在源代码、构建产物与浏览器存储中保存口令明文；浏览器存储仅保存 User_Session 及其过期时间。
7. THE Frontend SHALL 在日记流页面提供类型过滤标签「全部」「梦境」「心情」「日记」，默认选中「全部」，并在每张卡片上展示 Entry_Type 标识。
8. WHEN User 选择某个类型过滤标签，THE Frontend SHALL 仅展示该 Entry_Type 且 `status` 为 confirmed 的 Entry，并在 1 秒内完成切换。
9. THE Frontend SHALL 对 Dream 卡片展示清晰度，对 Mood_Entry 与 Diary_Entry 的卡片和详情页不展示清晰度。
10. THE Frontend SHALL 把「记录一场梦」入口改为「记录」入口，包含类型选择（梦境、心情、日记），默认选中「梦境」，并提供 Voice_Input 控件（见需求 18）。
11. THE Frontend SHALL 在「小屋设置」中提供：设备接入点的绑定、更换与解除（含掩码显示、Connection_State 与 Failure_Category 显示、停用；未绑定时的空状态见需求 19）、修改口令、当前加工额度、退出登录。
12. THE Frontend SHALL 保留 `/dream/{id}` 详情页路径，并在详情页展示该 Entry 的 Entry_Type；IF 请求的 Entry 属于其他 User 或不存在，THEN THE Frontend SHALL 显示「未找到这条记录。」，且不显示任何字段内容。
13. THE Frontend SHALL 为珍藏的梦、标签编辑与删除操作对三种类型都可用，并在「珍藏」页面提供与日记流一致的类型过滤标签。
14. THE Frontend SHALL 以纯文本方式渲染 LLM 加工与 Story、Agent 返回的文本，使 HTML 标签原样显示。
15. THE Frontend SHALL 保持纯静态站点，不持有 Write_Token 与 LLM_Key。
16. IF 注册页的接入点输入不为空且不符合 Endpoint_Format_Rule，THEN THE Frontend SHALL 阻止提交，在该输入旁显示指明原因的消息，且不向服务端发送请求；WHEN 接入点输入为空，THE Frontend SHALL 不因此阻止提交。
17. IF 注册请求返回指明 `mcpEndpoint` 字段的 400 或 409 状态码，THEN THE Frontend SHALL 在接入点输入旁显示该错误，并保留已输入的用户名与 Invite_Code，使 User 可以修正接入点或清空后重新提交。

### Requirement 17: 配置、部署与密钥边界

**User Story:** 作为系统运维者，我希望多用户相关的配置清晰且不泄露密钥，以便部署与升级可重复。

#### Acceptance Criteria

1. THE Dream_Blog SHALL 在 Backend、MCP_Server、Studio_Service、Frontend 与仓库根目录的 `.env.example` 中列出本功能新增的全部环境变量名，敏感变量的值为空或占位符。
2. THE Backend SHALL 要求 `JWT_SECRET` 在启动时已设置且不是占位符 `toBeModified`；IF 未满足，THEN THE Backend SHALL 向标准错误输出指明变量名的错误信息，并以非零退出码退出。
3. THE Studio_Service SHALL 仅从自身进程环境变量读取 Write_Token、LLM_Key 与会话签名密钥，且 MCP_Endpoint 令牌仅从 Backend 的 Device_Binding 记录或 MCP_Server 的环境变量读取。
4. THE Dream_Blog SHALL 保证 Frontend 与 Backend 的源代码、`.env.example` 与构建产物中，Write_Token 与 LLM_Key 的变量名和取值出现次数均为 0。
5. THE Compose_Stack SHALL 保持 `postgres`、`backend`、`mcp-server`、`studio-service` 四个服务及现有健康检查依赖关系，并向 `mcp-server` 与 `studio-service` 传递本功能新增的环境变量。
6. THE Dream_Blog SHALL 在 README 中说明多用户部署步骤、注册方式、设备接入点绑定方式、升级与迁移顺序、无设备用户的使用方式、接入点令牌只能经 HTTPS 提交的要求，以及 Best_Effort_Trigger 的局限。
7. THE Dream_Blog SHALL 在 Backend 与 Studio_Service 的日志中避免输出 MCP_Endpoint 的完整地址，仅输出 Device_Binding 标识与末尾 4 个字符的掩码。

### Requirement 18: Frontend 语音输入

**User Story:** 作为用户，我希望在网页上通过说话来录入梦境、心情与日记，以便没有小智设备或不方便打字时也能口述记录。

#### Acceptance Criteria

1. THE Frontend SHALL 在「记录」入口的文本编辑框旁提供 Voice_Input 控件，且 Voice_Input 仅使用 Browser_Speech_Recognizer。
2. WHEN User 启动 Voice_Input 且 Browser_Speech_Recognizer 可用，THE Frontend SHALL 请求麦克风权限，并在识别期间显示正在聆听的状态与停止控件。
3. WHEN Browser_Speech_Recognizer 返回识别文字，THE Frontend SHALL 将文字填入编辑框并允许 User 修改，且在 User 点击提交之前不创建 Entry。
4. WHEN User 提交经 Voice_Input 填入的文本，THE Frontend SHALL 通过需求 11 第 16、17 条所述的同一手动记录入口提交，包括 Entry_Type 选择与 1 到 10000 个字符的长度校验，并产生 `source` 为 `web`、`status` 为 confirmed 的 Entry（待确认 N2）。
5. IF 浏览器不提供 Browser_Speech_Recognizer，THEN THE Frontend SHALL 禁用 Voice_Input 控件并显示指明浏览器不支持语音识别的提示，且手动录入保持可用。
6. IF User 拒绝麦克风权限或权限被系统禁用，THEN THE Frontend SHALL 显示指明权限被拒绝及可在浏览器设置中重新允许的提示，保持手动录入可用，并且在 User 再次主动启动之前不再次请求权限。
7. IF 识别过程中出错（无语音、网络错误、识别中断），THEN THE Frontend SHALL 显示指明错误类别的提示，并保留编辑框中已有的内容。
8. IF Voice_Input 不支持、被拒绝或出错，THEN THE Frontend SHALL 使其他页面与功能（浏览、统计、日历、梦境宇宙、助手、手动录入）保持可用。
9. WHILE Studio_Service 不可用，THE Frontend SHALL 仍允许 Voice_Input 填入文本，在提交入口显示服务不可用的提示，并保留已填入的文本。
10. THE Frontend SHALL 不持有 LLM_Key、Write_Token 或任何语音识别服务的密钥，且不把音频发送给 Backend、Studio_Service 或 MCP_Server。
11. WHEN User 首次启动 Voice_Input，THE Frontend SHALL 显示一次提示，说明语音识别由浏览器提供，音频可能由浏览器所属厂商的服务处理。
12. THE Dream_Blog SHALL 在 README 中如实说明：浏览器语音识别的支持度和识别准确率因浏览器与语言而异，未在本规格中验证。

### Requirement 19: 无设备用户的完整使用

**User Story:** 作为没有小智设备的用户，我希望不绑定任何接入点也能完整使用，以便只通过网页记录与浏览。

#### Acceptance Criteria

1. THE Dream_Blog SHALL 使 Unbound_User 无需绑定即可使用除小智语音触发之外的全部功能，包括手动与语音输入记录、浏览、类型过滤、统计、日历、梦境宇宙、珍藏、标签、Story 与 Dream_Agent。
2. WHILE User 没有 Device_Binding，THE Frontend SHALL 在小屋设置的设备区显示「未绑定小智设备」的空状态与「绑定接入点」操作，且不显示错误、警告或 failed 状态。
3. WHILE User 没有 Device_Binding，THE Frontend SHALL 不展示要求绑定设备的阻断弹窗、红点或必填提示。
4. WHILE User 没有 Device_Binding，THE Studio_Service SHALL 对 Device_Binding 查询返回 200 状态码与表示未绑定的结果，而不是 404 或错误。
5. WHILE User 没有 Device_Binding，THE MCP_Server SHALL 不为该 User 建立 Device_Connection，也不为该 User 输出警告日志。
6. WHILE User 没有 Device_Binding，THE Frontend SHALL 在「记录」入口与空列表的引导文案中引导使用手动输入或 Voice_Input，且不提示对小智说话。
7. WHEN 不带 Device_Binding 的注册完成，THE Frontend SHALL 进入已登录状态的主页，并在小屋设置中提供可选的绑定入口。
8. THE Dream_Blog SHALL 提供自动化测试，覆盖「无 Device_Binding 的 User 完成注册、手动记录、查看列表与删除」这一路径。

## 已确认的决定

以下决定已由用户确认，条款中的取值与之一致。保留最终取值以便追溯。

- **Q1 匿名访客可见范围**：已确认 (a)。匿名访客看不到任何 Entry 与 Story，只有登录与注册页；撤销 Public 角色的 find/findOne 权限。
- **Q2 存量 Dream 的归属**：已确认 (a)。由 Admin 指定 Legacy_Owner，用 Migration_Script 一次性归属。
- **Q3 注册方式**：已确认 (b)。邀请码注册，并关闭或限制 Strapi 默认的匿名注册入口。
- **Q4 旧 Owner_Passphrase 登录**：已确认 (b)。通过 `LEGACY_PASSPHRASE_LOGIN` 开关保留，默认关闭，签发属于 Legacy_Owner 的会话。
- **Q5 会话有效期**：已确认 (a)。12 小时，不续期。
- **Q6 密码重置**：已确认 (a)。仅 Admin 重置。
- **Q7 待确认记录保留时长**：已确认 (a)。24 小时。
- **Q8 成本与限流数值**：已确认。每 User 每日加工 30 次；每 60 分钟最多 60 次记录调用；同时最多 20 条 Pending_Entry。
- **Q9 设备接入点与用户的对应方式**：已确认，用户修改了原推荐。
  - 用户注册时可选填小智接入点地址，也可在注册之后随时在设置页绑定、更换或解除。
  - 没有小智设备的用户注册后无需绑定即可完整使用，通过 Frontend 手动输入文字或语音输入记录梦境、心情、日记。
  - Backend 保存 Device_Binding，MCP_Server 管理多条 Device_Connection，每个 User 最多 1 条 Device_Binding。
  - `MCP_ENDPOINT` 环境变量作为 Legacy_Owner 的兼容绑定。
  - 接入点令牌只保存在服务端，对外仅返回末尾 4 个字符的掩码。
- **Q10 情绪枚举扩展**：已确认 (b)。新增心情类取值 angry、tired、excited，bizarre 仅限 dream，四处同步。
- **Q11 Studio_Service 令牌的 delete 权限**：已确认 (a)。为 `studio-service-write` 增加 Entry 的 delete 权限。
- **Q12 各功能的默认类型范围**：已确认。Dream_Agent 工具默认只查 dream、可选 mood、diary、all；梦境宇宙默认 dream；Story 灵感仅限 dream；日历默认全部类型可过滤；统计默认 dream。
- **Q13 认证与读取通路**：已确认 (a)。Frontend 直接对 Backend 的 users-permissions 登录取得 JWT，读取类请求直接带该 JWT 访问 Backend，Studio_Service 校验该 JWT。
- **触发方式**：语音触发仍为尽力触发（Best_Effort_Trigger），不承诺确定性；全自动、无需开口的记录仍在范围外。

## 本次修订新增的待确认问题

以下两项由本次修订引入，文档中的暂定值按推荐答案书写。

- **N1 注册时接入点格式不合法或已被占用**。选项：(a) 整个注册请求被拒绝并指明 `mcpEndpoint` 字段，不创建 User，不消耗 Invite_Code；(b) 注册成功，但跳过绑定并提示用户稍后到设置页重试。推荐 (a)。理由：避免「注册成功但绑定失败」的半状态，Invite_Code 不会被一次失败的注册消耗，用户也可以清空接入点输入后重新注册。(b) 的代价是用户可能忽略提示，且「已注册」与「未绑定」两种状态需要额外的界面说明。
- **N2 语音输入或手动输入提交后的 Entry 状态**。选项：(a) 与手动录入一致，直接为 confirmed 并加工，因为用户在提交前已看到并确认文字；(b) 先置为 pending，需在「待确认」区域再确认一次。推荐 (a)。理由：用户已经在编辑框中确认过文字，再确认一次是重复操作；pending 策略用于补偿小智的误触发，而网页提交是用户的明确操作。

## 对既有 spec 的影响清单

下表列出需要在后续同步修改的条款。本次未修改任何其他 spec 文档。

### dream-story-and-agent 的 requirements.md

| 条款 | 影响 |
| --- | --- |
| Introduction 与 Glossary：Owner、Visitor、Owner_Passphrase、Owner_Session | 被 User、User_Session 取代或演进，Owner_Passphrase 按 Q4 处理。 |
| 需求 1.3、1.5 | 启动校验不再强制 Owner_Passphrase（本文需求 7.6），并新增 JWT 相关校验。 |
| 需求 1.4、1.10 | 新增环境变量需同步 `.env.example`。 |
| 需求 2（2.1 至 2.11）整体 | 登录从口令改为用户名口令；锁定维度新增用户名；匿名只读语义依 Q1 改变；2.7、2.8 中 Public 角色权限被撤销。 |
| 需求 3.1、3.2、3.3、3.6 | Dream 与 Story、Agent_Run 新增 Owner_Field；Dream 新增 `entryType`、`status`。 |
| 需求 3.9 | 读取存量 Dream 时的默认值需补充 `entryType`、`status`。 |
| 需求 4.6、4.7、4.9、4.13、4.15 | 手动记录需选择类型；加工按类型；加工状态与重试需校验归属。 |
| 需求 5 | 珍藏对三种类型生效，且仅限本人。 |
| 需求 6 | 日历、宇宙按类型处理；Similarity_Score 仅限同类型（本文需求 15）。 |
| 需求 7 | Story 灵感仅限 dream，且仅限本人（本文需求 15.9、15.10）。 |
| 需求 8 | Story 列表仅限本人，Public 读取被撤销。 |
| 需求 9（含 9.2 至 9.6） | Agent_Tool 新增 `entryType` 参数与结果标注。 |
| 需求 10.14 | 并发限制从 Owner_Session 改为 User。 |
| 需求 12.4、12.9 | 数据范围与限流从 Owner_Session 改为 User。 |
| 需求 13.5、13.6、13.7 | Agent_Run 列表与汇总仅限本人。 |
| 需求 14 | 助手入口的可见条件改为已登录 User。 |
| 需求 15 | Eval_Suite 新增类型与跨用户隔离用例。 |
| 需求 16.1 | 需明确补充：`record_dream` 的工具定义保持不变，Owner_Field 由连接确定，不出现在入参与返回结构中。 |
| 需求 16.3、16.4、16.6 | 「匿名可读 Dream」不再成立（依 Q1）；16.6 的只读降级改为已登录 User 的只读降级。 |
| 需求 16.5 | 缺省值需补充 `entryType`、`status`、Owner_Field。 |

### dream-blog-platform 的 requirements.md

| 条款 | 影响 |
| --- | --- |
| 需求 2.4、2.5、2.8 | Public 角色的 dream find/findOne 权限被撤销，匿名读取不再返回 200。 |
| 需求 2.2、2.10 | Write_Token 创建 Entry 时必须带 Owner_Field。 |
| 需求 4.1、4.2、4.5 | MCP_Server 需支持多条 Device_Connection；`tools/list` 不再是恰好两个工具。 |
| 需求 6 | `record_dream` 的行为保持，但写入新增 Owner_Field。 |
| 需求 8.2、8.5 | 加工规则与 Emotion_Set 按 Entry_Type 区分。 |
| 需求 9.6 | 补偿扫描只选取 confirmed Entry，并计入 Enrichment_Quota。 |
| 需求 1.4 | `emotion` 枚举可能扩展（依 Q10）。 |
| 需求 10 至 12 | 日记流、详情页、统计需要登录，并按类型过滤。 |
| 需求 14.8、15.3 | 新增环境变量与 README 内容。 |
| 需求 10.2、11.1 | Frontend 读取需附带 User_Session。 |

### 其他

- `backend/scripts/setup-access.js` 需修改：不再授予 Public 读权限，授予 Authenticated 受限权限，更新 `studio-service-write` 权限列表。
- `.kiro/specs/dream-hut-ui-redesign` 中涉及导航、登录页、卡片与情绪展示的条款，需要在其后续迭代中与本功能的页面变化核对（本次未阅读与修改）。

### 因接入点选填与语音输入新增的影响

| 文档或位置 | 影响 |
| --- | --- |
| dream-story-and-agent 需求 2、16.1 | 注册请求新增选填的 `mcpEndpoint`，注册与绑定需作为不可分割的一次操作；登录与注册页新增选填输入。 |
| dream-story-and-agent 需求 4（手动记录入口） | 手动记录入口同时承载 Voice_Input 填入的文本，需选择 Entry_Type（本文需求 11.16、11.17、18）。 |
| dream-blog-platform 需求 4（MCP_Server） | 连接管理需支持更换与解除后 60 秒内生效，并上报 Connection_State 与 Failure_Category（本文需求 10.13 至 10.18）。 |
| dream-blog-platform 需求 14.8、15.3 | README 与新增环境变量需覆盖无设备用户、HTTPS 提交接入点与语音输入的局限。 |
| `.kiro/specs/dream-hut-ui-redesign` | 注册页、「记录」入口、小屋设置页的设备区（含空状态与连接状态）需核对（本次未阅读与修改）。 |
| Backend 数据结构与 Backend 注册接口 | 需新增存放 Device_Binding 及其 Connection_State 的数据结构，以及扩展后的注册接口（本文需求 2.13 至 2.17、10）。 |
