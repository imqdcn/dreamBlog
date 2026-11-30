# Requirements Document

## Introduction

本功能按照设计稿 `design/dream-hut.pen`（预览图位于 `design/preview/01-journal.png` 至 `06-components.png`，帧级规格见 `frontend/PENCIL-FRAMES.md`，规范见 `frontend/DESIGN.md`）对 Nuxt 前端（`frontend/`）进行 UI 改造。改造范围是视觉与布局：深色单主题、侧栏导航、日记流卡片、梦境详情、记录一场梦弹窗、统计页、移动端导航以及通用组件（按钮、表单、标签、状态）。现有数据接口、路由路径与业务逻辑保持不变。

**现有功能优先原则（最高优先级）**：设计稿是根据现有前端代码反向推导出来的，存在遗漏与不一致。本需求以当前前端已有的功能、路由、导航入口、权限行为与数据交互为准，设计稿只提供视觉风格，包括颜色、字体、间距、圆角、阴影、图标、组件外观与布局气质。处理规则如下：

1. 设计稿没有而现有代码有的功能一律保留，并用设计稿的视觉语言补画。
2. 设计稿有而现有代码没有的功能不新增，该部分只作视觉参考。
3. 设计稿与现有功能冲突时，以现有功能为准，设计稿数值仍用于现有元素的视觉呈现。

该原则对本文档中所有需求生效。某条需求与 Requirement 17（功能保真）冲突时，以 Requirement 17 为准。

设计稿核对说明：设计稿共 6 个画板：

1. 日记流（桌面）
2. 梦境详情
3. 记录一场梦（idle 状态，弹窗叠在日记流之上）
4. 统计
5. 移动端日记流（390×844）
6. 组件板（1440×1600，含 pending 弹窗、表单、标签、状态、Toast 与卡片三面）

设计稿没有使用 Pencil 变量，全部颜色为硬编码十六进制值，也没有可复用组件。因此 `tokens.css` 是色值的唯一来源。设计稿文字节点全部使用 PingFang SC，对应 `tokens.css` 中 `--font-ui` 的回退链。设计稿实测值与 `PENCIL-FRAMES.md` 或 `tokens.css` 不一致时，以设计稿实测值为准。

现状：`tokens.css` 已含设计令牌，但 `app.vue` 仍使用旧变量（`--accent`、`--bg-soft`、`--text-dim`）与 200px 侧栏；移动端（视口不大于 720px）仅把侧栏改为顶部纵向堆叠，没有顶栏与底部标签栏。

## Glossary

- **Frontend_App**: `frontend/` 目录下的 Nuxt 4 前端应用，`ssr: false` 的纯静态 SPA。
- **Design_Reference**: 设计稿及其预览图、帧级规格与规范文档，仅作为视觉风格来源。
- **Feature_Inventory**: Requirement 17 列出的、改版前 Frontend_App 已有的页面、入口、操作、权限与数据行为清单。
- **Studio_Service**: Owner 写操作与 AI 加工的后端服务；不可用时 Frontend_App 显示「服务暂不可用」。
- **Design_Tokens**: `frontend/app/assets/css/tokens.css` 中声明的 CSS 变量集合（色板、字体、间距、圆角、阴影、动效、层级）。
- **Sidebar**: 桌面端左侧固定导航栏，宽度 232px。
- **Nav_Item**: Sidebar 中的单个导航链接。
- **Brand_Mark**: Sidebar 品牌区的 20×20px 自绘圆环标识，由描边圆环与居中实心圆点组成。
- **Atmosphere_Layer**: 页面顶部的青色线性渐变氛围层，全站唯一允许使用渐变的位置。
- **Lucide_Icon**: 来自 Lucide 图标库的 stroke 风格图标，是 Frontend_App 统一使用的图标集。
- **Journal_Page**: 日记流页面（路由 `/`），按时间列出全部梦境，整张卡片是指向详情的链接。
- **Manuscript_Page**: 梦境手记页面（路由 `/journal`），含故事创作面板、梦境卡片与记录入口。
- **Dream_Card**: Journal_Page 中展示单场梦的卡片。
- **Manuscript_Card**: Manuscript_Page 中展示单场梦的卡片，含读一读原梦、详情、编辑标签、珍藏等操作。
- **Emotion_Pill**: 以情绪色着色、带表情符号的胶囊标签。
- **Record_Dialog**: 「记录一场梦」弹窗，状态包括 idle、submitting、pending、done、failed、timeout。
- **Detail_Page**: 梦境详情页面（路由 `/dream/[id]`）。
- **Stats_Page**: 统计页面（路由 `/stats`）。
- **Archive_Page**: 存档冒险占位页面（路由 `/archive`）。
- **Mobile_Layout**: 视口宽度不超过 768px 时的布局。
- **Mobile_TopBar**: Mobile_Layout 下顶部 56px 高的栏，含品牌名与菜单按钮。
- **Bottom_Tab**: Mobile_Layout 下的底部标签栏，Owner 五项，Visitor 四项。
- **Mobile_Menu_Panel**: 点击 Mobile_TopBar 菜单按钮后展示的导航面板。
- **Mobile_More_Panel**: 点击 Bottom_Tab「更多」项后展示的导航面板。
- **Owner**: 已通过小屋登录、可编辑内容的用户。
- **Visitor**: 未登录、只读浏览的用户。
- **Component_Library**: 按钮、表单控件、标签、状态组件（空状态、骨架、错误、通知条）的统一样式集合。
- **Uncovered_Scenario**: 设计稿没有画出、但现有 Frontend_App 已有的页面、状态或组件实例，按设计稿视觉语言补画。

## Requirements

### Requirement 17: 功能保真（总括）

**User Story:** As a 现有用户, I want 视觉改版后所有页面、入口、操作与权限行为保持不变, so that 改版不会让我失去任何已在使用的功能。

#### Acceptance Criteria

1. THE Frontend_App SHALL 在改版前后保持每个页面的路由路径不变。
2. THE Frontend_App SHALL 在改版后使 Feature_Inventory 中每个导航入口在桌面端与 Mobile_Layout 中均可到达。
3. THE Frontend_App SHALL 在改版前后保持每个入口与操作对 Owner 与 Visitor 的可见性、可用性不变。
4. THE Frontend_App SHALL 在改版前后保持每个页面的数据请求、轮询、校验规则、状态文案与错误处理不变。
5. WHEN Design_Reference 包含现有 Frontend_App 没有的功能或数据, THE Frontend_App SHALL 不新增该功能，仅采用其视觉样式。
6. WHEN 现有 Frontend_App 含有 Design_Reference 没有画出的功能, THE Frontend_App SHALL 保留该功能，并以 Design_Tokens 与 Component_Library 补画其视觉。
7. WHEN Design_Reference 的文案、步骤或数据与现有 Frontend_App 的状态不符, THE Frontend_App SHALL 沿用现有文案与状态。
8. THE Frontend_App SHALL 保留以下全局行为：Studio 通知消息显示于主内容区顶部并带 `role="status"`；Studio_Service 不可用时相关入口显示「服务暂不可用」；会话失效时显示「登录已失效，请重新登录」。
9. THE Frontend_App SHALL 在 Journal_Page 保留：从梦境列表读取数据；加载中、加载失败（含错误信息）与空列表三种状态；每张 Dream_Card 显示情绪、日期、「未加工」标记、标题、摘要与最多 5 个关键词；整张卡片链接至 Detail_Page。
10. THE Frontend_App SHALL 在 Manuscript_Page 保留：页面标题；Owner 专属的「记录一场梦」按钮（Studio_Service 不可用时禁用并提示）；Owner 专属的故事创作面板；新生成故事的置顶展示与指向「梦的另一种可能」的链接；梦境列表及其加载中、失败与空状态；`?record=1` 参数打开 Record_Dialog；Owner 进入页面时探测 Studio_Service 可用性。
11. THE Frontend_App SHALL 在故事创作面板保留：已选场数「N / 5」与所选标题列表；四种故事风格单选（温柔童话、悬疑、科幻、散文诗）；「开始创作并收藏」与「清空选择」按钮；生成中状态；409、服务不可用与其他失败的错误提示。
12. THE Frontend_App SHALL 在 Manuscript_Card 保留：情绪、日期、Owner 专属的「作为故事灵感」勾选（已选满 5 条时禁用其余）、标题、标签列表、「读一读原梦」展开与收起及其读取中与失败提示、「详情」链接、Owner 专属的「编辑标签」与「完成」切换、标签移除、标签新增（1 至 20 个字符，最多 10 个）、Owner 专属的珍藏切换与各类行内错误提示。
13. THE Frontend_App SHALL 在 Detail_Page 保留：返回日记流链接；加载中与未找到两种状态；情绪、含时间的日期、存在时显示的「清晰度 N/5」、标题、摘要、关键词与原始口述。
14. THE Frontend_App SHALL 在 Detail_Page 不提供编辑、珍藏与删除梦境操作，因为改版前不存在这些操作。
15. THE Frontend_App SHALL 在 Record_Dialog 保留：多行输入；以去除首尾空白后的长度显示「N / 10000」；提交时校验（空内容提示「请输入梦的内容」，超长提示字数上限）；保存中状态；创建后每 2 秒轮询加工状态，最长 60 秒；pending、done、failed、timeout 四种状态文案；failed 状态的「重试加工」；点击遮罩、取消或关闭可关闭并停止轮询；创建成功后通知父页面刷新列表。
16. THE Frontend_App SHALL 在 Stats_Page 保留四张图：按日平均情绪分的情绪趋势折线图（纵轴 −1 至 1）、按情绪计数的分布柱状图、关键词云、梦境日历热力图（含悬浮提示）；并保留加载中与数据不足两种状态。
17. THE Frontend_App SHALL 在「梦境日历」页（`/calendar`）保留：月份切换（上一月、下一月）、星期表头、前置空白格、有梦日期的数量标注、仅有梦的日期可点击、选中日期后列出当日梦境并链接至详情、加载中与失败状态及「重试」按钮。
18. THE Frontend_App SHALL 在「梦境宇宙」页（`/universe`）保留：向 Studio_Service 匿名读取关系图；少于 2 个节点时显示空状态；节点环形布局、连线按相关度改变透明度与粗细；节点可点击或以 Enter、空格键选中；选中后显示标题、日期、标签与「读一读原梦」链接；无连线时的提示；加载中与失败状态及「重试」按钮。
19. THE Frontend_App SHALL 在「珍藏的梦」页（`/favorites`）保留：珍藏梦境列表（情绪、日期、标题、摘要，链接至详情）、Owner 专属的「取消珍藏」及处理中状态、加载中、失败、空状态与操作失败提示。
20. THE Frontend_App SHALL 在「梦的另一种可能」页（`/stories`）保留：故事列表（日期、标签、标题、摘要、来源场数，链接至故事详情）、Owner 专属的「删除」及删除中状态、加载中、空状态、部分加载失败提示及「重试」按钮。
21. THE Frontend_App SHALL 在故事详情页（`/stories/[id]`）保留：返回故事列表链接、日期、标签、标题、正文、来源梦境列表（来源已不存在时显示「该梦已不存在」）、Owner 专属的「删除故事」，以及加载中、未找到与删除失败状态。
22. THE Frontend_App SHALL 在「梦境分析助手」页（`/assistant`）保留：Visitor 看到仅限 Owner 的提示；Owner 看到运行记录链接、最多 500 字的提问输入、「提问」与「取消」按钮、实时进度步骤与工具状态、回答（含指向梦境的链接）、终止原因与「回答可能不完整」提示、步数、token 与估算成本、可折叠的 Trace。
23. THE Frontend_App SHALL 在运行记录页（`/assistant/runs`）与运行详情页（`/assistant/runs/[runId]`）保留：Visitor 提示、列表（时间、终止原因、问题、token、成本、耗时）、分页（上一页、下一页、第 N / M 页）、加载中、失败与空状态，以及详情中的回答、统计信息与步骤时间线。
24. THE Frontend_App SHALL 在「小屋设置」页（`/settings`）保留：未登录时跳转至 `/login`；显示 Studio 地址、连通状态与「重新检测」按钮、会话到期时间。
25. THE Frontend_App SHALL 在登录页（`/login`）保留：口令输入（最长 128 字符）、提交中状态，以及口令不正确、尝试次数过多、服务不可用与其他失败的错误提示；登录成功后跳转至 `/`。
26. THE Frontend_App SHALL 在 Archive_Page 保留：标题「存档冒险」、「即将推出」标记、说明文字与返回首页链接，且不发起任何请求。
27. THE Frontend_App SHALL 在 Sidebar 与移动端导航中保留：Visitor 的「登录」入口、Owner 的「退出小屋」入口，以及 Owner 专属的「梦境分析助手」「记录一场梦」「小屋设置」。

### Requirement 1: 设计令牌、图标与全局样式

**User Story:** As a 前端开发者, I want 全站样式与图标统一取自 Design_Tokens 与 Lucide, so that 页面颜色、字体、间距与图标与设计稿一致。

#### Acceptance Criteria

1. THE Frontend_App SHALL 在全局样式入口中先引入 Design_Tokens，再引入 `main.css`。
2. THE Frontend_App SHALL 以 `--ink-950` 作为页面底色，并以 `--text-1` 作为默认文字色。
3. THE Frontend_App SHALL 声明 `color-scheme: dark`，使原生控件呈现暗色。
4. THE Frontend_App SHALL 将旧变量（`--accent`、`--accent-2`、`--bg-soft`、`--text-dim`、`--border`）的所有引用替换为 Design_Tokens 中的对应变量。
5. THE Frontend_App SHALL 仅在 Atmosphere_Layer 中使用渐变背景。
6. THE Frontend_App SHALL 使用 `--font-ui` 作为正文字体，并使用 `--fs-*`、`--lh-*`、`--fw-*` 令牌设置字号、行高与字重。
7. WHEN 元素获得键盘焦点, THE Frontend_App SHALL 显示宽度 2px、偏移 2px、颜色 `--teal-400` 的焦点轮廓。
8. WHERE 用户系统设置为减少动态效果, THE Frontend_App SHALL 取消过渡与动画。
9. THE Frontend_App SHALL 使用 Lucide_Icon 作为全部界面图标，并在设计阶段选定具体的 Lucide 依赖包。
10. THE Frontend_App SHALL 按下列尺寸渲染 Lucide_Icon：侧栏条目 18px、主按钮与按钮内图标 16px、返回链接 `arrow-left` 16px、弹窗关闭 `x` 20px、可移除标签 `x` 12px、通知条关闭 `x` 14px、错误 `circle-alert` 14px 至 16px、成功 `circle-check` 16px、空状态 `sparkles` 32px、复选 `check` 12px、珍藏 `star` 16px、删除 `trash` 16px、移动顶栏菜单 `menu` 24px、移动底栏图标 22px、浮动记录按钮 `plus` 20px。
11. THE Frontend_App SHALL 为每个仅含图标、无可见文字的按钮提供 `aria-label`。
12. THE Frontend_App SHALL 将 `--state-disabled-opacity` 之外的 disabled 配色以独立 disabled 令牌提供，令牌值由 Requirement 10 规定。
13. THE Frontend_App SHALL 以 Lucide_Icon 取代界面装饰性表情符号（例如侧栏标题中的月亮、空状态文案末尾的符号），文案其余文字保持不变；Emotion_Pill 中的情绪表情符号除外。

### Requirement 2: 侧栏导航

**User Story:** As a 用户, I want 与设计稿视觉一致的分组侧栏且现有入口一个不少, so that 我能像以前一样到达每个页面。

#### Acceptance Criteria

1. THE Sidebar SHALL 在视口宽度大于 768px 时固定于左侧，宽度为 232px，高度为整屏高度，底色为 `#080C10`，右侧带 1px `--ink-600` 描边。
2. THE Sidebar SHALL 在左上 20px、24px 处显示品牌区，由 Brand_Mark 与文字「梦境日记」（18px、字重 600、`--text-1`）组成，两者间距 8px，且品牌区链接至 `/`。
3. THE Brand_Mark SHALL 由描边 `--teal-400`、填充 `rgba(95,179,164,.10)` 的圆环，以及居中的 6px 实心圆点（`--teal-300`）组成，且不使用月亮图标。
4. WHILE 当前用户为 Owner, THE Sidebar SHALL 在品牌区下方显示主按钮「记录一场梦」：宽 192px、高 44px、`--paper-100` 底、10px 圆角、16px `plus` 图标与 14px 字重 500 文字（`--text-inverse`）。
5. THE Sidebar SHALL 按以下顺序与图标展示三个分组的 Nav_Item：浏览组为日记流（`house`）、梦境日历（`calendar`）、梦境宇宙（`compass`）、存档冒险（`swords`）、统计（`chart-line`）；创作组为梦境手记（`file-text`）、梦的另一种可能（`book-open`）、珍藏的梦（`heart`）；管理组为梦境分析助手（`bot`）、小屋设置（`settings`）。
6. THE Sidebar SHALL 将「存档冒险」置于浏览组中「梦境宇宙」之后、「统计」之前，并将其标注为设计稿未覆盖、按设计稿视觉语言补画的条目；`swords` 图标为设计阶段可替换的候选（可改用 `scroll`），但须是 Lucide_Icon 且与其他 Nav_Item 描边风格一致。
7. THE Sidebar SHALL 为每个分组显示 12px、字重 500、字距 0.08em、`--text-3` 的分组标题「浏览」「创作」「管理」。
8. THE Sidebar SHALL 为每个 Nav_Item 提供宽 192px、高 40px、10px 圆角、位于 x=16px 的 18px 图标、位于 x=42px 的 14px 文字。
9. THE Sidebar SHALL 将 Nav_Item 与路由按下表对应：日记流 `/`、梦境日历 `/calendar`、梦境宇宙 `/universe`、存档冒险 `/archive`、统计 `/stats`、梦境手记 `/journal`、梦的另一种可能 `/stories`、珍藏的梦 `/favorites`、梦境分析助手 `/assistant`、小屋设置 `/settings`。
10. WHEN Owner 点击「记录一场梦」, THE Sidebar SHALL 沿用现有跳转 `/journal?record=1`，由 Manuscript_Page 打开 Record_Dialog，且该按钮不显示当前路由高亮。
11. WHILE 某 Nav_Item 对应当前路由, THE Sidebar SHALL 以 `rgba(95,179,164,.12)`（`--teal-tint`）底色、位于 x=8px 的 2×20px `--teal-400` 圆角 1px 左竖线、`--teal-300` 的图标与字重 500 的 `--teal-300` 文字呈现该 Nav_Item。
12. WHILE 某 Nav_Item 不对应当前路由, THE Sidebar SHALL 以 `--text-3` 图标与 `--text-2` 文字呈现该 Nav_Item。
13. WHEN 用户悬停非当前 Nav_Item, THE Sidebar SHALL 将其底色变为 `--ink-800`，且不产生位移。
14. THE Sidebar SHALL 沿用现有当前路由判定：「日记流」仅在路由恰为 `/` 时高亮，其余 Nav_Item 在路由匹配其路径或其子路径时高亮。
15. THE Sidebar SHALL 向 Owner 与 Visitor 都显示浏览组与创作组的全部 Nav_Item，包括梦境手记、珍藏的梦与梦的另一种可能。
16. WHILE 当前用户为 Visitor, THE Sidebar SHALL 隐藏管理组（含分组标题）、「记录一场梦」按钮与「退出小屋」，并在底部显示「登录」链接，链接至 `/login`。
17. WHILE 当前用户为 Owner, THE Sidebar SHALL 在底部展示「退出小屋」（`log-out` 图标），其上方带 1px `--ink-600` 分隔线。
18. WHEN Owner 点击「退出小屋」, THE Sidebar SHALL 触发现有的退出会话逻辑。
19. THE Sidebar SHALL 为导航容器设置 `aria-label="主导航"`。

### Requirement 3: 页面骨架与氛围层

**User Story:** As a 读者, I want 一致的页面背景与内容宽度, so that 各页面阅读体验统一。

#### Acceptance Criteria

1. THE Frontend_App SHALL 在每个页面顶部渲染 Atmosphere_Layer：桌面端高度 360px，Mobile_Layout 高度 260px，自 `rgba(95,179,164,.08)` 至透明的青色线性渐变，叠在 `--ink-950` 之上。
2. THE Frontend_App SHALL 将 Atmosphere_Layer 作为全站唯一的渐变，并以设计稿的线性渐变为准，取代 `--atmosphere` 令牌中的两个径向渐变。
3. THE Frontend_App SHALL 由设计阶段决定是否保留 amber 光斑，且光斑如保留须在 design.md 中说明理由。
4. THE Frontend_App SHALL 在桌面端将主内容区起点置于 Sidebar 右侧，并按页面类型限制内容宽度：列表页 920px、阅读页 680px、统计页 920px。
5. THE Frontend_App SHALL 将各页面主内容区水平居中于 Sidebar 右侧剩余空间；在 1440px 画板中，宽 920px 的内容区左缘位于 x=376px（Sidebar 232px 加 144px 间距）。
6. THE Frontend_App SHALL 将各页面现有的标题（例如「梦境手记」「梦境日历」「珍藏的梦」）以 30px、字重 600 呈现；WHERE 页面现有没有标题（Journal_Page 与 Stats_Page）, THE Frontend_App SHALL 以对应导航名称「日记流」「统计」作为纯展示标题。
7. THE Frontend_App SHALL 在页面标题下方以 13px、`--text-3` 显示元信息行，且元信息仅使用已加载的现有数据计算，数据不可得时不显示该行。
8. WHEN Studio 通知消息存在, THE Frontend_App SHALL 在主内容区顶部以 `--ink-800` 底色与 Toast 视觉语言（12px 圆角、左侧 2px 色条、`--text-1` 13px 文字）展示该消息，并设置 `role="status"`，且不改变其显示位置与消失时机。

### Requirement 4: 日记流页面与梦境卡片

**User Story:** As a 读者, I want 日记流以清晰的卡片展示每场梦, so that 我能快速浏览情绪、摘要与标签。

#### Acceptance Criteria

1. THE Journal_Page SHALL 显示标题「日记流」与元信息「共 N 场梦 · 最近记录 M 月 D 日」（13px、`--text-3`），其中 N 与日期由现有梦境列表计算。
2. THE Journal_Page SHALL 以宽度 920px、间距 16px 的纵向列表展示 Dream_Card，列表顺序与改版前一致。
3. THE Dream_Card SHALL 在桌面端使用 `--ink-850` 底色、1px `--ink-700` 描边与 16px 圆角，默认高度 192px，内容超出时高度随内容增长。
4. THE Dream_Card SHALL 在左侧显示 3px 宽、颜色为该梦情绪色 60% 的色条。
5. THE Dream_Card SHALL 在桌面端依次显示高 24px 的元信息行（情绪胶囊与日期）、位于 y=56px 的标题（18px、字重 600、单行省略）、位于 y=88px 的摘要（15px、最多 2 行）以及位于 y=150px 的底部行。
6. THE Dream_Card SHALL 沿用现有内容规则：日期格式为「YYYY-MM-DD HH:mm」；标题缺失时显示「未命名的梦」；摘要取摘要字段，缺失时取原文，超过 90 个字符时截断并加「…」；底部行以标签样式显示最多 5 个关键词。
7. WHERE 梦境尚未经过 AI 加工, THE Dream_Card SHALL 在日期右侧显示「未加工」标签：高 20px、圆角 999px、底色 `rgba(227,181,103,.12)`、水平内边距 8px、11px 字重 500 的 `--amber-300` 文字。
8. THE Dream_Card SHALL 使整张卡片成为指向该梦 Detail_Page 的单一链接，并在底部行最右以 13px、`--teal-400` 显示非独立聚焦的「详情」文字作为链接视觉提示。
9. THE Dream_Card SHALL 不在 Journal_Page 显示「读一读原梦」与「珍藏」操作，因为改版前 Journal_Page 没有这些操作；这些操作保留在 Manuscript_Card（见 Requirement 13）。
10. WHEN 用户悬停 Dream_Card, THE Dream_Card SHALL 将底色变为 `--ink-800`、描边变为 `--ink-600`，与组件板的 raised 卡片面一致，且不产生位移或缩放。
11. WHEN 用户点击 Dream_Card, THE Frontend_App SHALL 导航至该梦的 Detail_Page。
12. IF 梦境列表为空, THEN THE Journal_Page SHALL 显示空状态，文案沿用现有「还没有任何梦境记录。对小智说「帮我记录一个梦……」来创建第一条吧」，视觉见 Requirement 12。
13. WHILE 梦境列表正在加载, THE Journal_Page SHALL 显示骨架卡片，骨架填充色为 `--ink-750`，并保留文字「正在加载梦境…」供辅助技术读取。
14. IF 梦境列表加载失败, THEN THE Journal_Page SHALL 显示区块错误状态，沿用现有文案与错误信息，且不显示「重试」按钮，因为改版前该页面没有重试操作。

### Requirement 5: 情绪胶囊与情绪色

**User Story:** As a 读者, I want 情绪以固定颜色一致呈现, so that 我能凭颜色识别情绪。

#### Acceptance Criteria

1. THE Emotion_Pill SHALL 支持愉悦、平静、中性、焦虑、恐惧、悲伤、离奇与未知八种情绪，颜色取自 `--emotion-*` 令牌。
2. THE Emotion_Pill SHALL 在桌面端使用高度 24px、圆角 999px、该情绪色 14% 透明度的底色，以及该情绪主色的 12px 字重 500 文字。
3. THE Emotion_Pill SHALL 在 Mobile_Layout 的卡片中使用高度 22px、11px 文字。
4. WHERE 情绪为中性、悲伤、离奇或未知, THE Emotion_Pill SHALL 按 `--emotion-*` 令牌呈现（设计稿组件板仅画出愉悦、平静、焦虑、恐惧四种）。
5. THE Frontend_App SHALL 仅在 Emotion_Pill、Dream_Card 左侧色条与 Stats_Page 情绪分布柱中使用情绪色（见 Requirement 8）。
6. THE Frontend_App SHALL 从 Design_Tokens 读取情绪色，并移除 `types/dream.ts` 中与之重复的硬编码色值，`emotionMeta` 的函数签名保持不变。
7. IF 梦境的情绪值缺失或不在已定义的七种之内, THEN THE Emotion_Pill SHALL 使用「未知」情绪的样式。

### Requirement 6: 梦境详情页

**User Story:** As a 读者, I want 详情页以阅读为中心, so that 我能专注于梦境内容。

#### Acceptance Criteria

1. THE Detail_Page SHALL 在 680px 宽的阅读栏中依次显示返回链接、标题（38px、字重 500、最多 2 行）、元信息行、摘要、关键词与原始口述。
2. THE Detail_Page SHALL 将返回链接显示为 16px `arrow-left` 图标与现有文字「返回日记流」（14px、`--text-2`），两者间距 6px，链接至 `/`。
3. THE Detail_Page SHALL 在元信息行显示情绪胶囊、格式为「YYYY-MM-DD HH:mm」的日期，且仅当梦境数据含数值型清晰度时显示「清晰度 N/5」标签；该标签为高 20px、11px 字重 500、内边距 8px 的 Neutral 小尺寸。
4. WHERE 梦境含摘要, THE Detail_Page SHALL 将摘要设为 16px、行高 1.8、`--text-2`。
5. WHERE 梦境含关键词, THE Detail_Page SHALL 将关键词以中性标签展示，并将「关键词」与「原始口述」小标题设为 12px、字重 500、字距 0.08em、`--text-3`。
6. THE Detail_Page SHALL 将原始口述置于 `#0C1217`（`--ink-900`）底、1px `--ink-600` 描边、10px 圆角、16px 内边距的容器中，文字为 15px、行高 1.8、`--text-1`，并以纯文本渲染。
7. THE Detail_Page SHALL 不显示「珍藏」「编辑标签」与「删除」操作，因为改版前 Detail_Page 没有这些操作，且本次不新增任何后端能力；设计稿底部操作区的按钮视觉仅作 Component_Library 的样式参考。
8. THE Detail_Page SHALL 对 Owner 与 Visitor 呈现完全相同的内容。
9. WHILE 梦境正在加载, THE Detail_Page SHALL 显示现有文案「加载中…」及骨架块。
10. IF 梦境不存在或加载失败, THEN THE Detail_Page SHALL 显示区块错误状态，沿用现有文案「未找到这条梦境。」，并保留返回日记流的链接，且不显示「重试」按钮。

### Requirement 7: 记录一场梦弹窗

**User Story:** As a Owner, I want 一个专注的记录弹窗, so that 我能快速写下梦境并了解整理进度。

#### Acceptance Criteria

1. THE Record_Dialog SHALL 在 idle 状态使用宽 560px 的容器，底色 `--ink-850`，1px `--ink-600` 描边，20px 圆角，24px 内边距，阴影 `0 32px 64px rgba(0,0,0,.65)`，并居中于视口。
2. THE Record_Dialog SHALL 使用 `rgba(4,7,10,.66)` 的遮罩覆盖整个视口，并在容器上不绘制内部高光（`--inner-hi`）。
3. THE Record_Dialog SHALL 在 idle 状态显示现有标题「记录一场梦」、20px `--text-2` 的 `x` 关闭按钮、512×240px 的多行输入框、字数计数「N / 10000」（12px、`--text-3`、右对齐），以及「取消」（Secondary lg）与「保存」（Primary lg）按钮；两个按钮文字为 15px，「保存」字重 500。
4. THE Record_Dialog SHALL 为输入框设置 `--ink-900` 底、1px `--border-control` 描边、10px 圆角、12px 内边距，以及 15px `--text-3` 的现有占位文字「把昨晚的梦写下来…」。
5. WHEN 用户输入文字, THE Record_Dialog SHALL 实时更新字数计数，计数按去除首尾空白后的长度计算。
6. IF 去除首尾空白后的输入长度超过 10000, THEN THE Record_Dialog SHALL 将计数显示为错误色 `--clay-500`，并在提交时沿用现有错误文案且不发送请求。
7. IF 输入内容为空或仅含空白字符, THEN THE Record_Dialog SHALL 在提交时沿用现有错误文案「请输入梦的内容」且不发送请求。
8. WHEN 用户点击「保存」, THE Record_Dialog SHALL 提交现有的创建梦境请求，并在请求期间显示 loading 态按钮「保存中…」且禁用输入。
9. WHEN 创建请求成功, THE Record_Dialog SHALL 通知父页面刷新列表，切换到 pending 状态，并每 2 秒轮询加工状态，最长 60 秒。
10. WHILE 处于 pending 状态, THE Record_Dialog SHALL 沿用现有状态文案「梦已保存，AI 正在加工中…」，并以 10px、2px 描边的空心环 `--teal-400` 与 `role="status"` 呈现，不显示三步进度、预计时长与已用时，因为现有后端仅返回 pending、done、failed 三种状态。
11. WHILE 处于 done 状态, THE Record_Dialog SHALL 沿用现有文案「已完成：标题、摘要与情绪已生成」，并以 16px `circle-check`（`--teal-300`）呈现。
12. WHILE 处于 failed 状态, THE Record_Dialog SHALL 沿用现有文案「加工失败，原文已保留，可重试。」，以 16px `circle-alert`（`--clay-500`）呈现，并显示 Primary 按钮「重试加工」。
13. WHILE 处于 timeout 状态, THE Record_Dialog SHALL 沿用现有文案「加工仍在进行或状态暂不可用，稍后刷新页面查看。」。
14. WHILE 处于 pending、done、failed 或 timeout 状态, THE Record_Dialog SHALL 仅显示 Secondary lg「关闭」按钮（failed 状态另含「重试加工」），不显示「保存」与「取消」，且容器高度随内容自适应。
15. IF 创建请求失败, THEN THE Record_Dialog SHALL 返回 idle 状态，保留已输入文字，并以 `role="alert"` 显示现有错误信息，用户可再次点击「保存」重试。
16. IF 会话失效或 Studio_Service 不可用导致轮询失败, THEN THE Record_Dialog SHALL 停止轮询并进入 timeout 状态，显示相应错误信息。
17. WHILE Studio_Service 不可用, THE Record_Dialog SHALL 显示「服务暂不可用」并禁用「保存」按钮。
18. WHEN 用户点击遮罩、「取消」或关闭按钮, THE Record_Dialog SHALL 停止轮询并关闭弹窗。
19. WHEN 用户按下 Esc 键, THE Record_Dialog SHALL 以与点击「取消」相同的方式关闭弹窗。
20. WHILE Record_Dialog 打开, THE Record_Dialog SHALL 将键盘焦点限制在弹窗内，并在关闭时将焦点还给触发元素。
21. WHEN 弹窗打开, THE Record_Dialog SHALL 将焦点置于输入框。
22. THE Record_Dialog SHALL 保持由 Manuscript_Page 承载，并支持 `?record=1` 参数与页面内「记录一场梦」按钮两种打开方式。

### Requirement 8: 统计页

**User Story:** As a 读者, I want 统计页以统一风格展示现有的四类图表, so that 我能理解梦境情绪与关键词的分布。

#### Acceptance Criteria

1. THE Stats_Page SHALL 显示标题「统计」与元信息「N 场梦 · M 种情绪 · 自 YYYY-MM-DD 起」，其中 N、M 与日期由已加载的梦境数据计算。
2. THE Stats_Page SHALL 保留情绪趋势、情绪分布、关键词云、梦境日历四张图表及其现有数据口径，设计稿的四图仅作样式参考。
3. THE Stats_Page SHALL 不要求更换图表实现方式；WHERE 图表由 ECharts 绘制, THE Stats_Page SHALL 仅通过配置项约束其颜色、字体、网格与卡片外观。
4. THE Stats_Page SHALL 在内容区宽 920px 内以两列（每列 448px）、列距与行距各 24px 的网格排布四张图表卡片，并在 Mobile_Layout 下改为单列。
5. THE Stats_Page SHALL 使用 `--ink-850` 底、`--ink-700` 描边、16px 圆角与 20px 内边距的图表卡片，每张卡片显示 18px 字重 600 的标题（沿用现有「情绪趋势」「情绪分布」「关键词云」「梦境日历」）。
6. THE Stats_Page SHALL 将情绪趋势保留为按日期聚合的平均情绪分折线，纵轴范围 −1 至 1 并保留「情绪分」轴名；折线使用 `--teal-400` 2px、面积填充 `--teal-400` 15% 透明度、数据点为 6px 空心圆（`--ink-850` 填充、2px `--teal-400` 描边）。
7. THE Stats_Page SHALL 为情绪趋势绘制 1px `--ink-700` 水平网格线、`--ink-600` X 轴线与 11px `--text-3` 的轴标签。
8. THE Stats_Page SHALL 将情绪分布保留为现有数据中出现的全部情绪各一根柱：柱宽约占槽宽一半、四角圆角 4px、逐柱使用情绪色，柱顶数值为 12px 字重 500 `--text-2`，柱下标签为 11px `--text-3`；设计稿的五柱仅为样式示例。
9. THE Stats_Page SHALL 将关键词云的颜色限定为 `--teal-300` 与情绪色板中的色（`--amber-300` 及 `--emotion-*` 令牌），字号范围为 14px 至 48px，并保留现有的词数上限与旋转行为。
10. THE Stats_Page SHALL 使同一词频档位的关键词使用固定颜色，且不在每次渲染时随机换色。
11. THE Stats_Page SHALL 将高词频关键词设为字重 600，低词频关键词设为常规字重。
12. THE Stats_Page SHALL 将梦境日历保留为现有数据范围（数据最后一天所在年份）的日历热力图，并保留悬浮提示「日期：N 个梦」；热力格使用 12px 方格、3px 圆角与 3px 间距，颜色分为无梦 `--ink-750`、少 `rgba(95,179,164,.35)`、多 `--teal-400` 三档，月份标签为 10px `--text-3`；设计稿的「最近 7 周」范围不采用。
13. THE Stats_Page SHALL 保留各图表现有的悬浮提示，并以 `--ink-800` 底、`--ink-600` 描边、`--text-1` 文字呈现。
14. WHILE 梦境数据正在加载, THE Stats_Page SHALL 显示现有文案「正在统计…」及骨架块。
15. IF 梦境数据为空, THEN THE Stats_Page SHALL 显示一个整页空状态，沿用现有文案「还没有足够的数据生成统计，先去记录一些梦境吧」。
16. THE Stats_Page SHALL 不显示错误状态与「重试」按钮，也不显示设计稿中的脚注「情绪分范围 −1 ～ 1，由 AI 加工生成」，因为改版前这些元素不存在。

### Requirement 9: 移动端布局

**User Story:** As a 手机用户, I want 在小屏上获得为触控优化的导航与页面, so that 我能单手浏览，并仍能到达桌面端的每个功能。

#### Acceptance Criteria

1. WHILE 视口宽度不大于 768px, THE Frontend_App SHALL 隐藏 Sidebar 并显示 Mobile_TopBar：高 56px、底部 1px `--ink-600` 描边、左侧品牌名「梦境日记」（16px、字重 600、不带品牌图标）、右侧 24px `menu` 图标（`--text-2`）按钮。
2. WHILE 视口宽度不大于 768px, THE Frontend_App SHALL 在底部显示 Bottom_Tab：高 90px（56px 加 34px 安全区）、`--ink-900` 底、上边框 1px `--ink-600`。
3. WHILE 当前用户为 Owner, THE Bottom_Tab SHALL 显示五项：日记流（`house`，`/`）、日历（`calendar`，`/calendar`）、记录（浮动按钮，`/journal?record=1`）、故事（`book-open`，`/stories`）、更多（`ellipsis`），每项宽 78px。
4. WHILE 当前用户为 Visitor, THE Bottom_Tab SHALL 显示四项：日记流、日历、故事、更多，隐藏「记录」项，并将四项等分底栏宽度。
5. THE Bottom_Tab SHALL 以 22px 图标与 10px 文字呈现每个标签项，并在底部显示 98×4px、`--ink-600` 的 Home 指示条。
6. THE Bottom_Tab SHALL 将「记录」项呈现为 44px 圆形、`--paper-100` 底、20px `--text-inverse` `plus` 图标的浮动按钮，按钮顶部高出 Bottom_Tab 上沿 24px，文字标签「记录」仍显示在 Bottom_Tab 内。
7. WHILE 某 Bottom_Tab 项对应当前路由（「日记流」仅匹配 `/`，其余按路径前缀匹配）, THE Bottom_Tab SHALL 以 `--teal-300` 图标与文字、顶部 2×16px `--teal-400` 圆角 1px 指示条呈现。
8. WHILE 某 Bottom_Tab 项不对应当前路由, THE Bottom_Tab SHALL 以 `--text-3` 呈现该项。
9. WHEN 用户点击 Mobile_TopBar 的菜单按钮, THE Frontend_App SHALL 展示 Mobile_Menu_Panel，内容与 Sidebar 完全一致：品牌区、三个分组及全部 Nav_Item（含「存档冒险」）、Owner 的「记录一场梦」与「退出小屋」、Visitor 的「登录」，且各项可见性与桌面端相同。
10. WHEN 用户点击 Bottom_Tab 的「更多」项, THE Frontend_App SHALL 展示 Mobile_More_Panel，内容与 Mobile_Menu_Panel 相同。
11. THE Frontend_App SHALL 在用户点击 Mobile_Menu_Panel 或 Mobile_More_Panel 中的任一入口后关闭该面板并导航至对应页面。
12. THE Frontend_App SHALL 将 Mobile_Menu_Panel 与 Mobile_More_Panel 的具体布局交由设计阶段决定，并在 design.md 中标注为「设计稿未覆盖，需实现时定」。
13. WHILE 视口宽度不大于 768px, THE Dream_Card SHALL 使用 14px 圆角、16px 内边距、高 22px 的情绪胶囊（11px）、格式为 MM-DD（例如「11-16」，12px）的日期、17px 字重 600 的标题、14px 单行摘要，以及高 22px 的标签，默认高度 176px，内容超出时高度随内容增长。
14. WHILE 视口宽度不大于 768px, THE Dream_Card SHALL 在底部行最右显示 13px `--teal-400` 的「详情」提示文字，整张卡片仍为指向 Detail_Page 的链接。
15. WHILE 视口宽度不大于 768px, THE Manuscript_Card SHALL 保留桌面端的全部操作（读一读原梦、详情、编辑标签、珍藏、作为故事灵感），操作行允许换行，且不使用 Dream_Card 的精简底部行。
16. WHILE 视口宽度不大于 768px, THE Journal_Page SHALL 显示 24px 字重 600 的页面标题与 12px 元信息「共 N 场梦」。
17. WHILE 视口宽度不大于 768px, THE Frontend_App SHALL 将其余页面（Requirement 13 所列）改为单列、16px 页边距，并保持其全部现有操作可用；其中梦境宇宙关系图按容器宽度缩放，梦境日历网格七列等分且单元格不小于 44×44px，故事创作面板与表单控件纵向排列。
18. THE Frontend_App SHALL 保证移动端可交互元素的命中区不小于 44×44px。
19. THE Frontend_App SHALL 在移动端使用 16px 页边距，在 768px 及以上使用 32px，在 1280px 及以上使用 48px。

### Requirement 10: 按钮组件

**User Story:** As a 前端开发者, I want 一套统一的按钮, so that 各页面现有操作样式一致。

#### Acceptance Criteria

1. THE Component_Library SHALL 提供 Primary、Secondary、Ghost、Danger、Danger-solid 五种按钮，圆角均为 10px。
2. THE Component_Library SHALL 为按钮提供 sm（28px、13px 字重 500）、md（36px、14px 字重 500）、lg（44px、15px 字重 500）三种尺寸。
3. THE Component_Library SHALL 将 Primary 按钮设为 `--paper-100` 底、`--text-inverse` 文字，Secondary 按钮设为透明底与 1px `--ink-600` 描边，Danger-solid 按钮设为 `--clay-600` 底。
4. THE Component_Library SHALL 提供带 16px 图标的按钮：Primary lg 带 `plus`、Danger lg 带 `trash`；设计稿中带 `download` 的导出按钮不实现，因为现有功能没有导出。
5. THE Component_Library SHALL 将现有操作映射到按钮变体：「保存」「开始创作并收藏」「重试加工」「提问」为 Primary；「取消」「关闭」「清空选择」「重试」「重新检测」「取消珍藏」「上一页」「下一页」为 Secondary；「读一读原梦」「详情」「编辑标签」「完成」「珍藏」等卡片文字操作为 Ghost 文字链接样式（`--teal-400`）；「删除」「删除故事」为 Danger。
6. WHEN 用户悬停 Primary 按钮, THE Component_Library SHALL 将底色变为 `--paper-050`。
7. WHILE Primary 按钮被按下, THE Component_Library SHALL 将底色设为 `--paper-200`。
8. WHILE 按钮处于 disabled 状态, THE Component_Library SHALL 以实色呈现：底色 `#262C31`、文字 `#6A7076`，并忽略点击。
9. THE Component_Library SHALL 在 Design_Tokens 中新增 disabled 底色与文字色令牌，且该配色与 `--state-disabled-opacity: .45` 不一致，具体令牌名由设计阶段确定。
10. WHEN 按钮获得键盘焦点, THE Component_Library SHALL 在按钮外侧 2px 处显示 2px `--teal-400` 描边、12px 圆角的焦点环。
11. WHILE 按钮处于 loading 状态, THE Component_Library SHALL 显示 14px 空心环形指示器与该按钮现有的进行中文案（例如「保存中…」「生成中…」「删除中…」「处理中…」），并保持按钮宽度不变。
12. THE Component_Library SHALL 保证按钮在悬停与按下时不产生位移或缩放。

### Requirement 11: 表单控件

**User Story:** As a Owner, I want 表单控件在暗色背景下清晰可辨, so that 我能准确输入与识别状态。

#### Acceptance Criteria

1. THE Component_Library SHALL 为输入框设置 `--ink-900` 底、1px `--border-control` 描边、10px 圆角，md 高度 36px，lg 高度 44px。
2. WHEN 输入框获得焦点, THE Component_Library SHALL 将描边变为 `--teal-400` 并添加 `rgba(95,179,164,.35)` 的 2px 外扩环，外扩环圆角为 13px。
3. IF 表单校验失败, THEN THE Component_Library SHALL 沿用现有错误文案与 `role="alert"`，并将控件描边变为 `--clay-500`，在其下方 6px 处显示 14px `circle-alert` 图标与 13px `--clay-500` 错误文字。
4. WHILE 输入框处于 disabled 状态, THE Component_Library SHALL 使用 `--ink-850` 底、`--ink-600` 描边与 `--text-3` 文字。
5. THE Component_Library SHALL 为多行输入框使用 `--border-control` 描边；WHERE 现有多行输入框显示字数计数, THE Component_Library SHALL 在右下显示 12px 字数计数。
6. THE Component_Library SHALL 提供 18×18px、圆角 5px 的复选框，选中时底色为 `--teal-500` 并显示 12px `check` 图标（`--text-inverse`），用于「作为故事灵感」。
7. THE Component_Library SHALL 提供 18px 的单选框，选中时为 2px `--teal-500` 圆环加 8px 内点，用于故事风格选择。
8. THE Component_Library SHALL 将标签文字设为 13px、`--text-2`，与控件间距 6px，辅助说明设为 12px、`--text-3`。
9. THE Component_Library SHALL 将口令输入框、新增 Tag 输入框、助手提问输入框与 Record_Dialog 输入框统一套用上述样式。

### Requirement 12: 标签与状态组件

**User Story:** As a 读者, I want 标签、空状态、加载与错误提示风格统一, so that 我能清楚判断页面当前状态。

#### Acceptance Criteria

1. THE Component_Library SHALL 提供 Neutral、Accent、Warning、Emotion、Removable、Mini 六种标签，圆角均为 999px。
2. THE Component_Library SHALL 将 Neutral 标签设为高 24px、`--ink-800` 底、1px `--ink-600` 描边、12px `--text-2` 文字。
3. THE Component_Library SHALL 将 Warning 标签的标准尺寸设为高 24px、12px 字重 500、内边距 10px；Dream_Card 内使用的紧凑尺寸为高 20px、11px 字重 500、内边距 8px。
4. THE Component_Library SHALL 将 Mini 标签设为高 20px、11px 文字。
5. THE Component_Library SHALL 为 Manuscript_Card 编辑标签模式下的 Removable 标签显示 12px、`--text-3` 的 `x` 删除符号，并保留现有 `aria-label`「移除 Tag …」。
6. WHEN 用户悬停 Removable 标签的删除符号, THE Component_Library SHALL 将该符号颜色变为 `--clay-500`。
7. THE Component_Library SHALL 提供空状态组件：32px `sparkles` 图标（`--text-3`）、18px 字重 600 的标题、14px `--text-2` 的说明；各页面空状态的文案沿用该页面现有文案。
8. WHERE 某页面现有空状态含操作入口, THE Component_Library SHALL 在空状态中显示该操作；设计稿空状态中的「记录一场梦」按钮不新增于没有该入口的页面。
9. THE Component_Library SHALL 提供骨架块，填充色为 `--ink-750`，圆角 6px，标签骨架圆角 999px，用于现有的加载中状态。
10. THE Component_Library SHALL 将现有的 Studio 通知条呈现为 Toast 视觉：高 56px 以内、`--ink-800` 底、12px 圆角、左侧 2px 色条、16px 图标、13px `--text-1` 文字、阴影 `0 12px 32px rgba(0,0,0,.55)`；成功类使用 `--teal-400` 色条与 `circle-check`，错误与不可用类使用 `--clay-500` 色条与 `circle-alert`；不新增浮层 Toast、自动消失或关闭按钮。
11. WHEN 通知条出现, THE Component_Library SHALL 保持其在主内容区顶部的流内位置，必要时使用 `--z-toast` 层级。
12. THE Component_Library SHALL 提供区块错误状态，包含图标、16px 标题、14px 说明；WHERE 该页面现有错误状态含重试操作（日历、宇宙、故事列表、运行记录、设置的「重新检测」）, THE Component_Library SHALL 显示 Secondary sm「重试」按钮。
13. THE Component_Library SHALL 提供卡片级错误状态：`rgba(201,113,92,.10)` 底、10px 圆角、2px `--clay-500` 左条、16px `circle-alert` 图标、14px 字重 500 `--text-1` 标题与 12px `--text-3` 说明；该状态用于 Manuscript_Card 与列表中现有的行内错误（读取原梦失败、Tag 更新失败、珍藏操作失败、取消珍藏失败、删除失败），文案沿用现有，不新增重试按钮。
14. THE Component_Library SHALL 提供三种卡片面：surface（`--ink-850` 底、`--ink-700` 描边、16px 圆角）、raised（`--ink-800` 底、`--ink-600` 描边、16px 圆角、阴影 `0 1px 2px rgba(0,0,0,.24)`）与 well（`--ink-900` 底、`--ink-600` 描边、10px 圆角）。

### Requirement 13: 其余页面的风格一致性

**User Story:** As a 读者, I want 设计稿未覆盖的页面也采用同一视觉语言且功能不变, so that 全站体验不割裂。

#### Acceptance Criteria

1. THE Frontend_App SHALL 对 `/journal`、`/favorites`、`/calendar`、`/universe`、`/archive`、`/stories`、`/stories/[id]`、`/assistant`、`/assistant/runs`、`/assistant/runs/[runId]`、`/settings`、`/login` 页面套用 Design_Tokens、页面骨架与 Component_Library。
2. THE Frontend_App SHALL 对上述页面保持 Requirement 17 所列的现有路由路径、数据请求与业务行为不变。
3. THE Frontend_App SHALL 对上述页面不再引用旧变量与旧渐变按钮样式。
4. THE Manuscript_Card SHALL 使用与 Dream_Card 相同的卡片面、情绪胶囊、标签与悬停样式，默认不设固定高度，并在展开原梦、编辑标签或出现行内错误时随内容增长；原梦展开区使用 well 卡片面。
5. THE Manuscript_Card SHALL 将「读一读原梦」「详情」「编辑标签」「珍藏」以 13px `--teal-400`、间距 16px 的文字操作呈现于底部行最右，已珍藏时显示「★ 已珍藏」并使用 `--amber-300`（设计稿未画该状态，此样式为推断）。
6. THE Frontend_App SHALL 将故事创作面板呈现为 surface 卡片面，风格单选、按钮与错误提示使用 Component_Library。
7. THE Frontend_App SHALL 将「梦境日历」页的月份格呈现为七列网格，有梦日期使用 `--teal-tint` 底与 `--teal-300` 数量标注，选中日期使用 `--teal-400` 描边，无梦日期使用 `--ink-850` 底与 `--text-3` 文字。
8. THE Frontend_App SHALL 将「梦境宇宙」关系图的节点、连线与选中节点颜色取自 Design_Tokens（普通节点 `--teal-300`、选中节点 `--teal-400`、连线 `--ink-600` 至 `--teal-400` 随相关度变化），节点文字使用 12px `--text-2`，选中节点信息使用 surface 卡片面。
9. THE Frontend_App SHALL 将故事列表、故事详情、珍藏列表、运行记录列表与运行详情中的卡片统一使用 Dream_Card 的卡片面与排版层级。
10. THE Frontend_App SHALL 将助手页的进度、回答、Trace、运行详情时间线与登录、设置页的表单与键值信息使用 Component_Library 呈现，原有信息与顺序不变。
11. THE Frontend_App SHALL 将 Archive_Page 呈现为居中空状态卡片，含 `swords` 或 `scroll` 图标、「即将推出」Warning 标签、说明文字与返回首页链接。

### Requirement 14: 可访问性与响应式

**User Story:** As a 使用辅助技术或小屏设备的用户, I want 界面满足对比度与键盘操作要求, so that 我能无障碍地使用小屋。

#### Acceptance Criteria

1. THE Frontend_App SHALL 保证正文与说明文字对其背景的对比度不低于 4.5:1。
2. THE Frontend_App SHALL 保证表单控件边界对其背景的对比度不低于 3:1。
3. THE Frontend_App SHALL 允许仅用键盘访问所有导航项、按钮、卡片操作、关系图节点与弹窗。
4. THE Frontend_App SHALL 为 Sidebar 与移动端导航设置 `aria-label="主导航"`。
5. THE Frontend_App SHALL 保留现有的 `role`、`aria-label`、`aria-live` 与 `aria-pressed` 属性，并为仅含图标的按钮提供可读的 `aria-label`。
6. THE Frontend_App SHALL 在 480px、768px、1024px、1280px 四个断点处无横向滚动条。

### Requirement 15: 回归保护

**User Story:** As a 维护者, I want 改造不破坏现有功能与测试, so that 上线后行为与改造前一致。

#### Acceptance Criteria

1. WHEN UI 改造完成, THE Frontend_App SHALL 使 `vitest run` 中全部现有测试通过。
2. WHEN UI 改造完成, THE Frontend_App SHALL 通过 `nuxt build` 与 `nuxt typecheck`。
3. THE Frontend_App SHALL 保持 `composables/` 与 `utils/` 中的公共函数签名不变。
4. THE Frontend_App SHALL 保持现有 Owner 与 Visitor 的权限区分行为不变。
5. THE Frontend_App SHALL 保持 `useStudio`、`useDreams`、`useStories`、`useAgentRun` 与 `useOwnerSession` 的请求路径、请求体与状态语义不变。

### Requirement 16: 设计稿未覆盖项

**User Story:** As a 前端开发者, I want 明确设计稿未覆盖但现有已有的场景如何处理, so that 实现时不会各自发挥而造成风格割裂。

#### Acceptance Criteria

1. THE Frontend_App SHALL 对下列 Uncovered_Scenario 仅使用 Design_Tokens 与 Component_Library 自行组合实现：Mobile_Menu_Panel 与 Mobile_More_Panel 的内容布局、Visitor 的四项 Bottom_Tab、Sidebar 中的「存档冒险」入口与图标、Manuscript_Card 的全部操作与已珍藏态、中性、悲伤、离奇与未知情绪的 Emotion_Pill 实例、Visitor 视图、各页面的加载中、空与错误状态，以及 Studio 通知条。
2. THE Frontend_App SHALL 对下列现有页面与功能按设计稿视觉语言补画，设计稿未画出它们：梦境手记页（含故事创作面板、新故事展示与记录入口）、珍藏的梦页、梦境日历页、梦境宇宙页、存档冒险页、梦的另一种可能列表与故事详情页、梦境分析助手页、运行记录列表与运行详情页、小屋设置页、登录页。
3. THE Frontend_App SHALL 对下列现有操作按设计稿视觉语言补画：作为故事灵感勾选、读一读原梦展开、标签编辑与新增、珍藏与取消珍藏、故事创作与风格选择、故事删除、月份切换、关系图节点选择、助手提问与取消、Trace 折叠、运行记录分页、Studio 连通性重新检测、口令登录、退出小屋。
4. THE Frontend_App SHALL 不为 Uncovered_Scenario 引入 Design_Tokens 之外的颜色、字号或圆角值。
5. THE design.md SHALL 列出每个 Uncovered_Scenario 的具体取舍，包括所用令牌、所用组件与布局决定。
6. WHEN 设计稿后续补充某个 Uncovered_Scenario 的画板, THE design.md SHALL 将该场景的取舍更新为设计稿实测值。
7. THE Frontend_App SHALL 不实现下列仅出现在设计稿中的元素，仅将其作为视觉参考：详情页「删除」「编辑标签」「珍藏」操作区、导出按钮、Record_Dialog 的三步进度条与预计时长、字数超限时禁用「保存」、统计页「最近 7 周」日历与脚注、统计页卡片副标题、空状态中的「记录一场梦」按钮（现有无此入口的页面）、浮层 Toast、各页面新增的「重试」按钮（现有无此操作的页面）。

## 待核对（multi-entry-multi-user，仅提示，不改动上文条款）

- 导航：入口文案改为「记录」；未登录时只提供登录页与注册页。
- 登录页改为用户名 + 口令；新增邀请码注册页。
- 小屋设置的设备区：未绑定空状态、接入点掩码、Connection_State、Failure_Category、更换/停用/解除。
- 卡片与详情页：显示 Entry_Type 标识；新增 angry、tired、excited 三种情绪；非 dream 不显示清晰度。
- 日记流与珍藏页新增「全部/梦境/心情/日记」过滤；日记流新增待确认区。
