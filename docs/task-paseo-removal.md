# 完成或取消任务时同步移除 Paseo 关联

日期：2026-12-03。状态：两轮决定已确认并实现；类型、完整后端与 UI 回归通过，两轴代码审查与修复复核通过。真实 Paseo UI 与原生端本轮未验收。

## 用户已明确的要求

取消或完成 Zootree 任务并清理其 workspace 目录时，如存在依赖该目录的对应 Paseo 项目，需要一并移除。若选择保留 worktree，则可以继续保留 Paseo 项目。

“项目”和“工作区”是两个不同实体，定义见 [GLOSSARY](../GLOSSARY.md)。用户明确将 Paseo 项目移除与 Zootree workspace 目录清理关联，并接受归档普通会话、保留历史；第二轮接受了项目根目录边界与历史残留补清理范围。

## 实现前的事实

- 创建关联时，`server/board.ts` 的 `workspace` 通过 `paseo.workspaces.open(task.workspace_dir)` 打开或复用工作区。插件保存 `workspaceId`，尚未保存 `projectId`。
- `finish` 在任务已进入 `done` / `canceled` 后执行。若工作目录仍存在，会保留 Paseo 工作区；目录不存在且具有已保存关联时，才调用工作区归档并验证工作区已不再活跃。
- 现有完成和取消表单把磁盘清理与 Paseo 归档合并为“清理 worktree 并归档 Paseo 工作区”选项。
- 现有看板读取仅在任务已结束、工作目录不存在且有已保存工作区关联时，补偿 CLI 等外部操作造成的归档缺口。
- 现有失败恢复可以只重试 Paseo 收尾步骤，避免重复合并、推送或清理 Zootree 任务。
- 当前安装的公共 SDK 0.17.5 中，工作区 handle 提供 `projectId` 和 `archive`；`PaseoProjectActions` 只公开 `list` / `subscribe`，没有项目移除方法。证据：`node_modules/@getpaseo/client/dist/index.d.ts`。
- 已核对本机 Paseo CLI 0.18.2，以及官方固定版本 v0.17.5 / v0.18.2 的可读源码：归档最后一个工作区后，仍保留 active 的空项目分组；因此现有工作区归档并不等于移除项目。
- Paseo 原生项目删除会处理该项目的全部活跃工作区，归档其 Agent 会话、关闭相关运行资源、归档工作区记录，再移除项目登记与自定义图标。该路径不删除项目磁盘目录，也不调用工作区目录清理路径。
- 普通用户持久化会话归档会保留带归档时间的快照和已有持久化历史；它不走单独的历史永久删除路径。内部非持久化 agent 不在此保留承诺内。移除项目后旧会话的实际 UI 访问方式尚未现场验证。
- `workspaces.open` 会按目录复用已有工作区与项目，不能认为每次都新建了任务独占项目。项目没有官方的 Zootree 任务所有权字段；完整的共享判定需要考虑分页和后台工作区，不能只看默认侧栏中的可见项目。

固定来源：

- [v0.18.2：归档工作区后保留父项目](https://github.com/getpaseo/paseo/blob/7762ce06398a365a31befd507da9319d0175b6b6/packages/server/src/server/workspace-archive-service.ts#L883-L909)，以及 [v0.17.5 的同一行为](https://github.com/getpaseo/paseo/blob/366c9d028b732296fb624101af7ee1e02dda712f/packages/server/src/server/workspace-archive-service.ts#L829-L854)。
- [v0.18.2：项目移除链路](https://github.com/getpaseo/paseo/blob/7762ce06398a365a31befd507da9319d0175b6b6/packages/server/src/server/session.ts#L4338-L4374)，以及 [v0.17.5 的同一行为](https://github.com/getpaseo/paseo/blob/366c9d028b732296fb624101af7ee1e02dda712f/packages/server/src/server/session.ts#L4070-L4109)。
- [v0.18.2：普通会话归档记录持久化](https://github.com/getpaseo/paseo/blob/7762ce06398a365a31befd507da9319d0175b6b6/packages/server/src/server/agent/agent-manager.ts#L2650-L2662)。

已落实的接口边界：公共插件 API 不提供项目移除，没有假设存在 `paseo.projects.remove()`。移除使用宿主 `PASEO_CLI` 或 PATH 中的 `paseo`，先检查 `project delete --help` 是否支持 `--home` / `--json`，并明确传入宿主绝对 `PASEO_HOME`；缺少 home 时拒绝回退默认实例。子进程移除 `PASEO_HOST` / `PASEO_PASSWORD`，避免污染目标与本地鉴权；通过 SDK `execCommand` 保留 Windows 命令脚本处理，校验返回的 projectId 并经原 SDK 复查项目已消失。已验证 CLI 0.18.2，不承诺未验证版本。

本轮只读调查，没有在日常 Paseo 中执行归档、移除、删除或服务重启。

## 第一轮：已答复

用户对 P1/P2 明确修订：“done 或 cancel 的时候要清理 zootree workspace，paseo 项目是依赖 zootree workspace 目录的，所以要一并移除，保留 worktree 的话就可以不用移除 paseo 项目了”；对 P3 答复“ok”。以下按用户原意记录，不将原推荐整体视为接受。

| 编号 | 决策 | 用户已确认内容 | 状态 |
| --- | --- | --- | --- |
| P1 | 对应工作区与项目的移除范围 | 清理 Zootree workspace 目录时，一并移除依赖该目录的对应 Paseo 项目，不止归档工作区 | 按用户修订确认；共享根目录边界见 P4 |
| P2 | 与磁盘 worktree 清理的关系 | 保持关联：保留 worktree 时保留 Paseo 项目；清理 workspace 目录时移除对应项目。撤回“保留磁盘目录也无条件移除”的原建议 | 按用户修订确认 |
| P3 | 移除是否删除会话历史 | 沿用 Paseo 原生移除语义，归档普通用户会话并保留持久化历史，从活跃入口移除，不额外永久删除历史 | 已接受 |

继续沿用既有收尾与恢复规则：先由 Zootree 成功完成相应操作及目录清理，再处理 Paseo；目录仍保留或无法确认已清理时不移除项目。若仅 Paseo 收尾失败，保留 Zootree 的 Done/Cancel 结果，提供只重试 Paseo 收尾的入口，避免重复合并、推送和清理。

## 第二轮：已确认

用户回复“OK”，接受 P4/P5 并确认整体方案可进入实现，随后显式调用 implement skill。

| 编号 | 决策 | 推荐 | 状态 |
| --- | --- | --- | --- |
| P4 | 如何界定依赖任务目录的对应项目 | 项目根目录与该任务的 Zootree workspace 目录对应时移除整个项目；若项目根目录属于源仓库或其他共享目录，只处理任务关联工作区，保留共享项目与其他内容。不凭相似名称判定 | 已接受 |
| P5 | 是否补清理历史残留 | 包含此前已完成/取消、workspace 目录确已清理且能明确找到对应项目的任务，在看板读取/刷新时补清理；缺少可靠关联则跳过，不扫描删除其他项目 | 已接受 |

## 决策树

```text
完成或取消任务时同步移除 Paseo 关联
├─ P1 已修订确认：清理任务目录时移除依赖该目录的对应 Paseo 项目
│  └─ P4 已接受：项目根目录匹配与共享项目边界
├─ P2 已修订确认：保留 worktree 则保留 Paseo 项目
├─ P3 已接受：归档普通用户会话，保留历史
├─ 沿用现有：Zootree 成功后收尾，失败仅重试 Paseo 步骤
└─ P5 已接受：历史已清理任务的项目残留补处理
```

当前没有待答问题。继续沿用 BoardService、CLI 进程边界和真实组件 UI 作为验证边界。

## 实现与恢复

- 打开工作区时保存项目 ID、原始任务目录与规范路径；收尾时先确认任务目录没有迁移，再核对工作区及项目根目录。目录别名通过本次已记录的对应关系识别，不能仅因旧规范路径匹配就移除已迁移任务的旧项目。同根任务项目的实际目录也必须已不存在才整体移除；源仓库或其他共享项目仅归档任务工作区。
- 新增独立的清理完成标记，旧 `archivedInPaseo` 不再表示父项目已经移除，使历史空项目可补处理。已有任务关联和创建时间必须匹配；已移动的工作区、复用的任务名和不明确的目录匹配跳过整体移除。
- 目录确认不存在后执行收尾；目录读取异常也保持失败重试入口。再次执行前复查目录未重新出现。该检查不能原子消除检查和移除间的竞态，不声称提供上游事务能力。
- 自动补清理在没有其他任务操作时每轮只启动一项，避免刷新时同时启动大量 CLI。失败保留待清理步骤，由用户专用入口重试；不重复 Zootree 合并、推送或清理。
- 磁盘 worktree 保留时不执行 Paseo 收尾；Paseo 移除失败时保留 Zootree 已完成/取消状态。重开取得新工作区后立即记录关联并复位清理状态，再设置标题；标题失败可重试，或在后续收尾时清理这次已创建的项目。
- 本轮不重载或发布日常插件，不移除日常 Paseo 项目；真实验证使用两个临时 daemon home，并在结束后停止、清理它们。

验收与审查记录见 [UI/UX 验收](ui-ux-acceptance.md)。
