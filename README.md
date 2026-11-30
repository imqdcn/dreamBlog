# Dream Blog · 语音记录与日记（小智语音 → Web）

通过 ESP32-S3 上的小智 AI 进行语音对话，用场景词或自然语言触发「记录」：**梦境、情绪变化、日常日志**都可以记录。内容经 LLM 按类型加工（标题 / 摘要 / 关键词 / 情绪）后存入后端，并在 Web 端以多类型日记流、日历与统计可视化的形式呈现。

系统支持多用户：每个用户只能访问自己的记录，可在注册时或设置页绑定小智接入点；没有设备的用户也能通过网页手动输入或语音输入补记。

除了记录与浏览，Studio_Service 还提供 **Dream_Agent 分析助手**：用户可以用自然语言提问（如「最近一个月我的情绪趋势如何」「找出和这个梦相似的其他梦」），Agent 会调用只读工具检索、统计并基于自己的记录回答。

## 架构

```
你口述梦境 / 心情 / 日记（或直接说「记录一下」）
  → ESP32-S3 小智固件
  → 官方 xiaozhi.me 服务器 + LLM
  → WS 接入点转发（function_call）
  → mcp-server（record_entry / record_dream / confirm_entry / discard_entry）
  → LLM API 按类型加工（标题/摘要/关键词/情绪）
  → Strapi CMS（REST + API Token，按 owner 隔离）
  → Nuxt 前端（多类型日记流 + 日历 + 统计 + 小屋）
  → 分析助手：Nuxt → Studio_Service（Dream_Agent）→ 只读工具检索/统计 → Strapi
  → 部署到 GitHub Pages / Vercel
```

## 单体仓库结构

| 子项目 | 目录 | 说明 | 部署目标 |
| --- | --- | --- | --- |
| Strapi CMS | [`backend/`](./backend) | 记录、用户、邀请码、设备绑定与额度模型；REST API 与所有者过滤 | 自托管云服务器 |
| MCP Server | [`mcp-server/`](./mcp-server) | WS 多连接、多入口工具（梦境/心情/日记）+ LLM 加工 | 自托管云服务器 |
| Studio Service | [`studio-service/`](./studio-service) | 小屋：用户 JWT 登录、记录写入、故事生成、Dream_Agent 分析助手（独占服务端密钥） | 自托管云服务器 |
| Nuxt 前端 | [`frontend/`](./frontend) | 登录/注册、多类型日记流、日历/统计/宇宙、分析助手对话、设备与额度设置 | GitHub Pages / Vercel |

### 组件边界与密钥

Studio Service 是唯一持有 Write_Token、LLM 密钥、服务间令牌与 JWT 校验密钥的组件（变量均以 `STUDIO_` 开头，见根 `.env.example` 的 Studio 块）。Frontend 只配置公开地址，登录后携带 JWT 读取自己的数据，不持有任何服务端密钥；CI 通过 `scripts/check-secret-boundary.mjs` 保证这一点。详情见 [`studio-service/README.md`](./studio-service/README.md)。

### Studio Token 创建（`setup-access`）

```bash
cd backend
node ./scripts/setup-access.js
```

脚本会创建最小权限的 `studio-service-write` Token（明文仅首次可见），填入 `STUDIO_STRAPI_TOKEN`。

### Agent 评估命令

```bash
cd studio-service
npm run eval:offline   # 脚本化 LLM，零费用
npm run eval           # 真实 LLM
```

### Studio 部署注意与残余风险

- Frontend 在 GitHub Pages（HTTPS）时，Studio Service 必须经 HTTPS 暴露，否则浏览器会拦截混合内容；同时 `CORS_ORIGIN` 需包含前端来源，CI 变量 `NUXT_PUBLIC_STUDIO_URL` 指向其 HTTPS 地址。
- 收到 `SIGTERM` 时服务会取消运行中的 Run、排空加工队列后退出。
- 会话限流、Run 进度与加工队列均在内存中，重启后丢失（进行中的 Run 需重新发起）；请勿运行多副本。

## 多用户与多入口（v1.2）

从 v1.2 起，Dream Blog 支持多用户：每个用户只能读写自己的记录，小智设备通过「设备绑定」关联到具体用户。完整上线顺序见 [`docs/multi-user-rollout.md`](docs/multi-user-rollout.md)。

### 账号、口令与邀请码

**两类账号**

- **前台用户**（users-permissions）：在 `/login` 用「用户名 + 口令」登录，只能读写自己的记录。所有前台用户权限相同，没有“前台管理员”角色。
- **Strapi 后台管理员**（admin）：登录 `/admin`，可查看全部数据、创建邀请码。两套账号与口令互不相通。

**初始账号 `legacy-owner`**

- 迁移脚本把存量无主记录归属到它；它只是普通前台用户，不是管理员。
- 它的口令由部署者设置（脚本不会打印口令）：
  ```bash
  cd backend
  NEW_PASSWORD='至少12位的口令' node ./scripts/reset-user-password.js legacy-owner
  ```
- 旧版“全站一个口令”的登录只在 `LEGACY_PASSPHRASE_LOGIN=true` 时启用（`STUDIO_OWNER_PASSPHRASE`），默认关闭，关闭时 `/v1/auth/legacy-login` 返回 404。

**邀请码**

- 只有**能登录服务器执行脚本的人**或 **Strapi 后台管理员**能生成；前台普通用户没有生成入口或接口。
- 生成（一次性、带有效期，默认 7 天）：

  ```bash
  cd backend
  node ./scripts/create-invite-code.js              # 默认 7 天
  node ./scripts/create-invite-code.js --days=1     # 1 天
  node ./scripts/create-invite-code.js --hours=12   # 12 小时

  # Docker Compose 部署
  docker compose exec backend node ./scripts/create-invite-code.js --days=7
  ```

- 也可以在 Strapi 后台手动创建：Content Manager → **Invite Code** → Create new entry，填写 `code`（至少 16 个字符、全局唯一）与 `expiresAt`，`usedAt`/`usedBy` 留空。
- 邀请码只在创建时打印一次；`code` 字段为 private，API 不返回。
- 注册必须走 `/register`（或 `POST /api/invite-register`）并携带有效邀请码；users-permissions 的 `allow_register` 已由 grant 阶段关闭，`POST /api/auth/local/register` 返回 403，无法绕过。
- 注册接口在事务内创建用户、可选的设备绑定并消耗邀请码，任一步失败都不会留下半条数据；成功后直接返回 JWT 并自动登录。
- 未使用但要立即作废：在后台给该邀请码填 `usedAt`，或删除记录。

**Studio_Service 的两个注意点**

- `STUDIO_BACKEND_JWT_SECRET` 必须与 Backend 的 `JWT_SECRET` 相同，否则无法校验前台登录态。
- 修改 `studio-service/.env` 或更新代码后，需要重新 `npm run build` 并重启进程；旧进程不会热加载新配置。

### 设备接入点绑定、更换与解除

- 登录后进入「小屋设置 → 小智设备」：未绑定时显示空状态；绑定时显示末 4 位掩码、连接状态与失败原因。
- 更换会先校验新接入点格式与占用情况，失败时保留原绑定不变；停用与解除不会删除已有记录。
- 接入点只通过 HTTPS 提交（本机地址除外）；前端不保存接入点明文，提交后立即清空输入框。
- 服务端用 `DEVICE_ENDPOINT_ENC_KEY` 加密存储接入点，接口与日志只输出掩码。

### 无设备用户

不绑定小智也能完整使用：网页「记录」可手动输入或使用浏览器语音输入，日记流、统计、日历、梦境宇宙、故事与助手都可用。空列表文案会引导手动或语音输入，不要求绑定设备。

### 「尽力触发」的局限

小智是否调用 `record_entry` 由模型根据工具描述自行判断（Best_Effort_Trigger）：可能漏触发，也可能误触发，**没有固定词必触发机制**。误触发的内容会以「待确认」出现在网页上，可确认、改类型确认或丢弃；漏触发的内容请用网页「记录」补记。

### 浏览器语音识别

语音输入只使用浏览器自带的 Speech Recognition，不上传音频、不需要额外密钥。

- **连续聆听**：一句话结束后浏览器通常会主动结束会话，前端会在 200ms 后自动重启，按钮保持「停止聆听」，直到用户手动停止。
- **结果处理**：识别结果始终以整段累计文本替换输入框，不会逐字追加；自动重启后保留已识别的内容。
- **自动标点**：前端做确定性的文本整理，不调用 LLM。
  - 去掉识别引擎在汉字之间插入的空格
  - 在「但是、不过、然后、所以、因为、还有」等承接/转折词前补逗号
  - 整段语音结束（点「停止聆听」或直接提交）时补句号；以「吗/呢/么」结尾时补问号
  - 标点是规则近似，不理解语义，也不会删除「嗯、啊」等口头语
- **条件**：需要安全上下文（HTTPS 或 localhost）和麦克风权限；Chrome 的识别依赖其在线语音服务，网络不通时会提示网络错误。
- 支持度与识别准确率因浏览器和语言而异，未做跨浏览器验证；不支持或权限被拒绝时会提示，手动输入始终可用。

## 本地启动

每个子项目各自独立，首次使用先按其目录内 README 安装依赖、复制 `.env.example` 为 `.env` 并填写。

### 1. 后端 Strapi

```bash
cd backend
npm install
npm run develop   # http://localhost:1337/admin
```

首次进入 Admin 创建管理员账号，随后在 Settings → API Tokens 签发一个用于写入的 Token。

### 2. MCP Server

```bash
cd mcp-server
npm install
cp .env.example .env   # 填写接入点 URL、Strapi 地址与 Token、LLM 密钥
npm run dev
```

### 3. 前端 Nuxt

```bash
cd frontend
npm install
cp .env.example .env   # 填写 Backend 地址（默认 http://localhost:1337）
npm run dev            # http://localhost:3000
```

## 环境变量：四个 .env 的关系（常见疑问）

本仓库里会看到多个环境变量文件，它们服务于**不同的运行时进程**，彼此独立、互不读取。先说清楚：根目录的是 `.env.example`（示例模板），真正生效的 `.env` 需要你从模板复制后填写。

| 文件 | 给哪个进程用 | 何时生效 |
| --- | --- | --- |
| `backend/.env` | Strapi 进程 | 本地 `npm run develop` 时 |
| `mcp-server/.env` | MCP Server 进程 | 本地 `npm run dev` 时 |
| `frontend/.env` | Nuxt 构建 / dev | 本地跑前端时 |
| 根目录 `.env`（由 `.env.example` 复制） | **仅 `docker-compose.yml` 使用** | 仅当用 `docker compose up` 一键部署时 |

**为什么有「内层三个 + 根目录一个」？**
内层三个是「本地分别单独跑每个子项目」时各自读取的；根目录那个只给「用 Docker 一键编排三件套」时用。两种运行方式二选一，不会同时使用。

### LLM key 到底填哪？

LLM key 永远只属于 **MCP Server 这一个进程**（backend / frontend 都不需要、也不应出现 LLM key）。具体填哪个文件取决于你怎么跑：

- **本地开发**（各自 `npm run dev`）：填 `mcp-server/.env` 的 `LLM_API_KEY`。← 当前你就是这样，已验证跑通。
- **用 Docker 部署到云服务器**：填**根目录 `.env`** 的 `LLM_API_KEY`（先把 `.env.example` 复制成 `.env`）。此时 `docker-compose.yml` 会把它注入 mcp-server 容器，`mcp-server/.env` 不参与。

> 相关变量：`LLM_ENABLED` / `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL`。未填 key 时 MCP Server 自动降级为仅保存原文。

各子项目 `.env.example` 列出了完整变量清单，敏感信息不入库（已在 `.gitignore` 忽略 `.env`）。

## 三个子项目能都推 GitHub Pages 吗？

**不能。** 三个子项目的运行形态不同，只有前端是静态站点：

| 子项目 | 本质 | GitHub Pages |
| --- | --- | --- |
| `frontend/` | 纯静态网页（HTML/JS/CSS） | ✅ 可以 |
| `backend/`（Strapi） | 常驻 Node 服务 + 数据库 | ❌ 不行 |
| `mcp-server/` | 常驻 Node 进程 + WebSocket 长连接 | ❌ 不行 |

GitHub Pages 只托管**静态文件**，没有服务器运行时——不能跑 Node 进程、不能连数据库、不能维持 WebSocket 长连接。而：

- **Strapi** 需要一直运行的进程响应 API 并连数据库存梦境。
- **MCP Server** 需要一直在线的进程维持与小智接入点的 WebSocket 长连接（必须 24h 在线，否则你对小智说话时没人接）。

所以正确的部署分工是：

```
frontend/   → GitHub Pages / Vercel   （静态）
backend/    → 你的云服务器            （常驻服务，Docker）
mcp-server/ → 你的云服务器            （常驻服务，Docker）
```

> 前端上 Pages 后是公网访问，它读数据要连到你云服务器上的 Strapi，因此 Strapi 需有公网地址（域名/IP），并在 `CORS_ORIGIN` 里加上你的 Pages 域名。

## CORS 配置（上线最容易漏的一步）

前端和 Strapi 不同源，浏览器会做跨域检查。**如果 Strapi 的 CORS 没放行你的前端域名，前端页面会打开但一条梦境都读不到**（控制台报 CORS 错误）。这是上线时最常见的坑。

Strapi 的 CORS 由 `backend/config/middlewares.ts` 控制，它从环境变量 `CORS_ORIGIN` 读取允许的来源（逗号分隔，不配时默认只允许本地 `localhost:3000` 和 `localhost:4173`）：

```ts
// backend/config/middlewares.ts（已内置，无需改动）
{
  name: 'strapi::cors',
  config: {
    origin: env.array('CORS_ORIGIN', ['http://localhost:3000', 'http://localhost:4173']),
  },
}
```

所以你只需设置 `CORS_ORIGIN` 环境变量，**不用改代码**。按部署方式填：

- **Docker 部署**：在根目录 `.env` 里设（`docker-compose.yml` 会注入 backend 容器）
  ```bash
  # 多个域名用逗号分隔，不要带结尾斜杠
  CORS_ORIGIN=https://<用户名>.github.io,https://dream.example.com
  ```
- **本地/裸机跑 Strapi**：在 `backend/.env` 里设同样的 `CORS_ORIGIN`。

填写要点：
- 值是**协议 + 域名（+端口）**，例如 `https://alice.github.io`，不要带路径或结尾 `/`。
- GitHub Pages 的来源是 `https://<用户名>.github.io`（**注意：子路径 `/dream-blog/` 不属于 CORS origin，不要写进去**）。
- 用自定义域名就填自定义域名；Vercel 则填你的 `*.vercel.app` 或绑定的域名。
- 改完 `CORS_ORIGIN` 需重启 Strapi（Docker 下 `docker compose up -d` 重建 backend 容器）才生效。

> 对应地，前端的 `NUXT_PUBLIC_STRAPI_URL` 要指向这台 Strapi 的公网地址。两者是一对：前端知道去哪读（`NUXT_PUBLIC_STRAPI_URL`），Strapi 知道放行谁来读（`CORS_ORIGIN`）。

## 两种运行模式速查

### 模式 A：本地开发（分别启动）
1. `backend/`：（首次自动生成含随机密钥的 `.env`）→ `npm install && npm run develop`
2. `mcp-server/`：`cp .env.example .env` → 填 `MCP_ENDPOINT` / `STRAPI_TOKEN` / `LLM_API_KEY` → `npm run dev`
3. `frontend/`：`cp .env.example .env` → 填 `NUXT_PUBLIC_STRAPI_URL`（本地默认 `http://localhost:1337`）→ `npm run dev`

### 模式 B：云服务器 Docker 部署（后端 + MCP Server）
1. 根目录：`cp .env.example .env` → 在这里填 Strapi 密钥、Postgres 密码、`MCP_ENDPOINT`、`STRAPI_TOKEN`、`LLM_API_KEY`、`CORS_ORIGIN`
2. `docker compose up -d --build`（拉起 Postgres + Strapi + MCP Server）
3. 前端单独走 GitHub Pages / Vercel，把 `NUXT_PUBLIC_STRAPI_URL` 指向云服务器上的 Strapi 公网地址

## 技术栈与版本

| 层 | 选型 |
| --- | --- |
| 后端 | Strapi 5.61（SQLite 开发 / Postgres 生产） |
| MCP Server | TypeScript + `@modelcontextprotocol/sdk` + `ws`（自定义 WebSocket Transport，自动重连） |
| LLM 加工 | OpenAI 兼容接口（可接 OpenAI / 阿里百炼 qwen / 智谱 glm，未配 key 时降级为仅保存原文） |
| 前端 | Nuxt 4（`ssr:false` 静态）+ ECharts 5 + vue-echarts 7 + echarts-wordcloud 2 |

> 图表依赖链有 peer 约束：`echarts-wordcloud@2` 只支持 echarts 5，故前端统一锁定 echarts 5 + vue-echarts 7。

## 本地端到端已验证

- Strapi 内容类型、邀请码注册、设备绑定、所有者过滤均已通过真实 Strapi 集成测试。
- MCP_Server 与 Studio_Service 的单元测试、属性测试与离线 Eval 全部通过。
- 前端类型检查、组件单测与静态构建通过。
- 匿名读权限已按 rollout 流程收回；登录用户通过 JWT 读取自己的数据。

## 前置准备（硬件侧）

开始接入 MCP 前，需登录官方 [xiaozhi.me](https://xiaozhi.me) 控制台，确认存在「MCP 接入点」入口并复制其 WebSocket URL，填入 `mcp-server/.env` 的 `MCP_ENDPOINT`。若官方未开放自定义 MCP 接入点，退路是自建 [`xiaozhi-esp32-server`](https://github.com/xinnan-tech/xiaozhi-esp32-server)，任务结构基本不变，仅接入那一环换成本地插件。

## 下一步（需要你操作）

1. 从 xiaozhi.me 控制台复制 MCP 接入点 URL，填入 `mcp-server/.env`。
2. 在 `mcp-server/.env` 填入 LLM 的 `LLM_API_KEY`（及对应 `LLM_BASE_URL` / `LLM_MODEL`）以启用 AI 加工。
3. `cd mcp-server && npm run dev` 连上接入点，对小智说「帮我记录一个梦……」做真机联调。
4. 生产部署见根目录 `docker-compose.yml`（Postgres + Strapi + MCP Server）与 `.github/workflows/deploy-frontend.yml`（前端 Pages）。

## 部署

- 后端 + MCP Server：根目录 `docker compose up -d --build`（先复制 `.env.example` 为 `.env` 并填值）。
- 前端：推送到 GitHub 触发 Pages 工作流，或在 Vercel 导入、Root 设为 `frontend`、Build `npm run generate`、Output `.output/public`。

## 排错 FAQ（真机联调常见问题）

下列命令中 `http://localhost:1337` 换成你实际的 Strapi 地址，`<TOKEN>` 换成写入用的 API Token。

### 1. MCP Server 启动后连不上接入点

现象：日志停在 `正在连接 MCP 接入点` 后反复 `WebSocket 关闭` / `将在 xxxms 后尝试第 N 次重连`。

排查：
- 确认 `mcp-server/.env`（或 Docker 下根 `.env`）的 `MCP_ENDPOINT` 是从 xiaozhi.me 控制台原样复制的 `wss://.../mcp_endpoint/mcp/?token=...`，**token 查询参数没被截断**。
- 接入点地址是 WebSocket，别用浏览器直接打开测试。
- 控制台里该智能体的接入点可能有有效期或需要刷新，重新复制一次最新地址。

### 2. 连上了，但对小智说话不触发 record_dream

现象：MCP Server 日志有 `MCP 接入点连接成功` / `已注册工具：echo, record_dream, record_entry, confirm_entry, discard_entry`，但说「记录梦境」或记录心情/日记时没反应。

排查：
- 在 xiaozhi.me 控制台点「刷新 MCP 接入状态」，确认工具列表里出现了 `record_dream`。
- 换一句更明确的触发语，例如「帮我记录一个梦，我梦见……」，让大模型更容易命中意图。
- 先用 `echo` 工具验证链路：让小智调用 echo，看 MCP Server 日志是否打印 `echo 工具被调用`。能通就说明接入点转发正常，问题只在意图识别措辞。

### 3. 梦境没写进去（record_dream 报错）

现象：MCP Server 日志出现 `record_dream 写入失败`。

排查 Strapi 是否可写：
```bash
# 应返回 200 和创建的记录
curl -i -X POST "http://localhost:1337/api/dreams" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN>" \
  -d '{"data":{"rawContent":"排错测试"}}'
```
- 返回 `401/403`：Token 错误或没有 `dream.create` 权限 → 重新运行 `backend` 的 `node ./scripts/setup-access.js` 生成 Token，更新到 MCP Server 的环境变量。
- 返回 `400`：字段校验失败 → 确认 `rawContent` 存在。
- 连接被拒 / 超时：`STRAPI_URL` 指向的地址不对或 Strapi 没在跑。

### 4. 前端能打开，但看不到任何梦境

现象：页面显示空状态或加载失败，浏览器控制台有 CORS 或网络错误。

排查：
```bash
# A. 匿名读应被拒绝（说明 revoke-public 已生效，返回 401/403）
curl -s "http://localhost:1337/api/dreams" -o /dev/null -w "%{http_code}\n"

# B. 用登录后的 JWT 读取应返回 200
curl -s -H "Authorization: Bearer <登录拿到的 JWT>" \
  "http://localhost:1337/api/dreams?sort=dreamedAt:desc" -o /dev/null -w "%{http_code}\n"

# C. 模拟前端跨域，确认 CORS 放行（应出现 Access-Control-Allow-Origin）
curl -s -H "Origin: https://<你的前端域名>" "http://localhost:1337/api/dreams" -D - -o /dev/null | grep -i access-control-allow-origin
```
- A 返回 `200`：Public 读权限还在，按 `docs/multi-user-rollout.md` 完成迁移后执行 `--phase=revoke-public`。
- B 返回 `403`：Authenticated 缺少权限 → 运行 `node ./scripts/setup-access.js --phase=grant`。
- C 没有 `Access-Control-Allow-Origin`：`CORS_ORIGIN` 没包含你的前端域名 → 见上文「CORS 配置」。
- 都正常但页面仍空：确认已登录（未登录会被重定向到 `/login`），且 `NUXT_PUBLIC_STRAPI_URL` 指向这台 Strapi。

### 5. 梦境存进去了，但一直是「未命名的梦 / 未加工」

现象：日记流里有记录，但没有标题/摘要，带「未加工」标签。

说明：这是**正常的中间态**——原文已先落库，LLM 加工在后台异步进行，完成后会自动回写并去掉标签，刷新页面即可看到。若长时间不变成已加工：
- 看 MCP Server 日志是否有 `LLM 加工瞬时失败` / `LLM 加工最终失败` / `LLM 请求返回 4xx`。
  - `4xx`（永久失败，不重试）：多半是 `LLM_MODEL` 模型名不对或 `LLM_API_KEY` 无效 → 核对代理商支持的模型名与 key。
  - `fetch failed` / `5xx`（瞬时）：会自动重试；若持续失败，检查代理服务可用性与网络。
- 用内置脚本单独验证 LLM 这一环（不连小智、不写库）：
  ```bash
  cd mcp-server && npx tsx scripts/verify-llm.ts
  ```
- 修好 LLM 配置后**重启 MCP Server 即可**：开机补偿扫描会自动把所有 `aiProcessed=false` 的遗留记录重新排队补做加工。

### 6. 重启 MCP Server 后，之前漏加工的梦境会补上吗

会。MCP Server 连上接入点后会执行一次补偿扫描，日志形如 `补偿扫描：发现 N 条待加工梦境，重新入队`，把 Strapi 里所有 `aiProcessed=false` 的记录重新加工回写。因此 LLM 临时故障期间的记录不会永久丢失加工——原文始终完好，修好配置重启即可补齐。
