import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { Action, Board, Detail, Outcome, Workspace } from "../shared/rpc.ts";
import { State, type TaskState } from "./state.ts";
import { exec, message, Zootree, ZootreeError } from "./zootree.ts";

type Paseo = PluginHandlerContext["paseo"];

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

export class BoardService {
  private readonly busy = new Set<string>();

  constructor(readonly zootree = new Zootree(), private readonly state = new State()) {}

  async snapshot(): Promise<Board> {
    const diagnostics = await this.zootree.diagnose();
    let backlog: Board["backlog"] = [];
    try {
      const saved = this.state.read();
      backlog = saved.backlog;
      if (diagnostics.error) return { diagnostics, backlog, workspaces: [], repos: [] };
      const [tasks, repos] = await Promise.all([this.zootree.list(), this.zootree.repos()]);
      const workspaces = await Promise.all(tasks.map(async (task) => {
        const info = stateFor(task, saved.tasks[task.name]);
        const followUp: Board["workspaces"][number]["followUp"] = archived(task)
          ? info.workspaceId && !info.archivedInPaseo && !(await directoryExists(task.workspace_dir)) ? "archive" : null
          : task.status === "in_progress" && info.followUp !== "archive" ? info.followUp ?? null : null;
        return {
          ...task, followUp, inReview: task.status === "in_progress" && info.inReview === true,
          workspaceId: info.archivedInPaseo ? null : info.workspaceId ?? null, agentId: info.agentId ?? null,
        };
      }));
      return { diagnostics, backlog, workspaces, repos };
    } catch (error) {
      return { diagnostics: { ...diagnostics, error: message(error) }, backlog, workspaces: [], repos: [] };
    }
  }

  async branches(name: string): Promise<string[]> {
    const repo = (await this.zootree.repos()).find((repo) => repo.name === name);
    if (!repo) throw new Error(`找不到已登记仓库 ${name}。`);
    const { stdout } = await exec("git", ["for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads"], {
      cwd: repo.path, timeout: 8000,
    });
    return stdout.trim().split("\n").filter(Boolean);
  }

  async act(input: Action, paseo: Paseo): Promise<Outcome> {
    const key = "name" in input ? input.name : input.id ?? randomUUID();
    if (this.busy.has(key)) return { state: "error", message: "此任务已有操作正在进行，请刷新后重试。" };
    this.busy.add(key);
    try {
      return await this.apply(input, paseo);
    } catch (error) {
      if (error instanceof ZootreeError) {
        if (error.detail.code === "branch_switch_confirmation_required" && error.detail.switches) {
          return { state: "switches", switches: error.detail.switches };
        }
        if (error.detail.code === "confirmation_required" && error.detail.repos) {
          return { state: "uncommitted", repos: error.detail.repos };
        }
      }
      return { state: "error", message: message(error) };
    } finally {
      this.busy.delete(key);
    }
  }

  private async apply(input: Action, paseo: Paseo): Promise<Outcome> {
    if (input.kind === "save-backlog") {
      const { id, title, description } = input;
      this.state.update((state) => {
        if (!id) state.backlog.push({ id: randomUUID(), title, description });
        else {
          const item = state.backlog.find((item) => item.id === id);
          if (!item) throw new Error("此 Backlog 任务已移走或删除。");
          Object.assign(item, { title, description });
        }
      });
      return { state: "ok" };
    }
    if (input.kind === "delete-backlog") {
      this.state.update((state) => { state.backlog = state.backlog.filter((item) => item.id !== input.id); });
      return { state: "ok" };
    }
    if (input.kind === "create") {
      const name = `task-${input.id}`;
      const existing = (await this.zootree.list()).some((task) => task.name === name);
      if (!existing) {
        if (input.fromBacklog && !this.state.read().backlog.some((item) => item.id === input.id)) {
          throw new Error("此 Backlog 任务已移走或删除。");
        }
        if (new Set(input.repos.map((repo) => repo.name)).size !== input.repos.length) {
          throw new Error("每个仓库只能选择一个目标分支。");
        }
        await this.zootree.mutate("/workspaces", {
          name, title: input.title, description: input.description, repos: input.repos,
        });
      }
      if (input.fromBacklog) {
        this.state.update((state) => { state.backlog = state.backlog.filter((item) => item.id !== input.id); });
      }
      return { state: "ok" };
    }

    let task = await this.zootree.info(input.name);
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
        const provider = (await paseo.providers.listAvailable()).providers.find((provider) => provider.provider === input.provider);
        if (!provider?.available) throw new Error(`此主机的 Paseo provider ${input.provider} 不可用。`);
        const model = await this.providerModel(input.provider, paseo);
        this.save(task, {
          provider: input.provider, model, agentRequest: saved.agentRequest ?? randomUUID(), followUp: "launch",
        });
        await this.zootree.mutate(`${operation}/start`, { no_multiplexer: true, run_agent: false });
        task = await this.zootree.info(task.name);
        return this.launch(task, paseo);
      }
      case "open":
        if (task.status !== "in_progress" && !archived(task)) throw new Error("任务工作区尚未准备好。");
        return this.open(task, paseo);
      case "retry":
        if (task.status === "in_progress" && saved.followUp === "launch") return this.launch(task, paseo);
        if (task.status === "in_progress" && saved.followUp === "reopen") return this.open(task, paseo);
        if (archived(task)) return this.finish(task, paseo);
        throw new Error("当前没有可重试的 Paseo 步骤。");
      case "done":
        if (task.status === "done") return this.finish(task, paseo);
        if (task.status !== "in_progress") throw new Error("只有进行中的任务可以完成。");
        await this.zootree.mutate(`${operation}/done`, {
          strategy: input.strategy, push: input.push, force: input.force, no_clean: !input.clean,
          confirmed_switches: input.switches ?? [],
        });
        return this.finish(await this.zootree.info(task.name), paseo);
      case "cancel":
        if (task.status === "canceled") return this.finish(task, paseo);
        if (archived(task)) throw new Error("任务已归档。");
        await this.zootree.mutate(`${operation}/cancel`, {
          no_clean: !input.clean, confirmed_uncommitted: input.confirmed ?? false,
        });
        return this.finish(await this.zootree.info(task.name), paseo);
      case "reopen":
        if (task.status === "in_progress" && saved.reopened) return this.open(task, paseo);
        if (!archived(task)) throw new Error("只有已完成或取消的任务可以重开。");
        if (saved.workspaceId && !(await directoryExists(task.workspace_dir))) {
          await this.finish(task, paseo);
        }
        this.save(task, { followUp: "reopen", inReview: false, reopened: true });
        await this.zootree.mutate(`${operation}/reopen`, {
          no_multiplexer: true, run_agent: false, from: input.from, overwrite: input.overwrite,
        });
        task = await this.zootree.info(task.name);
        return this.open(task, paseo);
    }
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
    if (saved.workspaceId && !saved.archivedInPaseo) {
      const ref = paseo.workspaces.ref(saved.workspaceId);
      const active = await ref.refresh();
      if (active && !active.archivingAt) return ref;
    }
    const ref = await paseo.workspaces.open(task.workspace_dir);
    this.save(task, {
      workspaceId: ref.id, archivedInPaseo: undefined,
      ...(saved.workspaceId === ref.id ? {} : { agentId: undefined }),
    });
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

  private async providerModel(provider: string, paseo: Paseo) {
    const { models, error } = await paseo.providers.listModels(provider);
    const model = models?.find((candidate) => candidate.isDefault) ?? models?.[0];
    if (!model || error) throw new Error(error ?? `Paseo provider ${provider} 没有可用模型。`);
    return model.id;
  }

  private async launch(task: Detail, paseo: Paseo): Promise<Outcome> {
    if (task.status !== "in_progress") throw new Error("Zootree 尚未启动此任务。");
    const ref = await this.workspace(task, paseo).catch((error) => {
      throw new Error(`Zootree 已启动，打开 Paseo 工作区失败。 ${message(error)}`);
    });
    const saved = stateFor(task, this.state.read().tasks[task.name]);
    if (saved.agentId) return { state: "ok", workspaceId: ref.id, agentId: saved.agentId };
    if (!saved.provider || !saved.agentRequest) throw new Error("缺少待启动的 Paseo provider。");
    try {
      const model = saved.model ?? await this.providerModel(saved.provider, paseo);
      if (!saved.model) this.save(task, { model });
      const agent = await ref.agents.create({
        idempotencyKey: saved.agentRequest, agentId: saved.agentRequest, clientMessageId: saved.agentRequest,
        config: { provider: `${saved.provider}/${model}` }, title: task.title,
        prompt: [task.title, task.description].filter(Boolean).join("\n\n"),
      });
      this.save(task, { agentId: agent.id, followUp: undefined });
      return { state: "ok", workspaceId: ref.id, agentId: agent.id };
    } catch (error) {
      throw new Error(`Zootree 已启动，Paseo 会话启动失败。 ${message(error)}`);
    }
  }

  private async finish(task: Workspace, paseo: Paseo): Promise<Outcome> {
    if (!archived(task)) throw new Error(`Zootree 仍处于 ${task.status} 状态，请刷新后核对。`);
    const saved = stateFor(task, this.state.read().tasks[task.name]);
    const keepDirectory = await directoryExists(task.workspace_dir);
    if (keepDirectory || !saved.workspaceId || saved.archivedInPaseo) {
      this.save(task, { inReview: false, followUp: undefined, provider: undefined, model: undefined, agentRequest: undefined });
      return { state: "ok" };
    }
    this.save(task, { inReview: false, followUp: "archive", provider: undefined, model: undefined, agentRequest: undefined });
    try {
      const workspace = paseo.workspaces.ref(saved.workspaceId);
      const active = await workspace.refresh();
      if (active && !active.archivingAt) {
        const result = await workspace.archive();
        if (result.error) throw new Error(result.error);
      }
      this.save(task, { archivedInPaseo: true, followUp: undefined });
      return { state: "ok" };
    } catch (error) {
      throw new Error(`Zootree 已清理工作区，Paseo 归档失败。 ${message(error)}`);
    }
  }
}
