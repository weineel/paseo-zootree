# Zootree 自动命名与历史分支冲突：修复说明

日期：2026-11-30。适用基线：Zootree 0.2.3。

**状态：故障已复现，受影响任务已恢复；本文中的 Zootree 上游代码修复尚未实施或发布。** 本次没有修改或替换用户安装的 Zootree，也没有改动另一个 Zootree checkout 中已有的未提交代码。

## 问题与影响

创建 TODO 时，Zootree 自动分配 `tall-wren`，默认任务分支为 `zootree/tall-wren`。任务配置成功保存为 pending，但启动时失败：

```text
git worktree add -b zootree/tall-wren <workspace>/<repo> <target-branch>
fatal: a branch named 'zootree/tall-wren' already exists
```

实际现场中，旧分支在 2026-08-27 从另一任务的目标分支创建，当前任务则于 2026-11-30 创建。旧分支没有绑定 worktree，新任务目录也不存在。Git reflog 与隔离复现均表明，这次故障是历史分支撞名，不能将其当成当前任务已准备好的 worktree。

影响不限于 Paseo：命令行与 daemon 共用 Zootree 的创建/启动服务，同样的配置与 Git 状态能在单次启动中复现。重复点击启动不会消除分支冲突。

## 根因与应修改的位置

源码参考固定在 [`21dd76565d31cf0dc33a4c610372e3d599b9fbf2`](https://github.com/weineel/zootree/tree/21dd76565d31cf0dc33a4c610372e3d599b9fbf2)。

| 位置 | 当前行为 | 修复要求 |
| --- | --- | --- |
| [`src/core/name_gen.rs`](https://github.com/weineel/zootree/blob/21dd76565d31cf0dc33a4c610372e3d599b9fbf2/src/core/name_gen.rs) | `generate_avoiding` 仅排除传入的名字；重试耗尽后的随机后缀也没有再次校验 | 每个候选都必须经过完整占用检查，包含后缀候选；耗尽时返回明确错误 |
| [`src/service/create.rs`](https://github.com/weineel/zootree/blob/21dd76565d31cf0dc33a4c610372e3d599b9fbf2/src/service/create.rs) | 自动名只避开现有 Workspace 配置中的名字，随后保存 pending 配置 | 解析所选仓库后，统一检查候选名称及实际任务分支，再保存 |
| [`src/daemon/mutations.rs`](https://github.com/weineel/zootree/blob/21dd76565d31cf0dc33a4c610372e3d599b9fbf2/src/daemon/mutations.rs) | 为取得 Operation 的 busy key，daemon 先生成名字，再以显式 name 传入 service | 同样接入候选分配/校验，不能只修 service 的 `name=None` 分支 |
| [`src/cli/create_flow.rs`](https://github.com/weineel/zootree/blob/21dd76565d31cf0dc33a4c610372e3d599b9fbf2/src/cli/create_flow.rs) | CLI/wizard 有自己的候选名入口 | 复用同一校验规则，不能让交互与非交互入口产生不同结果 |
| [`src/service/start.rs`](https://github.com/weineel/zootree/blob/21dd76565d31cf0dc33a4c610372e3d599b9fbf2/src/service/start.rs) | 启动时执行 `git worktree add -b`，Git 最终拒绝冲突 | 在创建任何仓库 worktree 前完成全部仓库的冲突预检，返回可定位的仓库、分支和恢复指引 |

已有任务配置被 prune，并不代表同名 Git 分支也消失。任务名、工作区目录和仓库中的分支是三种独立的占用事实。

## 建议的修复合同

1. **自动分配**：先解析仓库/模板、目标分支和显式 branch，再生成名字。候选名称须避开已有任务和已有工作区目录；实际任务分支须在所有所选仓库中均未被占用，也不能与这些仓库中的其他 pending 任务预留分支重复。
2. **分支检查**：检查精确的本地 `refs/heads/<branch>`，可复用 `GitOps::branch_exists`。Git 查询失败应作为错误返回，不能解释成“分支不存在”。不能用模糊匹配误判前缀相同的分支。
3. **显式输入**：用户指定的 name/branch 冲突时明确拒绝，不能悄悄改名。用户只指定 branch 时，校验该实际分支；不能一律用 `zootree/<name>` 代替实际输入。
4. **统一与并发**：CLI、wizard、service、daemon 共享候选校验规则；daemon 的预分配和最终持久化之间仍需正确的锁/预留与再次校验。随机概率低不能代替并发保护。
5. **启动兜底**：创建后外部 Git 仍可能占用分支。start 必须再次预检并安全失败；不可仅删除 `-b` 来复用旧分支，也不可自动删除、重置或强制覆盖旧分支。
6. **多仓一致性**：先检查所有仓库，避免第一仓库已创建、第二仓库才发现已知冲突。运行中失败的回滚只清理由本次操作创建的资源，不能删除预先存在的分支。失败后保持任务可恢复，不能误记为 in_progress。

建议错误信息包含：任务名、冲突仓库、冲突分支、该分支是否被 worktree 使用，以及 pending 任务可经 `zootree edit <name>` 调整为未占用分支的提示。

## 最小隔离复现

使用真实 Zootree 二进制，避免版本管理器 shim 在隔离 HOME 中要求交互确认。下面只操作新建的临时目录；不调用 Agent 或终端复用器。

```sh
set -eu
ZOOTREE_BIN=/absolute/path/to/zootree
task_root=$(mktemp -d /tmp/zt-collision.XXXXXX)
task_root=$(cd "$task_root" && pwd -P)
fixture_zt() {
  HOME="$task_root" XDG_CONFIG_HOME="$task_root/.config" "$ZOOTREE_BIN" "$@"
}
fixture_git() {
  HOME="$task_root" XDG_CONFIG_HOME="$task_root/.config" git -C "$task_root/repo" "$@"
}
trap 'fixture_zt daemon stop >/dev/null 2>&1 || true; rm -rf "$task_root"' EXIT
mkdir "$task_root/repo"
fixture_git init -b main
fixture_git -c user.name=Fixture \
  -c user.email=fixture@example.invalid -c commit.gpgsign=false \
  commit --allow-empty -m Base
fixture_git branch zootree/tall-wren
fixture_zt repo add "$task_root/repo" --name repo --default-target-branch main
fixture_zt create --title test --description "branch collision fixture" \
  --name tall-wren --branch zootree/tall-wren --repos repo:main
fixture_zt start tall-wren --no-multiplexer
```

0.2.3 中，创建成功、启动报上述分支已存在错误。这里固定名称，以确定性复现“已保存 pending + 历史同名分支”的启动故障；自动候选是否正确跳过冲突，还需下表中的分配器测试，不能用这段固定名称复现替代。

## 上游验收场景

| 场景 | 预期 |
| --- | --- |
| 自动候选对应历史分支，旧任务配置已不存在 | 跳过该候选，生成可启动的新任务；旧分支 SHA 不变 |
| 多仓中仅一个仓库有冲突 | 整体换候选；显式分支则明确拒绝，不留下部分 worktree |
| 显式 name/branch、仅指定 branch、模板仓库 | 保持显式输入，针对实际分支统一校验 |
| 随机候选及后缀候选都被占用 | 继续受控重试或明确失败，不返回未经校验的名字 |
| 并发创建同名候选或同一仓库/分支 | 正确预留或拒绝，无重复 pending、无覆盖 |
| create 后、start 前由外部创建分支 | start 安全失败，提示可恢复，旧分支 SHA 不变 |
| 第二仓库或 hook 在执行期失败 | 仅回滚本次创建资源，验证再次启动的恢复行为 |
| CLI、wizard、daemon 与插件入口 | 同一占用规则，正常创建/启动/取消/重开没有回归 |

建议在 `tests/service_create_repo_test.rs`、`tests/service_start_test.rs`、`tests/create_flow_test.rs` 和 `tests/daemon_mutations_test.rs` 的公开接缝增加测试。候选生成可注入确定序列，Git 行为既要有 CommandRunner 测试，也要用真实临时 Git 仓库验证旧分支保护。执行 `cargo fmt --check`、`cargo clippy -- -D warnings`、定向测试及 `cargo test`；这些上游测试本次尚未执行。

## 既有 pending 任务的恢复方式与本次结果

恢复前先核对任务仍为 pending、没有运行中的操作、没有已创建的工作区目录；逐仓检查 `git worktree list --porcelain` 和旧分支 SHA。若已有 worktree 或部分启动残留，应先核对实际资源归属，不能直接套用下面的改名方式。

1. 用 `zootree edit <name> --path` 定位配置并备份。
2. 在所有所选仓库及现有任务中确认新分支未占用，通过 `zootree edit <name>` 仅修改 `branch`，保留 name、created_at、repos、目标分支与历史。
3. 重新读取 `zootree info <name> --json`，确认变更范围，再启动。Paseo 插件创建的任务若已用 CLI 准备 worktree，后续应走插件原有“重试 Paseo 会话”，保留工作区/会话关联与幂等键。
4. 核对新 worktree 的分支与目标起点、旧分支 SHA、任务状态和 Paseo 关联。已启动后不能直接恢复那份旧 pending 配置。

本次 `tall-wren` 改用 `zootree/tall-wren-2`，旧分支保留原 SHA。隔离的 BoardService/RPC + 真实 Git/Zootree 复现先失败，调整待启动分支后成功。真实任务 worktree 随后创建成功，起点与原目标分支一致，状态进入 in_progress；通过实际插件 `board.act` 的 retry 创建并关联了 Paseo 工作区和 Claude 会话，followUp 已清空。

上述结果证明本次任务恢复成功，不代表自动命名漏洞已经修复。没有删除旧分支、清理其他任务、升级全局二进制或重启用户的 daemon。
