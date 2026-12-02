# Zootree 看板

看板用 Zootree 管理多仓任务，并在 Paseo 中提供对应的项目和工作区。

## 术语

**任务泳道**

看板中按任务阶段归组的区域，包括 Backlog、TODO、In Progress、Done 和 Cancel。泳道表达任务阶段，不等同于 Paseo Agent 的运行状态。

**Backlog 草稿**

尚未创建为 Zootree 任务的标题和描述，可编辑、删除或转为 TODO。
_避免_：已创建的工作区

**任务创建时间**

Zootree 任务采用其 `created_at`；Backlog 采用草稿首次保存时间，后续编辑不改变。Backlog 转为 TODO 后，以新建 Zootree 任务的创建时间排序。历史草稿缺少时间时不补造时间。

**Zootree 操作**

一次创建、启动、完成、取消或重开任务的执行过程，可以跟踪其进度与结果。请求停止该操作不同于停止 Paseo Agent 的会话。

**操作记录**

一次 Zootree 操作的请求、进度和结果记录，任务尚未成功创建时也可存在。操作记录不等同于任务或 Agent 会话。

**合并范围**

一次完成任务中需要合并代码的仓库集合，允许为空。空范围表示只完成任务，不合并任何仓库的代码。

**Zootree 工作区名**

在 Zootree 中标识工作区的短名称，沿用 CLI 生成的双词名，例如 `tall-dawn`。

**Zootree 工作区标题**

用户为任务填写的标题，允许使用中文，对应 Zootree 的 `title`。

**Paseo 项目名**

Paseo 侧栏项目分组显示的名称，默认来自工作区所在项目的根目录。

**Paseo 工作区标题**

Paseo 项目下工作区显示的标题，首次关联时默认使用对应的 Zootree 工作区标题。
