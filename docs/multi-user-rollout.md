# 多用户上线顺序与回滚

本文件对应 `multi-entry-multi-user` 需求 6.8、17.6。顺序不可调整：先备份，再创建 Legacy_Owner，再迁移存量归属，确认无主记录为 0 之后才撤销 Public 读权限，最后开放邀请码注册。

## 0. 备份

1. 停止写入（停止 MCP_Server 与 Studio_Service，或进入维护窗口）。
2. 备份数据库：
   ```bash
   # SQLite
   cp backend/.tmp/data.db backup-$(date +%Y%m%d-%H%M).db
   # Postgres
   pg_dump "$DATABASE_URL" > backup-$(date +%Y%m%d-%H%M).sql
   ```
3. 记录当前镜像版本与 `.env`（不含取值），便于回滚。

**检查点**：备份文件存在且大小合理。

## 1. 部署新版 Backend 并授予权限（grant）

```bash
cd backend
node ./scripts/setup-access.js --phase=grant
```

grant 阶段会关闭 `allow_register`、为 Authenticated 授予 Entry 与 Story 的读写权限、为两个服务 Token 追加所需权限、清除 Public 上残留的账号相关权限，且**不向 Public 添加任何 Entry/Story 权限**。脚本可重复执行，权限记录不会重复。

**检查点**：Admin 后台中 Authenticated 的权限与脚本输出一致；Public 没有 dream/story 权限。

## 2. 创建 Legacy_Owner

```bash
node ./scripts/create-invite-code.js --username legacy-owner
# 或用 Admin 后台创建用户，再设置 LEGACY_OWNER_USERNAME
```

把用户名写入 Backend / MCP_Server / Studio_Service 的 `LEGACY_OWNER_USERNAME`。

**检查点**：`/api/users?filters[username][$eq]=<名字>` 能查到该用户。

## 3. 迁移存量记录归属

先只统计、不写入：

```bash
cd backend
node ./scripts/migrate-legacy-owner.js <legacy-owner-username>
```

确认各类型待处理数量合理后再执行：

```bash
node ./scripts/migrate-legacy-owner.js <legacy-owner-username> --confirm
```

脚本逐条独立写入：失败会输出失败记录标识并以非零退出码结束，已迁移记录不回滚；可重复执行，已迁移记录会被跳过。同时为未设置的 Entry 补写 `entryType=dream` 与 `status=confirmed`。

**检查点**：再次运行不带 `--confirm` 时各类待处理数量为 0。

## 4. 撤销 Public 读权限

```bash
node ./scripts/setup-access.js --phase=revoke-public
```

仍存在无主记录时脚本会拒绝执行并非零退出。**这是最后的安全闸门，不要绕过。**

**检查点**：匿名请求 `GET /api/dreams` 返回 401/403。

## 5. 开放邀请码注册

1. 确认 `DEVICE_ENDPOINT_ENC_KEY`、`MCP_SERVICE_TOKEN`、`STUDIO_SERVICE_TOKEN`、`STUDIO_BACKEND_JWT_SECRET` 已在对应服务配置。
2. 部署新版 MCP_Server（开始轮询设备绑定）与 Studio_Service（要求 JWT）。
3. 生成邀请码并分发给用户：`node backend/scripts/create-invite-code.js`。
4. 部署新版 Frontend（登录/注册/类型过滤/待确认区）。

**检查点**：新用户可用邀请码注册并手动记录；旧用户用原口令走 `LEGACY_PASSPHRASE_LOGIN` 过渡。

## 6. 过渡期与关闭兼容登录

- `LEGACY_PASSPHRASE_LOGIN=true` 时，旧口令登录会签发属于 Legacy_Owner 的 12 小时会话，启动日志会输出警告（不含口令取值）。
- 所有用户完成迁移后，将 `LEGACY_PASSPHRASE_LOGIN` 改为 `false` 并重启 Studio_Service，`/v1/auth/legacy-login` 返回 404。

## 7. 日常运维

### 账号与口令

- 前台用户与 Strapi 后台管理员是两套账号，口令互不相通；前台没有“管理员”角色，所有用户只能访问自己的数据。
- 重置某个前台用户的口令（会同时使旧 JWT 失效）：

  ```bash
  cd backend
  NEW_PASSWORD='至少12位' node ./scripts/reset-user-password.js <username>
  ```

- `legacy-owner` 的口令在迁移后由部署者用上面的脚本设置；它只是普通前台用户，用来查看迁移过来的存量记录。

### 邀请码

- 生成权限属于“能执行 backend 脚本的人”和 Strapi 后台管理员；前台用户没有生成入口。
- 生成命令：

  ```bash
  cd backend
  node ./scripts/create-invite-code.js            # 默认 7 天
  node ./scripts/create-invite-code.js --days=1
  node ./scripts/create-invite-code.js --hours=12

  # Docker Compose
  docker compose exec backend node ./scripts/create-invite-code.js --days=7
  ```

- 一次性，注册成功后写入 `usedAt`；`code` 为 private 字段，API 不返回，只在脚本输出中显示一次。
- 未使用但需要作废：在 Strapi 后台给该条记录填写 `usedAt`，或删除该记录。
- 匿名注册接口已关闭；新用户必须通过 `/register` 或 `POST /api/invite-register` 携带有效邀请码。

### 配置变更后的重启

- 修改 `studio-service/.env`（尤其是 `STUDIO_BACKEND_JWT_SECRET`，必须等于 Backend 的 `JWT_SECRET`）后，需要重新构建并重启：

  ```bash
  cd studio-service
  npm run build
  npm run start
  ```

- Backend 修改 `.env` 后同样需要重启 Strapi 进程；旧进程不会热加载。
- 权限脚本（grant / revoke-public）写入的是数据库，不需要重启，但正在运行的服务会立即按新权限鉴权。

### 完成后自检

```bash
# 匿名读应为 401/403
curl -i http://localhost:1337/api/dreams

# 匿名注册应被拒绝
curl -i -X POST http://localhost:1337/api/auth/local/register \
  -H 'content-type: application/json' \
  -d '{"username":"x","email":"x@x.invalid","password":"123456789012"}'

# 用 legacy-owner 登录后应能看到迁移的记录数
curl -s -X POST http://localhost:8787/v1/auth/login \
  -H 'content-type: application/json' \
  -d '{"username":"legacy-owner","password":"<你的口令>"}'
```

## 回滚

| 步骤 | 回滚办法 |
| --- | --- |
| 任意阶段 | 停服后恢复备份数据库；恢复旧镜像版本 |
| 已撤销 Public 读权限 | 在 Admin 后台重新为 Public 勾选 dream/story 的 find、findOne（或恢复备份） |
| 已开放注册 | 在 Admin 后台关闭 `allow_register`，并停用已发出的邀请码 |
| 迁移脚本写入了错误归属 | 脚本可重复执行但不会回滚；从备份恢复后重跑 |
| 兼容登录异常 | 将 `LEGACY_PASSPHRASE_LOGIN` 设为 `false` 并重启，旧口令入口即关闭 |

> 所有密文与令牌只通过环境变量注入；不要把接入点、JWT_SECRET 或服务令牌写进日志、工单或聊天记录。
