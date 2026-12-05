import { realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, isAbsolute, join } from "node:path";
import { name as repoName, sameRepoSelection, type Board, type RegisteredSelection, type RepoRequest, type RepoSelection } from "../shared/rpc.ts";
import type { RepoOperation, State } from "./state.ts";
import { exec, message, OperationPending, ZootreeError, type Operation, type Zootree } from "./zootree.ts";

type Repository = Board["repos"][number];
type PendingSelection = Extract<RepoSelection, { pending: true }>;
type PreparedSelection = RegisteredSelection | PendingSelection;
type AddRequest = Extract<RepoRequest, { kind: "add" }>;

function expandPath(path: string) {
  if (path === "~") return homedir();
  return /^~[\\/]/.test(path) ? join(homedir(), path.slice(2)) : path;
}

async function validatePath(input: string) {
  const expanded = expandPath(input);
  if (!isAbsolute(expanded)) throw new Error("请填写 daemon 主机上的绝对路径，或以 ~/ 开头的路径。");
  const path = await realpath(expanded).catch(() => { throw new Error("Git 仓库路径不存在或无法访问。"); });
  if (!(await stat(path)).isDirectory()) throw new Error("Git 仓库路径必须是目录。");
  const result = await exec("git", ["rev-parse", "--is-inside-work-tree"], { cwd: path, timeout: 8000 })
    .catch(() => { throw new Error("该目录不是有效的 Git 工作目录。"); });
  if (result.stdout.trim() !== "true") throw new Error("请选择 Git 工作目录。");
  return path;
}

async function localBranches(path: string) {
  const options = { cwd: path, timeout: 8000 };
  const [listing, current] = await Promise.all([
    exec("git", ["for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads"], options),
    exec("git", ["symbolic-ref", "--quiet", "--short", "HEAD"], options).catch((error: unknown) => {
      if (error && typeof error === "object" && "code" in error && error.code === 1) return null;
      throw error;
    }),
  ]);
  const branches = listing.stdout.trim().split("\n").filter(Boolean);
  const currentBranch = current?.stdout.trim() ?? "";
  return { branches, currentBranch: branches.includes(currentBranch) ? currentBranch : null };
}

function branchError(path: string, selection: RepoSelection) {
  return new Error(`仓库 ${selection.name ?? path} 的目标分支 ${selection.target_branch} 已不存在。请选择有效的本地目标分支。`);
}

function validateName(path: string, name: string | undefined) {
  if (!repoName.safeParse(name ?? basename(path)).success) {
    throw new Error(`仓库 ${path} 的名称只能包含英文字母、数字、连字符和下划线。`);
  }
}

export function registrationFailure(error: unknown, names: string[]) {
  return names.length > 0 && !(error instanceof OperationPending)
    ? new Error(`已登记仓库 ${names.join("、")}。${message(error)}`)
    : error;
}

export class Repositories {
  private static readonly adding = new Map<string, Promise<string>>();

  constructor(private readonly zootree: Zootree, private readonly state: State) {}

  async list(): Promise<Repository[]> {
    return Promise.all((await this.zootree.repos()).map(async (repo) => {
      const expanded = expandPath(repo.path);
      return { ...repo, path: await realpath(expanded).catch(() => expanded) };
    }));
  }

  async branches(source: { name: string } | { path: string }) {
    if ("path" in source) return localBranches(await validatePath(source.path));
    const repo = (await this.zootree.repos()).find((repo) => repo.name === source.name);
    if (!repo) throw new Error(`找不到已登记仓库 ${source.name}。`);
    return localBranches(expandPath(repo.path));
  }

  async inspect(input: string, name?: string) {
    const path = await validatePath(input);
    const registered = (await this.list()).find((repo) => repo.path === path) ?? null;
    if (!registered) validateName(path, name);
    return { path, registered };
  }

  async add(input: AddRequest) {
    const path = await validatePath(input.path);
    return this.register(path, input.name, false);
  }

  async wait(operationId: string): Promise<Operation> {
    try {
      const result = await this.zootree.wait(operationId);
      this.forgetOperation(operationId);
      return result;
    } catch (error) {
      if (error instanceof OperationPending) throw error;
      this.forgetOperation(operationId);
      throw error;
    }
  }

  private forgetOperation(operationId: string) {
    const path = Object.entries(this.state.read().repoOperations).find(([, operation]) => operation.status === "accepted" && operation.id === operationId)?.[0];
    if (path) this.remember(path);
  }

  private remember(path: string, operation?: RepoOperation) {
    this.state.update((state) => {
      if (operation) state.repoOperations[path] = operation;
      else delete state.repoOperations[path];
    });
  }

  private async register(path: string, name: string | undefined, reuse: boolean) {
    const queue = Repositories.adding;
    const previous = queue.get(path);
    const addition = Promise.resolve(previous).catch(() => {}).then(() => this.registerOrReuse(path, name, reuse));
    queue.set(path, addition);
    try {
      return await addition;
    } finally {
      if (queue.get(path) === addition) queue.delete(path);
    }
  }

  private async registerOrReuse(path: string, name: string | undefined, reuse: boolean) {
    const operation = this.state.read().repoOperations[path];
    const startedAt = operation?.status === "dispatching" ? await this.zootree.daemonStartedAt() : undefined;
    const current = (await this.list()).find((repo) => repo.path === path);
    if (current) {
      if (operation) this.remember(path);
      if (reuse) return current.name;
      throw new Error(`该路径已登记为 ${current.name}。`);
    }
    if (operation?.status === "dispatching" && (!operation.startedAt || !startedAt || operation.startedAt === startedAt)) {
      throw new Error(`无法确认 ${path} 的登记请求是否已送达。请刷新仓库列表；若仍未登记，可在重启 Zootree daemon 后重试。`);
    }
    if (operation?.status === "accepted") await this.wait(operation.id);
    else {
      validateName(path, name);
      try {
        await this.zootree.mutate("/repos", { path, name },
          (id) => this.remember(path, { status: "accepted", id }),
          (startedAt) => this.remember(path, { status: "dispatching", startedAt }));
        this.remember(path);
      } catch (error) {
        if (error instanceof ZootreeError) this.remember(path);
        throw error;
      }
    }
    const registered = (await this.list()).find((repo) => repo.path === path);
    if (!registered) throw new Error(`无法确认仓库 ${path} 的登记名称，请刷新后重试。`);
    return registered.name;
  }

  private async prepare(selections: RepoSelection[], retained: RegisteredSelection[]): Promise<PreparedSelection[]> {
    const entries = selections.map((selected) => ({ selected, saved: "pending" in selected ? undefined : retained.find((repo) => sameRepoSelection(repo, selected)) }));
    const inventory = entries.some(({ saved }) => !saved) ? await this.list() : [];
    const checked = await Promise.all(entries.map(async ({ selected, saved }): Promise<PreparedSelection> => {
      if ("pending" in selected) {
        const path = await validatePath(selected.path);
        if (!inventory.some((repo) => repo.path === path)) validateName(path, selected.name);
        if (!(await localBranches(path)).branches.includes(selected.target_branch)) throw branchError(path, selected);
        return { ...selected, path };
      }
      if (saved) return saved;
      const repo = inventory.find((repo) => repo.name === selected.name && (!selected.path || repo.path === selected.path));
      if (!repo) throw new Error(`找不到已登记仓库 ${selected.name}。请选择可用的仓库。`);
      if (!(await localBranches(repo.path)).branches.includes(selected.target_branch)) throw branchError(repo.path, selected);
      return { name: repo.name, path: repo.path, target_branch: selected.target_branch };
    }));
    const byPath = new Map<string, PreparedSelection>();
    for (const selection of checked) {
      const previous = byPath.get(selection.path);
      if (previous && previous.target_branch !== selection.target_branch) throw new Error("每个仓库只能选择一个目标分支。");
      if (!previous || "pending" in previous) byPath.set(selection.path, selection);
    }
    return [...byPath.values()];
  }

  async save<T>(selections: RepoSelection[], retained: RegisteredSelection[], finish: (repos: RegisteredSelection[], added: string[]) => T | Promise<T>): Promise<T> {
    const checked = await this.prepare(selections, retained);
    const repos: RegisteredSelection[] = [];
    const added: string[] = [];
    try {
      for (const selection of checked) {
        if ("pending" in selection) {
          const { path, target_branch } = selection;
          // An operation ID from /repos cannot be resumed as a workspace creation.
          const name = await this.register(path, selection.name, true).catch((error: unknown) => { throw new Error(message(error)); });
          added.push(name);
          repos.push({ name, path, target_branch });
        } else repos.push(selection);
      }
      return await finish(repos, added);
    } catch (error) {
      throw registrationFailure(error, added);
    }
  }

  async confirmRegistered(repos: RegisteredSelection[]) {
    const inventory = await this.list();
    for (const { name, path } of repos) {
      if (!inventory.some((repo) => repo.name === name && repo.path === path)) {
        throw new Error(`仓库 ${name} 的登记已变更。请刷新列表并重新选择。`);
      }
    }
  }
}
