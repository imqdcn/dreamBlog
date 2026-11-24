# Implementation Plan: 梦境小屋 UI 改造（dream-hut-ui-redesign）

## Overview

本计划遵循「现有功能优先，设计稿只管视觉」：只改外观、布局与交互细节，不改数据请求、路由路径、权限与文案（Requirement 17）。实现语言为 TypeScript（Nuxt 4 + Vue 3），测试用 vitest、fast-check 与 happy-dom。所有路径相对 `frontend/`。

推进顺序：令牌与全局样式（含旧变量临时别名）→ 图标与纯逻辑 utils → 基础组件 → App shell（`navModel` 驱动侧栏与移动面板）→ 核心页面（日记流、手记、记录弹窗、详情、统计）→ 其余页面 → 清理旧样式 → 功能保真核对 → 最终检查点。

本次不做：删除梦境及后端删除接口、`DREAM_DELETE_ENABLED`、`AppToast`/`useToast`、`useDreamActions`、`useRecordDialog` 全局挂载、记录弹窗三步进度；ECharts 相关依赖全部保留。

## Tasks

- [x] 1. 基础：令牌、全局样式与测试环境
  - [x] 1.1 引入 tokens.css 并调整令牌
    - 在 `nuxt.config.ts` 的 `css` 中先加 `~/assets/css/tokens.css`，再加 `main.css`
    - 按 design.md「令牌层调整」表修改 `tokens.css`：`--atmosphere` 改为仅顶部一层线性渐变（去掉径向渐变与 amber 光斑）；新增 `--atmosphere-h`（桌面 360px、≤768px 为 260px）、`--btn-disabled-bg/fg`、`--overlay`、`--shadow-dialog`、`--shadow-toast`、`--shadow-raised`、`--focus-field-ring`、`--heat-1`、`--tabbar-h`、`--topbar-h`、`--fab-size`、`--fab-lift`；`--gutter` 调整为 16px / 768px 起 32px / 1280px 起 48px；`--state-disabled-opacity` 保留并加注释
    - 删除 `--header-h` 前先 grep 确认无引用
    - 确认 `--emotion-*` 与 `--emotion-*-tint` 八种情绪均已声明
    - _Requirements: 1.1, 1.2, 1.3, 1.5, 1.12, 3.1, 3.2, 3.3, 5.1, 7.1, 7.2, 8.12, 9.2, 9.6, 9.19, 10.8, 10.9, 11.2, 12.10, 12.14_

  - [x] 1.2 重写 main.css 并加入旧变量临时别名
    - 实现 reset、`html/body` 底色与字体、`:focus-visible` 焦点环（2px、偏移 2px、`--teal-400`）、`prefers-reduced-motion` 取消动画
    - 新增页面骨架类（列表页 920px、阅读页 680px）、`.surface`、`.raised`、`.well`、`.dream-surface`（含 `--bar` 色条、悬停变 `--ink-800`/`--ink-600`）、`.eyebrow`、`.page-title`、`.page-meta`，断点统一 768px
    - 顶部保留带 `/* TEMP: 删除于迁移最后一步 */` 注释的旧变量别名块（`--bg`、`--bg-soft`、`--card`、`--card-hover`、`--text`、`--text-dim`、`--accent`、`--accent-2`、`--border`、`--radius`），使未迁移页面仍可显示
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 3.4, 3.5, 3.6, 3.7, 12.14_

  - [x] 1.3 扩展 vitest 配置与测试依赖
    - 安装 devDependencies：`happy-dom`、`@vue/test-utils`、`@vitejs/plugin-vue`
    - `vitest.config.ts` 增加 `plugins: [vue()]`，`include` 扩展到 `app/components/**/*.test.ts`、`app/pages/**/*.test.ts`；组件测试文件顶部用 `// @vitest-environment happy-dom`，原有 node 环境测试不变
    - _Requirements: 15.1_

  - [ ]* 1.4 编写令牌对比度与声明测试
    - 新建 `app/assets/css/tokens.test.ts`，读取 `tokens.css` 解析令牌，计算 WCAG 对比度
    - 断言 `--text-1/2/3` 对 `--ink-850/950`、`--clay-500` 对 `--ink-850` ≥ 4.5，`--border-control` 对 `--ink-850` ≥ 3；断言 `--btn-disabled-*` 等新增令牌存在
    - _Requirements: 1.12, 10.9, 14.1, 14.2_

- [x] 2. 图标与纯逻辑 utils
  - [x] 2.1 安装 Lucide 并实现 AppIcon
    - 安装 `@lucide/vue`；新建 `app/utils/icons.ts`，导出 `ICONS` 映射与 `IconName` 类型，注册需求 1.10、2.5 列出的图标（不注册 `download`）；`swords` 在安装版本缺失或风格不符时改用 `scroll`
    - 新建 `app/components/AppIcon.vue`：`name`、`size`（默认 16）、`label`；无 `label` 时 `aria-hidden="true"`；`stroke="currentColor"`；未知名称开发环境告警并输出空 `svg`
    - _Requirements: 1.9, 1.10, 1.11, 2.6_

  - [x] 2.2 实现情绪映射并改造 EMOTION_META
    - 新建 `app/utils/emotion.ts`：`EMOTION_KEYS`、`resolveEmotion`、`emotionVar`、`emotionTintVar`
    - `app/types/dream.ts` 的 `EMOTION_META.color` 改为 `var(--emotion-*)`，删除硬编码色值；`emotionMeta` 内部改用 `resolveEmotion`，签名不变
    - _Requirements: 5.1, 5.5, 5.6, 5.7, 15.3_

  - [ ]* 2.3 编写属性测试：情绪映射
    - 新建 `app/utils/emotion.test.ts`，fast-check，`numRuns: 100`；另断言 `tokens.css` 中每个 `--emotion-<k>` 与 `-tint` 均有声明
    - **Property 1: 情绪映射总是落入八种之一**
    - **Validates: Requirements 5.1, 5.6, 5.7**

  - [x] 2.4 实现导航模型 navModel / tabModel / isNavActive
    - 新建 `app/utils/nav.ts`：`NAV_ITEMS`（10 项，顺序与图标见 design.md 条目表，含「存档冒险」`swords` 位于「梦境宇宙」之后、「统计」之前）、`RECORD_LINK = '/journal?record=1'`、`navModel(isOwner)`（Visitor 不含管理组，返回 `showRecord` 与 `footer`）、`tabModel(isOwner)`（Owner 五项、Visitor 四项）、`isNavActive`（路径段边界前缀匹配，`/` 仅匹配 `/`）、`activeNavTo`
    - 管理组（助手、设置）`ownerOnly: true`，浏览组与创作组对 Visitor 可见
    - _Requirements: 2.5, 2.6, 2.9, 2.10, 2.11, 2.12, 2.14, 2.15, 2.16, 2.17, 9.3, 9.4, 9.7, 9.9, 9.10, 17.2, 17.3, 17.27_

  - [ ]* 2.5 编写属性测试：导航入口覆盖与可见性
    - 文件 `app/utils/nav-entries.test.ts`；测试内以常量写出改版前全部现有导航入口作为基准
    - **Property 8: 导航入口覆盖现有功能并按身份可见**
    - **Validates: Requirements 2.5, 2.6, 2.9, 2.15, 2.16, 2.17, 9.9, 9.10, 17.2, 17.3, 17.27**

  - [ ]* 2.6 编写属性测试：底栏条目与导航一致
    - 文件 `app/utils/nav-tabs.test.ts`
    - **Property 9: 底栏条目与导航一致**
    - **Validates: Requirements 9.3, 9.4, 17.2**

  - [ ]* 2.7 编写属性测试：当前导航项匹配
    - 文件 `app/utils/nav-active.test.ts`；含 `/stories/<id>`、`/assistant/runs/<id>`、`/dream/<id>`、`/login` 样例
    - **Property 10: 当前导航项互斥且按路径段匹配**
    - **Validates: Requirements 2.11, 2.12, 2.14, 9.7**

  - [x] 2.8 实现梦境格式化函数
    - 新建 `app/utils/dream-format.ts`：`formatDateTime`、`formatMonthDay`、`dreamExcerpt`（把 `index.vue` 内联 `excerpt` 原样搬迁，90 字符截断加「…」）、`formatJournalMeta`、`formatStatsMeta`；均用本地时区，与 `dreamDateKey` 一致
    - 不修改 `utils/excerpt.ts` 与 `aggregate.ts` 的导出
    - _Requirements: 3.7, 4.1, 4.6, 6.3, 8.1, 9.13, 15.3_

  - [ ]* 2.9 编写属性测试：日期格式化
    - 文件 `app/utils/format-date.test.ts`
    - **Property 4: 日期格式化**
    - **Validates: Requirements 4.6, 6.3, 9.13**

  - [ ]* 2.10 编写属性测试：梦境摘要截断
    - 文件 `app/utils/dream-excerpt.test.ts`
    - **Property 5: 梦境摘要截断规则**
    - **Validates: Requirements 4.6, 17.9**

  - [ ]* 2.11 编写属性测试：日记流元信息
    - 文件 `app/utils/format-journal-meta.test.ts`
    - **Property 6: 日记流元信息**
    - **Validates: Requirements 3.7, 4.1**

  - [ ]* 2.12 编写属性测试：统计元信息
    - 文件 `app/utils/format-stats-meta.test.ts`
    - **Property 7: 统计元信息**
    - **Validates: Requirements 8.1**

  - [x] 2.13 实现记录表单与焦点纯函数
    - 新建 `app/utils/record-form.ts`：`DREAM_MAX`、`trimmedLength`、`validateDream`（沿用现有文案「请输入梦的内容」与超长文案）、`counterState`
    - 新建 `app/utils/focus.ts`：`nextFocusIndex(current, total, backwards)`
    - _Requirements: 7.5, 7.6, 7.7, 7.20, 15.3_

  - [ ]* 2.14 编写属性测试：记录表单校验与计数
    - 文件 `app/utils/record-form.test.ts`
    - **Property 2: 记录表单校验与计数**
    - **Validates: Requirements 7.5, 7.6, 7.7, 15.3**

  - [ ]* 2.15 编写属性测试：焦点循环
    - 文件 `app/utils/focus.test.ts`
    - **Property 3: 焦点循环保持在范围内且可逆**
    - **Validates: Requirements 7.20, 14.3**

  - [x] 2.16 实现图表主题与选项构造器
    - 新建 `app/utils/chart-theme.ts`：`CHART_TOKEN_NAMES`、`ChartTokens`、`buildChartTheme`（文字、字体、提示框、坐标轴、网格）
    - 新建 `app/utils/chart-options.ts`：`buildTrendOption`、`buildEmotionBarOption`、`buildWordcloudOption`、`buildCalendarOption`、`keywordStyles`（四档固定配色与字重，替换 `Math.random()`）、`heatLevel`
    - 数据全部来自现有 `emotionTrend`、`countEmotions`、`countKeywords`、`countByDay`，口径不变；颜色只取自 `ChartTokens`，不写十六进制字面量；日历保留整年范围与「日期：N 个梦」提示，格子 12px、间距 3px、三档离散色
    - _Requirements: 8.2, 8.3, 8.6, 8.7, 8.8, 8.9, 8.10, 8.11, 8.12, 8.13, 16.4_

  - [ ]* 2.17 编写属性测试：关键词样式
    - 文件 `app/utils/chart-keywords.test.ts`
    - **Property 11: 关键词样式确定且受限**
    - **Validates: Requirements 8.9, 8.10, 8.11**

  - [ ]* 2.18 编写属性测试：热力档位
    - 文件 `app/utils/chart-heat.test.ts`
    - **Property 12: 热力档位单调**
    - **Validates: Requirements 8.12**

  - [ ]* 2.19 编写属性测试：图表配置只引用令牌
    - 文件 `app/utils/chart-tokens-only.test.ts`
    - **Property 13: 图表配置只引用令牌**
    - **Validates: Requirements 1.2, 5.5, 8.3, 8.7, 8.13, 16.4**

  - [ ]* 2.20 编写属性测试：图表数据口径
    - 文件 `app/utils/chart-data.test.ts`
    - **Property 14: 图表数据口径保持现有**
    - **Validates: Requirements 8.2, 8.6, 8.8, 8.9, 8.12, 17.4, 17.16**

- [x] 3. Checkpoint - 令牌与纯逻辑验证
  - 运行 `vitest run`，确认现有测试与新增测试通过。
  - Ensure all tests pass, ask the user if questions arise.

- [x] 4. 基础组件
  - [x] 4.1 实现 AppButton
    - 新建 `app/components/AppButton.vue`：五种 variant、sm/md/lg（28/36/44）、`icon`、`loading` + `loadingText`（由调用方传入现有进行中文案，标签与加载层叠放，宽度不变）、`disabled`（用 `--btn-disabled-*` 并忽略点击）、`pressed`（`aria-pressed`）、`to`（渲染 `NuxtLink`）、`ariaLabel`
    - 仅图标按钮缺 `ariaLabel` 时开发环境告警；悬停与按下无位移；Primary 悬停 `--paper-050`、按下 `--paper-200`；聚焦环外侧 2px
    - _Requirements: 1.11, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.10, 10.11, 10.12_

  - [x] 4.2 实现 AppTag 并改造 EmotionPill
    - `AppTag.vue`：neutral/accent/warning、md（24px/12px）/sm（20px/11px）、`removable` + `removeLabel` + `remove` 事件，悬停时 `x` 变 `--clay-500`
    - 改造 `EmotionPill.vue`：属性名保持 `emotion`，内部用 `resolveEmotion`；md 24px/12px，sm 22px/11px；使用 `--emotion-*` 与 `-tint`
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.7, 12.1, 12.2, 12.3, 12.4, 12.5, 12.6_

  - [x] 4.3 实现表单控件
    - 新建 `FormField.vue`、`AppInput.vue`、`AppTextarea.vue`、`AppCheckbox.vue`、`AppRadio.vue`
    - 聚焦描边 `--teal-400` + `--focus-field-ring`；`invalid` 设置 `aria-invalid` 与 `--clay-500` 描边，错误行用 14px `circle-alert` + `role="alert"`；禁用态；`AppTextarea` 的 `counter` 由调用方传入；复选 18px 圆角 5、单选 18px
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9_

  - [x] 4.4 实现 EmptyState、ErrorBlock、AppSkeleton、NoticeBar
    - `EmptyState.vue`：32px `sparkles`、标题、说明；仅传 `actionLabel` 时才显示按钮，默认不显示，`action` 事件
    - `ErrorBlock.vue`：`block` 与 `card` 两种；仅 `retryable` 为真时显示 Secondary sm「重试」，`retry` 事件
    - `AppSkeleton.vue`：`--ink-750`，圆角 6px，`pill` 变体，减少动效下静止
    - `NoticeBar.vue`：`--ink-800` 底、12px 圆角、左侧 2px `--clay-500` 色条、16px `circle-alert`、13px 文字、`--shadow-toast`、`role="status"`；不加关闭按钮、自动消失或浮层
    - _Requirements: 3.8, 12.7, 12.8, 12.9, 12.10, 12.11, 12.12, 12.13, 17.8_

  - [ ]* 4.5 编写基础组件示例测试
    - 每个组件单独一个测试文件：`AppButton.test.ts`（variant × size 类名、`disabled`/`loading` 不触发 `click`、缺 `ariaLabel` 告警）、`AppTag.test.ts`（`remove` 事件与 `aria-label`）、`EmotionPill.test.ts`（八种情绪变量）、`FormField.test.ts`（`aria-invalid`、`role="alert"`）、`StateBlocks.test.ts`（`EmptyState` 默认无按钮、`ErrorBlock` 无 `retryable` 时无「重试」、`NoticeBar` 的 `role="status"`）
    - _Requirements: 1.11, 5.1, 10.8, 11.3, 12.5, 12.8, 12.12, 3.8_

- [x] 5. App shell
  - [x] 5.1 实现 BrandMark、AtmosphereLayer 与 useFocusTrap
    - `BrandMark.vue`：圆环描边 `--teal-400`、填充 `rgba(95,179,164,.10)`、中心 6px `--teal-300` 圆点，不使用月亮图标，`aria-hidden`
    - `AtmosphereLayer.vue`：绝对定位、`--atmosphere` 与 `--atmosphere-h`、`pointer-events: none`、`aria-hidden`
    - `app/composables/useFocusTrap.ts`：挂载时记录触发元素并聚焦首个可聚焦元素；Tab 在容器内循环（用 `nextFocusIndex`）；Esc 回调；卸载时若触发元素仍在文档中则还回焦点，已卸载则不抛错
    - _Requirements: 2.2, 2.3, 3.1, 3.2, 7.19, 7.20, 7.21_

  - [x] 5.2 实现 AppSidebar
    - 新建 `AppSidebar.vue`：232px、`#080C10` 底、右侧 1px `--ink-600`；`nav[aria-label="主导航"]`；品牌区链接 `/`；条目全部由 `navModel(isOwner)` 渲染；条目 192×40、圆角 10、18px 图标、14px 文字；当前项样式（`--teal-tint` 底、2×20 左竖线、`--teal-300`、`aria-current="page"`）；悬停 `--ink-800` 无位移；分组标题 12px/500
    - Owner：品牌区下方「记录一场梦」主按钮式 `NuxtLink`，指向 `RECORD_LINK`，不参与高亮；底部「退出小屋」（`log-out`，上方 1px 分隔线），触发 `logout` 事件
    - Visitor：隐藏管理组、记录按钮与退出，底部显示指向 `/login` 的「登录」
    - _Requirements: 2.1, 2.2, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.10, 2.11, 2.12, 2.13, 2.14, 2.15, 2.16, 2.17, 2.18, 2.19, 14.4_

  - [x] 5.3 实现移动端顶栏、底栏与导航面板
    - `MobileTopBar.vue`：56px、品牌名「梦境日记」16px/600 无图标、`menu` 按钮 44×44 `aria-label="打开菜单"` + `aria-expanded`、`menu` 事件
    - `BottomTab.vue`：渲染 `tabModel(isOwner)`；Owner 五项每项 78px，Visitor 四项等分；22px 图标 + 10px 文字；「记录」为 44px 圆形 FAB 高出上沿 24px，链接至 `RECORD_LINK` 并带 `aria-label="记录一场梦"`；「更多」为按钮触发 `more` 事件；当前项 `--teal-300` + 顶部 2×16 指示条；Home 指示条 98×4；底部安全区
    - `MobileNavSheet.vue`：`placement: 'top' | 'bottom'`，内容完全来自 `navModel(isOwner)`（含存档冒险、记录一场梦、退出小屋/登录）；条目高 44px；`role="dialog" aria-modal="true"`，用 `useFocusTrap`；Esc、遮罩（`--overlay`）、路由变化、点击入口后关闭
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10, 9.11, 9.12, 9.18, 14.3, 14.4_

  - [x] 5.4 重写 app.vue 并声明 PageMeta.width
    - 重写 `app/app.vue`：`AtmosphereLayer`、`AppSidebar`、`MobileTopBar`、`BottomTab`、两个 `MobileNavSheet`、主内容区（宽度由 `route.meta.width` 决定，默认 `list`，阅读页 `prose`）、`NoticeBar`（沿用现有 `notice` 来源与显示位置）；`logout` 调用现有 `session.logout()`
    - **不在 app.vue 挂载记录弹窗**，仍由 `journal.vue` 承载
    - 声明 `PageMeta.width`；`/dream/[id]` 与 `/stories/[id]` 设 `width: 'prose'`；断点 768px 用 CSS 切换，不用 JS 判断；删除旧顶栏导航与 720px 断点样式
    - _Requirements: 2.1, 3.4, 3.5, 3.8, 9.1, 9.2, 9.19, 17.8, 15.4_

  - [ ]* 5.5 编写 App shell 组件测试
    - 文件 `AppSidebar.test.ts`、`BottomTab.test.ts`、`MobileNavSheet.test.ts`：Owner 与 Visitor 的条目数量；`aria-label="主导航"`；存档冒险位于「梦境宇宙」与「统计」之间；「记录一场梦」链接为 `/journal?record=1` 且无 `aria-current`；底栏 Owner 五项、Visitor 四项；面板 Esc 关闭且焦点回到触发元素
    - _Requirements: 2.5, 2.6, 2.10, 2.16, 9.3, 9.4, 9.10, 14.4_

- [x] 6. Checkpoint - 基础组件与 App shell 验证
  - 运行 `vitest run`、`nuxt typecheck`，确认页面能启动且各路由正常显示。
  - Ensure all tests pass, ask the user if questions arise.

- [x] 7. 核心页面：日记流、手记、记录弹窗、详情、统计
  - [x] 7.1 实现 DreamCard 并改造日记流页面 index.vue
    - 新建 `DreamCard.vue`（只读展示，根元素为指向 `/dream/${documentId ?? id}` 的单一 `NuxtLink`）与 `DreamCardSkeleton.vue`；桌面默认高 192、3px 情绪色条（60%）、元信息行（`EmotionPill`、日期、`AppTag warning sm`「未加工」）、标题 18px 单行省略、摘要 2 行、底部行（最多 5 个关键词 + 非聚焦「详情」提示）；**不渲染「读一读原梦」与「珍藏」**
    - 移动端（≤768px）高 176、圆角 14、`EmotionPill sm`、日期 MM-DD、标题 17px、摘要单行；日期与「共 N 场梦」用 CSS 切换两个 `span`
    - `index.vue`：标题「日记流」+ `formatJournalMeta` 元信息（空时不渲染）；纵向列表间距 16；加载 3 张骨架并保留「正在加载梦境…」；失败 `ErrorBlock block`（沿用现有文案，无重试）；空状态沿用现有文案、去掉月亮表情、无按钮；内联日期与摘录函数改用 `dream-format.ts`
    - _Requirements: 3.6, 3.7, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.10, 4.11, 4.12, 4.13, 4.14, 9.13, 9.14, 9.16, 17.9, 1.13_

  - [x] 7.2 改造梦境手记页 journal.vue、JournalDreamCard 与 StoryComposer
    - `journal.vue`：保留全部脚本（`selection`、`createdStories`、`showRecord`、`?record=1` 监听并在关闭后移除 query、Studio 健康探测、`@saved="refresh()"`）；模板换为 `.page-title`、「记录一场梦」`AppButton primary`（Studio 不可用时禁用并保留「服务暂不可用」提示）；新故事置顶区用 `.surface`
    - `JournalDreamCard.vue`：脚本逻辑（读一读原梦、标签增删与校验、珍藏、各 busy/error 状态）原样保留，不提取新 composable；模板改为 `.dream-surface` + `EmotionPill` + `AppTag`（编辑模式 `removable`，`removeLabel` 沿用「移除 Tag …」）+ `AppCheckbox`「作为故事灵感」（已选满 5 条时禁用其余）；底部文字操作行「读一读原梦」「详情」「编辑标签 / 完成」「★ 已珍藏 / ☆ 珍藏」13px `--teal-400`、间距 16px，已珍藏用 `--amber-300`，移动端允许换行；原梦展开区用 `.well` 纯文本渲染；行内错误用 `ErrorBlock card`，无重试
    - `StoryComposer.vue`：保留脚本，面板 `.surface`，风格单选 `AppRadio`，「开始创作并收藏」primary、「清空选择」secondary，生成中用 `loading` 与现有文案，错误提示文案不变
    - 加载中、失败、空状态沿用现有文案
    - _Requirements: 7.22, 9.15, 9.17, 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 17.10, 17.11, 17.12, 12.13, 16.3_

  - [x] 7.3 改造记录弹窗 RecordDreamDialog.vue
    - 保留脚本逻辑：`phase` 状态机（`idle/submitting/pending/done/failed/timeout`）、`submit`、`retry`、2 秒轮询最长 60 秒、`close` 停止轮询、两次 `saved` 触发；仅把校验与计数改为调用 `validateDream` 与 `counterState`
    - 视觉：`Teleport to="body"`；560 宽、`--ink-850` 底、1px `--ink-600`、圆角 20、内边距 24、`--shadow-dialog`、无 `--inner-hi`；遮罩 `--overlay`；右上 20px `x` 关闭按钮（`aria-label="关闭"`）；512×240 `AppTextarea`；计数「N / 10000」，超限 `--clay-500`；「取消」Secondary lg、「保存」Primary lg（`loadingText="保存中…"`）；超长时保存按钮**不禁用**，仅 `submitting` 或 Studio 不可用时禁用
    - 状态文案沿用现有：pending 带 10px 空心环 + `role="status"`；done 带 16px `circle-check`（去掉 ✨）；failed 带 16px `circle-alert` + 「重试加工」；timeout；pending 及之后只显示「关闭」（failed 另含「重试加工」），**不做三步进度、预计时长、已用时、进度条**
    - 接入 `useFocusTrap`：`role="dialog" aria-modal="true"`，打开聚焦输入框，Esc 等同「取消」，Tab 循环，关闭还焦点；打开期间 `body` 禁滚动；点击遮罩、取消、关闭均停止轮询；创建失败回到 idle 并保留文本
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 7.11, 7.12, 7.13, 7.14, 7.15, 7.16, 7.17, 7.18, 7.19, 7.20, 7.21, 7.22, 17.15, 16.7_

  - [x] 7.4 改造梦境详情页 dream/[id].vue
    - `definePageMeta({ width: 'prose' })`；返回链接（16px `arrow-left` + 现有文字「返回日记流」，指向 `/`）、38px 标题（最多 2 行，保留现有标签）、元信息行（`EmotionPill`、`formatDateTime`、仅在清晰度为数值时显示 `AppTag neutral sm`「清晰度 N/5」）、摘要（16px、行高 1.8）、关键词（`.eyebrow` + 中性标签）、原始口述（`.eyebrow` + `.well`，15px、行高 1.8，纯文本）
    - **不增加「珍藏」「编辑标签」「删除」**；Owner 与 Visitor 内容相同
    - 加载中「加载中…」+ 三段骨架；不存在或失败显示 `ErrorBlock block`「未找到这条梦境。」并保留返回链接，无重试
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 17.13, 17.14_

  - [ ]* 7.5 编写记录弹窗组件测试
    - 文件 `RecordDreamDialog.test.ts`：mock `useStudio` 与假定时器；超长或全空白提交显示现有错误文案且不发请求；超长时保存按钮不禁用；pending、done、failed、timeout 四种文案；pending 阶段只有「关闭」，failed 另有「重试加工」；不存在三步进度元素；Esc、遮罩、取消均停止轮询并关闭；打开后焦点在输入框；Tab 在容器内循环；关闭后焦点还给触发元素
    - _Requirements: 7.6, 7.7, 7.10, 7.14, 7.17, 7.18, 7.19, 7.20, 7.21, 16.7_

  - [ ]* 7.6 编写卡片与手记页测试
    - 文件 `DreamCard.test.ts`：整卡是指向 `/dream/<id>` 的单一链接；不含「读一读原梦」与「珍藏」；「未加工」仅在未加工时出现；最多 5 个关键词
    - 文件 `JournalDreamCard.test.ts`：Owner 与 Visitor 的操作可见性；「★ 已珍藏」文案；已选满 5 条时勾选框禁用；点击「读一读原梦」展开
    - 文件 `journal.test.ts`：Owner 且 `?record=1` 时打开弹窗、关闭后 query 被移除；Visitor 不打开
    - _Requirements: 4.8, 4.9, 7.22, 13.4, 13.5, 17.10, 17.12_

  - [x] 7.7 实现 useChartTokens 并给 BaseChart 注册主题
    - 新建 `app/composables/useChartTokens.ts`：客户端用 `getComputedStyle` 读取 `CHART_TOKEN_NAMES` 的值，缺失令牌返回空串并在开发环境告警
    - 改造 `BaseChart.client.vue`：首次加载时 `registerTheme('dream-hut', buildChartTheme(tokens))`，`<VChart theme="dream-hut">` 取代 `theme="dark"`；保留 `option` 与 `minWidth` 接口；ECharts 三个依赖保持不动
    - _Requirements: 8.3, 8.13, 1.2_

  - [x] 7.8 实现 ChartCard 并改造统计页 stats.vue
    - 新建 `ChartCard.vue`（`title`；448 宽、`--ink-850` 底、`--ink-700` 描边、圆角 16、内边距 20、标题 18px/600、绘图区高 220，不加副标题）
    - `stats.vue`：标题「统计」+ `formatStatsMeta` 元信息；920px 内两列（448、间距 24），≤768px 单列；四张图用 `build*Option` 构造，顺序为趋势、分布、词云、日历，标题沿用现有「情绪趋势」「情绪分布」「关键词云」「梦境日历」；日历图放在卡片内 `overflow-x: auto` 的容器内并设 `BaseChart` 的 `minWidth` 约 840px，页面本身不出现横向滚动条
    - 加载中沿用「正在统计…」+ 四张骨架卡；空状态沿用现有文案、去掉月亮表情、无按钮；**不加错误状态、重试与脚注**
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 8.10, 8.11, 8.12, 8.13, 8.14, 8.15, 8.16, 14.6, 17.16_

- [x] 8. Checkpoint - 核心页面验证
  - 运行 `vitest run`、`nuxt typecheck`、`nuxt build`，对照 `design/preview/01-journal.png` 至 `06-components.png` 在 1440×1024 与 390×844 下做视觉检查。
  - Ensure all tests pass, ask the user if questions arise.

- [x] 9. 其余页面套用统一风格
  - [x] 9.1 改造 /favorites
    - 卡片用 `.dream-surface`，内容保持情绪、日期、标题、摘要与详情链接；Owner 的「取消珍藏」用 Secondary sm，处理中文案沿用；加载、失败、空状态与操作失败提示沿用文案（失败用 `ErrorBlock`，无重试）
    - _Requirements: 13.1, 13.2, 13.3, 13.9, 17.19_

  - [x] 9.2 改造 /calendar 与 /universe
    - `calendar.vue`：七列网格；有梦日期 `--teal-tint` 底与 `--teal-300` 数量标注，选中日期 `--teal-400` 描边，无梦日期 `--ink-850` 底、`--text-3` 且不可点击；月份切换 Secondary sm 带 `aria-label`；失败态 `ErrorBlock retryable`；移动端单元格不小于 44×44
    - `universe.vue`：画布 `--ink-900`；普通节点 `--teal-300`、选中 `--teal-400`、连线 `--ink-600` 至 `--teal-400` 随相关度；节点文字 12px `--text-2`；选中信息 `.surface`；节点保留 Enter/空格选中；关系图按容器宽度缩放；失败带「重试」
    - _Requirements: 9.17, 13.1, 13.2, 13.3, 13.7, 13.8, 14.3, 17.17, 17.18_

  - [x] 9.3 改造 /stories 与 /stories/[id]
    - 列表卡片 `.dream-surface`，Owner 的「删除」`AppButton danger sm`（处理中文案沿用），部分加载失败提示与「重试」保留；详情 `prose` 宽度、正文 16px/行高 1.8、来源梦境列表（缺失显示「该梦已不存在」）、返回链接用 `arrow-left`、Owner 的「删除故事」`AppButton danger`
    - _Requirements: 13.1, 13.2, 13.3, 13.9, 17.20, 17.21_

  - [x] 9.4 改造 /assistant、/assistant/runs、/assistant/runs/[runId]
    - 提问输入用 `AppTextarea`（最多 500 字），「提问」primary、「取消」secondary；进度与工具状态、回答、终止原因（`AppTag`）与「回答可能不完整」提示、步数与 token、Trace 折叠区用 `.surface` 与 `.well`（Trace 用 `--font-mono`）；运行列表卡片用 `.dream-surface` 排版，分页按钮 Secondary sm；Visitor 提示保留
    - _Requirements: 13.1, 13.2, 13.3, 13.9, 13.10, 17.22, 17.23_

  - [x] 9.5 改造 /settings、/login、/archive
    - `settings.vue`：`.surface` 分区；连通状态点（`--sage-400`、`--clay-500`、`--text-3`）旁始终带文字；「重新检测」Secondary；未登录跳转 `/login` 不变
    - `login.vue`：居中 `.surface` 卡片（宽 ≤ 400px），`FormField` + `AppInput lg`（最长 128），`AppButton primary lg`，各类错误走 `FormField` error 行；成功后跳转 `/`
    - `archive.vue`：居中 `.surface` 空状态卡片，`swords`（或 `scroll`）图标、`AppTag warning md`「即将推出」、说明文字与返回首页链接，不发起请求
    - _Requirements: 13.1, 13.2, 13.3, 13.10, 13.11, 17.24, 17.25, 17.26_

- [x] 10. 清理旧样式
  - [x] 10.1 删除旧变量别名与废弃全局类
    - 删除 `main.css` 的临时别名块，以及 `.card`、`.dream-card*`、`.emotion-pill`、`.tag`、`.chart-box`、`.chart`、`.raw-block`、`.back-link`、`.section-label`、`.site-header`、`.nav` 等；逐个 grep 确认无引用后再删
    - 运行 `grep -rE "var\(--(bg|bg-soft|card|card-hover|text|text-dim|accent|accent-2|border|radius)\)" app`，结果必须为空
    - 不修改 `package.json` 中的 `echarts`、`echarts-wordcloud`、`vue-echarts`
    - _Requirements: 1.4, 1.5, 13.3_

- [x] 11. 功能保真核对
  - [x] 11.1 按 Requirement 17 逐页核对并修补遗漏
    - 对照 Requirement 17 清单，逐页检查（Owner 与 Visitor 各一遍）：路由路径不变；Sidebar、顶部菜单面板、底部更多面板均可到达 `/`、`/calendar`、`/universe`、`/archive`、`/stats`、`/journal`、`/stories`、`/favorites`、`/assistant`、`/settings`、`/login`；Visitor 的「登录」与 Owner 的「退出小屋」「记录一场梦」存在；每页的操作按钮（读一读原梦、编辑标签、珍藏/取消珍藏、作为故事灵感、故事创作、删除故事、月份切换、节点选择、提问/取消、分页、重新检测等）、加载中/失败/空状态文案与权限可见性与改版前一致
    - 发现遗漏或文案偏差时就地修补；确认未引入设计稿独有元素（详情页操作区、导出按钮、三步进度、浮层 Toast、新增重试按钮、统计脚注等）
    - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 17.7, 17.8, 17.9, 17.10, 17.11, 17.12, 17.13, 17.14, 17.15, 17.16, 17.17, 17.18, 17.19, 17.20, 17.21, 17.22, 17.23, 17.24, 17.25, 17.26, 17.27, 15.4, 15.5, 16.7_

  - [ ]* 11.2 编写功能保真自动化测试
    - 新建 `app/fidelity.test.ts`：扫描 `app/pages` 得到全部路由，断言 `/archive` 之外每个导航路由出现在 `navModel(true)` 中，`/archive` 也在其中；Visitor 的入口集合恰为 Owner 去掉助手与设置；断言页面目录下的路由文件集合与改版前一致（以测试内常量为准）；断言 `/dream/[id]` 页面文件不含「珍藏」「删除」操作文案
    - _Requirements: 2.5, 2.9, 2.16, 6.7, 17.1, 17.2, 17.3, 17.14_

- [ ] 12. 最终检查点 - 回归验证
  - 运行 `vitest run`（含现有测试：`aggregate`、`calendar`、`question`、`useStudio`、`useAgentRun`）、`nuxt typecheck`、`nuxt build`
  - 在 480、768、1024、1280 四个宽度下确认无横向滚动条（统计页日历卡片内部滚动不算）
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- 带 `*` 的子任务是可选的，可跳过以加快 MVP；核心实现任务不可跳过。其中 7.5 为记录弹窗的焦点与状态回归保护，建议保留。
- 每个任务引用具体的需求条款，便于追溯；Requirement 17（功能保真）与其他需求冲突时以 17 为准。
- 14 个属性测试各对应 design.md 的一条 Correctness Property，使用 fast-check，`numRuns` 不少于 100，并在测试上方注释 `Feature: dream-hut-ui-redesign, Property N: 标题`；每个属性测试使用独立文件，不会被并行任务同时写入。
- 记录弹窗继续由 `/journal` 承载，保留 `?record=1`；侧栏、底栏与面板中的「记录一场梦」都只是指向 `/journal?record=1` 的链接。
- 侧栏、顶部菜单面板、底部更多面板都只消费 `navModel(isOwner)`，不得各自维护条目。
- 统计页保留 ECharts，通过 `registerTheme('dream-hut')` 与选项构造器对齐视觉；词云配色固定，不再随机。

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3"] },
    { "id": 2, "tasks": ["1.4", "2.1", "2.2", "2.8", "2.13"] },
    { "id": 3, "tasks": ["2.3", "2.4", "2.9", "2.10", "2.11", "2.12", "2.14", "2.15", "2.16"] },
    { "id": 4, "tasks": ["2.5", "2.6", "2.7", "2.17", "2.18", "2.19", "2.20"] },
    { "id": 5, "tasks": ["3"] },
    { "id": 6, "tasks": ["4.1", "4.2", "4.3", "4.4", "5.1"] },
    { "id": 7, "tasks": ["4.5", "5.2", "5.3"] },
    { "id": 8, "tasks": ["5.4"] },
    { "id": 9, "tasks": ["5.5"] },
    { "id": 10, "tasks": ["6"] },
    { "id": 11, "tasks": ["7.1", "7.2", "7.3", "7.4", "7.7"] },
    { "id": 12, "tasks": ["7.5", "7.6", "7.8"] },
    { "id": 13, "tasks": ["8"] },
    { "id": 14, "tasks": ["9.1", "9.2", "9.3", "9.4", "9.5"] },
    { "id": 15, "tasks": ["10.1"] },
    { "id": 16, "tasks": ["11.1"] },
    { "id": 17, "tasks": ["11.2"] },
    { "id": 18, "tasks": ["12"] }
  ]
}
```
