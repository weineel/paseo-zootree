# paseo-zootree

<img src="assets/brand/paseo-zootree.svg" alt="paseo-zootree 图标" width="96">

在 Paseo 的 **Zootree** 入口管理多仓任务。桌面和平板显示 Backlog、TODO、In Progress、Done、Cancel 五列，手机显示可滑动的单泳道，各泳道按创建时间倒序排列。为每个仓库选择目标分支后，Zootree 创建 worktree，Paseo 在多仓父目录打开工作区并启动所选 provider 的原生会话。

插件库介绍：[English](OVERVIEW.md) · [简体中文](OVERVIEW.zh-CN.md)。

## 安装

首版验收基线为 Paseo Desktop 和 daemon **0.17.5**、Zootree **0.2.3** 与 Git。插件运行在 Paseo daemon 主机，Zootree 和 Git 需要能在该主机执行。安装源由 daemon 读取，所以使用远程 daemon 时，目录和 Git 地址也按远端环境解析。

在 Paseo 的 **设置 → 主机 → 插件** 中启用插件，或在 daemon 主机执行：

```sh
paseo daemon config set pluginsEnabled true
paseo reload
```

从 daemon 主机已有的本地目录安装：

```sh
paseo plugin install /absolute/path/to/paseo-zootree
paseo plugin ls paseo-zootree
```

从 Git 仓库安装。daemon 主机需要有访问该 SSH 地址的权限；可以使用 `--ref` 指定提交或标签：

```sh
paseo plugin install git@github.com:weineel/paseo-zootree.git
paseo plugin ls paseo-zootree
```

也支持 daemon 可访问的 `file:///absolute/path/to/paseo-zootree.git`，以及 GitHub 的 `git:OWNER/REPO`。独立 daemon 可在命令上加 `--home /absolute/path/to/paseo-profile`。正常加载后 `plugin ls` 显示 `running`，Paseo 侧栏出现 **Zootree**。安装插件时，Paseo 需要信任该来源以运行 daemon 扩展。

从旧版升级时，先确认新版本已在安装源中可用，并备份 daemon profile 中的 `zootree-paseo/board.json`。然后移除旧插件配置并安装新插件：

```sh
paseo plugin remove zootree-paseo
paseo plugin install git@github.com:weineel/paseo-zootree.git
paseo plugin ls paseo-zootree
```

如原来设置了 `ZOOTREE_PASEO_BIN`，需要改为 `PASEO_ZOOTREE_BIN` 并重启 daemon。新插件首次读取看板时会迁移旧数据；迁移成功后删除旧数据文件。如果文件或目录无法同步，迁移会报错并保留旧文件。新旧文件同时存在时使用新文件，保留旧文件并在 daemon 日志提示；请核对两份数据后手动处理旧文件。升级前请停止旧插件，避免两个插件同时写入不同路径。

安装方式见 [Paseo 0.17.5 Git 安装文档](https://github.com/getpaseo/paseo/blob/v0.17.5/public-docs/plugins/publishing.md)。

## 看板

顶部提供五泳道共用的关键词搜索和关联仓库多选。关键词不区分大小写，搜索任务标题、短名称及描述；Backlog 搜索标题与描述。仓库命中任一所选项，再与关键词同时满足。选项包含历史关联仓库及“未关联仓库”，可查找未预选仓库的草稿。桌面筛选位于标题与工具图标之间，手机通过筛选面板操作。

各泳道首批显示 30 条，点击“加载更多”追加 30 条，标题显示匹配总数，底部显示已加载数。改变条件重置为首批，刷新保留已展开数量，当前客户端会话按主机记忆条件和阅读位置。此能力要求配套 Zootree Daemon 声明 `workspace_query`；旧版本保留完整浏览，日志提示升级后使用新增查询。安装配套构建后需重启 Zootree Daemon，使新能力生效。

1. 在 Backlog 或 TODO 泳道标题右侧点击 `+`。表单可搜索并勾选仓库，也可在「仓库和目标分支」区域添加当前 daemon 主机上的 Git 路径。添加后可直接选分支，提交表单时才登记仓库，同一实际路径会复用已有登记。也可在 **插件设置 → 仓库管理** 单独登记，或使用 `zootree repo add /absolute/path/to/repo --name repo --default-target-branch main`。

   新选仓库默认预选当前本地分支，可搜索并改选，筛选时会保留已有选择。detached HEAD 时须手动选择，读取失败可重试。Backlog 可预存仓库和目标分支，转 TODO 时带入并允许修改。启动前会检查目标分支是否存在，从该分支当时的最新提交创建 worktree。Zootree 为新任务分配与 CLI 相同的双词工作区名，例如 `tall-dawn`。
2. 从 TODO 启动，选择当前主机可用的 Paseo provider 或已保存的 Agent profile。直接选择 provider 时使用默认模型，若模型列表未标记默认值，则使用首个模型；选择 profile 时应用其模型、模式、思考级别和 provider 选项，配置包含 system prompt 时也会传给新会话。启动 prompt 默认预填任务标题和完整描述，可编辑或恢复任务内容，作为首条用户消息发送。提交后保存配置和 prompt，启动失败重试沿用本次提交内容。插件将 Zootree 任务标题用作首次关联的 Paseo 工作区标题，并保留 Paseo 中已有的自定义标题。卡片主操作按状态显示；点按查看详情，更多菜单保留其他操作。评审列及其操作入口已移除，旧评审任务仍归入 In Progress，不影响任务与会话历史。
3. 完成时可选择要合并的仓库，默认全选；支持 Zootree 的 squash、rebase、merge，以及推送、清理和强制选项。全部不选时可“仅完成任务”，不合并或推送代码。清理仍作用于全部仓库的 worktree，包括未选仓库；不勾选清理则全部保留。Zootree 要求切换注册仓库的分支时，界面列出各仓库、当前分支、目标分支和待合入的任务分支。取消时如需丢弃未提交改动，界面再次确认。
4. 保留 worktree 时保留 Paseo 项目与工作区。完成或取消并清理目录后，插件移除根目录对应任务目录的 Paseo 项目；归在源仓库等共享项目下的任务仅归档其工作区，保留其他内容。普通用户会话归档保留历史。项目移除使用宿主注入的 `PASEO_HOME` 和 `PASEO_CLI`（未指定时查找 PATH 中的 `paseo`），CLI 须支持 `project delete --home --json`，已验证 0.18.2；不自动启动其他实例。重开会先经 Zootree 恢复目录，然后打开或复用工作区，用户可自行开始新会话。遇到无法恢复的任务分支或占用路径时，重开表单提供 Zootree 的来源和覆盖选项。

关闭操作表单会直接放弃未提交修改，不再二次询问。已提交操作继续执行，已保存的 Backlog 不受影响。分支切换、丢弃改动、覆盖 worktree 和删除已保存 Backlog 仍需要确认，使用各端居中、按内容适配的小弹窗。
5. 看板同步 CLI 任务变化，也可手动刷新。遇到同一任务正在运行的 Zootree Operation，看板会跟踪已有操作，允许先返回看板、查看最终结果或请求停止。任务和关联保存在 Paseo daemon profile 的 `paseo-zootree/board.json`。Zootree 已完成而 Paseo 后续步骤失败时，使用“重试清理 Paseo 关联”，不会再次合并、推送或清理。CLI 清理关联工作区后，插件会在下次读取看板时补清理；历史已归档工作区遗留的项目也会按可靠关联与目录匹配补处理，关联不明确时跳过。

工具栏的“操作日志”集中展示操作进度、结果、提示和连接诊断，不再显示看板独立提示区。红色错误与黄色警告计入未查看异常数量，普通成功和信息不计数；打开日志后只清当前客户端的角标，历史记录与颜色保留。处理中与待确认操作优先展示，仍可查看进度、确认和请求停止。

日志保存在 Paseo daemon 主机，重启后可回看；同一持续诊断只记一次，恢复后再发生才新增。普通历史保留至最近 200 条，持续异常和运行中、待确认操作不因该上限被裁剪。连接不可达时客户端先保留待上报提示，通信恢复后补记到主机；尚未补记的提示仅在当前客户端会话中保留。
6. 使用支持 `scoped_cancel_confirmation` 的 Zootree 构建时，可以逐仓确认并清理未提交改动。旧版本仍可取消干净的 worktree，也可以选择保留有改动的 worktree。
7. Backlog、Done 和 Cancel 卡片的详情和更多菜单提供「删除」，Backlog 编辑表单也可以删除草稿。删除 Done 或 Cancel 任务需要支持 `archived_workspace_cleanup` 的 Zootree 构建。确认后先清理残留 worktree 与 Git 登记，再处理 Paseo 关联，最后永久删除任务记录。未提交改动另行确认。源仓库、任务分支和持久化会话历史保留。失败可重试，成功删除后无法重开任务。

仓库管理中的删除只移除登记，保留源目录、分支和历史任务。有 TODO、进行中任务或保留 worktree 的历史任务引用时会阻止移除并列出占用任务；其余历史任务重开前需要重新登记对应仓库。仓库添加和移除支持进度跟踪，离开再返回设置会继续查询本次操作。

## 路径诊断和技能

启动时报任务分支已存在时，先核对历史分支与 worktree，不要删除或强制复用旧分支。已确认的原因、安全恢复步骤及 Zootree 上游修复建议见 [分支重名修复说明](docs/zootree-branch-collision-fix.md)。

在 **插件设置 → 连接状态** 查看可执行路径、版本和配置文件。插件从 daemon 的 `PATH` 查找 Zootree，也支持在启动 daemon 时用 `PASEO_ZOOTREE_BIN` 指定绝对路径。修改环境后重启 daemon。插件读取该用户现有的 `~/.config/zootree` 数据，并在需要时启动已安装的 Zootree daemon。Zootree 0.2.3 在重开保留的 worktree 时按路径文本比对 Git 记录。配置 `workspace_root` 时使用 `realpath` 得到的规范路径，例如 macOS 上使用 `/private/tmp/…`。

在 **插件设置 → Agent 技能** 中分别选择 Codex 或 Claude Code。Codex 使用 `${CODEX_HOME:-~/.codex}/skills`，Claude Code 使用 `${CLAUDE_CONFIG_DIR:-~/.claude}/skills`，以 daemon 进程的环境为准。如果某个自定义 Paseo provider 单独覆盖了运行目录，需要让该 provider 与 daemon 的技能目录对应。安装复制 [Zootree v0.2.3 的官方技能目录](https://github.com/weineel/zootree/tree/v0.2.3/skills/zootree-usage)，已有的同名自定义文件会保留。安装成功后，在新会话的技能或命令列表搜索 `zootree-usage`。

## 开发验证

Paseo 用宿主 SDK 编译两个入口。目录和 Git 安装无需在插件目录执行 npm 安装。开发检查使用 Node.js 24：

```sh
npm ci
npm run typecheck
ZOOTREE_TEST_BIN=/absolute/path/to/zootree npm test
npm run test:ui
```

设置 `ZOOTREE_TEST_BIN` 时，测试在隔离目录以真实 Zootree 和 Git 验证双仓 worktree、分支切换和失败后重试。测试替身模拟 Paseo 打开、启动和归档失败。真实环境的版本、步骤和结果见 [首版验收记录](docs/v1-acceptance.md)。

UI/UX 按 better-paseo 固定提交对齐。设计 token 与交互规则见 [设计系统](docs/design-system.md)，取舍见 [对齐调研与决策](docs/ui-ux-alignment.md)，本轮各平台验证与边界见 [UI/UX 验收](docs/ui-ux-acceptance.md)。UI 测试渲染真实组件，SDK/RPC 使用外部替身；首次运行需要可用的本机 Chrome 或已安装的 Playwright Chromium。原生 iOS/Android 尚待设备验收。

过滤、分页与日志的确认记录见 [需求与验收边界](docs/board-filtering-pagination.md)。Web 使用本地客户端标识保存独立已读水位；原生客户端标识在当前模块生命周期内稳定，尚未验证跨应用重启的设备身份与实际设备交互。
