# Frontend · Nuxt

梦境 / 心情 / 日记的日记流与统计可视化，以及基于自己记录的 Dream_Agent 分析助手。纯静态站点（`ssr: false`），登录后携带 JWT 访问 Backend 与 Studio_Service。

## 页面

- `/`：日记流（按时间倒序，类型/情绪标签、摘要、关键词，支持全部/梦境/心情/日记过滤）
- `/login`、`/register`：用户名 + 口令登录；邀请码注册
- `/journal`：记录入口（类型选择、语音输入、待确认区）
- `/settings`：设备接入点绑定、加工额度、修改口令
- `/calendar`、`/stats`、`/universe`：日历、统计（情绪趋势/分布、词云、热力图）与梦境宇宙，均支持按类型筛选
- `/assistant`：Dream_Agent 分析助手（自然语言提问，工具检索/趋势/相似度）
- `/assistant/runs`、`/assistant/runs/:runId`：历史运行列表与 Trace 详情
- `/dream/:id`：记录详情（全文、关键词、原始口述）

## 技术栈

- Nuxt 4（源码在 `app/` 目录）
- ECharts 5 + vue-echarts 7 + echarts-wordcloud 2（图表与词云）

## 本地启动

```bash
npm install
cp .env.example .env   # 填写 NUXT_PUBLIC_STRAPI_URL
npm run dev            # http://localhost:3000
```

## 环境变量

- `NUXT_PUBLIC_STRAPI_URL`：Strapi 公开读取地址。
- `NUXT_APP_BASE_URL`：GitHub Pages 子路径部署时设置，例如 `/dream-blog/`。

## 测试与构建

```bash
npm test             # 聚合函数单测
npm run generate     # 生成静态站点到 .output/public/
```

## 部署

### Vercel
导入仓库，设 Root Directory 为 `frontend`，Build Command `npm run generate`，Output Directory `.output/public`。
在环境变量里设 `NUXT_PUBLIC_STRAPI_URL` 为线上 Strapi 地址。

### GitHub Pages
仓库已内置工作流 `.github/workflows/deploy-frontend.yml`，推送到默认分支后自动构建并发布。
需在仓库 Settings → Secrets and variables → Actions 配置：
- 变量 `NUXT_PUBLIC_STRAPI_URL`：线上 Strapi 地址
- 变量 `NUXT_APP_BASE_URL`：若部署在 `https://<user>.github.io/<repo>/`，设为 `/<repo>/`

部署后记得把前端域名加入 Strapi 的 `CORS_ORIGIN`。
