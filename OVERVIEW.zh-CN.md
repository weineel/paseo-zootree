Zootree 为 Paseo 添加多仓任务看板。先在 Backlog 保存草稿，为每个仓库选择目标分支，再通过 TODO、In Progress、Done 和 Cancel 管理任务。Zootree 为任务创建 Git worktree；启动任务时，插件打开 Paseo 原生 Agent 会话，以任务标题和描述作为首条消息。

大屏显示五列，手机显示可滑动的单泳道。可以重开任务、回看操作进度和结果，并在 Zootree 操作成功后重试失败的 Paseo 步骤。完成任务支持 squash、rebase、merge、可选推送，以及选择需要合并的仓库。全部不选时仅完成任务，不执行合并。清理会作用于任务中的全部 worktree，包括未选择合并的仓库。

需要 Paseo 0.17.5 或更新版本，以及在所连接 daemon 主机上安装 Git 和 Zootree 0.2.x（至少 0.2.3）。请先向 Zootree 登记仓库，并在 Paseo 配置 Agent provider。插件从 daemon 的 PATH 查找 Zootree，也可用 `PASEO_ZOOTREE_BIN` 指定可执行文件绝对路径；连接设置显示检测到的路径、版本和配置。当前界面使用中文。桌面与 Web 工作流已在 macOS 验证，原生 iOS、Android 设备验收仍待完成。

插件读取主机用户的 Zootree 配置和仓库元数据，按需启动已安装的 Zootree daemon，并运行 Git 查询本地分支。Zootree 操作可创建或删除 worktree、切换分支、合并和推送，沿用主机已有配置与 hooks。草稿、任务关联和操作记录保存在 Paseo daemon profile 中。任务标题和描述会作为提示词交给所选 Paseo provider；后续提示词、代码和工具结果由该 provider 按现有设置处理。

设置中的可选安装操作将插件内置的 Zootree v0.2.3 官方 `zootree-usage` 技能复制到 daemon 用户的 Codex 或 Claude Code 技能目录。仅在选择安装时执行，保留存在冲突的原文件，并遵循自定义 `CODEX_HOME` 和 `CLAUDE_CONFIG_DIR`。安装后请打开新的 Agent 会话。
