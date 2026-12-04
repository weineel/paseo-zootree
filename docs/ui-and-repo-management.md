# UI 调整与仓库管理

日期：2026-12-04。状态：Q1–Q5 已确认并实现；自动化回归与两轴审查完成，真实宿主及原生端仍待验收。

使用 `grill-with-docs`，同步记录需求、事实和逐轮决策。术语沿用 [GLOSSARY.md](../GLOSSARY.md)。本轮覆盖旧文档中与新增要求直接冲突的界面约定，其他已确认规则继续适用。

## 用户已明确的要求

- 将两个创建按钮移至对应泳道右上角，使用 `+` 按钮。
- 已取消的任务支持删除。
- 重新设计插件设置，增加仓库管理，支持添加、删除仓库。
- 创建 TODO 时，仓库和目标分支区域应更紧凑，并增加搜索。

## 实现前的代码事实

- 看板顶部的两个创建入口分别为“新建 Backlog”和“新建 TODO”；桌面泳道已有标题，手机使用横向状态标签且不重复显示泳道标题。见 `client/board-view.tsx`。
- 创建 TODO 当前逐仓展示带边框的块，已选项重复显示源路径、当前分支和分支按钮；只有分支数量大于 8 时显示分支搜索，没有仓库搜索。见 `client/forms.tsx`。
- 勾选仓库默认预选源仓库当前分支，并保存明确分支名；读取失败可重试，detached HEAD 要求显式选择。已保存目标分支缺失时阻止启动。沿用 [弹窗与 TODO 交互修订](modal-and-todo-ux.md)，不因布局调整改变这些规则。
- 插件设置当前提供 Agent 技能安装与 Zootree 连接检测，没有仓库写入入口。见 `client/settings.tsx`、`shared/rpc.ts`。
- “注册仓库”是当前连接主机上的源仓库；任务 worktree、Paseo 项目是不同实体。

### 仓库增删合同

- Zootree daemon 已有 `POST /repos` 和 `DELETE /repos/{name}`，均返回异步 Operation。添加字段为 `path`、可选 `name` 和可选 `default_target_branch`。见相邻 `zootree/src/daemon/mutations.rs:152`、`:445`。
- 路径在 daemon 主机展开 `~`，尝试规范化；当前底层未校验目录存在、是否为 Git 仓库或重复路径。名称默认来自目录名，重名会自动增加数字后缀。见 `zootree/src/service/repos.rs:29–79`。
- 移除仅删除仓库登记文件，不删除源目录、worktree 或任务，也不检查任务引用。已有任务仍显示，但启动、完成、取消清理与重开可能因缺少登记配置而失败。见 `zootree/src/service/repos.rs:82–93`、`src/service/start.rs:374`、`src/service/lifecycle.rs:407`、`:1014`、`src/core/reopen.rs:237`。
- Backlog 没有仓库引用，不参与仓库占用判断。插件读取仓库失败已有独立 `reposError`，不能把读取失败解释为空列表。
- 插件 HTTP transport 目前只支持 GET/POST，需要补充 DELETE 方法；当前 Operation 解析也未保留 daemon 的成功结果字段。见 `server/zootree.ts:18`、`:196`。

### 已取消任务删除合同

- Zootree 已有 `DELETE /workspaces/{name}`，仅接受 Done/Cancel 两种归档状态，返回 `prune` Operation。见 `zootree/src/daemon/mutations.rs:409`。
- 现有 prune 直接删除残留目录和任务配置，没有未提交改动检查，也没有注销 Git worktree；保留 worktree 的取消任务直接调用该接口会残留 Git 注册。见 `zootree/src/service/prune.rs:72`。
- 不能通过再次 cancel 清理已取消任务：cancel 仅允许 pending/in_progress；插件对已取消任务也只执行 Paseo 收尾。见 `zootree/src/service/lifecycle.rs:139`、`:922` 和 `server/board.ts:287`。
- 若本轮决定清理保留的 worktree，应扩展底层删除/清理服务并复用既有改动确认与 Git 清理规则，不通过“重开再取消”绕行。
- Paseo 收尾继续依据 [已确认的项目移除规则](task-paseo-removal.md)：任务目录清理后处理对应项目/工作区，保留持久化会话历史。当前重试依赖任务仍在列表中，删除链路需在任务消失后仍保留失败恢复能力，或在最终删记录前完成收尾。不得先删掉唯一的恢复入口。见 `server/board.ts:81–94`、`:489–542`。

上述为实现前的静态核对结果。后续实现与自动化验证只使用本工作区内的临时隔离仓库和 daemon，没有增删用户日常仓库或任务。

## 决策树

```text
UI 调整与仓库管理
├─ 已明确：创建按钮移至对应泳道右上角，改为 +
│  └─ Q1 已确认：桌面与手机的对应位置和非创建泳道的呈现
├─ 已明确：Cancel 任务支持删除
│  └─ Q2 已确认：永久删除范围与保留 worktree 的处理
├─ 已明确：设置重新设计并支持仓库增删
│  ├─ Q3 已确认：分组、信息层级与添加入口
│  └─ Q4 已确认：移除登记与任务引用限制
└─ 已明确：创建 TODO 的仓库/分支选择更紧凑并支持搜索
   └─ Q5 已确认：紧凑行、搜索范围及筛选后选择保留
```

## 第一轮：已确认

用户回复“OK”，接受 Q1–Q5 全部推荐，并确认已形成共同理解，进入实现。当前没有待答的产品决策。

| 编号 | 问题 | 已接受方案 |
| --- | --- | --- |
| Q1 | 两个创建按钮的位置与手机适配 | Backlog 和 TODO 各自在对应泳道标题右侧使用 `+`；手机在当前泳道标题右侧显示对应入口。其他泳道保持现有任务操作 |
| Q2 | 删除取消任务的含义 | 从详情和任务菜单进入，小弹窗确认后永久移除任务；残留 worktree 先完成正确清理，对未提交改动单独确认；依照既有规则处理 Paseo 关联，保留源仓库、任务分支和持久化会话历史。删除后无法重开任务 |
| Q3 | 设置分组与添加仓库方式 | 设置分为仓库管理、Agent 技能、连接状态，仓库管理置顶；添加输入当前 daemon 主机上的 Git 路径，名称自动带出并可修改，提交前校验路径和 Git 仓库有效性 |
| Q4 | 移除仓库时的引用限制 | 有 TODO/进行中任务或保留 worktree 的历史任务引用时阻止移除并列出占用；其余允许小弹窗确认后仅移除登记，保留源目录，提示历史任务重开前须重新登记对应仓库 |
| Q5 | 紧凑布局与搜索 | 每仓一行呈现勾选、仓库名与目标分支选择，路径作次要信息；顶部搜索仓库名/路径，分支选择始终支持搜索。筛选不清空已选仓库和分支，继续显示已选计数 |

Q1 以当前代码中的“新建 Backlog”和“新建 TODO”为用户所指的两个按钮。若用户指向其他入口，先修正该映射。

## 已确认与未决的记录规则

只有用户明确接受的推荐才记为已确认；待定不视为接受。每轮答复后更新决策树，先核实事实再提出依赖这些事实的问题。整体形成共同理解后进入实现。

## 已落实的实现与验证边界

- 看板只在 Backlog/TODO 对应泳道标题右侧提供创建 `+`，手机随当前泳道显示，退出表单恢复入口焦点。
- 创建 TODO 使用紧凑仓库行；仓库名/路径搜索、分支搜索和已选计数均可用。筛选后隐藏行仍保留分支读取状态，默认当前分支与显式改选均不会丢失。
- 设置按仓库管理、Agent 技能和连接状态分组。添加在 daemon 主机校验路径、Git 工作目录和重复登记；移除前检查任务占用。首次请求尚未返回和后续 Operation 跟踪均按主机保存，离开再返回设置不会重复提交。
- 取消任务删除采用 cleanup、Paseo 收尾、prune 三个阶段，保留明确的恢复入口。首次删除即使工作区目录已经丢失，也会清理 Git 中的残留 worktree 登记；已清理后重试不重复依赖旧仓库登记。目录重新出现时重新核验清理。
- Zootree 新增 `archived_workspace_cleanup` capability、归档工作区清理接口和任务创建时间校验。清理使用未提交改动指纹及 Git worktree 移除，防止误删同名新任务、源仓库或 symlink 目标。仓库移除与创建/启动及已有任务操作协调加锁。
- 验证沿用真实组件界面、BoardService/RPC、Zootree service/daemon 与真实 Git 四处公开边界。测试目录尊重 `TMPDIR`，本次均设置到当前工作区内；socket 相关前缀保持足够短。

真实 Paseo 宿主及 iOS/Android 设备尚待验收。浏览器测试使用 SDK/RPC 替身，未重载或发布日常插件。

## 最终验证与审查

用户随后调用 `implement`，要求完成实现、测试、代码审查并提交到当前分支。

- 插件 `npm run typecheck` 与暂存差异检查通过。完整 Playwright **64 passed**；真实 Zootree/Git 下完整 Node 测试 **49 passed、1 skipped**，跳过的是独立真实 Paseo daemon 集成用例。本轮 Paseo 关联使用已有公开边界的替身验证，不将其称为真实宿主验收。
- Zootree 完整回归 **821 passed**，显式排除两个未改动的 TUI 长路径换行断言：`tui_app::info::tests::render_marks_missing_registered_repo_path` 与 `render_marks_missing_repo_worktree_path`。`cargo fmt --check` 与标准 `cargo clippy --offline -- -D warnings` 通过。
- 真实 Git 覆盖未提交改动指纹变化、Paseo 收尾失败后保留任务并重试、目录已经丢失时注销残留 worktree、父目录 symlink 别名、任务分支保留、仓库占用与部分清理、创建/移除竞争，以及离线/daemon 的 prune 对称路径。
- **Standards：初审 3 项已修复，增量复核剩余 0 项。** 修复 CLI 依赖 daemon 的清理缺口、仓库移除确认被遮罩关闭，以及新增控件重复硬编码共享 token。
- **Spec：初审 2 项已修复，增量复核剩余 0 项。** 修复缺失目录通过父级 symlink 时遗漏 Git 登记，以及多仓历史任务部分清理后误阻止仓库移除。父级 symlink 用例已验证旧行为失败、修复后通过。
- 前轮正确性检查还修复了首次删除跳过缺失目录的 Git 清理，以及多阶段删除遇到其他 Operation 时误当作自有阶段继续执行；分别有真实 Git 与重启恢复回归。

固定审查基线：插件 `6c1d1930d8e5f8012c0067eb82920f8cef34cbc0`、Zootree `c8b376d368cb3dde7cde414bb425190e304c2df7`，审查包含全部新增文件的暂存快照。CLI 和插件需要使用本次配套构建；没有安装、重载或发布用户日常实例。
