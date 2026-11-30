# Design Document

## Overview

本设计把 `frontend/`（Nuxt 4，`ssr: false` 的纯静态 SPA）的界面改造为设计稿 `design/dream-hut.pen` 的「夜深 · 晨光」深色单主题。改造范围是视觉与布局。数据接口、路由路径、业务逻辑以及 `composables/`、`utils/` 中现有公共函数的签名保持不变（需求 15.3、17）。

本版设计遵循需求中的**现有功能优先原则**：设计稿只提供颜色、字体、间距、圆角、阴影、图标、组件外观与布局气质；设计稿有而现有代码没有的功能不新增，现有代码有而设计稿没有的功能一律保留并按设计稿视觉语言补画。

设计主线有四条：

1. **令牌先行。** `tokens.css` 是色值与尺寸的唯一来源，本文「令牌层调整」一节列出新增与修改项。
2. **用一套小而固定的展示组件取代全局 class。** 现有 `main.css` 里带渐变与旧变量的 `.card`、`.tag`、`.emotion-pill`、`.dream-card` 等被 `AppButton`、`AppTag`、`EmotionPill` 与一组共享卡片面样式取代。组件只管外观，不引入新的业务逻辑。
3. **现有逻辑原地保留。** 记录弹窗继续由 `/journal` 承载，请求与轮询代码不动；`/` 的日记流卡片仍是整卡链接；读一读原梦、珍藏、标签编辑等逻辑继续留在 `JournalDreamCard`。
4. **把可测的逻辑抽成纯函数。** 导航模型、情绪映射、日期与摘要格式化、记录表单校验、图表选项构造放进 `app/utils/`，用 vitest 与 fast-check 测试。

### 现有代码盘点（影响设计的事实）

| 事实 | 来源 | 设计影响 |
| --- | --- | --- |
| `nuxt.config.ts` 的 `css` 只有 `main.css`，没有引入 `tokens.css` | `nuxt.config.ts` | 第一步补上 `~/assets/css/tokens.css`，顺序在 `main.css` 之前（需求 1.1） |
| `app.vue` 的侧栏宽 200px，移动端（≤720px）只是纵向堆叠；浏览组含 `/`、`/journal`、`/favorites`、`/calendar`、`/universe`、`/archive`、`/stats`，`/stories` 单独成组，Owner 组含助手、记录一场梦、设置、退出 | `app.vue` | 需求 2.5 重新分组为浏览 / 创作 / 管理三组，Visitor 与 Owner 都能看到浏览组与创作组（含 `/journal`、`/favorites`、`/stories`），仅管理组与记录入口为 Owner 专属，与现有可见性一致 |
| 「记录一场梦」是指向 `/journal?record=1` 的 `NuxtLink`，不显示高亮 | `app.vue` | 侧栏、底栏浮动按钮、移动面板都沿用该链接 |
| `RecordDreamDialog` 由 `journal.vue` 内部以 `showRecord` 挂载，`?record=1` 与页面按钮两种方式打开，关闭时移除 query；保存后 `@saved="refresh()"` | `journal.vue`、`RecordDreamDialog.vue` | 保持由 `/journal` 承载（需求 7.22），不做全局挂载 |
| `RecordDreamDialog` 目前没有 Esc 关闭、焦点陷阱与焦点恢复 | `RecordDreamDialog.vue` | 需求 7.19–7.21 新增这三项，用 `useFocusTrap` 在组件内实现 |
| `/`（`index.vue`）整卡是 `NuxtLink`，只显示情绪、日期、未加工、标题、摘要、最多 5 个关键词，没有「读一读原梦」与「珍藏」 | `index.vue` | `/` 的新卡片保持整卡链接，不新增操作（需求 4.8、4.9） |
| `JournalDreamCard` 已有勾选、标签编辑、读一读原梦、珍藏与各行内错误；按钮文案含「★ 已珍藏」「☆ 珍藏」 | `JournalDreamCard.vue` | 保留其脚本，只改模板外观；不提取新 composable |
| `/dream/[id]` 没有 Owner 操作，Studio 没有删除梦境的接口 | `dream/[id].vue`、需求 6.7 | 详情页不新增任何操作，也不涉及后端 |
| `stats.vue` 用 `BaseChart.client.vue`（ECharts + echarts-wordcloud + vue-echarts，`theme="dark"`）绘制四张图；词云颜色用 `Math.random()` | `stats.vue`、`BaseChart.client.vue` | 保留 ECharts，通过注册主题与配色配置做视觉对齐；词云改为确定性配色 |
| `emotionMeta` 与 `EMOTION_META` 在 `types/dream.ts`，含旧十六进制色值，仅七种情绪加兜底「未知」 | `types/dream.ts` | 色值改为令牌引用，函数签名不变 |
| 通知条 `notice` 只会是「服务暂不可用」或「登录已失效，请重新登录」两条错误类文案 | `useStudio.ts` | 通知条只需错误视觉，不做成功变体，不做浮层 Toast |
| 页面标题标签不一致：多数用 `h2`，设置、登录、存档、详情用 `h1` | `pages/*` | 保留现有标签，仅统一样式类 |
| 现有 vitest 只包含 `app/utils/**/*.test.ts` 与 `app/composables/**/*.test.ts`，环境为 node | `vitest.config.ts` | 扩展 include，并为组件测试引入 happy-dom 与 `@vue/test-utils` |
| 已有 `fast-check@4.10.2`、`vitest@^3.2` | `package.json` | 直接用于属性测试 |
| `aggregate.ts` 已提供 `countEmotions`（跳过无情绪的梦）、`countKeywords`（默认上限 60）、`countByDay`、`emotionTrend`、`dreamDateKey` | `utils/aggregate.ts` | 图表选项在其输出之上构建，不改动这些函数 |

### 已决定事项

上一版设计列出的三个开放问题已由新需求回答，不再保留为开放问题。

| 事项 | 决定 | 依据 |
| --- | --- | --- |
| 详情页的删除、编辑标签、珍藏 | 不实现，也不增加 `DREAM_DELETE_ENABLED` 常量或后端接口 | 需求 6.7、17.14 |
| Visitor 侧栏的创作组 | Visitor 与 Owner 一样看到浏览组与创作组全部条目，只隐藏管理组、记录按钮与退出 | 需求 2.15、2.16 |
| Visitor 底栏 | 四项：日记流、日历、故事、更多 | 需求 9.4 |
| 记录弹窗的挂载位置 | 继续由 `/journal` 承载，不使用全局状态 | 需求 7.22 |
| 统计图表实现方式 | 保留 ECharts，通过主题与配色配置对齐视觉 | 需求 8.3，取舍见「统计页」 |
| 存档冒险入口 | 保留在侧栏浏览组与移动面板，图标 `swords`，页面仍可直链访问 | 需求 2.5、2.6 |

## Architecture

### 分层

```mermaid
flowchart TB
  subgraph Tokens["令牌与全局样式"]
    T[tokens.css] --> M[main.css<br/>reset / 页面骨架 / 卡片面 / 焦点 / 减少动效]
  end
  subgraph Pure["纯逻辑 utils（可属性测试）"]
    U1[emotion.ts]
    U2[nav.ts]
    U3[dream-format.ts]
    U4[record-form.ts]
    U5[chart-theme.ts / chart-options.ts]
    U6[focus.ts]
  end
  subgraph UI["组件"]
    A[AppIcon / AppButton / AppTag / EmotionPill<br/>FormField / AppInput / AppTextarea / AppCheckbox / AppRadio<br/>EmptyState / ErrorBlock / AppSkeleton / NoticeBar]
    B[DreamCard / DreamCardSkeleton<br/>JournalDreamCard 改外观]
    C[AppSidebar / MobileTopBar / BottomTab / MobileNavSheet / AtmosphereLayer / BrandMark]
    D[RecordDreamDialog 改外观 + 焦点陷阱]
    E[ChartCard / BaseChart 加主题]
  end
  subgraph Pages["页面与 composables"]
    P[pages/*]
    CP[useFocusTrap / useChartTokens]
    EX[现有 useStudio / useDreams / useStories / useAgentRun / useOwnerSession 不改]
  end
  Tokens --> UI
  Pure --> UI
  UI --> Pages
  CP --> UI
```

### App shell 结构

`app.vue` 只负责组装。记录弹窗不在 shell 中，仍由 `journal.vue` 挂载。

```mermaid
flowchart LR
  APP[app.vue] --> ATM[AtmosphereLayer]
  APP --> SB[AppSidebar<br/>&gt;768px]
  APP --> TB[MobileTopBar<br/>≤768px]
  APP --> MAIN["main.container"]
  APP --> BT[BottomTab<br/>≤768px]
  APP --> SHEET[MobileNavSheet<br/>top / bottom]
  MAIN --> NOTICE[NoticeBar role=status]
  MAIN --> NP[NuxtPage]
  NP --> JOURNAL[journal.vue]
  JOURNAL --> REC[RecordDreamDialog]
```

### 研究结论：图标集成方式

候选方案对比：

| 方案 | 优点 | 缺点 |
| --- | --- | --- |
| `lucide-vue-next` | 以前最常用 | npm 已标记 deprecated，官方指向 `@lucide/vue` |
| `@nuxt/icon` + `@iconify-json/lucide` | `<Icon name="lucide:house" />` 写法短 | 默认运行时从 Iconify API 取图标，纯静态站需额外配置 `serverBundle: 'local'`；多一个模块；图标名是字符串，拼错只能运行时发现 |
| **`@lucide/vue`（选定）** | 官方维护；每个图标是独立 Vue 组件，按需导入、可 tree-shaking；无运行时请求；图标名可用 TypeScript 联合类型约束 | 需要自己维护一个图标注册表 |

选定 **`@lucide/vue`**（当前 1.78.0，peer 依赖 `vue >=3.0.1`）。来源：[npm: @lucide/vue](https://www.npmjs.com/package/@lucide/vue)。

做法：`app/utils/icons.ts` 静态导入需求 1.10 与 2.5 列出的 Lucide 图标并导出 `ICONS` 映射，`AppIcon` 通过 `name` 查表渲染。打包体积只含用到的图标，名字有类型检查。

```ts
// app/utils/icons.ts（节选）
import {
  House, Calendar, Compass, Swords, ChartLine, FileText, BookOpen, Heart, Bot, Settings, LogOut,
  Plus, X, Menu, Ellipsis, ArrowLeft, Star, Trash2, CircleAlert, CircleCheck, Sparkles, Check,
} from '@lucide/vue';

export const ICONS = {
  house: House, calendar: Calendar, compass: Compass, swords: Swords, 'chart-line': ChartLine,
  'file-text': FileText, 'book-open': BookOpen, heart: Heart, bot: Bot, settings: Settings,
  'log-out': LogOut, plus: Plus, x: X, menu: Menu, ellipsis: Ellipsis, 'arrow-left': ArrowLeft,
  star: Star, trash: Trash2, 'circle-alert': CircleAlert, 'circle-check': CircleCheck,
  sparkles: Sparkles, check: Check,
} as const;
export type IconName = keyof typeof ICONS;
```

要点：

- 不注册 `download`，因为现有功能没有导出（需求 10.4）。
- `swords` 是需求 2.6 允许替换的候选。若安装版本没有 `Swords` 导出或与其他图标描边风格不一致，改用 `Scroll`，只需改这一处映射。
- 导出名以安装版本为准（例如 `Trash2` 与 `Trash`、`Ellipsis` 与 `MoreHorizontal`），实现时核对。

## Components and Interfaces

### 令牌层调整

设计稿没有使用变量，`tokens.css` 是唯一来源。下表列出相对现有 `tokens.css` 的变更。

| 令牌 | 变更 | 值 / 说明 | 对应需求 |
| --- | --- | --- | --- |
| `--atmosphere` | 修改 | `linear-gradient(180deg, rgba(95,179,164,.08), transparent)`；删除两个径向渐变与 amber 光斑 | 3.1、3.2、3.3 |
| `--atmosphere-h` | 新增 | `360px`；`@media (max-width:768px)` 下 `260px` | 3.1 |
| `--btn-disabled-bg` / `--btn-disabled-fg` | 新增 | `#262C31` / `#6A7076` | 10.8、10.9 |
| `--state-disabled-opacity` | 保留 | 按钮不再使用，文件内加注释 | 1.12 |
| `--overlay` | 新增 | `rgba(4,7,10,.66)` | 7.2 |
| `--shadow-dialog` | 新增 | `0 32px 64px rgba(0,0,0,.65)` | 7.1 |
| `--shadow-toast` | 新增 | `0 12px 32px rgba(0,0,0,.55)` | 12.10 |
| `--shadow-raised` | 新增 | `0 1px 2px rgba(0,0,0,.24)` | 12.14 |
| `--focus-field-ring` | 新增 | `0 0 0 2px rgba(95,179,164,.35)` | 11.2 |
| `--heat-1` | 新增 | `rgba(95,179,164,.35)`；日历热力「少」一档。「无梦」用 `--ink-750`，「多」用 `--teal-400`，不另设令牌 | 8.12 |
| `--tabbar-h` / `--topbar-h` | 新增 | `56px` / `56px`；底栏总高为 `--tabbar-h` 加安全区（设计稿 34px，合计 90px） | 9.1、9.2 |
| `--fab-size` / `--fab-lift` | 新增 | `44px` / `24px` | 9.6 |
| `--gutter` | 修改 | 默认 `16px`；`min-width:768px` 为 `32px`；`min-width:1280px` 为 `48px` | 9.19 |
| `--header-h` | 删除 | 旧顶栏已不存在；先 grep 确认无引用再删 | — |
| `--w-content` / `--w-prose` | 保留 | 列表页与统计页 920px，阅读页 680px | 3.4 |
| `--w-wide`、`--noise-opacity` | 保留未用 | 不影响 | — |
| `--emotion-*` | 不变 | 色值与需求一致 | 5.1 |

氛围层：需求 3.3 要求在设计阶段决定 amber 光斑去留。**决定：去掉。** 设计稿只画了顶部一层青色线性渐变，需求 1.5 规定全站唯一渐变就是这一层。

响应式断点统一为 768px（需求 9.1）。现有 `app.vue` 的 720px 断点随 `app.vue` 重写一并替换。

### 旧变量迁移

| 旧变量 | 新变量 |
| --- | --- |
| `--bg` | `--ink-950` |
| `--bg-soft` | `--ink-800`（面）或 `--ink-900`（凹陷面），按上下文选 |
| `--card` / `--card-hover` | `--ink-850` / `--ink-800` |
| `--text` / `--text-dim` | `--text-1` / `--text-2` |
| `--accent` / `--accent-2` | `--teal-400`（交互）；渐变整体删除 |
| `--border` | `--ink-700`（装饰）或 `--ink-600`（分隔） |
| `--radius` | `--r-lg` |

迁移顺序保证每一步页面都能正常显示：

1. 在 `nuxt.config.ts` 引入 `tokens.css`。
2. 在 `main.css` 顶部加一段**临时兼容别名**（`--accent: var(--teal-400)` 等），带 `/* TEMP: 删除于迁移最后一步 */` 注释。
3. 逐页面、逐组件迁移后，别名块在最后一步删除。删除前用 `grep -rE "var\(--(bg|bg-soft|card|card-hover|text|text-dim|accent|accent-2|border|radius)\)" app` 必须零结果（需求 1.4、13.3）。

### 全局样式（`main.css` 重写）

保留文件名，使需求 1.1 的引入顺序成立。内容分为：

- reset 与 `html/body`：`background: var(--ink-950)`、`color: var(--text-1)`、`font-family: var(--font-ui)`。`color-scheme: dark` 已在 `tokens.css`。
- 焦点：`:focus-visible { outline: var(--focus-ring-width) solid var(--focus-ring-color); outline-offset: var(--focus-ring-offset); }`。
- 减少动效：`@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }`。
- 页面骨架类：`.page-list`（`max-width: var(--w-content)`）、`.page-prose`（`var(--w-prose)`），均 `margin-inline: auto; padding-inline: var(--gutter)`。
- 卡片面类：`.surface`、`.raised`、`.well`（需求 12.14）。
- 梦境卡片共享类 `.dream-surface`：`--ink-850` 底、1px `--ink-700` 描边、圆角 16、左侧 3px 色条（颜色取自自定义属性 `--bar`）、悬停变 `--ink-800` 底与 `--ink-600` 描边、无位移。`DreamCard` 与 `JournalDreamCard` 共用，保证需求 13.4 的「相同卡片面、情绪胶囊、标签与悬停样式」。
- 小标题类 `.eyebrow`：12px、500、字距 `--tracking-caps`、`--text-3`。
- 页面标题 `.page-title`（30px/600，移动端 24px）与 `.page-meta`（13px/`--text-3`，移动端 12px）。

删除：`.card`、`.dream-card*`、`.emotion-pill`、`.tag`、`.chart-box`、`.chart`（由 `ChartCard` 替代）、`.raw-block`、`.back-link`、`.section-label`、`.site-header`、`.nav` 等，各自被组件或 `.surface/.well/.eyebrow` 取代。迁移时以 grep 逐个确认无引用后再删。

### 页面骨架与 App shell

**布局。** 桌面端 `.layout { display:flex }`，`AppSidebar` 宽 `--sidebar-w`（232px），主列 `flex:1; min-width:0`。内容宽度由 `route.meta.width` 决定（`'list' | 'prose'`，默认 `'list'`），各页面用 `definePageMeta({ width: 'prose' })` 声明。统计页与列表页同为 920px，不需要第三个取值。内容水平居中于侧栏右侧剩余空间，1440px 下 920px 内容区的左缘是 232 + 144 = 376px（需求 3.5）。

| 页面 | `width` |
| --- | --- |
| `/`、`/journal`、`/favorites`、`/calendar`、`/universe`、`/stories`、`/stats`、`/assistant*`、`/settings`、`/login`、`/archive` | `list` |
| `/dream/[id]`、`/stories/[id]` | `prose` |

**页面标题。** 现有有标题的页面保留其标签与文案，仅加 `.page-title` 类。`/` 与 `/stats` 现有没有标题，新增纯展示标题「日记流」「统计」（需求 3.6）。元信息行 `.page-meta` 只用已加载数据计算，数据不可得（加载中、失败、空）时不渲染（需求 3.7）。

**`AtmosphereLayer`。** `position:absolute; inset:0 0 auto 0; height:var(--atmosphere-h); background:var(--atmosphere); pointer-events:none; z-index:0; aria-hidden`。侧栏是不透明 `--ink-950`，覆盖其下的渐变。

**`NoticeBar`。** 取代 `app.vue` 里的 `.side-notice`。位置、`role="status"` 与消失时机保持不变（由 `useStudio` 的 `notice` 清除）。视觉按需求 3.8、12.10：`--ink-800` 底、12px 圆角、左侧 2px `--clay-500` 色条、16px `circle-alert`、13px `--text-1`、`--shadow-toast`。因为现有 `notice` 只有「服务暂不可用」与「登录已失效，请重新登录」两条错误类文案，所以只做错误变体；不做成功变体、关闭按钮、自动消失或浮层。

### 导航模型（`utils/nav.ts`）

```ts
export type NavGroup = 'browse' | 'create' | 'manage';
export interface NavItem { to: string; label: string; icon: IconName; group: NavGroup; ownerOnly: boolean }
export const RECORD_LINK = '/journal?record=1';

/** 需求 2.5 的 10 项，按展示顺序 */
export const NAV_ITEMS: readonly NavItem[];

export interface NavModel {
  groups: Array<{ group: NavGroup; title: '浏览' | '创作' | '管理'; items: NavItem[] }>;
  showRecord: boolean;           // Owner 才有「记录一场梦」
  footer: 'login' | 'logout';    // Visitor 为登录，Owner 为退出小屋
}
export function navModel(isOwner: boolean): NavModel;

export interface TabItem { key: 'home'|'calendar'|'record'|'stories'|'more'; to?: string; label: string; icon: IconName; ownerOnly: boolean }
export function tabModel(isOwner: boolean): TabItem[];

export function isNavActive(itemTo: string, path: string): boolean;
export function activeNavTo(path: string): string | null;
```

条目表（与需求 2.5、2.9 一致）：

| 分组 | 条目（顺序） | 路由 | 图标 | `ownerOnly` |
| --- | --- | --- | --- | --- |
| 浏览 | 日记流 | `/` | `house` | 否 |
| 浏览 | 梦境日历 | `/calendar` | `calendar` | 否 |
| 浏览 | 梦境宇宙 | `/universe` | `compass` | 否 |
| 浏览 | 存档冒险 | `/archive` | `swords` | 否 |
| 浏览 | 统计 | `/stats` | `chart-line` | 否 |
| 创作 | 梦境手记 | `/journal` | `file-text` | 否 |
| 创作 | 梦的另一种可能 | `/stories` | `book-open` | 否 |
| 创作 | 珍藏的梦 | `/favorites` | `heart` | 否 |
| 管理 | 梦境分析助手 | `/assistant` | `bot` | 是 |
| 管理 | 小屋设置 | `/settings` | `settings` | 是 |

要点：

- **一份模型，三处使用。** `AppSidebar`、`MobileNavSheet(top)`、`MobileNavSheet(bottom)` 都只消费 `navModel(isOwner)`，因此需求 9.9、9.10 要求的「面板与侧栏内容一致」由结构保证，而不是靠人工对齐。
- **Visitor 的管理组整组隐藏**（含分组标题），`navModel(false)` 不返回管理组。
- **「记录一场梦」不是 `NavItem`。** 它是指向 `RECORD_LINK` 的 `NuxtLink`，沿用现有跳转，由 `/journal` 的 `?record=1` 监听器打开弹窗。它不参与高亮判断（需求 2.10）。
- **「退出小屋」是按钮**，调用现有 `session.logout()`；Owner 在侧栏底部、其上有 1px `--ink-600` 分隔线。Visitor 底部是指向 `/login` 的「登录」链接（需求 2.16、2.17、2.18）。
- `isNavActive` 沿用现有判定（需求 2.14）：`'/'` 仅在 `path === '/'` 时为真；其余条目在**路径段边界**上做前缀匹配。`/stories` 匹配 `/stories` 与 `/stories/3`，不匹配 `/stories-x`；`/assistant` 匹配 `/assistant/runs/abc`。`/dream/[id]` 与 `/login` 不属于任何条目，没有高亮。
- `activeNavTo(path)` 返回唯一被高亮条目的 `to`，没有则返回 `null`。
- `/archive` 在侧栏与两个移动面板中都有入口（需求 2.6、9.9）。底栏没有它，用户通过「更多」到达。
- `tabModel`：Owner 五项（日记流 `/`、日历 `/calendar`、记录 `RECORD_LINK`、故事 `/stories`、更多），Visitor 四项（去掉记录）。「记录」项是链接而不是按钮，沿用现有跳转。「更多」是按钮，打开 `MobileNavSheet(bottom)`，从不高亮。

### App shell 组件

| 组件 | Props / 事件 | 要点 |
| --- | --- | --- |
| `BrandMark` | `size?: number`（默认 20） | CSS 绘制：圆环描边 `--teal-400`、填充 `rgba(95,179,164,.10)`，中心 6px `--teal-300` 圆点；不使用月亮图标；`aria-hidden`。描边宽度设计稿实测值未写入需求，取 `1.5px`，实现时对照 `01-journal.png` 复核 |
| `AppSidebar` | `isOwner: boolean`；事件 `logout` | `nav[aria-label="主导航"]`；渲染 `navModel`；条目 192×40、圆角 10；当前项样式见需求 2.11；条目加 `aria-current="page"`；Owner 顶部显示主按钮式 `NuxtLink`「记录一场梦」（192×44、`--paper-100` 底、16px `plus`） |
| `MobileTopBar` | 事件 `menu` | 56px 高；品牌名「梦境日记」16px/600，无图标；`menu` 按钮 44×44 命中区，`aria-label="打开菜单"`，`aria-expanded` |
| `BottomTab` | `isOwner`；事件 `more` | 渲染 `tabModel(isOwner)`；Owner 每项 78px 宽，Visitor 四项等分；22px 图标 + 10px 文字；「记录」为 44px 圆形 FAB，通过 `transform: translateY(calc(-1 * var(--fab-lift)))` 凸起，文字「记录」仍在底栏内，链接带 `aria-label="记录一场梦"`；98×4 Home 指示条；底部 padding 取 `env(safe-area-inset-bottom, 34px)` |
| `MobileNavSheet` | `placement: 'top' \| 'bottom'`、`open`、`isOwner`；事件 `close`、`logout` | 见下 |
| `AtmosphereLayer` | 无 | 见上 |

**`MobileNavSheet`（需求 9.9–9.12，设计稿未覆盖，需实现时定）。** 一个组件覆盖两个面板：

- `top`（菜单按钮触发）：从顶栏下沿向下展开，`--ink-850` 底，底部 1px `--ink-600`，`--shadow-2`。
- `bottom`（「更多」触发）：贴在底栏上方，`--ink-850` 底，顶部两角 `--r-2xl`，`--shadow-2`。
- 内容完全来自 `navModel(isOwner)`：品牌区、三个分组（Visitor 为两个）、Owner 的「记录一场梦」与「退出小屋」、Visitor 的「登录」。条目高度 44px，满足命中区要求。
- 点击任一入口后关闭面板并导航（需求 9.11）。
- 行为：`role="dialog" aria-modal="true"`，打开时用 `useFocusTrap`，Esc 与点击遮罩（`--overlay`，`--z-overlay`）关闭，路由变化自动关闭，关闭后焦点还给触发按钮。
- 动效：`--dur-3` + `--ease-out` 的位移与透明度；减少动效下无动画。

### 基础组件清单与 Props

所有新组件显式 `import` 依赖（不依赖 Nuxt 自动导入），便于在纯 vitest 环境挂载。

| 组件 | Props | 事件 / 插槽 | 说明 |
| --- | --- | --- | --- |
| `AppIcon` | `name: IconName`，`size?: number`（默认 16），`label?: string` | — | 渲染 `ICONS[name]`，`stroke="currentColor"`。无 `label` 时 `aria-hidden="true"`；有 `label` 时 `role="img" aria-label` |
| `AppButton` | `variant: 'primary'\|'secondary'\|'ghost'\|'danger'\|'danger-solid'`（默认 `secondary`），`size: 'sm'\|'md'\|'lg'`（默认 `md`），`icon?: IconName`，`loading?: boolean`，`loadingText?: string`，`disabled?: boolean`，`pressed?: boolean`，`to?: string`，`ariaLabel?: string`，`type?: 'button'\|'submit'` | `click`；默认插槽为文字 | 圆角 `--r-md`；高 28/36/44，字号 13/14/15，字重 500；`to` 存在时渲染 `NuxtLink`。`loadingText` 由调用方传入各按钮现有进行中文案（「保存中…」「生成中…」「删除中…」「处理中…」），组件不设默认值。无默认插槽文字时 `ariaLabel` 必填，缺失时开发环境 `console.warn`。`disabled` 或 `loading` 时不触发 `click`，样式用 `--btn-disabled-*`。`loading` 时标签与加载内容叠在同一个 grid 单元，未显示的一层 `visibility:hidden`，宽度不变。`pressed` 设置 `aria-pressed`，保留现有「珍藏」按钮语义 |
| `AppTag` | `variant: 'neutral'\|'accent'\|'warning'`，`size: 'md'\|'sm'`，`removable?: boolean`，`removeLabel?: string` | `remove` | 圆角 `--r-pill`。`md` 为 24px/12px，`sm` 为 20px/11px，Mini 即 `neutral` + `sm`。Dream_Card「未加工」标签为 `warning` + `sm`。可移除标签显示 12px `x`，悬停变 `--clay-500`，按钮 `aria-label` 沿用现有「移除 Tag …」 |
| `EmotionPill` | `emotion?: unknown`，`size?: 'md'\|'sm'` | — | 内部调用 `resolveEmotion`。底色 `var(--emotion-<key>-tint)`，文字 `var(--emotion-<key>)`，含表情符号。`md` 24px/12px，`sm` 22px/11px（移动卡片）。属性名保持 `emotion`，现有调用点无需改 |
| `FormField` | `label`、`for`、`hint?`、`error?` | 默认插槽放控件 | 标签 13px/`--text-2`，间距 6px；错误行 14px `circle-alert` + 13px `--clay-500`，`role="alert"`，距控件 6px；`hint` 12px/`--text-3` |
| `AppInput` | `modelValue`，`size: 'md'\|'lg'`，`invalid?`，`disabled?`，`id?` | `update:modelValue` | `--ink-900` 底、`--border-control` 描边、圆角 10；聚焦描边 `--teal-400` + `--focus-field-ring`；`invalid` 设置 `aria-invalid` 与 `--clay-500` 描边；禁用态按需求 11.4 |
| `AppTextarea` | `modelValue`，`rows?`，`counter?: { text: string; over: boolean }`，其余同 `AppInput` | `update:modelValue` | 右下显示 12px 计数；`over` 时计数为 `--clay-500`。计数文案由 `counterState` 提供，组件不自行计算 |
| `AppCheckbox` | `modelValue: boolean`，`label: string`，`disabled?` | `update:modelValue` | 原生 `<input type=checkbox>` 加 `appearance:none` 自绘：18×18、圆角 5、选中 `--teal-500` + 12px `check`。用于「作为故事灵感」 |
| `AppRadio` | `modelValue`，`value`，`name`，`label` | `update:modelValue` | 18px，选中 2px `--teal-500` 环 + 8px 内点。用于故事风格 |
| `EmptyState` | `title`，`description?`，`actionLabel?`，`icon?: IconName` | `action` | 32px `sparkles`（`--text-3`）、18px/600 标题、14px/`--text-2` 说明。文案由各页面传入，沿用现有；只有现有空状态带操作入口的页面才传 `actionLabel`，默认不显示按钮（需求 12.8、16.7） |
| `ErrorBlock` | `variant: 'block'\|'card'`，`title`，`description?`，`retryable?: boolean`，`retryLabel?: string`（默认「重试」） | `retry` | `block`：居中图标、16px 标题、14px 说明。`card`：`rgba(201,113,92,.10)` 底、10px 圆角、2px `--clay-500` 左条、16px `circle-alert`、14px/500 标题、12px 说明。**仅当 `retryable` 为真时显示 Secondary sm「重试」**，且只有现有就带重试的页面（日历、宇宙、故事列表、运行记录、设置「重新检测」）才传 `retryable`；卡片级错误一律不带重试（需求 12.12、12.13） |
| `AppSkeleton` | `width?`，`height?`，`pill?` | — | `--ink-750` 底，圆角 `--r-sm`，`pill` 为 `--r-pill`；`aria-hidden`；轻微脉动，减少动效下静止 |
| `NoticeBar` | `message: string` | — | 见上 |

不新增 `AppToast` 与 `useToast`：需求 12.10 与 16.7 明确不新增浮层 Toast、自动消失或关闭按钮，现有也没有这类场景。

### 日记流页面与 `DreamCard`（`/`）

`DreamCard` 是**只读展示组件**，仅 `index.vue` 使用。它不引入任何新操作。

```ts
interface DreamCardProps { dream: Dream }
```

- **整卡是单一链接。** 根元素是 `NuxtLink`，指向 `/dream/${documentId ?? id}`，与现有行为一致。底部行最右的「详情」是 13px `--teal-400` 的非聚焦文字（`aria-hidden`），只作视觉提示（需求 4.8）。
- **没有「读一读原梦」与「珍藏」**，因为现有 `/` 没有，这两个操作留在 `/journal` 的 `JournalDreamCard`（需求 4.9）。因此也不提取 `useDreamActions`，不新增 composable。
- 布局（桌面）：`.dream-surface`，默认高 192，内容超出时随内容增长（用 `min-height`）；左侧 3px 色条为 `color-mix(in srgb, var(--emotion-<key>) 60%, transparent)`，通过 `--bar` 传入。内部为元信息行（24px：`EmotionPill`、日期、可选 `AppTag warning sm`「未加工」）、标题（18px/600，单行省略，y=56）、摘要（15px，`-webkit-line-clamp: 2`，y=88）、底部行（y=150：左侧关键词 `AppTag neutral`，最多 5 个，右侧「详情」）。
- 现有内容规则原样保留（需求 4.6）：日期 `formatDateTime`（`dreamedAt || createdAt`，「YYYY-MM-DD HH:mm」）；标题缺失显示「未命名的梦」；摘要 `dreamExcerpt`（取 `summary`，缺失取 `rawContent`，超过 90 个字符截断加「…」）；`!d.aiProcessed` 时显示「未加工」。这些逻辑现在内联在 `index.vue`，搬到 `utils/dream-format.ts`，行为不变。
- 移动端（≤768px，需求 9.13、9.14）：默认高 176、圆角 14、内边距 16；`EmotionPill size="sm"`；日期改为 `formatMonthDay`（MM-DD，12px），做法是模板里同时渲染两个 `span`，用 CSS 在断点处切换 `display`，隐藏的一个不进入可访问性树；标题 17px/600；摘要 14px 单行；关键词标签 `sm`。
- 加载中：3 张 `DreamCardSkeleton`（`AppSkeleton` 组合），并保留文字「正在加载梦境…」供读屏读取（需求 4.13）。
- 失败：`ErrorBlock variant="block"`，标题沿用「加载失败，请确认后端已启动且可访问。」，说明为 `error.message`，**不带重试**（需求 4.14）。
- 空：`EmptyState`，文案沿用现有「还没有任何梦境记录。对小智说「帮我记录一个梦……」来创建第一条吧」，去掉末尾的月亮表情（需求 1.13），**不显示按钮**（需求 16.7）。
- 页面元信息由 `formatJournalMeta(dreams)` 生成；移动端只显示「共 N 场梦」（需求 9.16），做法与日期相同，用 CSS 切换两个 `span`。

### 梦境手记页与 `JournalDreamCard`（`/journal`）

`journal.vue` 的脚本（`selection`、`createdStories`、`showRecord`、`?record=1` 监听、`closeRecord`、Studio 健康探测、`@saved="refresh()"`）**原样保留**，只改模板外观与 class。

- 页头：「梦境手记」标题；Owner 的「记录一场梦」改为 `AppButton primary md`，`studioUnavailable` 时禁用，旁边仍显示「服务暂不可用」。
- `StoryComposer` 保留脚本，面板换为 `.surface`，风格单选用 `AppRadio`，按钮用 `AppButton`（「开始创作并收藏」primary，「清空选择」secondary，生成中用 `loading` 与现有文案），错误提示用 `FormField` 的 error 行或 `ErrorBlock card` 样式，文案不变。
- 新故事置顶区保留，卡片用 `.surface`，「在「梦的另一种可能」查看全部 →」链接保留。
- `JournalDreamCard` 保留全部脚本逻辑（读一读原梦、标签增删、珍藏、各 busy 与 error 状态），模板换成：
  - 根元素 `article.dream-surface`，与 `DreamCard` 同一套卡片面、`EmotionPill`、标签与悬停样式，不设固定高度，展开原梦、编辑标签或出现行内错误时随内容增长（需求 13.4）。
  - 元信息行：`EmotionPill`、`dateText`（沿用现有 `dreamDateKey`）、Owner 的 `AppCheckbox`「作为故事灵感」（`disabled` 沿用 `checkboxDisabled`）。
  - 标签行：`AppTag neutral`；编辑模式下为 `removable`，`removeLabel` 沿用「移除 Tag …」。
  - 底部操作行：「读一读原梦」「详情」「编辑标签 / 完成」「★ 已珍藏 / ☆ 珍藏」，13px、`--teal-400`、间距 16px；已珍藏用 `--amber-300`（设计稿未画，推断样式，需求 13.5）。按钮文案、`aria-pressed`、禁用条件与现有一致。移动端操作行允许换行（需求 9.15）。
  - 原梦展开区用 `.well`（`--ink-900`、15px、行高 1.8），纯文本插值，不使用 `v-html`。
  - 行内错误（读取原梦失败、Tag 更新失败、珍藏失败）用 `ErrorBlock variant="card"`，文案不变，保留 `role="alert"`，**不带重试**。
  - 新增 Tag 输入用 `AppInput md` + `AppButton secondary sm`「添加」，校验规则（1 至 20 字符、最多 10 个）不变。
- 加载中、失败、空状态沿用现有文案：「正在加载梦境…」、「加载失败，请确认后端已启动且可访问。」+ `error.message`、「还没有任何梦境记录。」，分别用 `AppSkeleton`、`ErrorBlock block`（无重试）、`EmptyState`（无按钮）。

### 记录弹窗（`RecordDreamDialog`，由 `/journal` 承载）

**挂载方式：保持现状。** 上一版设计的全局挂载与 `useRecordDialog` 与需求 7.22 冲突，已撤销。`journal.vue` 继续持有 `showRecord`，监听 `route.query.record === '1'` 且 `isOwner` 时打开，`closeRecord` 清除 query。侧栏、底栏 FAB、移动面板的「记录一场梦」都只是指向 `/journal?record=1` 的链接。

**保留的逻辑**（脚本原样不动）：`phase` 状态机（`idle/submitting/pending/done/failed/timeout`）、`submit`、`retry`、轮询（每 2 秒，最长 60 秒，`StudioError` 401 或 0 时转 `timeout`）、`close` 停止轮询、`@saved` 在创建成功与加工完成时各触发一次。唯一的脚本调整是把 `DREAM_MAX` 与 `validate()` 的字符串规则搬到 `utils/record-form.ts`，组件改为调用 `validateDream` 与 `counterState`，规则本身不变。

**外观（需求 7.1–7.4）。**

| 项 | 规格 |
| --- | --- |
| 容器 | 宽 560，`--ink-850` 底，1px `--ink-600` 描边，圆角 20，内边距 24，`--shadow-dialog`，居中，不加 `--inner-hi` |
| 遮罩 | `--overlay`，`--z-modal`，点击遮罩关闭 |
| 标题 | 现有「记录一场梦」，所有阶段保持同一标题 |
| idle / submitting | 右上 20px `x` 关闭按钮（`aria-label="关闭"`）；512×240 `AppTextarea`（`--ink-900` 底、`--border-control` 描边、圆角 10、内边距 12、15px、占位「把昨晚的梦写下来…」、`aria-label="梦的内容"`）；计数「N / 10000」右对齐 12px `--text-3`；`error` 以 `FormField` 错误行显示，`role="alert"`；按钮「取消」Secondary lg、「保存」Primary lg（15px，保存 500）。DOM 顺序保持现有（保存在前），视觉用 `order` 把「取消」放在左侧 |
| 保存中 | `AppButton loading`，`loadingText="保存中…"`，输入框 `disabled` |
| 保存可用性 | 仅在 `submitting` 或 `studioUnavailable` 时禁用；**超长不禁用**，提交时给出现有错误文案（需求 7.6、16.7） |
| pending | 现有文案「梦已保存，AI 正在加工中…」，前面 10px、2px 描边的空心环（`--teal-400`），整块 `role="status"` |
| done | 现有文案「已完成：标题、摘要与情绪已生成」，前面 16px `circle-check`（`--teal-300`）。去掉文案末尾的 ✨ 以符合需求 1.13 |
| failed | 现有文案「加工失败，原文已保留，可重试。」，前面 16px `circle-alert`（`--clay-500`），按钮 Primary lg「重试加工」+ Secondary lg「关闭」 |
| timeout | 现有文案「加工仍在进行或状态暂不可用，稍后刷新页面查看。」，按钮 Secondary lg「关闭」 |
| pending 及之后 | 不显示「保存」与「取消」，容器高度随内容自适应；**不做三步进度、预计时长、已用时、进度条与「写下来就好」提示语**，因为现有后端只返回 `pending/done/failed` 三种状态（需求 7.10、16.7） |
| `studioUnavailable` | 顶部 `role="alert"`「服务暂不可用」，沿用现有 |

**键盘与焦点（需求 7.19–7.21）。** `useFocusTrap(containerRef, { onEscape })`（新 composable，同时供 `MobileNavSheet` 复用）：

- 挂载时记录 `document.activeElement` 作为触发元素；`nextTick` 后聚焦第一个可聚焦元素（idle 为输入框，需求 7.21）。
- `Tab` / `Shift+Tab` 在容器内可聚焦元素之间循环，索引由纯函数 `nextFocusIndex(current, total, backwards)` 计算。
- `Esc` 调用 `close()`，与点击「取消」一致：停止轮询并关闭。
- 卸载时若触发元素仍在文档中则 `focus()` 还回去；若是从其他页面通过链接跳入、触发元素已卸载，则不做处理（不抛错）。
- 容器 `role="dialog" aria-modal="true" aria-label="记录一场梦"`，用 `Teleport to="body"`，打开期间 `body` 加 `overflow:hidden`。

**记录表单纯函数（`utils/record-form.ts`）。**

```ts
export const DREAM_MAX = 10000;
export function trimmedLength(text: string): number;           // text.trim().length
export function validateDream(text: string): string;           // '' | '请输入梦的内容' | '内容不能超过 10000 个字符'
export interface CounterState { text: string; over: boolean }
export function counterState(text: string): CounterState;      // text 形如 "123 / 10000"
```

### 详情页（`/dream/[id]`）

- `width: 'prose'`（680px）。顺序：返回链接（16px `arrow-left` + 现有文字「返回日记流」14px/`--text-2`，间距 6px，指向 `/`）→ 标题（38px/500，`-webkit-line-clamp: 2`，现有 `h1` 标签保留）→ 元信息行（`EmotionPill`、`formatDateTime`、仅在 `typeof clarity === 'number'` 时显示的 `AppTag neutral sm`「清晰度 N/5」）→ 摘要（16px、行高 1.8、`--text-2`，存在时）→ 「关键词」`.eyebrow` + `AppTag neutral`（存在时）→ 「原始口述」`.eyebrow` + `.well`（内边距 16、15px、行高 1.8、`white-space: pre-wrap`，纯文本渲染）。
- **不提供「珍藏」「编辑标签」「删除」。** 现有页面没有这些操作，也不新增后端能力，设计稿底部操作区只作 `AppButton` 的样式参考（需求 6.7、17.14）。Owner 与 Visitor 看到完全相同的内容（需求 6.8）。
- 加载中：现有文案「加载中…」加三段骨架（标题、摘要、口述块）。
- 不存在或失败：`ErrorBlock block`，标题沿用「未找到这条梦境。」，下方保留返回日记流链接，**不带重试**（需求 6.10）。

### 统计页（`/stats`）

**决定：保留 ECharts，不换成手写 SVG。** 上一版选择手写 SVG 并移除三个依赖，重新评估后撤销。

| 维度 | 保留 ECharts 并配主题 | 手写 SVG（上一版） |
| --- | --- | --- |
| 需求依据 | 需求 8.3 明确「不要求更换图表实现方式」，仅通过配置项约束外观 | 超出需求范围 |
| 现有交互 | 轴提示、热力格悬浮提示、词云提示与现有一致，无需重写 | 需用 `<title>` 重写，悬浮提示的呈现与时机会变化，需求 17.4 要求保持 |
| 现有数据口径 | 选项直接建立在 `aggregate.ts` 输出上，口径不变 | 需重写几何计算，增加偏差风险 |
| 词云 | 继续用 `echarts-wordcloud` 的布局，只补确定性配色（需求 8.10） | 需自己实现词云布局，旋转行为（需求 8.9）难以保持 |
| 日历热力 | 沿用 `calendar` 坐标系与整年范围、悬浮提示 | 需自己实现月份、星期、整年范围 |
| 代价 | canvas 不能读 CSS 变量，需在运行时解析令牌值；视觉像素控制不如 SVG 精细 | 视觉精确，但要重写四张图 |

代价可控：令牌值在客户端运行时用 `getComputedStyle` 解析一次即可（本应用 `ssr: false`）。

**主题与配色机制。**

```ts
// utils/chart-theme.ts —— 纯函数，可测试
export const CHART_TOKEN_NAMES = [
  '--ink-600','--ink-700','--ink-750','--ink-800','--ink-850',
  '--text-1','--text-2','--text-3','--teal-300','--teal-400','--amber-300',
  '--emotion-joyful','--emotion-peaceful','--emotion-neutral','--emotion-anxious',
  '--emotion-fearful','--emotion-sad','--emotion-bizarre','--emotion-unknown',
  '--heat-1','--font-ui',
] as const;
export type ChartTokens = Record<(typeof CHART_TOKEN_NAMES)[number], string>;
export function buildChartTheme(t: ChartTokens): Record<string, unknown>;   // 传给 registerTheme
```

- `composables/useChartTokens.ts`：客户端读取 `CHART_TOKEN_NAMES` 对应的计算值并返回 `ChartTokens`，只在浏览器执行。
- `BaseChart.client.vue`：首次加载时 `registerTheme('dream-hut', buildChartTheme(tokens))`，`<VChart theme="dream-hut">` 取代 `theme="dark"`。组件只接受 `option` 与可选 `minWidth`。
- 主题覆盖：文字色 `--text-2`、字体 `--font-ui`、提示框（`--ink-800` 底、`--ink-600` 描边、`--text-1` 文字，需求 8.13）、坐标轴（线 `--ink-600`、标签 11px `--text-3`、网格线 1px `--ink-700`）。
- 情绪色、热力色等数据相关配色由选项构造函数从同一份 `ChartTokens` 中取，**不写任何十六进制字面量**。`types/dream.ts` 的 `EMOTION_META.color` 改为 `var(--emotion-*)` 字符串给 DOM 使用，canvas 侧通过 `ChartTokens` 取解析后的值。

**选项构造（`utils/chart-options.ts`，纯函数）。**

```ts
export function buildTrendOption(dreams: Dream[], t: ChartTokens): EChartsOption;
export function buildEmotionBarOption(dreams: Dream[], t: ChartTokens): EChartsOption;
export function buildWordcloudOption(dreams: Dream[], t: ChartTokens): EChartsOption;
export function buildCalendarOption(dreams: Dream[], t: ChartTokens): EChartsOption;
export function keywordStyles(words: Array<{ name: string; value: number }>, t: ChartTokens):
  Array<{ name: string; value: number; textStyle: { color: string; fontWeight: 400 | 600 } }>;
export function heatLevel(count: number): 0 | 1 | 2;
```

- **情绪趋势**：数据仍为 `emotionTrend(dreams)`，纵轴 `min: -1, max: 1, interval: 1`，轴名「情绪分」保留；系列 `smooth` 保持现有 `true`；折线 2px `--teal-400`；`areaStyle: { opacity: .15 }` 且色为 `--teal-400`；数据点 `symbol: 'circle'`、`symbolSize: 6`、`--ink-850` 填充、2px `--teal-400` 描边；`tooltip.trigger: 'axis'` 保留。
- **情绪分布**：数据仍为 `countEmotions(dreams)`，即现有数据中出现的全部情绪各一根柱（需求 8.8），不固定五柱；柱 `barWidth: '50%'`、`borderRadius: 4`、逐柱用该情绪令牌色；柱顶 `label` 12px/500/`--text-2`；横轴标签 `emotionMeta(e).label`；`yAxis.minInterval: 1` 保留。
- **关键词云**：数据仍为 `countKeywords(dreams)`（上限 60 保留）；`sizeRange: [14, 48]`，`rotationRange: [-45, 45]`、`gridSize: 8`、`drawOutOfBound: false` 保留；颜色与字重由 `keywordStyles` 逐词写入 `data[i].textStyle`，替换 `Math.random()`。档位按 `value / maxValue` 划分：≥0.75、≥0.5、≥0.25、其余，依次取 `--teal-300`、`--amber-300`、`--emotion-sad`、`--emotion-bizarre`，均在需求 8.9 允许范围内；前两档字重 600，其余 400。同一档位颜色固定，同一输入每次结果相同，词的样式与输入顺序无关。
- **梦境日历**：数据范围仍为数据最后一天所在年份，数据仍为 `countByDay(dreams)`，悬浮提示 `日期：N 个梦` 保留。`calendar.cellSize: [15, 15]`、`itemStyle.borderWidth: 1.5` 且描边色为卡片底色 `--ink-850`，视觉上为 12px 方格加 3px 间距；无梦格底色 `--ink-750`；有梦格按 `heatLevel(count)` 逐点着色：1 个用 `--heat-1`，2 个及以上用 `--teal-400`；格子圆角 3px；月份与星期标签 10px `--text-3`；`visualMap` 不再使用。若安装的 ECharts 版本中 `calendar.itemStyle.borderRadius` 不生效，则改为让系列覆盖整年每一天（无梦日 `value=0`）并让 `tooltip.formatter` 对 0 返回空串，从而保持「只有有梦的日期才有提示」的现有表现。
- 去掉 `visualMap` 的连续渐变，改为三档离散色，这是需求 8.12 要求的视觉变化，不改变数据。

**页面与卡片。**

| 组件 | Props | 说明 |
| --- | --- | --- |
| `ChartCard` | `title: string` | 448 宽，`--ink-850` 底、`--ink-700` 描边、圆角 16、内边距 20；标题 18px/600（沿用「情绪趋势」「情绪分布」「关键词云」「梦境日历」，用 `h3`）；绘图区高 220；默认插槽放 `BaseChart`。**不加副标题**（需求 16.7） |

- 布局：内容区 920px，两列（每列 448）、列距与行距 24，顺序为趋势、分布、词云、日历；移动端（≤768px）单列。
- 日历的整年网格在 15px 步长下宽约 53 × 15 ≈ 800px，超过 448 宽卡片的绘图区。为同时满足需求 8.4（两列）与 8.12（12px 方格、整年范围），日历图放进卡片内部一个 `overflow-x: auto` 的容器，`BaseChart` 的 `minWidth` 设为约 840px；页面本身不出现横向滚动条（需求 14.6）。这是一个设计取舍：若更希望整年一屏可见，可把「梦境日历」卡片改为跨两列整行，需要用户确认后再改，默认按需求字面实现。
- 标题：「统计」，元信息由 `formatStatsMeta(dreams)` 生成「N 场梦 · M 种情绪 · 自 YYYY-MM-DD 起」。
- 加载中：现有文案「正在统计…」加四张 `ChartCard` 骨架（`AppSkeleton`）；空：`EmptyState` 整页，文案沿用现有「还没有足够的数据生成统计，先去记录一些梦境吧」，去掉末尾月亮表情，无按钮。
- 不显示错误状态、「重试」、脚注（需求 8.16）。

### 其他格式化（`utils/dream-format.ts`）

```ts
export function formatDateTime(raw?: string): string;   // "YYYY-MM-DD HH:mm"，无效返回 ""
export function formatMonthDay(raw?: string): string;   // "MM-DD"，无效返回 ""
export function dreamExcerpt(d: { summary?: string; rawContent: string }): string; // 现有 excerpt() 的搬迁
export function formatJournalMeta(dreams: Dream[]): string; // "共 N 场梦 · 最近记录 M 月 D 日"
export function formatStatsMeta(dreams: Dream[]): string;   // "N 场梦 · M 种情绪 · 自 YYYY-MM-DD 起"
```

- 都使用本地时区，与 `dreamDateKey` 一致。
- `formatJournalMeta`：N 为 `dreams.length`；最近日期取所有 `dreamDateKey` 非空值中最大者，无有效日期时只返回「共 N 场梦」；`dreams` 为空时返回空串，由页面不渲染元信息行。
- `formatStatsMeta`：M 为 `countEmotions(dreams).length`，起始日为 `countByDay(dreams)` 第一项的日期；无有效日期时省略「自 … 起」。
- 已有的 `utils/excerpt.ts` 不改，`dreamExcerpt` 是 `index.vue` 内联函数的原样搬迁，不重复实现 `excerpt`。

### 情绪映射（`utils/emotion.ts`）

```ts
export const EMOTION_KEYS = ['joyful','peaceful','neutral','anxious','fearful','sad','bizarre','unknown'] as const;
export type EmotionKey = typeof EMOTION_KEYS[number];
export function resolveEmotion(value: unknown): EmotionKey;   // 非前七种一律返回 'unknown'
export function emotionVar(key: EmotionKey): string;          // 'var(--emotion-joyful)'
export function emotionTintVar(key: EmotionKey): string;      // 'var(--emotion-joyful-tint)'
```

`types/dream.ts` 的 `EMOTION_META` 保留导出，`color` 字段改为 `var(--emotion-*)`，删除旧十六进制值（需求 5.6）；`emotionMeta` 内部改用 `resolveEmotion`，签名不变。`DreamEmotion` 类型不变。情绪表情符号与中文名保持现有值。

### 图标使用与可访问性规则

- 装饰性图标：`AppIcon` 不传 `label`，输出 `aria-hidden="true"`，文字由相邻节点提供。
- 仅图标的按钮必须有 `aria-label`：关闭弹窗 `x`（「关闭」）、移动菜单 `menu`（「打开菜单」）、可移除标签 `x`（沿用「移除 Tag …」）、底栏 FAB（可见文字「记录」在底栏内，链接另设 `aria-label="记录一场梦"`）。
- 状态传达不单靠颜色：错误有 `circle-alert` 加文字，当前导航项有竖线加文字加粗，已珍藏有文字。
- 导航容器 `aria-label="主导航"`（侧栏、移动面板）；当前项 `aria-current="page"`。
- 保留现有的 `role`、`aria-live`、`aria-pressed`、`aria-label`（需求 14.5）。

### 响应式断点

| 断点 | 行为 |
| --- | --- |
| `≤768px`（Mobile_Layout） | 隐藏 `AppSidebar`；显示 `MobileTopBar` 与 `BottomTab`；主内容 `padding-top: var(--topbar-h)`、`padding-bottom: calc(var(--tabbar-h) + safe-area)`；`DreamCard` 用移动规格；氛围层高 260px；页面标题 24px；其余页面单列、页边距 16px；日历页单元格不小于 44×44px；宇宙关系图按容器宽度缩放；故事创作面板与表单控件纵向排列 |
| `≥768px` | `--gutter: 32px`；显示侧栏 |
| `≥1280px` | `--gutter: 48px` |
| 480 / 1024 | 不引入新布局，仅作为无横向滚动的检查点（需求 14.6） |

切换以 CSS 为主（`display:none`），不使用 JS 的 `isMobile` 判断，避免首屏闪烁。CSS 媒体查询里写数字，不能用变量。

### 其余页面的风格套用（需求 13）

所有页面都只改模板外观与 class，不改脚本、请求、轮询、校验与文案。下表同时是需求 16.5 要求的「设计稿未覆盖场景」逐项取舍；全部只使用现有令牌与基础组件，不引入令牌之外的颜色、字号或圆角。后续设计稿补充对应画板时，更新本表为实测值（需求 16.6）。

| 场景 | 取舍 |
| --- | --- |
| `MobileNavSheet` 两种面板 | 见「App shell 组件」。**设计稿未覆盖，需实现时定** |
| Visitor 四项底栏与 Visitor 侧栏 | 由 `tabModel(false)` 与 `navModel(false)` 生成，不画 FAB，不画管理组 |
| 侧栏「存档冒险」 | 浏览组中位于「梦境宇宙」之后、「统计」之前，`swords` 图标，与其他条目样式一致 |
| 中性、悲伤、离奇、未知情绪胶囊 | 直接使用 `--emotion-<key>` 与 `-tint`，规则与已画四种一致 |
| `JournalDreamCard` 全部操作与已珍藏态 | 见「梦境手记页」；已珍藏用 `--amber-300` |
| `/favorites` | `list` 宽度；卡片用 `.dream-surface`，内容保持情绪、日期、标题、摘要与详情链接；Owner 的「取消珍藏」用 Secondary sm，处理中文案沿用；加载、失败、空状态与操作失败提示沿用文案，失败用 `ErrorBlock block`/`card`，无重试 |
| `/calendar` | 月历七列网格；有梦日期 `--teal-tint` 底、数量标注 `--teal-300`；选中日期 `--teal-400` 描边；无梦日期 `--ink-850` 底、`--text-3` 文字，且不可点击；月份切换用 Secondary sm（带 `aria-label`）；「重试」用 `ErrorBlock retryable`；移动端单元格不小于 44×44 |
| `/universe` | 画布底 `--ink-900`；普通节点 `--teal-300`、选中节点 `--teal-400`、连线 `--ink-600` 至 `--teal-400` 随相关度；节点文字 12px `--text-2`；选中信息 `.surface`；空状态、无连线提示、加载与失败沿用文案；失败带「重试」 |
| `/archive` | 居中 `.surface` 卡片，`swords` 图标、`AppTag warning md`「即将推出」、说明文字与返回首页链接；不发起请求；仅在导航中可达，也可直链 |
| `/stories` | 列表卡片 `.dream-surface`（日期、标签、标题、摘要、来源场数，链接至详情）；Owner 的「删除」用 `AppButton danger sm`，处理中文案沿用；部分加载失败提示与「重试」按钮保留 |
| `/stories/[id]` | `prose` 宽度；正文 16px/行高 1.8；来源梦境列表；来源缺失显示「该梦已不存在」；Owner 的「删除故事」用 `AppButton danger`；返回链接用 `arrow-left` |
| `/assistant` | Visitor 提示保留；输入用 `AppTextarea`（最多 500 字）；「提问」primary、「取消」secondary；进度与工具状态、回答、终止原因与「回答可能不完整」提示、步数与 token、Trace 折叠区用 `.surface` 与 `.well`，Trace 用 `--font-mono`；终止原因用 `AppTag` |
| `/assistant/runs`、`/assistant/runs/[runId]` | 列表卡片用 `.dream-surface` 排版层级；分页按钮 Secondary sm；Visitor 提示、加载、失败、空状态沿用；详情时间线用 `.surface` |
| `/settings` | `.surface` 分区；连通状态点：成功 `--sage-400`、失败 `--clay-500`、检查中 `--text-3`，旁边始终有文字；「重新检测」Secondary；未登录跳转 `/login` 不变 |
| `/login` | 居中 `.surface` 卡片（宽 ≤ 400px）；口令用 `FormField` + `AppInput lg`（最长 128）；提交 `AppButton primary lg`；各类错误文案走 `FormField` 的 error 行 |
| 加载 / 空 / 错误态 | 加载用 `AppSkeleton` 并保留现有文案；空用 `EmptyState`，文案沿用；错误用 `ErrorBlock`，只有现有就有重试的页面才带重试 |

## Data Models

本次不新增后端数据结构。前端新增的类型都是展示层的派生类型。

```ts
// 导航
type NavGroup = 'browse' | 'create' | 'manage';
interface NavItem { to: string; label: string; icon: IconName; group: NavGroup; ownerOnly: boolean }
interface NavModel { groups: Array<{ group: NavGroup; title: string; items: NavItem[] }>; showRecord: boolean; footer: 'login' | 'logout' }
interface TabItem { key: 'home'|'calendar'|'record'|'stories'|'more'; to?: string; label: string; icon: IconName; ownerOnly: boolean }

// 情绪
type EmotionKey = 'joyful'|'peaceful'|'neutral'|'anxious'|'fearful'|'sad'|'bizarre'|'unknown';

// 记录弹窗（phase 与现有一致）
type RecordPhase = 'idle'|'submitting'|'pending'|'done'|'failed'|'timeout';
interface CounterState { text: string; over: boolean }

// 图表
type ChartTokens = Record<(typeof CHART_TOKEN_NAMES)[number], string>;

// 路由元信息
declare module '#app' { interface PageMeta { width?: 'list' | 'prose' } }
```

现有 `Dream`、`Story`、`DreamEmotion` 等类型不变。

### 文件与依赖变更

| 类别 | 变更 |
| --- | --- |
| 新增依赖 | `@lucide/vue`；dev：`happy-dom`、`@vue/test-utils`、`@vitejs/plugin-vue` |
| 保留依赖 | `echarts`、`echarts-wordcloud`、`vue-echarts` 全部保留 |
| 新增 utils | `icons.ts`、`emotion.ts`、`nav.ts`、`dream-format.ts`、`record-form.ts`、`chart-theme.ts`、`chart-options.ts`、`focus.ts`（含 `nextFocusIndex`） |
| 新增 composables | `useFocusTrap.ts`、`useChartTokens.ts` |
| 不新增 | `useRecordDialog`、`useDreamActions`、`useToast`、`AppToast`、`DREAM_DELETE_ENABLED`、任何后端接口 |
| 新增 / 重写组件 | 见组件清单；`EmotionPill.vue`、`RecordDreamDialog.vue`、`JournalDreamCard.vue`、`StoryComposer.vue`、`BaseChart.client.vue` 就地改造 |
| 修改 | `nuxt.config.ts`（引入 `tokens.css`）、`tokens.css`、`main.css`、`app.vue`、`types/dream.ts`、全部 `pages/*`（仅模板与样式） |
| 不改 | `composables/useStudio.ts`、`useOwnerSession.ts`、`useDreams.ts`、`useStories.ts`、`useAgentRun.ts` 及 `utils/` 现有文件的导出签名 |

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

属性反思：本版只保留仍适用的纯逻辑属性，并新增与功能保真相关的属性。

- 上一版的 `canSave`、`pendingProgress`、趋势几何、柱高、手写热力窗口等属性，随「保存按钮不因超长禁用」「不做三步进度」「保留 ECharts」而撤销。
- 记录表单属性改为 `validateDream` 与 `counterState`。
- 导航相关属性合并为三条：入口覆盖与可见性（含三种呈现一致）、底栏、当前项判定。
- 「图表配置只用令牌」与「图表数据口径不变」是 ECharts 方案下的新增属性。
- 摘要截断规则是现有行为的搬迁，用属性测试锁定，防止回归。

### Property 1: 情绪映射总是落入八种之一

*For any* 值 `v`（包括 `undefined`、`null`、任意字符串、数字、对象），`resolveEmotion(v)` 返回 `EMOTION_KEYS` 中的一个键；当 `v` 是七种已知情绪之一时返回其自身，否则返回 `'unknown'`。且 *for any* 键 `k`，`--emotion-<k>` 与 `--emotion-<k>-tint` 在 `tokens.css` 中都有声明。

**Validates: Requirements 5.1, 5.6, 5.7**

### Property 2: 记录表单校验与计数

*For any* 字符串 `text`，令 `n = text.trim().length`：`validateDream(text)` 在 `n < 1` 时返回「请输入梦的内容」，在 `n > 10000` 时返回含「10000」的超长提示，其余返回空串；`counterState(text).text` 等于 `` `${n} / 10000` ``，`counterState(text).over` 为真当且仅当 `n > 10000`。

**Validates: Requirements 7.5, 7.6, 7.7, 15.3**

### Property 3: 焦点循环保持在范围内且可逆

*For any* 整数 `total >= 1` 与 `0 <= current < total`，`nextFocusIndex(current, total, false)` 与 `nextFocusIndex(current, total, true)` 都在 `[0, total)` 内，并且先向前再向后（或反之）回到 `current`。

**Validates: Requirements 7.20, 14.3**

### Property 4: 日期格式化

*For any* 有效日期 `d`，`formatMonthDay(d.toISOString())` 匹配 `^\d{2}-\d{2}$` 且其月、日等于 `d` 的本地月、日；`formatDateTime(d.toISOString())` 匹配 `^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$` 且各分量等于 `d` 的本地分量。*For any* 无法解析的字符串，两者都返回空串。

**Validates: Requirements 4.6, 6.3, 9.13**

### Property 5: 梦境摘要截断规则

*For any* `summary`（可缺失）与 `rawContent`，令 `base = summary || rawContent || ''`：当 `base.length <= 90` 时 `dreamExcerpt` 返回 `base`；否则返回 `base` 的前 90 个字符加「…」，长度为 91。

**Validates: Requirements 4.6, 17.9**

### Property 6: 日记流元信息

*For any* `Dream` 数组 `ds`，当 `ds` 为空时 `formatJournalMeta(ds)` 返回空串；否则结果以 `共 ${ds.length} 场梦` 开头，并且当 `ds` 中至少有一个有效日期时，后缀为「 · 最近记录 M 月 D 日」，M、D 对应所有有效日期中最晚的一天（由 `dreamDateKey` 取得）；没有有效日期时无后缀。

**Validates: Requirements 3.7, 4.1**

### Property 7: 统计元信息

*For any* 非空 `Dream` 数组 `ds`，`formatStatsMeta(ds)` 以 `${ds.length} 场梦 · ${countEmotions(ds).length} 种情绪` 开头；当 `countByDay(ds)` 非空时，后缀的起始日期等于 `countByDay(ds)[0][0]`。

**Validates: Requirements 8.1**

### Property 8: 导航入口覆盖现有功能并按身份可见

*For any* 身份 `isOwner` 与呈现位置（侧栏、顶部菜单面板、底部更多面板）：

- 该位置的入口集合等于 `navModel(isOwner)` 的入口集合；
- Owner 的 `to` 集合包含全部现有导航入口 `/`、`/calendar`、`/universe`、`/archive`、`/stats`、`/journal`、`/stories`、`/favorites`、`/assistant`、`/settings`，且 `showRecord` 为真，页脚为「退出小屋」；
- Visitor 的 `to` 集合恰为 Owner 集合去掉 `/assistant` 与 `/settings`，`showRecord` 为假，页脚为「登录」；
- Visitor 集合是 Owner 集合的子集；
- 同一集合内 `to` 互不重复，每项 `ownerOnly` 为真当且仅当它属于管理组。

**Validates: Requirements 2.5, 2.6, 2.9, 2.15, 2.16, 2.17, 9.9, 9.10, 17.2, 17.3, 17.27**

### Property 9: 底栏条目与导航一致

*For any* 身份 `isOwner`，`tabModel(isOwner)` 的条目 `key` 序列：Owner 为 `home, calendar, record, stories, more`，Visitor 为 `home, calendar, stories, more`；每个带 `to` 的条目，其 `to` 要么是 `RECORD_LINK`（仅 Owner），要么出现在 `navModel(isOwner)` 的入口集合中。

**Validates: Requirements 9.3, 9.4, 17.2**

### Property 10: 当前导航项互斥且按路径段匹配

*For any* 形如 `/` 或 `/seg(/seg)*` 的路径 `p`，`NAV_ITEMS` 中 `isNavActive(item.to, p)` 为真的条目至多一个；*for any* 条目 `item`（`item.to !== '/'`）与任意非空段 `s`，`isNavActive(item.to, item.to + '/' + s)` 为真，而 `isNavActive(item.to, item.to + s)`（`s` 不以 `/` 开头）为假；`isNavActive('/', p)` 为真当且仅当 `p === '/'`。*For any* 现有子页路径，`/stories/<id>` 归属 `/stories`，`/assistant/runs` 与 `/assistant/runs/<id>` 归属 `/assistant`，而 `/dream/<id>` 与 `/login` 没有任何高亮条目。

**Validates: Requirements 2.11, 2.12, 2.14, 9.7**

### Property 11: 关键词样式确定且受限

*For any* 词表（`value >= 1`）与令牌表，`keywordStyles` 返回与输入等长的结果；每个颜色都属于 `{--teal-300, --amber-300, --emotion-sad, --emotion-bizarre}` 对应的令牌值；同一档位（相同 `value / max` 区间）颜色相同；字重 600 仅出现在前两档；对同一输入连续调用两次结果深度相等；*for any* 对输入的置换，每个词得到的样式不变。

**Validates: Requirements 8.9, 8.10, 8.11**

### Property 12: 热力档位单调

*For any* 非负整数 `a <= b`，`heatLevel(a) <= heatLevel(b)`，且 `heatLevel(0) = 0`、`heatLevel(1) = 1`、`heatLevel(n) = 2`（`n >= 2`）。

**Validates: Requirements 8.12**

### Property 13: 图表配置只引用令牌

*For any* 令牌表（每个令牌取互不相同的随机颜色字符串）与任意梦境数组，`buildChartTheme` 与四个 `build*Option` 输出中，所有颜色类字段（键名含 `color` / `Color`，包括逐词与逐点的颜色）的取值都属于该令牌表的取值集合，或为 `'transparent'`，不含任何硬编码字面量。

**Validates: Requirements 1.2, 5.5, 8.3, 8.7, 8.13, 16.4**

### Property 14: 图表数据口径保持现有

*For any* `Dream` 数组 `ds`：趋势选项的数据序列等于 `emotionTrend(ds)`，且纵轴 `min = -1`、`max = 1`；分布选项的柱数等于 `countEmotions(ds).length`，各柱值之和等于 `ds` 中带情绪的梦境数；词云选项的词序列等于 `countKeywords(ds)` 的名称序列；日历选项的数据日期集合等于 `countByDay(ds)` 的日期集合，且每个点的值等于对应次数。

**Validates: Requirements 8.2, 8.6, 8.8, 8.9, 8.12, 17.4, 17.16**

## Error Handling

| 场景 | 处理 |
| --- | --- |
| `/` 梦境列表加载失败 | `ErrorBlock block`，标题沿用现有文案，说明为 `error.message`，**无重试**（现有没有） |
| `/journal` 梦境列表加载失败 | 同上，沿用现有文案，无重试 |
| 详情页不存在 / 加载失败 | `ErrorBlock block`，「未找到这条梦境。」，下方返回日记流链接，无重试 |
| 统计页数据为空 | `EmptyState` 整页；无错误状态与重试 |
| 读一读原梦失败 | 沿用现有 `rawError`「读取原梦失败，请稍后重试」，`ErrorBlock card`，卡片其余内容保持不变，无重试 |
| Tag 更新失败 / 珍藏失败 | 沿用现有 `tagError` / `favError` 文案与 `role="alert"`，`ErrorBlock card`，无重试 |
| 记录弹窗：创建失败 | 沿用现有逻辑：`phase` 回到 `idle`，保留文本，错误行以 `role="alert"` 显示现有文案，用户再次点击「保存」即重试 |
| 记录弹窗：输入为空 / 超长 | 提交时 `validateDream` 返回现有文案，不发送请求；超长时计数变 `--clay-500`，保存按钮不禁用 |
| 记录弹窗：加工失败 / 超时 | `failed` 显示「重试加工」；`timeout` 显示现有文案；会话失效或服务不可用导致轮询失败时停止轮询并转 `timeout`，行为不变 |
| Studio 不可用 | 保存按钮禁用，弹窗顶部 `role="alert"`「服务暂不可用」，页面入口显示「服务暂不可用」，沿用现有 |
| 会话失效（401） | 沿用 `useStudio` 的处理；`NoticeBar` 显示「登录已失效，请重新登录」 |
| 无效情绪值 / 缺失字段 | `resolveEmotion` 归入 `unknown`；标题缺失显示「未命名的梦」；日期无效时日期区域留空 |
| 图表输入为空或含无效日期 | 沿用 `aggregate.ts` 的过滤行为；`keywordStyles` 对空词表返回空数组；`buildCalendarOption` 无数据时年份取当前年 |
| 图表令牌读取失败（令牌缺失） | `useChartTokens` 对缺失令牌返回空串，ECharts 回退到默认色；开发环境 `console.warn` 列出缺失令牌名 |
| 图标名拼写错误 | `IconName` 联合类型使 `nuxt typecheck` 失败；运行时 `AppIcon` 遇到未知名称输出空 `<svg>` 并在开发环境 `console.warn` |
| 仅图标按钮缺 `aria-label` | 开发环境 `console.warn`；单元测试覆盖 |
| 焦点恢复时触发元素已卸载 | 不抛错，不处理 |

## Testing Strategy

### 范围判断

本功能是 UI 改造，大部分验收条目是视觉与布局（像素、颜色、间距），**不适合属性测试**，对这些条目使用视觉对照与示例测试。属性测试只用于上面列出的纯逻辑函数。两类测试互补：属性测试覆盖大量输入，示例测试覆盖具体渲染与交互。「功能保真」的主要保护来自现有测试保持通过、属性 8 到 10 与 14，以及页面渲染的示例测试。

### 单元测试与示例测试

- **环境。** `vitest.config.ts` 增加 `plugins: [vue()]`，`include` 扩展为 `app/utils/**/*.test.ts`、`app/composables/**/*.test.ts`、`app/components/**/*.test.ts`。组件测试文件顶部加 `// @vitest-environment happy-dom`，纯函数测试保持 node 环境。现有测试不受影响。
- **组件可测性。** 新组件显式导入依赖，不使用 Nuxt 自动导入；需要 Nuxt 能力的部分（`NuxtLink`、`useStudio`）在测试中通过 `stubs` 或 mock 注入。
- **示例测试清单：**
  - `AppButton`：variant × size 类名；`disabled` / `loading` 下 `click` 不触发；`loading` 时宽度不变；仅图标且无 `ariaLabel` 时告警。
  - `AppTag`：`removable` 时点击 `x` 触发 `remove`；`aria-label` 沿用「移除 Tag …」。
  - `EmotionPill`：八种情绪渲染正确的 `--emotion-*` 变量。
  - `FormField` / `AppInput`：`invalid` 时 `aria-invalid`，错误行 `role="alert"`。
  - `EmptyState`：未传 `actionLabel` 时不显示按钮。`ErrorBlock`：`retryable` 为假时无「重试」。
  - `DreamCard`：整卡是指向 `/dream/<id>` 的单一链接；不渲染「读一读原梦」与「珍藏」；「未加工」标签仅在 `!aiProcessed` 时出现；最多 5 个关键词。
  - `JournalDreamCard`：Owner 与 Visitor 的操作可见性不变；已珍藏文案为「★ 已珍藏」；已选满 5 条时勾选框禁用。
  - `AppSidebar` / `BottomTab` / `MobileNavSheet`：Owner 与 Visitor 的条目数量；`aria-label="主导航"`；存档冒险条目存在且位于「梦境宇宙」与「统计」之间；「记录一场梦」链接为 `/journal?record=1` 且无 `aria-current`；Esc 关闭面板；关闭后焦点回到触发元素。
  - `RecordDreamDialog`：（mock `useStudio` 与假定时器）超长或全空白提交时显示现有错误文案且不发请求；超长时保存按钮不禁用；pending、done、failed、timeout 四种文案；pending 阶段只有「关闭」，failed 阶段另有「重试加工」；没有三步进度元素；Esc、点击遮罩、取消都停止轮询并关闭；打开后焦点在输入框；Tab 在容器内循环；关闭后焦点回到触发元素。
  - `journal.vue`：`?record=1` 且 Owner 时打开弹窗，关闭后 query 被移除；Visitor 不打开。
  - 对比度检查：读取 `tokens.css`，对关键前景/背景令牌对计算 WCAG 对比度，文字 ≥ 4.5、控件边界 ≥ 3。
  - 图表示例：`buildCalendarOption` 的年份取自数据最后一天所在年；`buildTrendOption` 的 `yAxis.name` 为「情绪分」。
- **回归。** 现有 `aggregate.test.ts`、`calendar.test.ts`、`question.test.ts`、`useStudio.test.ts`、`useAgentRun.test.ts` 必须保持通过（需求 15.1）。

### 属性测试

- **库：** `fast-check`（已安装，4.10.2），与 vitest 搭配，不自己实现属性测试框架。
- **配置：** 每个属性测试 `fc.assert(fc.property(...), { numRuns: 100 })`，至少 100 次。
- **一属性一测试：** 每条 Correctness Property 由一个属性测试实现，文件放在对应 util 旁。
- **标签：** 每个测试上方的注释使用格式 `Feature: dream-hut-ui-redesign, Property {编号}: {属性标题}`。
- **生成器要点：**
  - 属性 1：`fc.oneof(fc.anything(), fc.constantFrom(...七种已知值))`；令牌声明检查读取 `tokens.css` 文本。
  - 属性 2：`fc.string()`、仅由空白字符组成的字符串、`fc.string({ minLength: 10001 })` 混合。
  - 属性 3：`fc.integer` 约束 `total` 与 `current`。
  - 属性 4：`fc.date({ min: new Date(1970,0,1), max: new Date(2100,0,1), noInvalidDate: true })`；无效串用 `fc.constantFrom('', 'abc', 'not-a-date')`。
  - 属性 5：`fc.option(fc.string())` 作 `summary`，`fc.string()` 作 `rawContent`，长度跨越 90。
  - 属性 6、7：`fc.array(dreamArb)`，`dreamArb` 的日期字段混入有效与无效字符串，情绪字段含缺失。
  - 属性 8、9：`fc.boolean()` 生成 `isOwner`，`fc.constantFrom('sidebar','menu','more')` 生成呈现位置；现有导航入口清单写成测试内的常量，作为功能保真的基准。
  - 属性 10：路径由 `fc.array(fc.stringMatching(/^[a-z]{1,8}$/))` 拼接，另加固定的现有子页路径样例。
  - 属性 11：`fc.array(fc.record({ name: fc.string({ minLength: 1 }), value: fc.integer({ min: 1, max: 500 }) }))`，置换用 `fc.shuffledSubarray` 或随机重排。
  - 属性 12：`fc.nat(1000)`。
  - 属性 13：令牌表为 `CHART_TOKEN_NAMES` 到互不相同随机十六进制串的映射；递归收集输出对象中键名含 `color` / `Color` 的字符串叶子。
  - 属性 14：`fc.array(dreamArb)`，并与 `aggregate.ts` 的输出逐项对比。

### 视觉与集成检查（非自动化）

- **视觉对照：** 每个画板对照 `design/preview/01-journal.png` 至 `06-components.png`，在 1440×1024 与 390×844 下人工比对。设计稿未画出的页面按「其余页面的风格套用」表检查风格一致即可。
- **断点冒烟：** 在 480、768、1024、1280 宽度下检查无横向滚动条（需求 14.6），统计页日历卡片内部滚动不算页面横向滚动。
- **功能保真走查：** 以需求 17 的清单为准，Owner 与 Visitor 各走一遍全部页面，核对入口、操作、状态文案与权限与改版前一致。
- **旧变量零引用：** 迁移完成后运行上文的 `grep`，结果必须为空。
- **构建：** `vitest run`、`nuxt typecheck`、`nuxt build`（需求 15.1、15.2）。

## 迁移与回归顺序

每一步结束都应能通过 `vitest run` 并正常启动页面。

1. **基础：** 引入 `tokens.css`；改 `--atmosphere` 并新增令牌；`main.css` 加临时旧变量别名；安装 `@lucide/vue`；扩展 vitest 配置。
2. **纯逻辑：** 新增 `emotion.ts`、`nav.ts`、`dream-format.ts`、`record-form.ts`、`chart-theme.ts`、`chart-options.ts`、`focus.ts` 及其属性测试；`types/dream.ts` 的 `EMOTION_META` 改读令牌。
3. **基础组件：** `AppIcon`、`AppButton`、`AppTag`、`EmotionPill`、表单控件、`EmptyState`、`ErrorBlock`、`AppSkeleton`、`NoticeBar`，附示例测试。
4. **App shell：** `BrandMark`、`AppSidebar`、`MobileTopBar`、`BottomTab`、`MobileNavSheet`、`AtmosphereLayer`、`useFocusTrap`；重写 `app.vue`，侧栏、底栏与面板的「记录一场梦」都指向 `/journal?record=1`。
5. **日记流与手记：** `DreamCard` 与 `index.vue`；`JournalDreamCard`、`StoryComposer`、`journal.vue` 改外观；`RecordDreamDialog` 改外观并接入 `useFocusTrap`；`dream/[id].vue`。
6. **统计页：** `useChartTokens`、`BaseChart` 注册主题、`ChartCard`、`stats.vue` 改用选项构造函数；词云改确定性配色。依赖不变。
7. **其余页面：** `/favorites`、`/calendar`、`/universe`、`/archive`、`/stories*`、`/assistant*`、`/settings`、`/login` 按「其余页面的风格套用」表套用骨架与组件。
8. **收尾：** 删除 `main.css` 的临时别名块与废弃全局类；运行 grep 零引用检查；视觉对照、断点冒烟、功能保真走查；`vitest run`、`nuxt typecheck`、`nuxt build`。
