import type { Action, Board, BoardOperation, Outcome, RepoRequest } from "../../shared/rpc.ts";

export type RpcDefinition = { name: string };
export const navigations: string[] = [];
export const actions: Action[] = [];
export const repoFixture: { error: string | null; delay: number; requests: RepoRequest[]; pendingOperation: boolean } = {
  error: null, delay: 0, requests: [], pendingOperation: false,
};
export const deleteFixture: { changes: { repo: string; fingerprint: string }[]; error: string | null } = { changes: [], error: null };
let pendingRepo: Exclude<RepoRequest, { kind: "status" }> | undefined;
export const branchFixture: Record<string, { branches: string[]; currentBranch: string | null; error: string | null; delay: number }> = {
  app: { branches: ["main", "develop", "feature/mobile"], currentBranch: "feature/mobile", error: null, delay: 0 },
  api: { branches: ["main", "develop", "feature/mobile"], currentBranch: "main", error: null, delay: 0 },
  "/fixtures/new-api": { branches: ["main", "develop"], currentBranch: "main", error: null, delay: 0 },
};
export const launchFixture: {
  profiles: { id: string; name: string; provider: string; model?: string; notes?: string }[];
  profilesError: string | null; projectNameWarning: string | null; detailDelay: number; description: string;
} = {
  profiles: [{ id: "review", name: "代码审查", provider: "codex", model: "model-review", notes: "审查正确性和测试覆盖。" },
    { id: "offline", name: "离线配置", provider: "unavailable" }],
  profilesError: null, projectNameWarning: null, detailDelay: 0,
  description: "保留现有多仓生命周期，通过五个泳道查看任务。这里是完整的任务描述和工作区信息。",
};
const task = (name: string, status: Board["workspaces"][number]["status"], title: string) => ({
  name, title, status, workspace_dir: `/fixtures/workspaces/${name}`, branch: `zootree/${name}`,
  created_at: "2026-11-28T00:00:00Z", repos: [{ name: "app", target_branch: "main" }, { name: "api", target_branch: "develop" }, { name: "shared", target_branch: "main" }],
  inReview: status === "in_progress", workspaceId: status === "in_progress" ? `workspace-${name}` : null, agentId: null, followUp: null,
});
export const board: Board = {
  diagnostics: { path: "/fixtures/bin/zootree", version: "0.2.3", config: "/fixtures/zootree/config.toml", error: null },
  backlog: [{ id: "00000000-0000-4000-8000-000000000001", title: "梳理后续任务和交付计划", description: "这是一份尚未创建工作区的草稿。保留多仓目标分支，并在手机上流畅地管理任务。" }],
  workspaces: [task("swift-river", "pending", "完善多仓工作区的启动流程"), task("calm-forest", "in_progress", "调整跨端布局与详情交互"), task("clear-dawn", "done", "完成任务状态同步"), task("still-cove", "canceled", "尝试新的导航方案")],
  repos: [{ name: "app", path: "/fixtures/app", default_target_branch: "main" }, { name: "api", path: "/fixtures/api", default_target_branch: "develop" }],
  reposError: null, operations: [],
};
export let refresh = () => {};
export function onRefresh(fn: () => void) { refresh = fn; }
let pending = false;
let requestDelay = 0;
let draftDelay = 0;
export function setPending(value: boolean) { pending = value; }
export function setRequestDelay(value: number) { requestDelay = value; }
export function setDraftDelay(value: number) { draftDelay = value; }
export function finishOperation(result: Outcome) {
  const entry = board.operations.findLast((job) => !job.result);
  if (entry) entry.result = result;
  refresh();
}

export async function rpc(name: string, raw: unknown): Promise<unknown> {
  const input = raw as Record<string, unknown>;
  if (name === "board.read") return structuredClone(board);
  if (name === "repo.manage") {
    const request = input as RepoRequest;
    repoFixture.requests.push(structuredClone(request));
    if (repoFixture.delay) await new Promise((resolve) => setTimeout(resolve, repoFixture.delay));
    if (repoFixture.error) throw new Error(repoFixture.error);
    if (request.kind !== "status") pendingRepo = request;
    if (repoFixture.pendingOperation) return { operationId: "fixture-repo-operation" };
    const original = pendingRepo;
    pendingRepo = undefined;
    if (original?.kind === "add") {
      const name = original.name || original.path.split(/[\\/]/).filter(Boolean).at(-1) || "repo";
      board.repos.push({ name, path: original.path, default_target_branch: null, blockedBy: [] });
      return { repoName: name };
    }
    if (original?.kind === "remove") board.repos = board.repos.filter((repo) => repo.name !== original.name);
    return {};
  }
  if (name === "board.draft-id") {
    if (draftDelay) await new Promise((resolve) => setTimeout(resolve, draftDelay));
    return { id: crypto.randomUUID() };
  }
  if (name === "repo.inspect") {
    const path = input.path as string;
    return { path, registered: board.repos.find((repo) => repo.path === path) ?? null };
  }
  if (name === "board.branches") {
    const branch = branchFixture[(input.path ?? input.name) as string];
    if (!branch) throw new Error("No branches configured for this test repository");
    if (branch.delay) await new Promise((resolve) => setTimeout(resolve, branch.delay));
    return structuredClone(branch);
  }
  if (name === "board.detail") {
    if (launchFixture.detailDelay) await new Promise((resolve) => setTimeout(resolve, launchFixture.detailDelay));
    const entry = board.workspaces.find((item) => item.name === input.name);
    return { ...entry, description: launchFixture.description };
  }
  if (name === "board.act") {
    if (requestDelay) await new Promise((resolve) => setTimeout(resolve, requestDelay));
    const action = input.action as Action;
    actions.push(action);
    let result: Outcome = { state: "ok" };
    if (action.kind === "done" && (action.repos === undefined || action.repos.includes("app")) && !action.switches?.length) result = { state: "switches", switches: [{ repo: "app", current: "main", target: "develop", workspace_branch: "zootree/calm-forest" }] };
    if (action.kind === "open") result = { state: "ok", workspaceId: `workspace-${action.name}` };
    if (action.kind === "start") {
      result = { state: "ok", workspaceId: `workspace-${action.name}`, agentId: `agent-${action.name}`,
        warnings: launchFixture.projectNameWarning ? [launchFixture.projectNameWarning] : undefined };
    }
    if (action.kind === "delete") {
      if (deleteFixture.error) result = { state: "error", message: deleteFixture.error };
      else if (deleteFixture.changes.length && JSON.stringify(action.changes) !== JSON.stringify(deleteFixture.changes)) {
        result = { state: "uncommitted", changes: structuredClone(deleteFixture.changes) };
      } else if (!pending) board.workspaces = board.workspaces.filter((task) => task.name !== action.name);
    }
    const job: BoardOperation = { id: input.id as string, input: action, ...(pending ? { operationId: "fixture-operation" } : { result }) };
    if ((action.kind === "save-backlog" || action.kind === "create") && !pending) {
      const repos = action.repos?.map((selection) => {
        if (!("pending" in selection)) return { name: selection.name, path: selection.path ?? "/fixture", target_branch: selection.target_branch };
        const { path, target_branch } = selection;
        let repo = board.repos.find((entry) => entry.path === path);
        if (!repo) {
          repo = { name: selection.name ?? path.split("/").at(-1) ?? "repo", path, default_target_branch: null };
          board.repos.push(repo);
        }
        return { name: repo.name, path, target_branch };
      });
      if (action.kind === "save-backlog") {
        const old = board.backlog.find((item) => item.id === action.id);
        const fields = { title: action.title, description: action.description, repos };
        if (old) Object.assign(old, fields);
        else board.backlog.push({ id: crypto.randomUUID(), ...fields, created_at: new Date().toISOString() });
      }
    }
    if (action.kind === "delete-backlog" && !pending) board.backlog = board.backlog.filter((item) => item.id !== action.id);
    board.operations.push(job);
    return structuredClone(job);
  }
  if (name === "board.operation-dismiss") { board.operations = board.operations.filter((item) => item.id !== input.id); return {}; }
  if (name === "board.operation-stop") return {};
  if (name === "skill.manage") return { status: input.install ? "installed" : "missing", path: `/fixtures/${input.provider}/skills/zootree-usage`, version: "v0.2.3", message: input.install ? "官方技能已安装。请在新会话中检查。" : "尚未安装官方技能。" };
  throw new Error(`Unexpected external RPC: ${name}`);
}
