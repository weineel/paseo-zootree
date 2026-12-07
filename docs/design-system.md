# Zootree 设计系统

状态：已实现，平台验证见 [验收记录](ui-ux-acceptance.md)。更新日期：2026-12-05。Q1–Q15 已接受，第三轮明确移除评审列，最终为五泳道；后续追加创建时间倒序和操作记录收纳。决策过程见 [UI/UX 对齐记录](ui-ux-alignment.md)。

## 目标与适用范围

除明确移除评审列及其操作入口外，保持现有功能，以 better-paseo 当前 Tasks 实现为主要基准，设计文档辅助解释意图，改善响应式与移动端体验。适用于插件内看板、详情、创建及生命周期表单、插件设置；设计目标覆盖 Desktop/Web、iOS/Android 手机和平板。上述范围于第一轮确认。

采用 Backlog、TODO、In Progress、Done、Cancel 五泳道；旧评审标记任务按实际状态归入进行中。各泳道固定按创建时间倒序。看板级关键词、仓库过滤与独立分页按后续已确认需求加入；保留多仓目标分支、任务生命周期、确认、结果跟踪和恢复能力。可配置排序、Agent 权限处理等仍留到后续。各端实际验收覆盖须分别记录。

本文面向后续界面迭代。领域术语见 [GLOSSARY.md](../GLOSSARY.md)；不把组件实现细节写入术语表。

产品命名已确认：侧栏入口和对应页面标题统一使用 `Zootree`，不带“看板”。插件设置可保留 `Zootree 设置`；“看板”是布局描述，不是导航名称的一部分。用户明确要求的该项已落实到源码。

2026-12-04 追加决定见 [UI 调整与仓库管理](ui-and-repo-management.md)：创建入口移至 Backlog/TODO 泳道标题右侧，统一显示 `+`，手机随当前泳道显示；创建 TODO 的仓库选择采用紧凑行，增加仓库与分支搜索并保留筛选前的选择。设置按仓库管理、Agent 技能、连接状态分组，手机正文可滚动。取消任务删除与移除仓库登记使用确认尺寸，遮罩不退出确认，继续沿用宿主主题与共享触屏尺寸、圆角 token。

2026-12-05 新增决定见 [泳道过滤与分页](board-filtering-pagination.md)：桌面顶部左侧标题、中间关键词与仓库多选、右侧工具；窄窗口收紧仓库入口，手机使用筛选面板。移除独立提示区，操作结果与诊断进入操作日志，错误和黄色警告计入未查看角标，打开日志只清当前客户端数字，历史颜色保留。

## 参考基线

固定提交：[`cf97c28f093e7ebf860ab0655456e53abac60f74`](https://github.com/RoundRedDot/better-paseo/tree/cf97c28f093e7ebf860ab0655456e53abac60f74)。

- [设计规范](https://github.com/RoundRedDot/better-paseo/blob/cf97c28f093e7ebf860ab0655456e53abac60f74/docs/design.md)。
- [Tasks 布局与交互](https://github.com/RoundRedDot/better-paseo/blob/cf97c28f093e7ebf860ab0655456e53abac60f74/docs/tasks-board.md)。
- 文档与代码已有差异，见 [差异表](ui-ux-alignment.md#参考文档与实现的差异)；本项目按下方已确认的数值基线及适配差异实施。

## 视觉方向

已确认：视觉与交互尽量贴近当前 Tasks 实现，主题色继续来自宿主。对应方向为紧凑工具栏、清晰泳道层级、低干扰表面、细边框和分层卡片。

已确认：卡片精简信息，完整内容与次要操作进入详情/菜单；桌面悬停或键盘聚焦显示快捷操作，触屏常显主操作和更多入口。详情与操作表单分开承载。具体裁剪、状态恢复、操作连续性和 token 适配已在第三轮 Q10–Q14 接受。

2026-12-05 确认精简卡片阶段提示。各端通过泳道标题或手机页签标明任务阶段，卡片标题旁保留阶段图标，底部省去重复的阶段文字。卡片仍可显示快捷操作和「处理中…」，Paseo 步骤未完成时提示重试。

桌面的快捷操作浮在卡片右下角，鼠标悬停或键盘聚焦时显示，卡片高度随内容收紧。触屏在卡片底部常显操作行，按钮仍有至少 44 pt 的命中区。

## 已确认的布局与基础交互

| 场景 | 已定规则 |
| --- | --- |
| 桌面/平板看板 | 五泳道按现有顺序横向排列，保持可读列宽，通过横向滚动容纳；窄平板保持多列 |
| 手机看板 | 仅宿主 compact 切为手机布局，一次一个泳道；顶部带计数的状态标签可横滚，支持左右滑动切换 |
| 详情 | 按可用空间在右侧并排、浮层、底部面板之间适配 |
| 操作表单 | 创建、编辑、启动、完成、取消、重开使用独立面板；桌面居中、手机全高，主提交区固定在底部 |
| 卡片 | 单击/点按查看详情；已有打开工作区入口可用时，双击或 Enter 执行该操作 |
| 键盘 | 方向键/J/K/H/L 导航，Space 切换详情，Esc 关闭当前层；输入控件保留自己的键盘行为，不新增搜索快捷键或拖拽流转 |
| 菜单 | 右键或长按打开同一任务的操作菜单；触屏始终有显式更多入口 |

上述规则来自 Q5–Q8，泳道数按 N2 修订为五个；关闭保护、确认流程和视图恢复已由 Q10/Q12/Q13 补齐。Esc 不无条件丢弃内容或终止操作。

## 设计 token 结构

下表确定本项目 token 的职责。共享数值的代码唯一来源是 [`client/design-system.ts`](../client/design-system.ts)：`tokens` 定义字阶、间距、圆角、控件、泳道、详情和动效，`palette(theme.colors)` 生成主题语义色。`client/ui.tsx` 负责平台缩放、输入能力、减弱动效与基础控件；`client/layout-model.ts` 负责五泳道与断点迟滞。组件局部的排版组合不另建主题体系。

| 类别 | token | 参考事实 | 本项目状态 |
| --- | --- | --- | --- |
| 主题色 | `color.surface.*`、`color.text.*`、`color.border`、`color.accent.*`、`color.status.*` | 由宿主主题驱动；当前项目 SDK 已提供主题色字段 | 保留主题能力；具体语义按下方基线映射 |
| 卡片状态 | `card.rest`、`card.current`、`card.failed`、`card.highlighted` | 参考按表面与主题色混合，highlighted > current > failed > rest；hover 不替换状态填色 | 采用下方混色基线 |
| 字阶 | `type.small`、`type.body`、`type.heading.*`、`type.mono` | Tasks 基础字号 12/14/16/18/20/22；对应行高 16/20/22/26/28/30，小字换行另用 18 | Q9 已定参考默认字阶、Web 基准 14/原生 15、平台字体与原生缩放 |
| 间距 | `space.*`、`inset.board`、`inset.card`、`gap.actions` | 参考基础间距常见 4/8/12/16，24 用于设置分节；看板组件仍有各自几何量 | 本项目空间阶梯与组件按下方基线映射 |
| 圆角 | `radius.card`、`radius.lane`、`radius.detail`、`radius.control`、`radius.menu` | 参考文档分别为 8/5/12/6/12；sheet 有文档/代码冲突 | 采用下方代码基线 |
| 线条与阴影 | `border.hairline`、`border.action`、`elevation.*` | 参考区分 hairline、按钮 0.5、状态/分隔线和不同表面阴影 | 采用 hairline 与 action 0.5，按像素密度显示 |
| 控件与命中区 | `control.*`、`target.pointer`、`target.touch` | 参考对桌面、触屏、手机区分可见尺寸和实际命中区，不能用一个 44 代替所有尺寸 | 参考可见尺寸；触屏实际命中区至少44 |
| 图标 | `icon.*`、`gap.iconLabel` | 参考使用统一线性图标与文字间距，不把品牌标识当通用操作图标 | 图标源、尺寸及语义按下方基线映射 |
| 布局 | `lane.width.*`、`detail.width.*`、`breakpoint.*`、`sheet.detent.*` | 参考看板详情进入内嵌 1020、退出 996；进入浮层 784、退出至 sheet 760；半高比例 0.58 | 采用下方断点与迟滞，按五泳道计算可用宽度 |
| 动效 | `motion.duration.*`、`motion.easing`、`motion.reduced` | 参考短时减速，不弹跳；减少动态效果时去掉位移/缩放等运动，可保留短淡变 | 采用下方动效基线与减少动态效果规则 |
| 层级 | `layer.*` | 看板、详情、菜单、操作确认需明确覆盖与事件边界 | 页面 < 详情 < 菜单 < 操作表单 < 退出/业务确认 |

Paseo 侧栏使用任务卡片与树根结合的看板图标（`client/icon.ts`），以 `currentColor` 跟随宿主的主题和选中状态。设置、任务状态及其他操作继续使用语义化的通用图标。

字阶与缩放来源：[type-ramp.ts](https://github.com/RoundRedDot/better-paseo/blob/cf97c28f093e7ebf860ab0655456e53abac60f74/client/tasks/type-ramp.ts#L6-L16)、[typography.tsx](https://github.com/RoundRedDot/better-paseo/blob/cf97c28f093e7ebf860ab0655456e53abac60f74/client/tasks/typography.tsx#L7-L68)。表面、尺寸和动效的参考描述见 [design.md 基础规范](https://github.com/RoundRedDot/better-paseo/blob/cf97c28f093e7ebf860ab0655456e53abac60f74/docs/design.md#L49-L184)，看板断点见 [sidebar-model.ts](https://github.com/RoundRedDot/better-paseo/blob/cf97c28f093e7ebf860ab0655456e53abac60f74/client/tasks/board/sidebar-model.ts#L12-L70)。

### 可审阅的数值基线

以下数值从固定提交的 Tasks 源码提取，第三轮 Q14 已接受，按注明的本项目差异实施。所有尺寸是逻辑点，不是物理像素；按压命中区与可见控件尺寸分别定义。

| token / 组件 | 基线值与规则 |
| --- | --- |
| `type.small/body/lg/xl/2xl/3xl` | 字号 12/14/16/18/20/22，行高 16/20/22/26/28/30，小字多行用 18；Web scale=1，原生默认 scale=15/14；字号/行高乘比例后取整 |
| `type.mono` | Web `ui-monospace, SFMono-Regular, Menlo, monospace`；iOS `Menlo`；Android `monospace` |
| `card.padding.pointer` | 左右 12、顶部 10、底部 12，标题上间距 5、区块间距 10 |
| `card.padding.compact` | 左右 14、顶部 12、底部 14，标题上间距 6、区块间距 12 |
| `card.title` | Web 14/20；原生非 compact 12/18 再乘原生比例；compact 14/20 再乘对应比例 |
| `card.radius / lane.radius / detail.radius / menu.radius` | 8 / 5 / 12 / 12 |
| `lane.width / lane.gap / board.inset` | 参考默认滚动宽 300、最大 340，空间不足时可适配至 260；泳道距 8、看板左右 12；用于五泳道时重新核算总宽，不照用参考四列总宽。此处不引入原项目的宽度设置或折叠功能 |
| `list.cardGap` | 卡片间 12；compact 列表顶部/左右 12；非 compact 原生泳道左右 8，Web 需单独预留滚动条区域 |
| `detail.width` | 默认 380、最小 260、最大 800、外间距 12；平板浮层默认 340、最小 210、最大 480 |
| `detail.breakpoint` | 内嵌进入 1020/退出 996；浮层进入 784/向 sheet 退出 760；保留 24 的迟滞区间，避免阈值附近抖动 |
| `sheet.detent / sheet.grabber` | 非 compact 窄窗自有 BoardSheet 半高 0.58、全高保留顶部 8；外框圆角 0、手柄 32×3/圆角 1.5。手机详情使用宿主 Modal，不把自有 BoardSheet 外壳值强加给宿主 |
| `action.visibleHeight / action.radius` | 参考卡片操作 Web 26、原生平板 28、compact 至少 32；参考圆角 6/compact 7，图文距 4，边线 0.5；Q14 已确定本项目触屏实际命中区至少 44，不能仅把小按钮 hitSlop 扩大到相互重叠 |
| `form.field / form.submit` | 借鉴参考重命名/问答表单：输入圆角 8、左右内边距 12、最小高 44；主提交 solid accent、禁用透明度 0.5。表单字段与业务默认值继续使用本项目现有合同 |
| `operations.width / maxHeight / inset` | 本项目操作记录桌面浮层宽度最多 440、高度最多 480、距入口和边界至少 8；按可用空间收缩。手机使用宿主 sheet |
| `surface.page / surface.lane / surface.card` | 页面 `surface0`；浅色泳道 `mix(surface1,surface2,.5)`、深色 `surface1`；卡片浅色 `surface0`、深色 `surface2` |
| `card.current / card.highlight / card.failed` | current 混 accent 7%浅/10%深、边框混 accent45%；highlight 8%/12%；failed 混 danger5%/8%、边框35%/40%；优先 highlight > current > failed > rest |
| `control.hover / control.press` | 实际底色混 foreground 5%/8%；禁用不响应。卡片桌面悬停主要加强阴影，保留选中/失败状态底色；compact 按住/菜单打开的填色独立表达 |
| `card.shadow` | 浅色静止 `0 1 2`/6%、悬停 `0 2 6`/14%；深色分别18%/38% |
| `focus.card` | Web foregroundMuted 1px 外描边、外移 2；焦点与 accent 选中分别表达，焦点不加过渡 |
| `tooltip` | 仅有悬停能力时显示，延迟400ms；参考 Tasks padding8×4、字号12/16、圆角8、距锚点4/视口边缘6；按下/滚动关闭。触屏依靠可见名称和无障碍标签 |
| `motion` | 减速 `cubic-bezier(.2,0,0,1)`；泳道重排240ms、跨列300ms、离开160ms；手机切换进入200/退出120ms、位移24；自有 BoardSheet 当前打开240ms。Q14 已确定卡片不缩放，入场保留淡变/平移即可 |
| `motion.reduced` | 无位移/缩放，计数直接更新，自有 sheet 直接定位，骨架静止；至多保留短时颜色/透明度变化 |

几何证据：[卡片 metrics](https://github.com/RoundRedDot/better-paseo/blob/cf97c28f093e7ebf860ab0655456e53abac60f74/client/tasks/cards/task-card.tsx#L264-L316)、[泳道布局](https://github.com/RoundRedDot/better-paseo/blob/cf97c28f093e7ebf860ab0655456e53abac60f74/client/tasks/board/navigation.ts#L162-L258)、[操作按钮](https://github.com/RoundRedDot/better-paseo/blob/cf97c28f093e7ebf860ab0655456e53abac60f74/client/tasks/cards/action-style.ts#L5-L56)、[参考问答表单](https://github.com/RoundRedDot/better-paseo/blob/cf97c28f093e7ebf860ab0655456e53abac60f74/client/tasks/cards/question-dialog.tsx#L128-L177)。

状态与动效证据：[卡片混色](https://github.com/RoundRedDot/better-paseo/blob/cf97c28f093e7ebf860ab0655456e53abac60f74/client/tasks/cards/tokens.ts#L218-L272)、[焦点](https://github.com/RoundRedDot/better-paseo/blob/cf97c28f093e7ebf860ab0655456e53abac60f74/client/tasks/cards/task-card.tsx#L800-L833)、[Tasks tooltip](https://github.com/RoundRedDot/better-paseo/blob/cf97c28f093e7ebf860ab0655456e53abac60f74/client/tasks/cards/card-hints.tsx#L163-L245)、[看板动效](https://github.com/RoundRedDot/better-paseo/blob/cf97c28f093e7ebf860ab0655456e53abac60f74/client/tasks/board/board-style.ts#L108-L144)。参考的新卡入场包含 `.985→1` 缩放，Q14 的本项目规范去掉此缩放；这是明确的有意差异，不将参考代码表述为全程无缩放。

### 宿主适配的实际边界

当前安装的 `@getpaseo/plugin` 0.17.5 的 `PluginTheme` 类型只提供颜色，没有正式的字体/字号字段。参考项目先探测可选的 `theme.typography`，缺失时通过兼容层读取宿主私有本机设置，取得 UI 基准字号；Tasks 正文字体没有统一强制为 Inter，路径等另用平台等宽字体。

参考的私有存储适配不是 SDK 已有功能；Q9 已明确本项目不采用该依赖。参考来源：[host-appearance-shim.ts](https://github.com/RoundRedDot/better-paseo/blob/cf97c28f093e7ebf860ab0655456e53abac60f74/client/ui/tokens/host-appearance-shim.ts#L1-L53)。

Q9 已确认先采用 Tasks 默认字阶，Web 基准 14、原生基准 15；使用平台字体和原生文字缩放，不新增字号设置，不读取私有存储。代价是暂不实时跟随 Paseo 自定义 UI 字号；待正式接口可用后再接入。

### 已实现的宿主映射与有意差异

- 状态颜色：Backlog/Cancel 使用宿主弱文字色，TODO 使用灰蓝，In Progress 使用蓝色，Done 使用宿主成功色。卡片选中、菜单高亮和错误色按上表混色；键盘焦点独立于选中。
- 详情与菜单在手机上使用 SDK `Modal`；0.17.5 的 compact Modal 默认为 65%/90% 两档，安全区和 sheet 手势由宿主处理。自定义的主题和布局 Context 必须在 `Modal.Content` 内通过 `ModalScope` 传入，不能假设宿主的独立渲染层保留它们。
- 操作表单使用稳定的 React Native Modal 树：桌面居中、宽度不超过 740、高度 85%，手机全高；仅正文滚动，footer 固定。SDK 0.17.5 不暴露手机 snap point 设置，不能用宿主默认的 65% sheet 达成表单全高。原生使用 SafeAreaView、系统状态栏/导航栏边界与 KeyboardAvoidingView，仍须在原生设备核对键盘和安全区。
- 关闭按钮、遮罩、Esc 和系统返回直接关闭表单，放弃未提交输入；尺寸变化只调整布局，不重建表单树。此规则按 2026-12-03 用户决定替换原未保存提醒。
- 必要业务确认和删除已保存 Backlog 使用同一稳定 Modal 树的确认尺寸：最大宽 480、四周至少 16 边距、最大高度为窗口的 85%，各端均居中并按内容适配。只滚动正文，按钮固定；遮罩不退出业务确认，关闭按钮/Esc/系统返回退出确认且不继续执行。取消删除则返回编辑表单并保留本次编辑。数值来源为 `tokens.confirmation`。
- 当前 Web 实现卡片入场淡变/平移、列内重排 240ms、跨列 300ms、手机泳道切换 200ms、自有详情面板 240ms。参考的离场 160ms 是参考基线；本版移除节点直接更新，不保留用于离场动画的副本。所有卡片无缩放，减少动态效果时禁用这些位移动画。原生列表重排未另接原生布局动画，分页使用系统滚动。
- 不引入参考项目的字体私有存储、列宽设置或折叠功能。当前会话的位置记忆存在客户端内存中，按主机隔离，不跨设备或承诺应用重启恢复。

## 状态与操作规则

以下规则在第三轮确认，泳道和评审行为按 N2 修订，覆盖前两轮相应历史约定。

| 场景 | 已确认规则 |
| --- | --- |
| 默认泳道与恢复（Q10） | 首次优先进行中、TODO、Backlog、Done、Cancel 的首个非空泳道，全空选 TODO；当前客户端会话按主机记忆视图位置，自动刷新不切走 |
| 泳道内顺序（2026-11-30 追加） | 按 `created_at` 对应的绝对时间倒序，新任务在前；相同时间保留数据源相对顺序。Backlog 首次保存时记录创建时间，编辑保持不变；历史缺失或无效时间置后，保留其相对顺序，不以刷新/编辑时间补造。排序不改任务标识、选择或详情阅读状态，不新增排序控件 |
| 卡片主操作（Q11） | Backlog 转 TODO、TODO 启动、进行中打开工作区、结束任务重开；有待补偿的失败后续步骤时优先专用重试 |
| 信息裁剪（Q11） | 标题最多两行、仓库最多两项加其余数量、Backlog 描述最多两行；完整信息进详情，异常及处理中提示不隐藏 |
| 表单退出（2026-12-03 覆盖 Q12） | 所有关闭入口直接放弃未提交修改，不二次确认；尺寸变化保留输入；关闭不删除已保存 Backlog，也不停止已提交操作，返回后恢复焦点 |
| 删除（2026-12-07） | Backlog、Done、Cancel 的卡片菜单和详情面板统一使用「删除」，Backlog 编辑表单也提供该入口。使用小确认弹窗展示对象标题，按钮为「取消删除」和「确认删除」。详见 [删除决定](ui-and-repo-management.md#backlog-与-done-删除)。 |
| TODO 仓库目标分支（2026-12-03） | 勾选仓库后预选源仓库当前本地分支，可手动改选；创建时保存具体分支名，启动按该分支最新提交。detached HEAD 要求手动选择，读取失败提供重试。已保存目标分支缺失时阻止启动并提示恢复或重建 TODO；分支查询和启动间仍存在竞态。详见[交互修订](modal-and-todo-ux.md) |
| TODO 启动时的 Paseo 项目名 | 首次启动和本次启动的重试可为同根目录、仍使用默认名的项目追加任务的仓库登记名。沿用任务保存顺序，以英文逗号连接，例如 `calm-fox (zootree,paseo-zootree)`。单仓也保留括号。改名失败时继续启动 Agent，并在操作结果中提示。 |
| 表单添加仓库与 Backlog 预选（2026-12-05） | 桌面、平板和手机都在仓库区内通过点击或点按展开路径与名称字段。已添加项自动勾选，可在保存前选分支。提交时按实际目录登记或复用。Backlog 与 TODO 共用选择器，转 TODO 带入并可改选仓库和分支。详见[决策与验收](todo-repo-registration.md) |
| 完成任务的合并范围（2026-12-02） | 合并策略下方列出当前任务仓库的复选项与只读目标分支，默认全选，单仓同样展示。允许空选：按钮切换为“仅完成任务”，禁用策略与推送；清理与强制继续仍可选。清理始终作用于全部 worktree，包含未选仓库；界面明确提示。尺寸变化与后续确认保留范围，关闭直接放弃本次选择。详见[增量决策](task-completion-repos.md) |
| 长耗时与确认（Q13） | 离开不停止，进度/结果可回看；保留既有分阶段业务确认，避免遮罩/下拉误关；显式退出不继续执行 |
| 完成/取消后的 Paseo 收尾（2026-12-03） | 清理任务目录后移除同根目录的 Paseo 项目；共享根目录只归档任务工作区。保留 worktree 时保留 Paseo 项目，普通会话历史保留。失败显示“重试清理 Paseo 关联”，仅重试收尾；读取看板时补处理关联明确的历史残留。详见[收尾决定](task-paseo-removal.md) |
| 顶部过滤与分页（2026-12-05） | 五泳道共用标题/短名称/描述关键词和仓库多选；仓库任一匹配、与关键词同时满足。历史仓库与未关联草稿可选。各泳道首批30条、每次追加30条，显示匹配总数与已加载数；改条件重置，刷新及设置返回保留额度。不可见的选中卡关闭详情，不跳到另一任务。筛选、分页与安全/恢复所需完整范围分离。详见[确认记录](board-filtering-pagination.md) |
| 操作日志（2026-12-05 覆盖旧计数规则） | 右上角历史入口默认收起；桌面锚点浮层、手机宿主 sheet。移除看板独立提示区。错误红、警告黄；入口数字只计未查看错误及警告，打开后只清本客户端水位，记录不删除。日志主机持久化，持续诊断去重，恢复再出现可新增。保留处理中/待确认优先、查看进度/确认/结果及请求停止；关闭返回焦点与阅读位置，后台不抢导航。详见[确认记录](board-filtering-pagination.md) |
| 界面语言 | 跟随当前 Paseo 客户端。阿拉伯语的泳道从右向左排列，横向箭头沿屏幕方向移动焦点；手机横滑、已选标签自动滚动、详情导航和边缘拖动随方向调整。表单切换语言时保留内容。见[语言方案](adr/0001-localize-zootree-in-the-paseo-client.md) |
| 触屏与动效（Q14） | 触屏实际命中区至少 44，适应大字；卡片不缩放，减少动态效果时无位移/缩放 |

## 响应式与交互验收场景

| 场景 | 需要验证的规则 |
| --- | --- |
| 桌面与宽 Web | 五泳道宽度/滚动、工具栏收纳、详情是否共存、单击/双击、键盘焦点/选择、菜单 |
| 平板与窄 Web | 可用空间与宿主侧栏影响、触屏操作常显、详情浮层或 sheet、横竖屏连续性 |
| 手机 | 五泳道标签可见性/滚动、点按与滑动、默认泳道、卡片信息裁剪、详情与表单容器 |
| 表单编辑 | 新建/编辑/启动/完成/取消/重开各自的信息布局、软键盘、主操作位置、关闭后的内容保留 |
| 仓库选择 | 桌面、窄窗、手机和平板的添加入口与分支按钮可达。验证从空列表开始、长名称截断、关闭待登记表单、保存失败返回后重新选择，以及转 TODO 时处理失效分支。 |
| 返回与焦点 | 返回、Esc、Android 返回键、点击外部/下拉关闭、退出表单、返回后的焦点与滚动 |
| 异步过程 | 提交、跟踪、先返回看板、再次打开、待确认、请求停止、结果与专用重试的连续性 |
| TODO 启动时的 Paseo 项目名 | 多仓顺序、单仓格式、同根目录与默认名条件、启动重试，以及改名失败后的导航与操作记录。见[验收场景](ui-ux-acceptance.md#2026-12-05-todo-启动时的-paseo-项目名)。 |
| Backlog 与 Done 删除 | 从菜单、详情或草稿编辑表单进入小弹窗，验证标题、按钮和焦点。取消删除后从卡片入口返回卡片，从编辑入口返回未保存输入。Done 有未提交改动时验证第二次确认。见 [验收场景](ui-ux-acceptance.md#2026-12-07-backlog-与-done-删除)。 |
| 主题与可访问性 | 深浅主题、大字号、文字溢出、控件标签与状态、减少动态效果、安全区 |
| 界面语言与阅读方向 | 逐种语言打开看板和设置，核对字段与操作标签。用阿拉伯语测试窄屏标签、键盘跨泳道、表单文案和阅读方向，切换语言时核对已有表单输入、日志和原始诊断。 |

每个已定交互应补充具体场景：“在什么状态，执行什么输入，看到什么结果，焦点/选择/滚动如何变化”。暂不把参考项目的 Agent 权限、停止、统计等映射为本项目的新功能。

## 后续迭代与验收

后续迭代遵守以下规则：

- 共享 token 数值由统一代码来源维护，组件引用对应语义 token；文档记录用途、状态和例外，不在各组件另写一套相同的字阶、断点或组件尺寸。
- 新组件需说明在桌面、窄窗、手机与平板的呈现和输入方式；悬停操作须有触屏入口。
- 调整 token、断点或交互时，同步修改本文及对应验收场景，并注明与参考项目的有意差异。
- 视觉与交互验收应包括真实宿主、深浅主题、窄宽切换、大字、多仓长内容、表单软键盘和异步操作返回场景；本轮使用隔离 Desktop/Web 宿主及手机/平板浏览器；原生 iOS/Android 按 Q15 明确列待验收。
- 类型检查和逻辑测试不能替代实际 UI 验收；浏览器窄窗也不能替代 iOS/Android 真机或模拟器验收。交付时分别记录完成、未完成和访问受限项。
