import { messageText } from "./message-text.ts";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, realpath, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { boardQueryRpc, type Workspace } from "../shared/rpc.ts";
import { BoardService } from "../server/board.ts";
import { State } from "../server/state.ts";
import { Zootree } from "../server/zootree.ts";

async function fixture(t: TestContext, options: { keep?: boolean; shared?: boolean; oldArchive?: boolean } = {}) {
  const root = await mkdtemp(`${process.env.TMPDIR ?? "/tmp"}/paseo-zootree-cleanup-`);
  t.after(() => rm(root, { recursive: true, force: true }));
  const task: Workspace = { name: "calm-fox", title: "Task", status: "done", branch: "zootree/calm-fox", repos: [],
    created_at: "2026-12-03T00:00:00Z", workspace_dir: join(root, "task") };
  if (options.keep) await mkdir(task.workspace_dir);
  const statePath = join(root, "board.json"), state = new State(statePath), zootree = new Zootree();
  state.update((value) => { value.tasks[task.name] = { createdAt: task.created_at, workspaceId: "workspace-1", archivedInPaseo: options.oldArchive }; });
  t.mock.method(zootree, "info", async () => task);
  t.mock.method(zootree, "list", async () => [task]);
  t.mock.method(zootree, "repos", async () => []);
  t.mock.method(zootree, "diagnose", async () => ({ path: "/fixture/zootree", version: "0.2.4", config: "/fixture/config", error: null }));
  t.mock.method(zootree, "mutate", async () => { throw new Error("Cleanup must not repeat Zootree mutations"); });
  const controls = {
    active: !options.oldArchive, fail: false, archiveCount: 0,
    titleFails: false,
    workspaceDirectory: task.workspace_dir,
    projects: [{ projectId: "project-1", projectRootPath: options.shared ? root : task.workspace_dir }],
    removed: [] as string[],
  };
  const ref = { id: "workspace-1", projectId: "project-1", current: () => ({ title: null }),
    async setTitle() { if (controls.titleFails) throw new Error("Title unavailable"); return { title: task.title }; },
    async refresh() { return controls.active ? { id: "workspace-1", projectId: "project-1", workspaceDirectory: controls.workspaceDirectory, archivingAt: null } : null; },
    async archive() { controls.archiveCount++; controls.active = false; return { error: null }; },
  };
  const paseo = {
    projects: { list: async () => ({ projects: structuredClone(controls.projects) }) },
    workspaces: { ref: () => ref, open: async () => ref },
  } as unknown as PluginHandlerContext["paseo"];
  const removeProject = async (id: string) => {
    if (controls.fail) throw new Error("Project removal unavailable");
    controls.removed.push(id); controls.projects = controls.projects.filter((entry) => entry.projectId !== id); controls.active = false;
  };
  const board = new BoardService(zootree, state, removeProject);
  return { root, task, state, statePath, zootree, controls, paseo, board, removeProject,
    retry: { kind: "retry", name: task.name, createdAt: task.created_at } as const };
}

test("a cleaned task removes its matching Paseo project instead of leaving an empty group", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.board.act(f.retry, f.paseo)).state, "ok");
  assert.deepEqual((await f.paseo.projects.list()).projects, []);
  assert.deepEqual(f.controls.removed, ["project-1"]);
  assert.equal(f.controls.archiveCount, 0);
});

test("keeping worktrees preserves the Paseo project and workspace for both terminal task states", async (t) => {
  for (const status of ["done", "canceled"] as const) await t.test(status, async (t) => {
    const f = await fixture(t, { keep: true });
    f.task.status = status;
    assert.equal((await f.board.act(f.retry, f.paseo)).state, "ok");
    assert.equal((await f.paseo.projects.list()).projects.length, 1);
    assert.equal(f.controls.active, true);
    assert.deepEqual(f.controls.removed, []);
    assert.equal(f.controls.archiveCount, 0);
  });
});

test("a shared project retains its group while the cleaned task workspace is archived", async (t) => {
  const f = await fixture(t, { shared: true });
  assert.equal((await f.board.act(f.retry, f.paseo)).state, "ok");
  assert.equal((await f.paseo.projects.list()).projects.length, 1);
  assert.equal(f.controls.active, false);
  assert.equal(f.controls.archiveCount, 1);
  assert.deepEqual(f.controls.removed, []);
});

test("refresh cleans an old archived workspace's remaining task-root project", async (t) => {
  const f = await fixture(t, { oldArchive: true });
  await f.board.snapshot(f.paseo);
  const deadline = Date.now() + 2000;
  while ((await f.paseo.projects.list()).projects.length && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.deepEqual((await f.paseo.projects.list()).projects, []);
  assert.deepEqual(f.controls.removed, ["project-1"]);
  assert.equal((await f.board.snapshot()).workspaces[0].workspaceId, null);
});

test("failed project removal survives restart and retries only the Paseo step", async (t) => {
  const f = await fixture(t);
  f.controls.fail = true;
  const result = await f.board.act(f.retry, f.paseo);
  assert.equal(result.state, "error");
  if (result.state === "error") assert.match(messageText(result.message), /Paseo 关联清理失败/);
  const task = (await f.board.snapshot()).workspaces[0];
  assert.equal(task.status, "done");
  assert.equal(task.followUp, "archive");
  f.controls.fail = false;
  const board = new BoardService(f.zootree, new State(f.statePath), f.removeProject);
  assert.equal((await board.act(f.retry, f.paseo)).state, "ok");
  assert.equal((await board.act(f.retry, f.paseo)).state, "ok");
  assert.deepEqual(f.controls.removed, ["project-1"]);
  assert.deepEqual((await f.paseo.projects.list()).projects, []);
});

test("a moved workspace or reused task name never authorizes removing another association", async (t) => {
  const f = await fixture(t);
  f.controls.workspaceDirectory = join(f.root, "another-task");
  const skipped = await f.board.act(f.retry, f.paseo);
  assert.equal(skipped.state, "ok");
  if (skipped.state === "ok") assert.match(messageText(skipped.warnings?.[0] ?? ""), /关联其他目录/);
  assert.deepEqual(f.controls.removed, []);
  assert.equal(f.controls.archiveCount, 0);
  const other = await fixture(t);
  other.state.update((value) => { value.tasks[other.task.name].createdAt = "old-task-time"; });
  assert.equal((await other.board.act(other.retry, other.paseo)).state, "ok");
  assert.deepEqual(other.controls.removed, []);
});

test("a directory inspection error remains visible as a retryable Paseo cleanup step", async (t) => {
  const f = await fixture(t);
  const blocker = join(f.root, "not-a-directory");
  await writeFile(blocker, "fixture");
  f.task.workspace_dir = join(blocker, "task");
  assert.equal((await f.board.act(f.retry, f.paseo)).state, "error");
  assert.equal((await f.board.snapshot()).workspaces[0].followUp, "archive");
  assert.deepEqual(f.controls.removed, []);
});

test("historical directory inspection errors expose cleanup retry on the first refresh", async (t) => {
  const f = await fixture(t, { oldArchive: true });
  const blocker = join(f.root, "not-a-directory");
  await writeFile(blocker, "fixture");
  f.task.workspace_dir = join(blocker, "task");
  assert.equal((await f.board.snapshot(f.paseo)).workspaces[0].followUp, "archive");
  assert.deepEqual(f.controls.removed, []);
});

test("a task moved away from its recorded directory cannot remove the old project", async (t) => {
  const f = await fixture(t, { keep: true });
  const oldDirectory = f.task.workspace_dir;
  f.state.update((state) => { state.tasks[f.task.name].workspacePath = oldDirectory; });
  f.task.workspace_dir = join(f.root, "moved-task");
  assert.equal((await f.board.act(f.retry, f.paseo)).state, "ok");
  assert.deepEqual(f.controls.removed, []);
  assert.equal((await f.paseo.projects.list()).projects[0].projectRootPath, oldDirectory);
});

test("a newly opened association remains cleanable when setting its title fails", async (t) => {
  const f = await fixture(t, { keep: true });
  f.state.update((state) => { state.tasks[f.task.name] = { createdAt: f.task.created_at,
    workspaceId: "previous-workspace", projectId: "previous-project", archivedInPaseo: true, paseoCleanupComplete: true }; });
  f.task.status = "in_progress";
  f.controls.titleFails = true;
  assert.equal((await f.board.act({ kind: "open", name: f.task.name, createdAt: f.task.created_at }, f.paseo)).state, "error");
  await rm(f.task.workspace_dir, { recursive: true });
  f.task.status = "canceled";
  assert.equal((await f.board.act(f.retry, f.paseo)).state, "ok");
  assert.deepEqual((await f.paseo.projects.list()).projects, []);
});

test("removing only a directory alias must not remove a project whose real directory remains", async (t) => {
  const f = await fixture(t, { keep: true });
  const actualDirectory = f.task.workspace_dir;
  const alias = join(f.root, "alias");
  await symlink(actualDirectory, alias, "dir");
  f.task.workspace_dir = alias;
  f.task.status = "in_progress";
  f.controls.workspaceDirectory = alias;
  f.controls.projects[0].projectRootPath = await realpath(actualDirectory);
  assert.equal((await f.board.act({ kind: "open", name: f.task.name, createdAt: f.task.created_at }, f.paseo)).state, "ok");
  await unlink(alias);
  f.task.status = "done";
  const result = await f.board.act(f.retry, f.paseo);
  assert.equal(result.state, "error");
  if (result.state === "error") assert.match(messageText(result.message), /实际目录仍存在/);
  assert.deepEqual(f.controls.removed, []);
});

test("a recorded old cancellation resumes in Zootree and reports the backup before Paseo cleanup", async (t) => {
  const f = await fixture(t, { keep: true });
  f.task.status = "in_progress";
  f.task.repos = [{ name: "app", target_branch: "main" }];
  const worktree = join(f.task.workspace_dir, "app");
  const id = "aaf6c71c-4f0e-4eae-ac35-a5ac7cf7871b";
  const input = { kind: "cancel", clean: true, name: f.task.name, createdAt: f.task.created_at } as const;
  f.state.update((state) => state.operations.push({
    id, input,
    result: { state: "error", message: `git command failed:\n  command: git -C /source/app worktree remove --force ${worktree}\n  error: error: failed to delete '${worktree}': Directory not empty` },
  }));
  const gitdir = "/source/app/.git/worktrees/app";
  f.state.update((state) => state.operations.push({
    id: "948d63ad-28b6-4719-bb6d-1e420faaeb72", input,
    result: { state: "error", message: `git command failed:\n  command: git -C ${worktree} status --porcelain -z --untracked-files=all\n  error: fatal: not a git repository: ${gitdir}` },
  }));
  t.mock.method(f.zootree, "supports", async () => true);
  t.mock.method(f.zootree, "mutate", async (path: string, body: object) => {
    assert.equal(path, `/workspaces/${f.task.name}/cancel`);
    assert.deepEqual(body, { no_clean: false, confirmed_changes: [], confirmed_processes: [],
      cleanup_recovery: { expected_created_at: f.task.created_at, legacy_path: worktree, legacy_gitdir: gitdir } });
    assert.deepEqual(f.controls.removed, []);
    await rm(f.task.workspace_dir, { recursive: true });
    f.task.status = "canceled";
    return { output: [`Backup: ${f.root}/saved/app`] };
  });
  const board = await f.board.snapshot();
  assert.equal(board.workspaces[0].cleanup_pending, "cancel");
  assert.equal(board.operations[0].result?.state === "error" && board.operations[0].result.cleanup, "cancel");
  t.mock.method(f.zootree, "queryWorkspaces", async () => ({ items: [], total: 0, next_cursor: null, has_more: false }));
  const request = boardQueryRpc.input.parse({ clientId: "desktop", filter: { keyword: "unrelated", repos: [], unassigned: false } });
  const filtered = await f.board.query(request);
  assert.deepEqual(filtered.workspaces, []);
  assert.equal(filtered.operations[0].result?.state === "error" && filtered.operations[0].result.cleanup, "cancel");
  assert.equal(filtered.operations[0].canContinueCleanup, true);
  const createdAt = f.task.created_at;
  f.task.created_at = "2030-01-01T00:00:00Z";
  assert.equal((await f.board.query(request)).operations[0].canContinueCleanup, false);
  f.task.created_at = createdAt; f.task.status = "canceled";
  assert.equal((await f.board.query(request)).operations[0].canContinueCleanup, false);
  f.task.status = "in_progress";
  const result = await f.board.act({ ...input, continueCleanup: id }, f.paseo);
  assert.deepEqual(result, { state: "ok", warnings: [{ key: "cleanup.backupPath", values: { path: `${f.root}/saved/app` } }] });
  assert.deepEqual(f.controls.removed, ["project-1"]);
});
