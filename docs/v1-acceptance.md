# 首版验收记录

> 本文保留首版的环境与观察结果，不代表当前 UI。后续五泳道及响应式改版的结果见 [UI/UX 验收](ui-ux-acceptance.md)。

2026-11-27 在本机 macOS arm64 验收。使用实际的 Paseo Desktop 和 daemon 0.17.5、Zootree 0.2.3、Apple Git 2.39.5 和 Node.js 24.22.1。所有任务和技能安装均使用专用测试目录、两个临时 Git 仓库以及隔离的 Paseo 与 Zootree 配置。

Paseo daemon 进程通过 `/tmp/zp-v1.bgLSyL/bin/zootree` 执行 Zootree。该文件指向 `/Users/lijufeng/.local/share/mise/installs/cargo-zootree/latest/bin/zootree`。实际插件连接诊断显示 0.2.3 和隔离配置 `/tmp/zp-v1.bgLSyL/home/.config/zootree/config.toml`。

| GOAL 验收项 | 步骤和实际证据 |
| --- | --- |
| 本地目录加载 | 对隔离 daemon 执行 `paseo --home "$profile" plugin install "$PWD"`，再用 `plugin ls zootree-paseo --json` 核对 `running`、`identity.kind=directory`。桌面看板显示六列、主机和 Zootree 版本。 |
| 同一份 Zootree 数据 | 通过 CLI `zootree create … --name cli-fixture --repos r1:target,r2:main`、`zootree start cli-fixture --no-multiplexer` 和 `zootree done cli-fixture --no-merge --no-clean`，看板中的同名任务依次出现在 TODO、In Progress、Done。 |
| Zootree 缺失反馈 | 用 PATH 不含 Zootree 的独立 daemon 加载插件。桌面实际显示「Zootree 不可用」「Paseo daemon 的 PATH 中找不到 zootree」，并给出版本、安装地址和路径配置指引。 |
| Backlog 和评审 | 在看板新建、编辑 Backlog 并移到 TODO。任务卡显示 `r1 → target` 和 `r2 → main`。完成前试过进入 In Review、移回 In Progress 以及再次评审。 |
| 双仓、启动、打开和重试 | 用 `git -C "$worktree" rev-parse HEAD` 分别对照源仓库的 `target` 与 `main`。两者分别相等。原生 Codex 首条消息含任务标题和描述，实际回复 `ACCEPT-CANONICAL`。正式验收任务为 `task-8feb51b5-6a62-4fdf-85c5-3dd5e7ec2f87`，Paseo 工作区为 `wks_9366f9679dc8e4ff`，会话为 `7ac62105-3dbc-4c44-a7b8-b68f7f2b5d1e`。重复打开两次，用 `paseo workspace ls` 和 `paseo ls --global --all` 核对同一目录只有一个关联工作区和一个会话。另一次真实 Paseo 会话启动失败后，卡片「重试 Paseo 会话」复用了已创建的双仓目录与工作区，最终同一目录只有一个会话。 |
| 拒绝切换分支 | 在 In Review 选完成。界面列出 `r1`、当前 `main`、目标 `target` 和任务分支。点退出后，`git branch --show-current` 仍为 `main`，`zootree info --json` 为 `in_progress`，两个 worktree 都保留。 |
| 完成并保留 | 关闭清理选项并确认切换。Zootree 显示 Done，`git show` 在两个不同目标分支读取到各自的验收文件。两个 worktree 和原 Paseo 工作区 ID 保留。重开后仍是同一工作区和会话。 |
| 完成并清理 | 再次提交两仓变更，启用清理、确认切换。两个目标分支均含新文件，`git worktree list --porcelain` 与磁盘检查确认 worktree 已移除。Paseo 活跃工作区列表移除该目录，`paseo inspect` 返回 `Archived: true`，`paseo logs` 仍可读取原始消息。 |
| 归档后重开和取消 | 重开恢复双仓目录，并从看板打开。该版本 Paseo 复用了原工作区 ID 和原会话历史，未创建新会话。在第一个 worktree 新建未跟踪文件，选取消；确认面板明确列出未提交改动。确认后 Zootree 为 Cancel，目录删除，Paseo 工作区再次归档。 |
| 安装官方技能 | 从插件设置分别安装 Codex、Claude Code。目录内各 5 个文件，逐一同 `git show v0.2.3:skills/zootree-usage/<file>` 比较字节，并核对无多余文件。再次安装报告已有。用同名自定义 `SKILL.md` 复验冲突时，该文件内容保持原样。 |
| 新会话技能发现 | 安装后分别启动真实 Codex、Claude Code 会话。对相应会话调用 Paseo `listCommands`，两者都返回 `{ name: "zootree-usage", kind: "skill" }`。Codex 会话 `dde575cd-7181-4a70-83ef-2c5d5a3611d8`，Claude Code 会话 `a6595f68-3f87-4056-ac0b-9a34208aa1a6`。 |
| Git 来源安装 | 对同一份源码创建本地 bare Git 仓库，用 `paseo --home "$profile" plugin install "file://$repo" --ref "$revision"` 安装。daemon 报告 `running`、`source=git` 和固定版本，托管 checkout 没有 `node_modules`。真实桌面读取已有任务、创建新双仓任务、打开原生 Claude Code 会话 `321e1450-ecfd-4b07-9f16-164afe0eeddf` 并核对首条消息。Git 安装也能打开技能设置并识别已安装状态。 |
| 类型检查和测试 | `npm run typecheck` 通过。运行 `ZOOTREE_TEST_BIN="$(mise which zootree)" npm test`，3 项通过、0 失败、0 跳过。包括真实 Zootree/Git 生命周期，以及 Paseo 测试替身覆盖的打开、启动、归档失败和只重试对应步骤。 |

## 环境限制

- Zootree 0.2.3 在保留 worktree 后重开时按路径文本匹配 Git 记录。使用 macOS 的 `/tmp` 创建目录可复现失败，使用 `realpath` 并配置规范的 `workspace_root` 后，保留与清理两条路径均已通过。
- 隔离 Claude Code 会话的模型请求返回 `Not logged in`。实际 Paseo 会话已启动，首条用户消息已写入，Claude Code 会话的命令列表也已确认发现官方技能。已登录模型的回复实测由 Codex 提供。
- Git 验收使用实际 bare 仓库与 Paseo 的 Git 安装器。源码和标签在本地仓库，安装其他主机时需要该主机可访问的 Git 地址。
