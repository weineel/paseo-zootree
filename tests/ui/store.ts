import type { Action, Board, BoardOperation, BoardQuery, BoardLog, BoardFilter, BoardLimits, Outcome, RepoRequest, LaneId } from "../../shared/rpc.ts";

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
  profilesError: string | null; profilesDelay: number; projectNameWarning: string | null; detailDelay: number; description: string;
} = {
  profiles: [{ id: "review", name: "代码审查", provider: "codex", model: "model-review", notes: "审查正确性和测试覆盖。" },
    { id: "offline", name: "离线配置", provider: "unavailable" }],
  profilesError: null, profilesDelay: 0, projectNameWarning: null, detailDelay: 0,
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
export const queryFixture = { supported: true as boolean | null, unavailable: false, error: null as string | null, reportError: null as string | null,
  hostId: "fixture-host", requests: [] as { clientId: string; filter: BoardFilter; limits: BoardLimits }[],
  logs: [] as BoardLog[], descriptions: {} as Record<string, string>, sequence: 0, reports: [] as Record<string, unknown>[] };
const activeReports = new Map<string, string>(), operationStates = new Map<string, string>();
const labels: Record<Action["kind"], string> = { "save-backlog": "保存 Backlog", "delete-backlog": "删除 Backlog", create: "创建 TODO", review: "更新任务标记",
  start: "启动任务", open: "打开工作区", retry: "重试 Paseo 步骤", done: "完成任务", cancel: "取消任务", delete: "删除取消任务", reopen: "重开任务" };
function syncLogs() {
  const ids = new Set(board.operations.map((job) => job.id));
  queryFixture.logs = queryFixture.logs.filter((log) => !log.operationRecordId || ids.has(log.operationRecordId));
  for (const job of board.operations) {
    const state = JSON.stringify(job.result ?? null);
    if (operationStates.get(job.id) === state) continue;
    operationStates.set(job.id, state);
    const result = job.result, warning = result?.state === "ok" && !!result.warnings?.length;
    const log: BoardLog = { id: `operation:${job.id}`, sequence: ++queryFixture.sequence, createdAt: new Date().toISOString(),
      source: "operation", operationRecordId: job.id, title: labels[job.input.kind],
      severity: result?.state === "error" ? "error" : warning ? "warning" : result?.state === "ok" ? "success" : "info",
      message: result?.state === "error" || result?.state === "observed" ? result.message : result?.state === "ok" ? result.warnings?.join("\n") ?? "操作已完成。" : "" };
    queryFixture.logs = [...queryFixture.logs.filter((entry) => entry.id !== log.id), log];
  }
}
export function seedFiltering() {
  board.workspaces.push({ ...task("description-hit", "pending", "描述命中任务"), repos: [{ name: "legacy", target_branch: "main" }] });
  queryFixture.descriptions["description-hit"] = "搜索游标语义";
  board.backlog.push({ id: "unassigned", title: "无仓草稿", description: "搜索游标" });
  board.workspaces = [...board.workspaces.filter((entry) => entry.status !== "done"), ...Array.from({ length: 65 }, (_, index) => ({
    ...task(`page-${index}`, "done", `分页任务 ${index}`), created_at: new Date(Date.UTC(2026, 10, 30, 0, index)).toISOString(),
  }))];
  queryFixture.logs = [
    { id: "fixture-warning", sequence: 1, createdAt: "2026-12-05T00:00:00Z", source: "diagnostic", severity: "warning", title: "黄色警告", message: "兼容能力需要升级" },
    { id: "fixture-error", sequence: 2, createdAt: "2026-12-05T00:01:00Z", source: "diagnostic", severity: "error", title: "红色错误", message: "连接主机失败" },
  ];
  queryFixture.sequence = 2;
}
function queryBoard(input: { clientId: string; filter: BoardFilter; limits: BoardLimits }): BoardQuery {
  queryFixture.requests.push(structuredClone(input));
  if (queryFixture.error) throw new Error(queryFixture.error);
  syncLogs();
  const filter = queryFixture.supported !== false ? input.filter : { keyword: "", repos: [], unassigned: false };
  const keyword = filter.keyword.trim().toLowerCase();
  const matches = (entry: { title: string; name?: string; description?: string; repos?: { name: string }[] }) => {
    const repos = entry.repos ?? [];
    return (!keyword || [entry.title, entry.name, entry.description ?? queryFixture.descriptions[entry.name ?? ""] ?? launchFixture.description].some((text) => text?.toLowerCase().includes(keyword)))
      && (!(filter.repos.length || filter.unassigned) || repos.some((repo) => filter.repos.includes(repo.name)) || filter.unassigned && !repos.length);
  };
  const newest = (a: { created_at?: string }, b: { created_at?: string }) => (Date.parse(b.created_at ?? "") || -Infinity) - (Date.parse(a.created_at ?? "") || -Infinity) || 0;
  const pages = {} as BoardQuery["pages"];
  const workspaces: Board["workspaces"] = [];
  let backlog: Board["backlog"] = [];
  for (const lane of ["backlog", "pending", "in_progress", "done", "canceled"] as LaneId[]) {
    const entries = lane === "backlog" ? board.backlog.filter(matches).sort(newest) : board.workspaces.filter((entry) => entry.status === lane && matches(entry)).sort(newest);
    const limit = queryFixture.supported !== false ? input.limits[lane] : entries.length;
    pages[lane] = { total: entries.length, hasMore: entries.length > limit };
    if (lane === "backlog") backlog = entries.slice(0, limit) as Board["backlog"];
    else workspaces.push(...entries.slice(0, limit) as Board["workspaces"]);
  }
  const names = new Set([...board.repos.map((repo) => repo.name), ...board.workspaces.flatMap((entry) => entry.repos.map((repo) => repo.name)), ...board.backlog.flatMap((entry) => (entry.repos ?? []).map((repo) => repo.name))]);
  const logs = [...queryFixture.logs].sort((a, b) => b.sequence - a.sequence);
  const read = Number(localStorage.getItem(`fixture-read:${queryFixture.hostId}:${input.clientId}`) ?? 0);
  if (queryFixture.unavailable) for (const lane of ["backlog", "pending", "in_progress", "done", "canceled"] as const) pages[lane] = { total: 0, hasMore: false };
  const individuallyRead = JSON.parse(localStorage.getItem(`fixture-specific-read:${queryFixture.hostId}:${input.clientId}`) ?? "[]") as number[];
  const operations = board.operations.map((job) => {
    const { input, result } = job;
    return { ...job, canContinueCleanup: result?.state === "error" && result.cleanup === input.kind
      && (input.kind === "done" || input.kind === "cancel") && board.workspaces.some((task) => task.name === input.name
        && task.created_at === input.createdAt && task.status === "in_progress"
        && (result.cleanupId ? result.cleanupId === task.cleanup_pending_id : task.cleanup_pending === result.cleanup)) };
  });
  return structuredClone({ ...board, backlog: queryFixture.unavailable ? [] : backlog, workspaces: queryFixture.unavailable ? [] : workspaces,
    diagnostics: queryFixture.unavailable ? { ...board.diagnostics, error: "暂时无法读取主机" } : board.diagnostics,
    querySupported: queryFixture.unavailable ? null : queryFixture.supported,
    pages, operations,
    filterRepos: [...names].sort().map((name) => ({ name, registered: board.repos.some((repo) => repo.name === name) })), logs,
    unreadExceptions: logs.filter((log) => log.sequence > read && !individuallyRead.includes(log.sequence) && ["warning", "error"].includes(log.severity)).length, logSequence: queryFixture.sequence });
}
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
  if (name === "board.query") return queryBoard(input as unknown as Parameters<typeof queryBoard>[0]);
  if (name === "board.logs.read") { localStorage.setItem(`fixture-read:${queryFixture.hostId}:${input.clientId}`, String(input.throughSequence)); return {}; }
  if (name === "board.logs.report") {
    if (queryFixture.reportError) throw new Error(queryFixture.reportError);
    queryFixture.reports.push(structuredClone(input));
    const key = `${input.source}:${input.key}`;
    if (input.active === false) { activeReports.delete(key); return {}; }
    const markViewed = (id: string) => {
      if (!input.readByClientId) return;
      const log = queryFixture.logs.find((entry) => entry.id === id);
      if (!log) return;
      const storageKey = `fixture-specific-read:${queryFixture.hostId}:${input.readByClientId}`;
      const values = JSON.parse(localStorage.getItem(storageKey) ?? "[]") as number[];
      if (!values.includes(log.sequence)) localStorage.setItem(storageKey, JSON.stringify([...values, log.sequence]));
    };
    const existing = activeReports.get(key);
    if (existing) { markViewed(existing); return {}; }
    const id = crypto.randomUUID(); activeReports.set(key, id);
    queryFixture.logs.push({ id, sequence: ++queryFixture.sequence, createdAt: new Date().toISOString(), source: input.source as string,
      severity: input.severity as BoardLog["severity"], title: input.title as string, message: input.message as string });
    markViewed(id);
    return {};
  }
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
