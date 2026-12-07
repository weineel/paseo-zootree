import { randomUUID } from "node:crypto";
import { lstat, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { agentConfig, boardQueryRequest, laneIds, taskPrompt, name as workspaceName, type Action, type Board, type BoardOperation, type BoardQuery, type BoardQueryRequest, type Detail, type LogReport, type Outcome, type RegisteredSelection, type RepoRequest, type RepoSelection, type Workspace } from "../shared/rpc.ts";
import { State, type TaskState, type TrackedOperation } from "./state.ts";
import { message, OperationPending, Zootree, ZootreeError, type Operation } from "./zootree.ts";
import { removePaseoProject, renamePaseoProject } from "./paseo-projects.ts";
import { registrationFailure, Repositories } from "./repositories.ts";
import { BoardLogs, needsOperationConfirmation, syncOperationLogs } from "./logs.ts";

type Paseo = PluginHandlerContext["paseo"];
type Track = (id: string) => void;
type CleanupAction = Extract<Action, { kind: "done" | "cancel" }>;
type CreateAction = Extract<Action, { kind: "create" }>;

function actionKey(input: Action) {
  if ("name" in input) return input.name;
  return input.id;
}

function backupMessages(operation: Operation | undefined) {
  return operation?.output.flatMap((line) => {
    const text = line.trimStart();
    return text.startsWith("Backup: ") ? [`备份路径：${text.slice("Backup: ".length)}`] : [];
  }) ?? [];
}

function outcomeFor(error: unknown): Outcome {
  if (error instanceof OperationPending) {
    return { state: "running", operationId: error.id, message: error.message };
  }
  if (error instanceof ZootreeError) {
    if (error.detail.code === "busy" && error.detail.operation_id) {
      return { state: "running", operationId: error.detail.operation_id };
    }
    if (error.detail.code === "branch_switch_confirmation_required" && error.detail.switches) {
      return { state: "switches", switches: error.detail.switches };
    }
    if (error.detail.code === "cleanup_processes" && error.detail.processes) {
      return { state: "cleanup-processes", processes: error.detail.processes };
    }
    if (error.detail.code === "cleanup_pending" && error.detail.cleanup_operation) {
      return { state: "error", cleanup: error.detail.cleanup_operation, cleanupId: error.detail.cleanup_id,
        message: [error.message, ...backupMessages(error.operation)].join("\n") };
    }
    if (error.detail.code === "confirmation_required") {
      if (error.detail.changes) return { state: "uncommitted", changes: error.detail.changes };
      return { state: "error", message: "此 Zootree 版本无法按确认范围清理未提交改动。可以取消并保留 worktree，或升级 Zootree 后再清理。" };
    }
  }
  return { state: "error", message: [message(error), ...backupMessages(error instanceof ZootreeError ? error.operation : undefined)].join("\n") };
}

function archived(task: Workspace) {
  return task.status === "done" || task.status === "canceled";
}

async function directoryExists(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

function stateFor(task: Workspace, metadata?: TaskState): TaskState {
  // Zootree can reuse a name after pruning. Its creation timestamp identifies the original task.
  return metadata?.createdAt === task.created_at ? metadata : { createdAt: task.created_at };
}

function sameDirectory(left: string | undefined, right: string) {
  return !!left && isAbsolute(left) && resolve(left) === resolve(right);
}

function legacyCleanupPath(job: BoardOperation, task: Workspace | undefined): string | undefined {
  if (!task || job.result?.state !== "error" || (job.input.kind !== "done" && job.input.kind !== "cancel")
      || !job.input.clean || job.input.name !== task.name || job.input.createdAt !== task.created_at) return;
  const recorded = job.result.message.match(/^\s*command: git -C .+? worktree remove (?:--force )?(.+)$/m)?.[1];
  if (!recorded || !job.result.message.includes(`failed to delete '${recorded}': Directory not empty`)) return;
  return task.repos.some((repo) => sameDirectory(recorded, join(task.workspace_dir, repo.name))) ? recorded : undefined;
}

function currentLegacyCleanupPath(job: BoardOperation, task: Workspace | undefined, records: BoardOperation[]) {
  const path = legacyCleanupPath(job, task);
  if (!path || !task) return;
  const lifecycle = records.filter((entry) => (entry.input.kind === "done" || entry.input.kind === "cancel" || entry.input.kind === "reopen")
    && entry.input.name === task.name && entry.input.createdAt === task.created_at);
  const index = lifecycle.findIndex((entry) => entry.id === job.id);
  if (index < 0 || lifecycle.slice(index + 1).some((entry) => entry.result?.state === "ok")) return;
  // Older records carry no timestamp. A successful reopen in the same
  // operation history establishes the order within the current task.
  if (task.reopened_at && !lifecycle.slice(0, index).some((entry) => entry.input.kind === "reopen" && entry.result?.state === "ok")) return;
  for (const subsequent of lifecycle.slice(index + 1)) {
    if (subsequent.result?.state !== "error" || subsequent.input.kind !== job.input.kind) continue;
    const lines = subsequent.result.message.split("\n").map((line) => line.trim());
    if (!lines.some((line) => line.startsWith(`command: git -C ${path} status `))) continue;
    const gitdir = lines.find((line) => line.startsWith("error: fatal: not a git repository: "))
      ?.slice("error: fatal: not a git repository: ".length);
    if (gitdir && isAbsolute(gitdir)) return { path, gitdir };
  }
}

export class BoardService {
  private readonly busy = new Set<string>();
  private readonly processing = new Set<string>();
  readonly repositories: Repositories;
  private readonly logs: BoardLogs;
  private queryCapability: boolean | null = null;

  constructor(readonly zootree = new Zootree(), private readonly state = new State(),
    private readonly removeProject = removePaseoProject, private readonly renameProject = renamePaseoProject) {
    this.repositories = new Repositories(zootree, state);
    this.logs = new BoardLogs(state);
  }

  async query(input: BoardQueryRequest, paseo?: Paseo): Promise<BoardQuery> {
    const request = boardQueryRequest.parse(input), board = await this.snapshot(paseo);
    let querySupported: boolean | null = this.queryCapability;
    try {
      querySupported = this.queryCapability = await this.zootree.supports("workspace_query");
      this.diagnostic("zootree.connection", "Zootree 连接异常", null);
      this.logs.report({ source: "zootree.compatibility", key: "workspace_query", severity: "warning", title: "Zootree 需要升级",
        message: "当前 Zootree Daemon 不支持任务过滤与分页。请升级 Zootree 后使用筛选和加载更多；当前保留完整看板浏览。", active: !querySupported });
    } catch (error) {
      // A read failure says nothing about the daemon's query capability.
      if (!board.diagnostics.error) {
        board.diagnostics = { ...board.diagnostics, error: message(error) };
        this.diagnostic("zootree.connection", "Zootree 连接异常", message(error));
      }
    }
    const pages = Object.fromEntries(laneIds.map((lane) => [lane, {
      total: lane === "backlog" ? board.backlog.length : board.workspaces.filter((task) => task.status === lane).length,
      hasMore: false,
    }])) as BoardQuery["pages"];
    const inventory = new Map(board.repos.map((repo) => [repo.name, { name: repo.name, registered: true }]));
    for (const item of [...board.workspaces, ...board.backlog]) {
      for (const repo of item.repos ?? []) if (!inventory.has(repo.name)) inventory.set(repo.name, { name: repo.name, registered: false });
    }
    let backlog = board.backlog, workspaces = board.workspaces;
    const hasFilter = !!request.filter.keyword.trim() || request.filter.repos.length > 0 || request.filter.unassigned;
    if (querySupported === true || (querySupported === null && hasFilter)) {
      const keyword = request.filter.keyword.trim().toLowerCase(), selected = new Set(request.filter.repos);
      const matches = board.backlog.filter((draft) => {
        const repos = draft.repos ?? [];
        const repositoryMatch = (!selected.size && !request.filter.unassigned) || repos.some((repo) => selected.has(repo.name))
          || (!repos.length && request.filter.unassigned);
        return repositoryMatch && (!keyword || [draft.title, draft.description].some((value) => value.toLowerCase().includes(keyword)));
      });
      const time = (value?: string) => { const result = Date.parse(value ?? ""); return Number.isFinite(result) ? result : -Infinity; };
      matches.sort((a, b) => time(b.created_at) - time(a.created_at) || 0);
      backlog = matches.slice(0, request.limits.backlog);
      pages.backlog = { total: matches.length, hasMore: matches.length > backlog.length };
    }
    if (querySupported === true) {
      try {
        const statusPages = await Promise.all((["pending", "in_progress", "done", "canceled"] as const).map(async (status) => ({
          status, page: await this.zootree.queryWorkspaces({ ...request.filter, status, limit: request.limits[status] }),
        })));
        const saved = this.state.read();
        workspaces = statusPages.flatMap(({ status, page }) => {
          pages[status] = { total: page.total, hasMore: page.has_more };
          return page.items.map((task) => {
            const existing = board.workspaces.find((entry) => entry.name === task.name && entry.created_at === task.created_at && entry.status === task.status);
            if (existing) return { ...existing, ...task };
            const info = stateFor(task, saved.tasks[task.name]);
            return { ...task, inReview: task.status === "in_progress" && info.inReview === true,
              followUp: info.followUp === "archive" ? "archive" as const : task.status === "in_progress" ? info.followUp ?? null : null,
              workspaceId: info.archivedInPaseo || info.paseoCleanupComplete ? null : info.workspaceId ?? null, agentId: info.agentId ?? null };
          });
        });
        this.diagnostic("zootree.query", "读取筛选任务失败", null);
      } catch (error) {
        workspaces = [];
        for (const status of ["pending", "in_progress", "done", "canceled"] as const) pages[status] = { total: 0, hasMore: false };
        board.diagnostics = { ...board.diagnostics, error: message(error) };
        this.diagnostic("zootree.query", "读取筛选任务失败", message(error));
      }
    } else if (querySupported === null && hasFilter) {
      workspaces = [];
      for (const status of ["pending", "in_progress", "done", "canceled"] as const) pages[status] = { total: 0, hasMore: false };
    }
    const operations = this.state.read().operations.map((job) => {
      const snapshot = board.operations.find((entry) => entry.id === job.id);
      // Preserve legacy recovery metadata without replacing a newer operation result.
      const result = job.result?.state === "error" && snapshot?.result?.state === "error"
        && snapshot.result.cleanup && snapshot.result.message === job.result.message
        ? { ...job.result, cleanup: snapshot.result.cleanup } : job.result;
      const { input } = job;
      const canContinueCleanup = result?.state === "error" && result.cleanup === input.kind
        && (input.kind === "done" || input.kind === "cancel")
        && board.workspaces.some((task) => task.name === input.name && task.created_at === input.createdAt
          && task.status === "in_progress" && (result.cleanupId
            ? result.cleanupId === task.cleanup_pending_id : task.cleanup_pending === result.cleanup));
      return { ...job, result, canContinueCleanup };
    });
    const view = this.logs.view(request.clientId);
    return { ...board, backlog, workspaces, operations, querySupported, pages,
      filterRepos: [...inventory.values()].sort((a, b) => a.name.localeCompare(b.name)), ...view };
  }

  reportLog(input: LogReport) { this.logs.report(input); }
  readLogs(clientId: string, throughSequence: number) { this.logs.read(clientId, throughSequence); }

  private diagnostic(source: string, title: string, error: string | null, severity: "warning" | "error" = "error") {
    this.logs.report({ source, key: "current", title, message: error ?? "", severity, active: error !== null });
  }

  async snapshot(paseo?: Paseo): Promise<Board> {
    const diagnostics = await this.zootree.diagnose();
    const fallback: Board = { diagnostics, backlog: [], workspaces: [], repos: [], reposError: null, operations: [] };
    try {
      if (paseo) this.resume(paseo);
      const saved = this.state.read();
      this.diagnostic("zootree.installation", "Zootree 安装或配置异常", diagnostics.error);
      fallback.backlog = saved.backlog;
      fallback.operations = saved.operations;
      if (diagnostics.error) return fallback;
      const [tasks, repos] = await Promise.allSettled([this.zootree.list(), this.repositories.list()]);
      if (repos.status === "fulfilled") { fallback.repos = repos.value; this.diagnostic("zootree.repositories", "仓库列表读取失败", null, "warning"); }
      else { fallback.reposError = message(repos.reason); this.diagnostic("zootree.repositories", "仓库列表读取失败", fallback.reposError, "warning"); }
      if (tasks.status === "rejected") {
        this.diagnostic("zootree.workspaces", "任务列表读取失败", message(tasks.reason));
        throw tasks.reason;
      }
      this.diagnostic("zootree.workspaces", "任务列表读取失败", null);
      fallback.repos = await Promise.all(fallback.repos.map(async (repo) => ({ ...repo,
        blockedBy: await this.repoBlockers(repo.name, tasks.value).catch((error) => [`无法核对任务目录：${message(error)}`]),
      })));
      const tasksByName = new Map(tasks.value.filter((task) => task.status === "in_progress").map((task) => [task.name, task]));
      const legacyFailures = saved.operations.filter((job) => "name" in job.input
        && currentLegacyCleanupPath(job, tasksByName.get(job.input.name), saved.operations));
      if (legacyFailures.length && await this.zootree.supports("worktree_cleanup_recovery").catch(() => false)) {
        const ids = new Set(legacyFailures.map((job) => job.id));
        fallback.operations = saved.operations.map((job) => ids.has(job.id) && job.result?.state === "error"
          && (job.input.kind === "done" || job.input.kind === "cancel")
          ? { ...job, result: { ...job.result, cleanup: job.input.kind } } : job);
      }
      const cleanupByTask = new Map<string, NonNullable<Workspace["cleanup_pending"]>>();
      for (const job of fallback.operations) {
        if (job.result?.state === "error" && job.result.cleanup && !job.result.cleanupId && "name" in job.input
            && tasksByName.get(job.input.name)?.created_at === job.input.createdAt) {
          cleanupByTask.set(job.input.name, job.result.cleanup);
        }
      }
      fallback.workspaces = await Promise.all(tasks.value.map(async (task) => {
        const info = stateFor(task, saved.tasks[task.name]);
        const needsArchive = archived(task) && (info.workspaceId || info.projectId) && !info.paseoCleanupComplete
          && (info.followUp === "archive" || !(await directoryExists(task.workspace_dir).catch(() => false)));
        if (needsArchive && paseo && info.followUp !== "archive" && this.busy.size === 0
            && !saved.operations.some((entry) => !entry.result)) {
          void this.act({ kind: "retry", name: task.name, createdAt: task.created_at }, paseo);
        }
        return {
          ...task,
          cleanup_pending: task.cleanup_pending ?? cleanupByTask.get(task.name),
          followUp: needsArchive ? "archive" as const
            : task.status === "in_progress" && info.followUp !== "archive" ? info.followUp ?? null : null,
          inReview: task.status === "in_progress" && info.inReview === true,
          workspaceId: info.archivedInPaseo || info.paseoCleanupComplete ? null : info.workspaceId ?? null,
          agentId: info.agentId ?? null,
        };
      }));
      return fallback;
    } catch (error) {
      return { ...fallback, diagnostics: { ...diagnostics, error: message(error) } };
    }
  }

  submit(id: string, input: Action, paseo: Paseo): BoardOperation {
    const operations = this.state.read().operations;
    const existing = operations.find((entry) => entry.id === id || (!entry.result && actionKey(input) !== undefined
      && actionKey(entry.input) === actionKey(input)));
    if (existing) {
      if (!existing.result) this.process(existing, paseo);
      return existing;
    }
    const record = { id, input };
    this.state.update((state) => {
      const olderResults = state.operations.filter((entry) => entry.result && !needsOperationConfirmation(entry));
      const expired = new Set(olderResults.slice(0, Math.max(0, olderResults.length - 40)).map((entry) => entry.id));
      state.operations = state.operations.filter((entry) => !expired.has(entry.id));
      state.operations.push(record);
      syncOperationLogs(state);
    });
    this.process(record, paseo);
    return record;
  }

  async stop(id: string) {
    const operation = this.state.read().operations.find((entry) => entry.id === id && !entry.result);
    if (operation?.operationId) await this.zootree.stop(operation.operationId);
  }

  dismiss(id: string) {
    this.state.update((state) => {
      state.operations = state.operations.filter((entry) => entry.id !== id || !entry.result);
    });
  }

  private resume(paseo: Paseo) {
    for (const operation of this.state.read().operations) {
      if (!operation.result) this.process(operation, paseo);
    }
  }

  private process(record: TrackedOperation, paseo: Paseo) {
    if (this.processing.has(record.id)) return;
    this.processing.add(record.id);
    const save = (patch: Partial<TrackedOperation>) => this.state.update((state) => {
      const entry = state.operations.find((entry) => entry.id === record.id);
      if (entry) { Object.assign(entry, patch); syncOperationLogs(state); }
    });
    void (async () => {
      try {
        let result: Outcome;
        if (record.input.kind === "delete" && !record.observing) {
          if (this.busy.has(record.input.name)) return;
          this.busy.add(record.input.name);
          try {
            result = await this.deleteTask(record.input, paseo, (id) => {
              record.operationId = id;
              save({ operationId: id });
            }, record.operationId);
          } catch (error) { result = outcomeFor(error); }
          finally { this.busy.delete(record.input.name); }
        } else if (record.operationId && record.input.kind === "create" && !record.observing) {
          result = await this.create(record.input, undefined, record.operationId);
        } else if (record.operationId) {
          const operation = await this.zootree.wait(record.operationId);
          result = record.observing
            ? { state: "observed", message: "已有 Zootree 操作已完成。已刷新任务，请按需重新选择操作。" }
            : await this.complete(record.input, operation, paseo);
        } else if (record.dispatched && (record.input.kind !== "create" || !this.state.read().creations[record.input.id])) {
          result = { state: "error", message: "插件在收到 Operation ID 前断开。请刷新并核对任务状态，再决定是否重试。" };
        } else {
          save({ dispatched: true });
          result = await this.act(record.input, paseo, (id) => {
            record.operationId = id;
            save({ operationId: id });
          });
        }
        if (result.state === "running") {
          save({ operationId: result.operationId, observing: result.operationId !== record.operationId || record.observing });
        } else {
          save({ result });
        }
      } catch (error) {
        const result = outcomeFor(error);
        if (result.state !== "running") {
          save({ result: error instanceof ZootreeError && error.detail.code === "not_found" && record.operationId
            ? { state: "error", message: `Zootree 已不保留操作 ${record.operationId} 的结果。请核对当前状态。` }
            : record.observing
              ? { state: "observed", message: `已有 Zootree 操作已结束。 ${message(error)}` }
              : result });
        }
      } finally {
        this.processing.delete(record.id);
      }
    })().catch((error) => console.error("无法保存 Zootree 操作状态", message(error)));
  }

  branches(name: string) {
    return this.repositories.branches({ name });
  }

  private async repoBlockers(name: string, tasks: Workspace[]) {
    const blockers: string[] = [];
    for (const task of tasks) {
      if (!task.repos.some((repo) => repo.name === name)) continue;
      const retained = !archived(task) || await lstat(join(task.workspace_dir, name)).then(() => true, (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return false;
        throw error;
      });
      if (retained) blockers.push(`${task.title}（${task.name}）`);
    }
    return blockers;
  }

  async manageRepo(input: RepoRequest): Promise<{ operationId?: string; repoName?: string; error?: string }> {
    try {
      let operation: Operation;
      if (input.kind === "status") {
        operation = await this.repositories.wait(input.operationId);
      } else if (input.kind === "add") {
        return { repoName: await this.repositories.add(input) };
      } else {
        const blockers = await this.repoBlockers(input.name, await this.zootree.list());
        if (blockers.length) throw new Error(`仓库仍被以下任务占用：${blockers.join("、")}。请先结束任务并清理 worktree。`);
        operation = await this.zootree.mutate(`/repos/${encodeURIComponent(input.name)}`, {}, undefined, undefined, "DELETE");
      }
      const result = operation.result;
      const repoName = result && typeof result === "object" && "name" in result && typeof result.name === "string" ? result.name : undefined;
      return { repoName };
    } catch (error) {
      if (error instanceof OperationPending) return { operationId: error.id };
      if (error instanceof ZootreeError && error.operation) return { error: error.message };
      throw error;
    }
  }

  async act(input: Action, paseo: Paseo, accepted?: Track): Promise<Outcome> {
    const key = actionKey(input) ?? randomUUID();
    if (this.busy.has(key)) return { state: "error", message: "此任务已有操作正在进行，请刷新后重试。" };
    this.busy.add(key);
    try {
      return await this.apply(input, paseo, accepted);
    } catch (error) {
      return outcomeFor(error);
    } finally {
      this.busy.delete(key);
    }
  }

  private async apply(input: Action, paseo: Paseo, accepted?: Track): Promise<Outcome> {
    if (input.kind === "save-backlog") {
      const { id, title, description } = input;
      const previous = id ? this.state.read().backlog.find((item) => item.id === id) : undefined;
      if (id && !previous) throw new Error("此 Backlog 任务已移走或删除。");
      const save = (repos?: RegisteredSelection[]): Outcome => {
        const draft = { title, description, ...(repos ? { repos } : {}) };
        this.state.update((state) => {
          if (!id) state.backlog.push({ id: randomUUID(), ...draft, created_at: new Date().toISOString() });
          else {
            const item = state.backlog.find((item) => item.id === id);
            if (!item) throw new Error("此 Backlog 任务已移走或删除。");
            Object.assign(item, draft);
          }
        });
        return { state: "ok" };
      };
      return input.repos ? this.repositories.save(input.repos, previous?.repos ?? [], save) : save();
    }
    if (input.kind === "delete-backlog") {
      this.state.update((state) => { state.backlog = state.backlog.filter((item) => item.id !== input.id); });
      return { state: "ok" };
    }
    if (input.kind === "create") return this.create(input, accepted);
    if (input.kind === "delete") return this.deleteTask(input, paseo, accepted);

    const task = await this.zootree.info(input.name);
    if (task.created_at !== input.createdAt) throw new Error("任务已变更，请刷新看板。");
    const operation = `/workspaces/${task.name}`;
    const saved = stateFor(task, this.state.read().tasks[task.name]);
    switch (input.kind) {
      case "review":
        if (task.status !== "in_progress") throw new Error("只有进行中的任务可以标记评审。");
        this.save(task, { inReview: input.value });
        return { state: "ok" };
      case "start": {
        if (task.status === "in_progress" && (saved.followUp === "launch" || saved.agentId)) {
          return saved.followUp === "launch" ? this.launch(task, paseo) : this.open(task, paseo);
        }
        if (task.status !== "pending") throw new Error("只有 TODO 任务可以启动。");
        await Promise.all(task.repos.map(async (repo) => {
          if (!repo.target_branch) return;
          const { branches } = await this.branches(repo.name);
          if (!branches.includes(repo.target_branch)) {
            throw new Error(`仓库 ${repo.name} 的目标分支 ${repo.target_branch} 已不存在。请恢复该分支后重试，或重新创建 TODO 选择其他分支。`);
          }
        }));
        const config = await this.launchConfig(input, paseo);
        const prompt = input.prompt ?? taskPrompt(task);
        if (!prompt.trim()) throw new Error("请输入启动 prompt。");
        const result = await this.zootree.mutate(`${operation}/start`, { no_multiplexer: true, run_agent: false }, (id) => {
          this.save(task, {
            agentConfig: config, prompt, agentRequest: saved.agentRequest ?? randomUUID(), followUp: "launch",
          });
          accepted?.(id);
        });
        return this.complete(input, result, paseo);
      }
      case "open":
        if (task.status !== "in_progress" && !archived(task)) throw new Error("任务工作区尚未准备好。");
        return this.open(task, paseo);
      case "retry":
        if (task.status === "in_progress" && saved.followUp === "launch") return this.launch(task, paseo);
        if (task.status === "in_progress" && saved.followUp === "reopen") return this.open(task, paseo);
        if (archived(task)) return this.finish(task, paseo);
        throw new Error("当前没有可重试的 Paseo 步骤。");
      case "done": {
        if (task.status === "done") return this.finish(task, paseo);
        if (task.status !== "in_progress") throw new Error("只有进行中的任务可以完成。");
        // Older saved operations omit repos and retain their original all-repo behavior.
        const request = await this.cleanupRequest(task, input);
        if (request.input.kind !== "done") throw new Error("清理操作与原完成操作不匹配。");
        const original = request.input;
        const repos = original.repos ?? task.repos.map((repo) => repo.name);
        return this.complete(input, await this.zootree.mutate(`${operation}/done`, {
          repos, no_merge: repos.length === 0,
          strategy: original.strategy, push: repos.length > 0 && original.push, force: original.force, no_clean: !original.clean,
          confirmed_switches: original.switches ?? [], ...request.body,
        }, accepted), paseo);
      }
      case "cancel":
        if (task.status === "canceled") return this.finish(task, paseo);
        if (archived(task)) throw new Error("任务已归档。");
        if (input.continueCleanup && task.status !== "in_progress") throw new Error("此任务已变更，请刷新。");
        const request = await this.cleanupRequest(task, input);
        if (request.input.kind !== "cancel") throw new Error("清理操作与原取消操作不匹配。");
        const scoped = await this.zootree.supports("scoped_cancel_confirmation");
        if (input.changes && !scoped) throw new Error("Zootree 不支持按范围确认，请升级后再清理。");
        return this.complete(input, await this.zootree.mutate(`${operation}/cancel`, {
          no_clean: !input.clean,
          ...(scoped ? { confirmed_changes: input.changes ?? request.input.changes ?? [] } : { confirmed_uncommitted: !input.clean }),
          ...request.body,
        }, accepted), paseo);
      case "reopen":
        if (task.status === "in_progress" && saved.reopened) return this.open(task, paseo);
        if (!archived(task)) throw new Error("只有已完成或取消的任务可以重开。");
        const result = await this.zootree.mutate(`${operation}/reopen`, {
          no_multiplexer: true, run_agent: false, from: input.from, overwrite: input.overwrite, dry_run: input.preview,
        }, (id) => {
          if (!input.preview) this.save(task, { followUp: "reopen", inReview: false, reopened: true });
          accepted?.(id);
        });
        return this.complete(input, result, paseo);
    }
  }

  private async deleteTask(input: Extract<Action, { kind: "delete" }>, paseo: Paseo, accepted?: Track, trackedId?: string): Promise<Outcome> {
    const clear = () => this.state.update((state) => {
      if (state.tasks[input.name]?.createdAt === input.createdAt) delete state.tasks[input.name];
    });
    let cleaned = false;
    if (trackedId) {
      const operation = await this.zootree.wait(trackedId);
      if (operation.kind === "prune") { clear(); return { state: "ok" }; }
      cleaned = operation.kind === "cleanup";
    }
    let task: Detail;
    try {
      task = await this.zootree.info(input.name);
    } catch (error) {
      const saved = this.state.read().tasks[input.name];
      if (error instanceof ZootreeError && error.detail.code === "not_found" && saved?.createdAt === input.createdAt
          && saved.deleteRequested && (saved.paseoCleanupComplete || (!saved.projectId && !saved.workspaceId))) {
        clear(); return { state: "ok" };
      }
      throw error;
    }
    if (task.created_at !== input.createdAt) throw new Error("任务已变更，请刷新看板。");
    if (task.status !== "canceled") throw new Error("只有已取消的任务可以删除。");
    this.save(task, { deleteRequested: true });
    const saved = stateFor(task, this.state.read().tasks[task.name]);
    if (!cleaned && !(saved.deleteWorktreesCleaned && !(await directoryExists(task.workspace_dir)))) {
      if (!(await this.zootree.supports("archived_workspace_cleanup"))) {
        throw new Error("当前 Zootree 不支持安全清理已取消任务及 Git worktree 登记，请升级 Zootree 后重试。");
      }
      await this.zootree.mutate(`/workspaces/${task.name}/cleanup`, {
        expected_created_at: input.createdAt, confirmed_changes: input.changes ?? [],
      }, accepted);
    }
    this.save(task, { deleteWorktreesCleaned: true });
    const result = await this.finish(task, paseo);
    const current = await this.zootree.info(task.name);
    if (current.created_at !== input.createdAt || current.status !== "canceled") throw new Error("任务已变更，请刷新看板。");
    if (await directoryExists(current.workspace_dir)) throw new Error("任务目录仍存在，未删除任务记录。请先核对清理结果。");
    await this.zootree.mutate(`/workspaces/${task.name}`, { expected_created_at: input.createdAt }, accepted, undefined, "DELETE");
    clear();
    return result;
  }

  private async create(input: CreateAction, accepted?: Track, trackedId?: string): Promise<Outcome> {
    const saved = this.state.read();
    const previous = saved.creations[input.id];
    if (previous?.status === "created") return { state: "ok" };
    const operationId = trackedId ?? (previous?.status === "accepted" ? previous.operationId : undefined);
    if (operationId) {
      accepted?.(operationId);
      return this.finishCreate(input, () => this.zootree.wait(operationId)).catch((error: unknown) => {
        throw registrationFailure(error, previous?.status === "accepted" ? previous.registeredRepos ?? [] : []);
      });
    }
    if (previous?.status === "dispatching") {
      throw new Error("该创建请求可能已被 Zootree 接受。请先在看板或 Zootree 中核对工作区，再发起新的创建请求。");
    }

    const legacyName = `task-${input.id}`;
    if ((await this.zootree.list()).some((task) => task.name === legacyName)) {
      return this.recordCreation(input, legacyName);
    }
    if (input.fromBacklog && !saved.backlog.some((item) => item.id === input.id)) {
      throw new Error("此 Backlog 任务已移走或删除。");
    }
    const create = (selected: { name: string; target_branch: string }[], added: string[] = []) => {
      const repos = selected.map(({ name, target_branch }) => ({ name, target_branch }));
      if (new Set(repos.map((repo) => repo.name)).size !== repos.length) throw new Error("每个仓库只能选择一个目标分支。");
      return this.finishCreate(input, () => this.zootree.mutate("/workspaces", { title: input.title, description: input.description, repos }, (id, workspace) => {
        const name = workspaceName.safeParse(workspace);
        const expected = name.success && input.repos.some((repo) => repo.path !== undefined)
          ? { workspace: name.data, title: input.title, repos } : undefined;
        this.state.update((state) => {
          state.creations[input.id] = { status: "accepted", operationId: id, ...(expected ? { expected } : {}),
            ...(added.length ? { registeredRepos: added } : {}) };
        });
        accepted?.(id);
      }, () => {
        this.state.update((state) => { state.creations[input.id] = { status: "dispatching" }; });
      }));
    };
    const registered = input.repos.filter((repo): repo is Exclude<RepoSelection, { pending: true }> => !("pending" in repo));
    if (!input.fromBacklog && registered.length === input.repos.length && registered.every((repo) => repo.path === undefined)) return create(registered);
    return this.repositories.save(input.repos, [], async (selected, added) => {
      if (added.length) await this.repositories.confirmRegistered(selected);
      return create(selected, added);
    });
  }

  private async finishCreate(input: CreateAction, run: () => Promise<Operation>): Promise<Outcome> {
    let operation: Operation;
    try {
      operation = await run();
    } catch (error) {
      const creation = this.state.read().creations[input.id];
      const expected = creation?.status === "accepted" ? creation.expected : undefined;
      if (!(error instanceof ZootreeError)) throw error;
      const lostOperation = !!expected && error.detail.code === "not_found" && !error.operation;
      if (error.operation || creation?.status === "dispatching" || lostOperation) {
        // A create can save the workspace before a later step (such as saving the template) fails.
        const name = error.operation?.workspace ?? expected?.workspace;
        const existing = name ? (await this.zootree.list()).find((task) => task.name === name) : undefined;
        if (existing) {
          if (expected?.workspace === existing.name && expected.title === existing.title && expected.repos.length === existing.repos.length
            && expected.repos.every((repo, index) => repo.name === existing.repos[index].name && repo.target_branch === existing.repos[index].target_branch)) {
            return { ...this.recordCreation(input, existing.name), warnings: [`TODO ${existing.name} 已创建。${error.message}`] };
          }
          throw new Error(`${error.message} 请先核对已存在的工作区 ${name}，再发起新的创建请求。`);
        }
        this.state.update((state) => { delete state.creations[input.id]; });
        if (lostOperation) throw new Error("Zootree 已不保留该操作，且未找到对应的工作区。可以返回表单重试创建。");
        if (error.detail.code === "busy" && error.detail.operation_id) {
          throw new Error("Zootree 分配的工作区名正被其他创建操作使用，请重试。");
        }
      }
      throw error;
    }
    return this.recordCreation(input, workspaceName.parse(operation.workspace));
  }

  private recordCreation(input: CreateAction, name: string): { state: "ok" } {
    this.state.update((state) => {
      state.creations[input.id] = { status: "created", name };
      if (input.fromBacklog) state.backlog = state.backlog.filter((item) => item.id !== input.id);
    });
    return { state: "ok" };
  }

  private async cleanupRequest(task: Workspace, input: CleanupAction) {
    if (!input.clean || !await this.zootree.supports("worktree_cleanup_recovery")) {
      if (input.continueCleanup) throw new Error("当前操作无法继续清理，请核对任务状态和 Zootree 版本。");
      return { input, body: {} };
    }
    const body = { confirmed_processes: input.processes ?? [] };
    if (!input.continueCleanup) return { input, body };
    const records = this.state.read().operations;
    const previous = records.find((entry) => entry.id === input.continueCleanup);
    if (!previous || previous.result?.state !== "error" || previous.input.kind !== input.kind
        || previous.input.name !== task.name || previous.input.createdAt !== task.created_at || !previous.input.clean) {
      throw new Error("找不到该任务原来的清理操作，请刷新后再试。");
    }
    const legacy = currentLegacyCleanupPath(previous, task, records);
    if (!legacy && previous.result.cleanup !== input.kind) throw new Error("原操作缺少继续清理所需的记录。");
    if (previous.result.cleanupId && previous.result.cleanupId !== task.cleanup_pending_id) {
      throw new Error("清理记录已变更，请刷新后查看当前任务。");
    }
    return { input: previous.input, body: { ...body, cleanup_recovery: {
      expected_created_at: task.created_at,
      ...(legacy ? { legacy_path: legacy.path, legacy_gitdir: legacy.gitdir } : {}),
      ...(previous.result.cleanupId ? { expected_plan_id: previous.result.cleanupId } : {}),
    },
    } };
  }

  private async complete(input: Action, operation: Operation, paseo: Paseo): Promise<Outcome> {
    const warnings = [...operation.output.filter((line) => line.trimStart().startsWith("warning:")), ...backupMessages(operation)];
    if (input.kind === "reopen" && input.preview) return { state: "preview", lines: operation.output };
    if ("name" in input && ["start", "reopen", "done", "cancel"].includes(input.kind)) {
      const task = await this.zootree.info(input.name);
      if (task.created_at !== input.createdAt) throw new Error("任务已变更，请刷新看板。");
      if (input.kind === "start") return this.launch(task, paseo);
      if (input.kind === "reopen") return this.open(task, paseo);
      const result = await this.finish(task, paseo).catch((error) => {
        if (!warnings.length) throw error;
        throw new Error([message(error), ...warnings].join("\n"));
      });
      if (result.state === "ok" && warnings.length) return { ...result, warnings };
      return result;
    }
    return { state: "ok" };
  }

  private save(task: Workspace, patch: Partial<TaskState>) {
    this.state.update((state) => {
      state.tasks[task.name] = { ...stateFor(task, state.tasks[task.name]), ...patch };
    });
  }

  private async workspace(task: Workspace, paseo: Paseo) {
    if (!(await directoryExists(task.workspace_dir))) {
      throw new Error(`找不到 Zootree 工作区目录 ${task.workspace_dir}。`);
    }
    const saved = stateFor(task, this.state.read().tasks[task.name]);
    const workspacePath = await realpath(task.workspace_dir);
    let ref = saved.workspaceId && !saved.archivedInPaseo ? paseo.workspaces.ref(saved.workspaceId) : undefined;
    if (ref) {
      const active = await ref.refresh();
      if (active?.archivingAt) throw new Error("Paseo 正在归档此工作区，请稍后重试。");
      if (!active?.workspaceDirectory || await realpath(active.workspaceDirectory).catch(() => null) !== workspacePath) {
        ref = undefined;
      }
    }
    ref ??= await paseo.workspaces.open(task.workspace_dir);
    const titlePending = !!((saved.workspaceId !== ref.id || saved.workspaceTitlePending) && task.title.trim() && !ref.current()?.title);
    // Record the new association before optional title updates can fail.
    this.save(task, {
      workspaceId: ref.id, projectId: ref.projectId ?? undefined, workspacePath, workspaceSourcePath: resolve(task.workspace_dir),
      workspaceTitlePending: titlePending || undefined, archivedInPaseo: undefined, paseoCleanupComplete: undefined,
      deleteRequested: undefined, deleteWorktreesCleaned: undefined,
      ...(saved.workspaceId === ref.id ? {} : { agentId: undefined }),
    });
    if (titlePending) {
      try { await ref.setTitle(task.title); } catch (error) {
        throw new Error(`设置 Paseo 工作区标题失败。 ${message(error)}`);
      }
      this.save(task, { workspaceTitlePending: undefined });
    }
    return ref;
  }

  private async open(task: Workspace, paseo: Paseo): Promise<Outcome> {
    try {
      const ref = await this.workspace(task, paseo);
      const saved = stateFor(task, this.state.read().tasks[task.name]);
      if (saved.followUp === "reopen") this.save(task, { followUp: undefined });
      return { state: "ok", workspaceId: ref.id };
    } catch (error) {
      throw new Error(`打开 Paseo 工作区失败（${task.workspace_dir}）。 ${message(error)}`);
    }
  }

  private async launchConfig(input: Extract<Action, { kind: "start" }>, paseo: Paseo): Promise<NonNullable<TaskState["agentConfig"]>> {
    const profile = input.profileId
      ? (await paseo.config.get()).config.agentProfiles?.find((entry) => entry.id === input.profileId)
      : undefined;
    if (input.profileId && !profile) throw new Error("所选 Agent profile 已不存在，请重新选择。");
    const provider = profile?.provider ?? input.provider;
    if (!provider) throw new Error("请选择 provider 或 Agent profile。");
    const available = (await paseo.providers.listAvailable()).providers.find((entry) => entry.provider === provider);
    if (!available?.available) throw new Error(`此主机的 Paseo provider ${provider} 不可用。`);
    const model = await this.providerModel(provider, paseo, profile?.model);
    return agentConfig.parse({
      provider: `${provider}/${model}`,
      ...(profile ? {
        modeId: profile.modeId, thinkingOptionId: profile.thinkingOptionId,
        options: { ...profile.featureValues, ...profile.options },
        systemPrompt: typeof profile.systemPrompt === "string" ? profile.systemPrompt : undefined,
      } : {}),
    });
  }

  private async providerModel(provider: string, paseo: Paseo, modelId?: string) {
    const { models, error } = await paseo.providers.listModels(provider);
    const model = modelId ? models?.find((candidate) => candidate.id === modelId)
      : models?.find((candidate) => candidate.isDefault) ?? models?.[0];
    if (!model || error) throw new Error(error ?? (modelId
      ? `Paseo provider ${provider} 的模型 ${modelId} 不可用，请更新 Agent profile。`
      : `Paseo provider ${provider} 没有可用模型。`));
    return model.id;
  }

  private async nameLaunchProject(task: Workspace, saved: TaskState, paseo: Paseo): Promise<void> {
    if (!task.repos.length) return;
    const { projectId, workspacePath } = saved;
    if (!projectId || !workspacePath) throw new Error("找不到任务关联的 Paseo 项目。");
    const getDefaultName = async () => {
      const { projects } = await paseo.projects.list();
      const project = projects.find((entry) => entry.projectId === projectId);
      if (!project) throw new Error("找不到任务关联的 Paseo 项目。");
      const root = project.projectRootPath;
      if (project.projectCustomName !== null || !isAbsolute(root) || await realpath(root) !== workspacePath) return;
      return project.projectDisplayName;
    };
    const defaultName = await getDefaultName();
    if (defaultName === undefined) return;
    const repos = task.repos.map((repo) => repo.name).join(",");
    await this.renameProject(projectId, `${defaultName} (${repos})`, async () => await getDefaultName() === defaultName);
  }

  private async launch(task: Detail, paseo: Paseo): Promise<Outcome> {
    if (task.status !== "in_progress") throw new Error("Zootree 尚未启动此任务。");
    const ref = await this.workspace(task, paseo).catch((error) => {
      throw new Error(`Zootree 已启动，打开 Paseo 工作区失败。 ${message(error)}`);
    });
    const saved = stateFor(task, this.state.read().tasks[task.name]);
    if (saved.agentId) return { state: "ok", workspaceId: ref.id, agentId: saved.agentId };
    if ((!saved.agentConfig && !saved.provider) || !saved.agentRequest) throw new Error("缺少待启动的 Paseo 配置。");
    const projectNameWarning = await this.nameLaunchProject(task, saved, paseo)
      .catch((error) => `设置 Paseo 项目名失败。 ${message(error)}`);
    try {
      // Old pending launches stored provider/model separately. Keep them recoverable.
      const config = saved.agentConfig ?? { provider: `${saved.provider}/${saved.model ?? await this.providerModel(saved.provider!, paseo)}` };
      const prompt = saved.prompt ?? taskPrompt(task);
      if (!saved.agentConfig) this.save(task, { agentConfig: config, prompt });
      const agent = await ref.agents.create({
        idempotencyKey: saved.agentRequest, agentId: saved.agentRequest, clientMessageId: saved.agentRequest,
        config, title: task.title, prompt,
      });
      this.save(task, { agentId: agent.id, followUp: undefined });
      return { state: "ok", workspaceId: ref.id, agentId: agent.id, ...(projectNameWarning ? { warnings: [projectNameWarning] } : {}) };
    } catch (error) {
      const launchError = `Zootree 已启动，Paseo 会话启动失败。 ${message(error)}`;
      throw new Error(projectNameWarning ? `${launchError}\n${projectNameWarning}` : launchError);
    }
  }

  private async finish(task: Workspace, paseo: Paseo): Promise<Outcome> {
    if (!archived(task)) throw new Error(`Zootree 仍处于 ${task.status} 状态，请刷新后核对。`);
    const saved = stateFor(task, this.state.read().tasks[task.name]);
    if ((!saved.workspaceId && !saved.projectId) || saved.paseoCleanupComplete) {
      this.save(task, { inReview: false, followUp: undefined, provider: undefined, model: undefined, agentConfig: undefined, prompt: undefined, agentRequest: undefined });
      return { state: "ok" };
    }
    this.save(task, { inReview: false, followUp: "archive", provider: undefined, model: undefined, agentConfig: undefined, prompt: undefined, agentRequest: undefined });
    try {
      if (await directoryExists(task.workspace_dir)) {
        this.save(task, { followUp: undefined });
        return { state: "ok" };
      }
      const recordedSource = saved.workspaceSourcePath ?? saved.workspacePath;
      if (recordedSource && !sameDirectory(recordedSource, task.workspace_dir)) {
        this.save(task, { paseoCleanupComplete: true, followUp: undefined });
        return { state: "ok", warnings: ["任务目录与已记录的 Paseo 关联目录不同，已跳过移除旧关联。"] };
      }
      const workspace = saved.workspaceId ? paseo.workspaces.ref(saved.workspaceId) : undefined;
      const active = await workspace?.refresh();
      if (active?.archivingAt) throw new Error("Paseo 正在归档，请稍后核对结果。");
      const expectedPath = saved.workspacePath ?? task.workspace_dir;
      const matchesTaskDirectory = (path: string | undefined) => sameDirectory(path, expectedPath) || sameDirectory(path, task.workspace_dir);
      const projects = (await paseo.projects.list()).projects;
      if (active && !matchesTaskDirectory(active.workspaceDirectory)) {
        this.save(task, { paseoCleanupComplete: true, followUp: undefined });
        return { state: "ok", warnings: ["Paseo 工作区已关联其他目录，无法确认本任务关联，已跳过移除。"] };
      }
      const projectId = active?.projectId ?? saved.projectId;
      const exactProjects = projects.filter((entry) => matchesTaskDirectory(entry.projectRootPath));
      const project = projectId ? projects.find((entry) => entry.projectId === projectId)
        : exactProjects.length === 1 ? exactProjects[0] : undefined;
      if (!projectId && !active && exactProjects.length > 1) {
        this.save(task, { paseoCleanupComplete: true, followUp: undefined });
        return { state: "ok", warnings: ["存在多个同目录 Paseo 项目，关联不明确，已跳过移除。"] };
      }
      if (project) this.save(task, { projectId: project.projectId });
      if (await directoryExists(task.workspace_dir)) throw new Error("任务目录已重新出现，未清理 Paseo 关联，请先核对任务目录。");
      // A task-root project depends on the removed directory. Shared roots keep their other contents.
      if (project && matchesTaskDirectory(project.projectRootPath)) {
        if (await directoryExists(project.projectRootPath)) throw new Error("Paseo 项目的实际目录仍存在，未移除项目，请先核对目录清理结果。");
        await this.removeProject(project.projectId);
        if ((await paseo.projects.list()).projects.some((entry) => entry.projectId === project.projectId)) {
          throw new Error("Paseo 项目仍然存在，请稍后重试。");
        }
      } else if (active && workspace) {
        const result = await workspace.archive();
        if (result.error) throw new Error(result.error);
        if (await workspace.refresh()) throw new Error("Paseo 工作区仍然活跃。");
      }
      this.save(task, { archivedInPaseo: true, paseoCleanupComplete: true, followUp: undefined });
      return { state: "ok" };
    } catch (error) {
      throw new Error(`Zootree 已清理工作区，Paseo 关联清理失败。 ${message(error)}`);
    }
  }
}
