# UI/UX 改版验收

实现规范见 [设计系统](design-system.md)，决策记录见 [对齐记录](ui-ux-alignment.md)。以下接缝沿公开入口观察行为，不检查组件内部状态。

## TDD 测试接缝（已确认）

用户已明确选择“确认这两处接缝”，按下列边界实施。

1. `BoardScreen` / `SettingsScreen`：在浏览器中渲染真实组件，通过按钮、键盘、触控和窗口尺寸操作。覆盖五泳道、旧评审任务归类、主操作、详情、未保存退出、后台操作/分阶段确认、视图恢复和设置反馈；Paseo SDK/RPC 是外部测试替身，不能据此证明真实宿主或原生端集成。
2. 现有 `BoardService` / RPC 生命周期：复用真实隔离 Zootree/Git 及 Paseo 外部替身的测试，核对多仓、分支确认、补偿重试、归档/重开。不能证明视觉、焦点、手势、键盘和安全区。

两处接缝之外不新增针对私有函数或 token 常量的镜像测试。单独记录真实隔离 Paseo Desktop/Web 的验收；原生 iOS/Android 因缺本机环境，按 Q15 列为待验收。

## 结果

2026-11-28 在 macOS arm64 执行。Paseo Desktop/daemon 与 SDK 均为 **0.17.5**，Zootree **0.2.3**，Node.js **24.22.1**。参考固定在 better-paseo `cf97c28f093e7ebf860ab0655456e53abac60f74`。

| 接缝 / 环境 | 本轮结果 |
| --- | --- |
| 类型检查 | `npm run typecheck` 通过，含产品与 UI fixture 两套 TypeScript 配置 |
| 真实组件 + SDK/RPC 替身 | 最终 14 项 Playwright 用例全量通过（46.6s），含退出保护、手机独立渲染层与四种生命周期表单焦点；审查修复的 3 项定向复核也通过 |
| BoardService/RPC + 真实 Zootree/Git | `npm test` 6 项通过、0 跳过；含双仓生命周期、分支确认、失败补偿、归档/重开及技能文件保留 |
| 真实 Paseo Desktop 应用 | 使用独立 user-data、隔离 daemon 与双仓任务，确认入口名 Zootree、五列、旧评审任务归入进行中、完整详情；独立表单的未保存退出、继续编辑和放弃也已复核通过 |
| 真实 Paseo Web | 1440×1000 桌面、820×1180 平板、390×844 手机浏览器；五列/手机单泳道、详情适配、手机菜单与全高表单、未保存继续/放弃、跨尺寸保留输入、设置诊断均已观察通过 |
| 原生 iOS / Android | 待真机或模拟器验收；不以浏览器触控或窄窗结果替代 |

### 组件验收场景

- 五泳道及旧 `inReview=true` 的任务仍显示于 In Progress，不出现评审列或评审按钮。
- 手机首次选择进行中，标签计数、滑动、刷新保留所选泳道；触屏操作区域至少 44。
- 单击详情与 Enter 打开工作区分离，Space/Esc 控制详情，不误发生命周期操作。
- 编辑中改变视口后输入保留；Esc 显示继续编辑/放弃；放弃不提交 RPC。
- 完成表单保持 squash、清理开启、推送关闭等默认值；分支确认不能被遮罩误关，显式退出不执行后续请求。
- 先返回后操作继续，新表单不会被旧操作关闭或跳转；历史结果可回看。延迟的提交回执不会重新覆盖新表单；打开历史后，旧操作完成也不抢导航。
- 详情在 inline/floating/sheet/手机 Modal 间切换保留任务；触屏平板无需悬停，深色和 reduced-motion 更新可用。
- 手机详情及菜单在宿主式独立渲染层中仍有主题和查询上下文；手机表单全高，立即修改选项再退出也保留修改。
- 设置按 Codex/Claude Code 分别检查和安装，连接诊断可读。
- 启动、完成、取消和重开打开后，焦点进入首个可用的表单控件；启动等待 provider 列表就绪。草稿标题继续使用自动聚焦。

### 真实宿主的范围与修复

实际 UI 使用独立 Paseo profile、独立 Zootree HOME 与两份临时 Git 仓库；通过本地目录安装、`plugin reload zootree-paseo` 后观察，未复用用户日常任务。预置 Backlog 和四种 Zootree 状态，并为进行中任务写入旧评审标记，核对迁移后的展示。

真实宿主暴露了替身最初没有模拟的边界，已修复并补回接缝验证：

1. 手机宿主 sheet 另建渲染层，自定义 Context 不自动继承。详情与菜单现在显式传入主题、布局和查询上下文，fixture 也模拟独立根节点。
2. 嵌套宿主弹窗会影响退出确认按钮的可访问性。退出确认改在同一容器内切换，表单实例保留。
3. SDK compact Modal 默认为 65%/90% 两档，未暴露全高设置。操作表单改用稳定的全高 Modal 树，真实手机浏览器测得外框 **390×844**，正文滚动、底部提交区固定。
4. 快速修改选项后立即 Esc 可能读到旧的 dirty 回调。修改状态在布局阶段同步，退出监听始终调用当前回调；真实手机宿主重新核对继续编辑与跨尺寸草稿，输入均保留。
5. 生命周期表单补齐初始焦点，遮罩退出键盘焦点顺序；真实手机浏览器确认完成表单聚焦到 squash。Android 的 Modal 系统返回单独走退出请求，避免被业务确认的遮罩保护误拦截；这条原生路径仅做源码复核，设备验收仍待完成。

本轮真实 UI 未调用 LLM，也未再次执行首版所有合并和技能安装场景。服务端生命周期由隔离真实 Zootree/Git 回归覆盖；历史真实集成证据仍见 [首版验收](v1-acceptance.md)，不表述为本轮重新执行。

### 可查看的截图

- [真实 Paseo Desktop 与完整详情](images/ui-ux-desktop.png)
- [真实 Web 手机详情（宿主 sheet）](images/ui-ux-phone-detail.png)
- [真实 Web 手机全高完成表单](images/ui-ux-phone-form.png)

### 复现检查

```sh
npm ci
npm run typecheck
PATH="/usr/bin:/bin:/usr/sbin:/sbin:$PATH" \
  ZOOTREE_TEST_BIN=/absolute/path/to/the/real/zootree npm test
npm run test:ui
```

`ZOOTREE_TEST_BIN` 应指向真实二进制，避免隔离 HOME 中的版本管理器 shim 要求重新信任配置。未设置该变量时，生命周期测试会跳过相关真实 Zootree 用例，不能报告完整通过。UI 测试通过本地 fixture 服务使用本机 Chrome，或已安装的 Playwright Chromium；测试录屏/失败 trace 不纳入 Git。

并发执行多个 Playwright 进程时分别指定 `--output=/tmp/<独立目录>`，避免彼此清理 trace；最终全量使用独立输出目录执行。

### 待验收

iOS/Android 手机和平板的原生分页、系统返回、sheet 手势、软键盘遮挡、安全区、系统大字与 VoiceOver/TalkBack，仍需对应设备验证。原生卡片列表没有额外布局重排动画；参考离场动画与本版实际动效的差异见 [设计系统](design-system.md#已实现的宿主映射与有意差异)。这些边界不计为已通过项。

## 代码审查

以 `800d3ebd5464670d247efe765cc8bd0f8cfa7503` 为固定点，由独立上下文分别执行 Standards 与 Spec 审查并定向复核修复。

- **Standards**：1 项 P3，共享 token 的重复字面值。Field 字阶与高度、泳道间距、菜单圆角等已改为引用统一 token，复核关闭。
- **Spec**：2 项 P2，Android 确认阶段系统返回路径与生命周期表单初始焦点。独立退出回调和四表单首控件 ref 已修复；源码复核及 3 项独立输出目录的焦点回归通过，原发现均关闭。

两轴原发现均已处理，没有遗留的审查阻塞；原生端待验收边界保持不变。
