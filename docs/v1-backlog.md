# paseo-zootree 首版待办

> 本文保留首版待办；后续 UI/UX 修订见 [设计系统](design-system.md) 与 [本轮验收](ui-ux-acceptance.md)。评审列和评审入口已按用户确认移除。

在 Paseo 中提供独立的 Zootree 看板，让用户用已安装的 Zootree 管理多仓任务，并在 Paseo 原生会话中继续工作。

## 待办清单

- [x] 3 接入 Paseo daemon 主机上已安装的 Zootree，检测可执行路径和版本，复用现有仓库与任务。— Blocked by: 无
- [x] 4 在插件设置加入安装入口，为用户选择的 Codex 或 Claude Code 安装官方 `zootree-usage` 完整目录。— Blocked by: 无
- [x] 1 将 Orca 六列看板移植为 Paseo 插件，支持多仓选分支、启动原生 Agent，以及任务完成、取消、归档与重开。— Blocked by: 3

## 验收口径

- 本机使用 Paseo 0.17.5 和 Zootree 0.2.3 验收，覆盖多仓任务和完成时的分支切换确认。交付提供 Git 安装方式。
- 命令行创建或完成的 Zootree 任务会反映在看板里。Backlog 和 In Review 由插件保存，Orca 中对应的历史数据留待后续迁移。
- 从看板启动任务时，Zootree 创建多仓 worktree，Paseo 在多仓根目录打开工作区，并用所选 provider 启动原生会话，带上任务标题和描述。
- Zootree 决定任务状态。保留 worktree 时继续保留 Paseo 工作区。清理 worktree 后归档 Paseo 工作区并保留会话历史。重开时复用仍活跃的工作区，已归档时打开恢复后的目录，由用户决定何时开始新会话。
- Skill 安装在当前 daemon 主机，分别验证 Codex 和 Claude Code 的新会话能发现 `zootree-usage`。

## 已裁剪

- 2 推迟内置 Zootree 可执行文件。首版先复用用户已有安装，验证看板和会话流程。
- Paseo 插件市场发布留到后续。
