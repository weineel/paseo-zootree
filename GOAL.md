# paseo-zootree 首版执行目标

> 本文保留首版执行目标，并更新项目名和插件 ID。首版使用的旧 ID 为 `zootree-paseo`。2026-11-28 的 UI/UX 修订以 [设计系统](docs/design-system.md) 为准：导航名为 Zootree，移除评审列及其操作入口，保留历史数据兼容。

实现可安装的 `paseo-zootree` 插件。用户能在 Paseo 的独立看板创建多仓任务，为每个仓库选择目标分支，启动 Paseo 原生 Agent，并完成、取消或重开任务。用户也能从插件设置为 Codex 或 Claude Code 安装官方 `zootree-usage`。完成条件是用真实 Paseo 和 Zootree 跑通下文的验收场景。

[首版待办](docs/v1-backlog.md)记录已确认的范围与依赖。交付提供本地目录安装和 Git 安装说明。首版使用 daemon 主机上已安装的 Zootree，内置 Zootree 可执行文件、迁移 Orca 看板历史和提交 Paseo 插件市场均留到后续。

## 1. 建立插件并接入已安装的 Zootree（待办 3）

- 用 Paseo 插件 SDK 建立客户端和 daemon 入口，插件 ID 使用 `paseo-zootree`。以本机 Paseo `0.17.5` 和 Zootree `0.2.3` 为首版验收环境，在实际 daemon 环境核对可执行路径和版本。
- 通过已安装的 Zootree 读取仓库和任务、执行生命周期操作。复用 daemon 用户已有的 Zootree 数据，缺失或不兼容时在插件中显示可定位的错误与安装指引。Backlog、In Review 标记及 Paseo 工作区关联由插件持久化。
- **阶段验收**要求 Paseo 成功加载插件。在隔离测试环境中，用 Zootree CLI 创建任务并更新状态，确认插件读取到同一任务及其新状态。验证 Zootree 缺失时的界面反馈。

## 2. 迁移看板和任务生命周期（待办 1，依赖待办 3）

以本地 Orca `/Users/lijufeng/project/weineel/orca` 已提交的 `c91dcdb241` 为参考，查 `src/main/zootree/`、`src/shared/zootree/` 和 `src/renderer/src/components/zootree/`。保留 Backlog、TODO、In Progress、In Review、Done、Cancel 六列，以及 Backlog 编辑、任务创建、仓库与目标分支选择、评审标记和状态流转。

- **启动任务**时，由 Zootree 创建多仓 worktree，跳过终端复用器。以多仓父目录打开或复用 Paseo 原生工作区，用用户选定的 provider 启动会话，带入标题和描述。用户能从任务卡打开关联工作区。
- **完成或取消任务**时，由 Zootree 决定任务状态，并保留已确认的合并与清理行为。遇到 Zootree 0.2.3 的分支切换确认，先展示涉及的仓库、当前分支和目标分支，再按用户选择继续或退出。保留 worktree 时保留 Paseo 工作区。Zootree 成功清理 worktree 后，归档关联的 Paseo 工作区并保留会话历史。
- **重开任务**时，先由 Zootree 恢复任务和目录，再复用活跃的 Paseo 工作区，或在原工作区已归档时打开恢复后的目录，由用户决定何时开始新会话。操作失败时重新读取实际任务状态。Zootree 已成功而 Paseo 打开、启动或归档失败时，支持只重试相应的 Paseo 步骤。重复操作沿用已有 worktree、工作区和会话关联。
- **阶段验收**在真实 Paseo 客户端进行。操作一项关联至少两个临时 Git 仓库的任务，用 Git 核对各 worktree 的起点，并检查任务卡、真实目录及 Agent 的初始消息。分别走通完成并保留 worktree、确认分支切换后完成并清理、拒绝分支切换、取消、重开。验证同一任务在重复打开或重试后仍只有正确的一份关联。

## 3. 安装官方使用技能（待办 4）

- 在插件设置提供「安装 Zootree 使用技能」。用户选择 Codex 或 Claude Code，由当前 daemon 主机安装到相应 Agent 的技能目录。保留上游 `skills/zootree-usage` 的完整目录结构，包括三个 `references/` 文件和 `agents/openai.yaml`，以 Zootree `v0.2.3` 发布内容为版本基线。
- 重复安装应显示已有状态。目标位置已有用户管理的同名技能时，保留其文件并报告冲突。安装反馈应区分文件落盘与会话发现。
- **阶段验收**要求分别通过插件为 Codex 和 Claude Code 安装，检查主机文件与上游目录一致，再各开一个真实 Paseo 会话，确认该会话能发现 `zootree-usage`。

## 4. 交付并核对完成条件

- 提供插件源码、manifest 和安装说明。记录支持的 Paseo/Zootree 版本、依赖与路径诊断、Git 和本地目录安装命令以及技能安装入口。
- 运行项目的类型检查和相关测试，再在真实 daemon 与客户端验证本地目录和 Git 来源两种安装方式及上述场景。用专用测试仓库和隔离配置验收合并、清理 worktree、归档与技能安装。
- 在交付时逐项报告实际版本、复现命令或界面步骤、观察结果和剩余阻塞。只有所有阶段验收均有实际通过证据时，才将 Goal 标记完成。

## 实现参考

- 插件入口、界面、RPC 和 Git 安装。 [Paseo 0.17.5 插件参考](https://github.com/getpaseo/paseo/blob/v0.17.5/public-docs/plugins/reference.md) · [发布与 Git 安装](https://github.com/getpaseo/paseo/blob/v0.17.5/public-docs/plugins/publishing.md)
- 打开目录、启动会话和归档工作区。 [Paseo 0.17.5 SDK](https://github.com/getpaseo/paseo/blob/v0.17.5/packages/client/src/index.ts#L183-L243)
- 完成任务时的分支切换确认和技能原文件。 [Zootree 0.2.3 协议](https://github.com/weineel/zootree/blob/v0.2.3/docs/daemon-protocol.md#修改请求的请求体与结果) · [zootree-usage](https://github.com/weineel/zootree/tree/v0.2.3/skills/zootree-usage)
