Zootree 为 Paseo 添加多仓任务看板。先在 Backlog 保存草稿，勾选仓库，再通过 TODO、In Progress、Done 和 Cancel 管理任务。各仓库默认预选当前本地分支，也可手动改选；detached HEAD 时须明确选择分支。Zootree 为任务创建 Git worktree；启动任务时，可选择 Paseo provider 或已保存的 Agent profile，并编辑首条消息的 prompt，默认使用任务标题和完整描述。插件在工作区中打开 Paseo 原生 Agent 会话。

大屏显示五列，手机显示可滑动的单泳道。可以重开任务、回看操作进度和结果，并在 Zootree 操作成功后重试失败的 Paseo 步骤。完成任务支持 squash、rebase、merge、可选推送，以及选择需要合并的仓库。全部不选时仅完成任务，不执行合并。清理会作用于任务中的全部 worktree，包括未选择合并的仓库。

各泳道共用任务标题、短名称和描述搜索，并支持关联仓库多选；每泳道按 30 条加载并显示匹配总数。新增查询要求 Zootree daemon 声明 `workspace_query`，旧版本仍可完整浏览。操作日志集中保存操作结果与连接诊断；未查看的错误和警告在日志图标上显示数量，打开后只清当前客户端的数字，历史保留。

完成或取消并清理任务目录时，一并移除根目录对应任务目录的 Paseo 项目；共享项目保留分组和其他内容，仅归档任务工作区。保留 worktree 时保留 Paseo 项目，普通持久化会话历史仍保留。项目移除要求宿主 CLI 支持 `project delete --home --json`（已验证 0.18.2），并明确指向插件宿主的 daemon home。

确认后可以删除 Backlog 草稿，也可以永久删除 Done 或 Cancel 任务。删除 Done 或 Cancel 任务需要 Zootree daemon 支持 `archived_workspace_cleanup`，会清理残留 worktree 和 Paseo 关联，保留源仓库、任务分支和已保存的会话历史。启动前会检查已保存的目标分支，缺失时阻止启动，并提示恢复该分支或重新创建 TODO 选择其他分支。

需要 Paseo 0.17.5 或更新版本，以及在所连接 daemon 主机上安装 Git 和 Zootree 0.2.x（至少 0.2.3）。可在插件设置或任务表单中登记已有的 Git 仓库，再在 Paseo 配置 Agent provider。移除仓库登记会保留源目录、分支和任务历史。插件从 daemon 的 PATH 查找 Zootree，也可用 `PASEO_ZOOTREE_BIN` 指定可执行文件绝对路径；连接设置显示检测到的路径、版本和配置。插件界面跟随 Paseo 客户端，支持阿拉伯语、英文、法语、日语、韩语、巴西葡萄牙语、俄语、西班牙语和简体中文。桌面与 Web 工作流已在 macOS 验证，原生 iOS、Android 设备验收仍待完成。

插件读取主机用户的 Zootree 配置、仓库元数据和 Paseo Agent profiles，按需启动已安装的 Zootree daemon，并运行 Git 查询本地分支。Zootree 操作可创建或删除 worktree、切换分支、合并和推送，沿用主机已有配置与 hooks。草稿、任务关联、提交的启动配置和 prompt，以及操作记录保存在 Paseo daemon profile 中，失败重试沿用提交内容。启动 prompt 会交给所选 Paseo provider；后续提示词、代码和工具结果由该 provider 按现有设置处理。

设置中的可选安装操作将插件内置的 Zootree v0.2.3 官方 `zootree-usage` 技能复制到 daemon 用户的 Codex 或 Claude Code 技能目录。仅在选择安装时执行，保留存在冲突的原文件，并遵循自定义 `CODEX_HOME` 和 `CLAUDE_CONFIG_DIR`。安装后请打开新的 Agent 会话。
