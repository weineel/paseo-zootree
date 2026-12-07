import { messageText, errorMatches } from "./message-text.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, realpath, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { Action, Detail } from "../shared/rpc.ts";
import { msg } from "../shared/messages.ts";
import { BoardService } from "../server/board.ts";
import { State } from "../server/state.ts";
import { exec, OperationPending, Zootree, ZootreeError } from "../server/zootree.ts";

const binary = process.env.ZOOTREE_TEST_BIN;

test("repository management and canceled deletion preserve Git and retry failed Paseo cleanup", { skip: !binary }, async (t) => {
  const root = await realpath(await mkdtemp(`${process.env.TMPDIR ?? "/tmp"}/zp-m-`));
  const previous = { HOME: process.env.HOME, PASEO_ZOOTREE_BIN: process.env.PASEO_ZOOTREE_BIN };
  process.env.HOME = root;
  process.env.PASEO_ZOOTREE_BIN = binary;
  const zt = (...args: string[]) => exec(binary!, args);
  const git = async (path: string, ...args: string[]) => (await exec("git", ["-C", path, ...args])).stdout.trim();
  t.after(async () => {
    await zt("daemon", "stop").catch(() => {});
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    await rm(root, { recursive: true, force: true });
  });
  const repo = join(root, "app"), invalid = join(root, "plain");
  await mkdir(repo); await mkdir(invalid);
  await git(repo, "init", "-b", "main");
  await git(repo, "config", "user.email", "fixture@example.invalid");
  await git(repo, "config", "user.name", "Fixture");
  await git(repo, "-c", "commit.gpgsign=false", "commit", "--allow-empty", "-m", "Initial");
  const state = new State(join(root, "board.json"));
  let projectActive = true, removeFails = true, removes = 0;
  const board = new BoardService(undefined, state, async (projectId) => {
    assert.equal(projectId, "project-fixture"); removes++;
    if (removeFails) throw new Error("fixture project unavailable");
    projectActive = false;
  });
  await assert.rejects(board.manageRepo({ kind: "add", path: invalid }), errorMatches(/Git/));
  await assert.rejects(board.manageRepo({ kind: "add", path: join(root, "missing") }), errorMatches(/不存在/));
  await assert.rejects(board.manageRepo({ kind: "add", path: "relative" }), errorMatches(/绝对路径/));
  assert.equal((await board.manageRepo({ kind: "add", path: repo, name: "app" })).repoName, "app");
  await assert.rejects(board.manageRepo({ kind: "add", path: repo }), errorMatches(/已登记/));
  await zt("create", "--name", "delete-fixture", "--title", "Delete fixture", "--description", "Retained worktree", "--repos", "app:main");
  const task = await board.zootree.info("delete-fixture");
  const target = { name: task.name, createdAt: task.created_at };
  const worktree = join(task.workspace_dir, "app");
  const paseo = {
    projects: { async list() { return { projects: projectActive ? [{ projectId: "project-fixture", projectRootPath: task.workspace_dir }] : [] }; } },
    workspaces: { ref() { return { async refresh() { return projectActive ? { workspaceDirectory: task.workspace_dir, projectId: "project-fixture", archivingAt: null } : null; } }; } },
  } as unknown as PluginHandlerContext["paseo"];
  assert.ok((await board.snapshot()).repos[0].blockedBy?.some((entry) => messageText(entry).includes(task.name)));
  await assert.rejects(board.manageRepo({ kind: "remove", name: "app" }), errorMatches(/占用/));
  assert.equal((await board.act({ kind: "delete", ...target }, paseo)).state, "error", "active tasks cannot be deleted");
  await board.zootree.mutate(`/workspaces/${task.name}/start`, { no_multiplexer: true, run_agent: false });
  await writeFile(join(worktree, "untracked.txt"), "first revision");
  await board.zootree.mutate(`/workspaces/${task.name}/cancel`, { no_clean: true });
  state.update((value) => { value.tasks[task.name] = { createdAt: task.created_at, projectId: "project-fixture", workspaceId: "workspace-fixture" }; });
  await assert.rejects(board.manageRepo({ kind: "remove", name: "app" }), errorMatches(/占用/));
  const input = { kind: "delete", ...target } satisfies Action;
  const first = await board.act(input, paseo);
  assert.equal(first.state, "uncommitted", JSON.stringify(first));
  if (first.state !== "uncommitted") return;
  await writeFile(join(worktree, "untracked.txt"), "changed after confirmation");
  const changed = await board.act({ ...input, changes: first.changes }, paseo);
  assert.equal(changed.state, "uncommitted");
  if (changed.state !== "uncommitted") return;
  assert.notEqual(changed.changes[0].fingerprint, first.changes[0].fingerprint);
  const failure = await board.act({ ...input, changes: changed.changes }, paseo);
  assert.equal(failure.state, "error");
  if (failure.state === "error") assert.match(messageText(failure.message), /Paseo/);
  assert.equal((await board.zootree.info(task.name)).status, "canceled", "keep the task and retry entry until Paseo succeeds");
  await assert.rejects(stat(task.workspace_dir), { code: "ENOENT" });
  assert.ok(!(await git(repo, "worktree", "list", "--porcelain")).includes(task.workspace_dir));
  assert.equal(await git(repo, "branch", "--show-current"), "main");
  assert.ok((await git(repo, "branch", "--list", task.branch)).includes(task.branch));
  removeFails = false;
  assert.equal((await board.act(input, paseo)).state, "ok");
  assert.equal(removes, 2, "retry only the missing Paseo and record-removal steps");
  await assert.rejects(board.zootree.info(task.name), (error: unknown) => error instanceof ZootreeError && error.detail.code === "not_found");
  assert.equal((await board.snapshot()).repos[0].blockedBy?.length, 0);
  await zt("create", "--name", "missing-root", "--title", "Missing root", "--description", "Stale Git registration", "--repos", "app:main");
  await board.zootree.mutate("/workspaces/missing-root/start", { no_multiplexer: true, run_agent: false });
  await board.zootree.mutate("/workspaces/missing-root/cancel", { no_clean: true });
  const missing = await board.zootree.info("missing-root");
  await rm(missing.workspace_dir, { recursive: true, force: true });
  assert.ok((await git(repo, "worktree", "list", "--porcelain")).includes(missing.workspace_dir));
  assert.equal((await board.act({ kind: "delete", name: missing.name, createdAt: missing.created_at }, paseo)).state, "ok");
  assert.ok(!(await git(repo, "worktree", "list", "--porcelain")).includes(missing.workspace_dir), "a missing root still cleans stale Git worktree registration");
  await board.manageRepo({ kind: "remove", name: "app" });
  assert.equal((await board.zootree.repos()).length, 0);
  assert.ok((await stat(repo)).isDirectory(), "removing registration keeps source checkout");
  assert.ok((await git(repo, "branch", "--list", task.branch)).includes(task.branch));
});

test("deletion resumes cleanup and prune operations without losing the persisted result", async (t) => {
  const root = await mkdtemp(`${process.env.TMPDIR ?? "/tmp"}/zp-resume-`);
  t.after(() => rm(root, { recursive: true, force: true }));
  const zootree = new Zootree(), state = new State(join(root, "board.json"));
  const task: Detail = { name: "calm-fox", title: "Delete", description: "", status: "canceled", created_at: "2026-12-04T00:00:00Z", workspace_dir: join(root, "gone"), branch: "zootree/calm-fox", repos: [] };
  const input = { kind: "delete", name: task.name, createdAt: task.created_at } satisfies Action;
  const id = randomUUID(), paseo = {} as PluginHandlerContext["paseo"];
  state.update((value) => { value.operations.push({ id, input, operationId: "cleanup-id" }); });
  t.mock.method(zootree, "info", async () => task);
  const wait = t.mock.method(zootree, "wait", async (operationId: string) => ({
    id: operationId, kind: operationId === "cleanup-id" ? "cleanup" : "prune", workspace: task.name,
    status: "succeeded" as const, error: null, output: [], canceled: null,
  }));
  const mutate = t.mock.method<Zootree, "mutate", Zootree["mutate"]>(zootree, "mutate", async (path, _body, accepted, _dispatching, method) => {
    assert.equal(path, `/workspaces/${task.name}`); assert.equal(method, "DELETE");
    accepted?.("prune-id");
    throw new OperationPending("prune-id", "fixture interrupted");
  });
  let board = new BoardService(zootree, state);
  board.submit(id, input, paseo);
  for (let i = 0; i < 50 && state.read().operations[0].operationId !== "prune-id"; i++) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(state.read().operations[0].operationId, "prune-id");
  board = new BoardService(zootree, state);
  board.submit(id, input, paseo);
  for (let i = 0; i < 50 && !state.read().operations[0].result; i++) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(state.read().operations[0].result?.state, "ok");
  assert.equal(mutate.mock.callCount(), 1);
  assert.deepEqual(wait.mock.calls.map((call) => call.arguments[0]), ["cleanup-id", "prune-id"]);
});

test("a different operation blocking the final delete is observed without continuing deletion", async (t) => {
  const root = await mkdtemp(`${process.env.TMPDIR ?? "/tmp"}/zp-bsy-`);
  t.after(() => rm(root, { recursive: true, force: true }));
  const zootree = new Zootree(), state = new State(join(root, "board.json"));
  const task: Detail = { name: "calm-fox", title: "Delete", description: "", status: "canceled", created_at: "2026-12-04T00:00:00Z", workspace_dir: join(root, "gone"), branch: "zootree/calm-fox", repos: [] };
  const input = { kind: "delete", name: task.name, createdAt: task.created_at } satisfies Action;
  const id = randomUUID(), paseo = {} as PluginHandlerContext["paseo"];
  state.update((value) => { value.operations.push({ id, input, operationId: "cleanup-id" }); });
  t.mock.method(zootree, "info", async () => task);
  t.mock.method(zootree, "wait", async (operationId: string) => ({
    id: operationId, kind: "cleanup", workspace: task.name, status: "succeeded" as const, error: null, output: [], canceled: null,
  }));
  const mutate = t.mock.method(zootree, "mutate", async () => {
    throw new ZootreeError({ code: "busy", message: "another operation", operation_id: "external-id" });
  });
  let board = new BoardService(zootree, state);
  board.submit(id, input, paseo);
  for (let i = 0; i < 50 && !state.read().operations[0].observing; i++) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(state.read().operations[0].observing, true);
  board = new BoardService(zootree, state);
  board.submit(id, input, paseo);
  for (let i = 0; i < 50 && !state.read().operations[0].result; i++) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(state.read().operations[0].result?.state, "observed");
  assert.equal(mutate.mock.callCount(), 1, "observing the other operation never resubmits deletion");
});

test("a reused task name cannot delete a different task", async (t) => {
  const root = await mkdtemp(`${process.env.TMPDIR ?? "/tmp"}/zp-id-`);
  t.after(() => rm(root, { recursive: true, force: true }));
  const zootree = new Zootree();
  t.mock.method(zootree, "info", async () => ({ name: "calm-fox", title: "New", description: "", status: "canceled" as const, created_at: "new", workspace_dir: root, branch: "new", repos: [] }));
  const mutate = t.mock.method(zootree, "mutate", async () => { throw new Error("must not mutate"); });
  const board = new BoardService(zootree, new State(join(root, "board.json")));
  const result = await board.act({ kind: "delete", name: "calm-fox", createdAt: "old" }, {} as PluginHandlerContext["paseo"]);
  assert.equal(result.state, "error");
  assert.equal(mutate.mock.callCount(), 0);
});

test("workspace details from Zootree 0.2.6 retain the latest reopen time", async (t) => {
  const root = await mkdtemp(`${process.env.TMPDIR ?? "/tmp"}/zp-info-`);
  const config = join(root, "config.toml");
  const server = createServer((request, response) => {
    response.end(JSON.stringify(request.url === "/status" ? {
      version: "0.2.6", protocol_version: 1, min_compatible_protocol_version: 1, started_at: "2026-12-04T00:00:00Z",
      capabilities: ["read_api", "operations", "branch_switch_confirmation", "archived_workspace_cleanup"],
    } : {
      name: "done-task", title: "Delete", description: "", status: "done", created_at: "2026-12-04T00:00:00Z",
      workspace_dir: join(root, "gone"), branch: "zootree/done-task", repos: [],
      events: [
        { action: "reopened", timestamp: "2026-12-05T00:00:00Z" },
        { action: "reopened", timestamp: "2026-12-06T00:00:00Z" },
        { action: "done", timestamp: "2026-12-07T00:00:00Z" },
      ],
    }));
  });
  t.after(async () => { server.close(); await rm(root, { recursive: true, force: true }); });
  if (process.platform === "win32") server.listen(0, "127.0.0.1");
  else server.listen(join(root, "s"));
  await once(server, "listening");
  const address = server.address()!;
  const endpoint = typeof address === "string" ? address : `127.0.0.1:${address.port}`;
  await mkdir(join(root, "daemon"));
  await writeFile(join(root, "daemon", "v0.2.json"), JSON.stringify({ endpoint, token: "fixture", protocol_version: 1 }));
  const zootree = new Zootree();
  t.mock.method(zootree, "diagnose", async () => ({ path: "/fixture/zootree", config, version: "0.2.6", error: null }));
  assert.equal((await zootree.info("done-task")).reopened_at, "2026-12-06T00:00:00Z");
});

test("a task that reopened during cleanup does not proceed to Paseo or record deletion", async (t) => {
  const root = await mkdtemp(`${process.env.TMPDIR ?? "/tmp"}/zp-dd-race-`);
  t.after(() => rm(root, { recursive: true, force: true }));
  const zootree = new Zootree(), state = new State(join(root, "board.json"));
  const task: Detail = { name: "done-task", title: "Delete", description: "", status: "done", created_at: "2026-12-04T00:00:00Z", workspace_dir: join(root, "gone"), branch: "zootree/done-task", repos: [] };
  state.update((value) => { value.tasks[task.name] = { createdAt: task.created_at, workspaceId: "fixture" }; });
  const board = new BoardService(zootree, state);
  const projects = t.mock.fn(async () => ({ projects: [] }));
  const paseo = { projects: { list: projects }, workspaces: { ref: () => null } } as unknown as PluginHandlerContext["paseo"];
  t.mock.method(zootree, "info", async () => ({ ...task }));
  t.mock.method(zootree, "supports", async () => true);
  const mutate = t.mock.method(zootree, "mutate", async () => {
    task.reopened_at = "2026-12-07T00:00:00Z";
    return { id: "cleanup", workspace: task.name, status: "succeeded", output: [], error: null, canceled: null };
  });
  const input = { kind: "delete", name: task.name, createdAt: task.created_at } satisfies Action;
  assert.deepEqual(await board.act(input, paseo), { state: "error", message: msg("error.taskChanged") });
  assert.equal(mutate.mock.callCount(), 1);
  assert.equal(projects.mock.callCount(), 0);
});

test("deleting a new task cannot observe a still-pending deletion of its old name", async (t) => {
  const root = await mkdtemp(`${process.env.TMPDIR ?? "/tmp"}/zp-dd-reuse-`);
  t.after(() => rm(root, { recursive: true, force: true }));
  const zootree = new Zootree(), state = new State(join(root, "board.json"));
  const input = { kind: "delete", name: "done-task", createdAt: "2026-12-07T00:00:00Z" } satisfies Action;
  const old = { id: randomUUID(), input: { ...input, createdAt: "2026-12-04T00:00:00Z" }, operationId: "old-prune" };
  state.update((value) => { value.operations.push(old); });
  t.mock.method(zootree, "wait", async () => new Promise<never>(() => {}));
  const board = new BoardService(zootree, state);
  const id = randomUUID();
  const result = board.submit(id, input, {} as PluginHandlerContext["paseo"]);
  assert.equal(result.id, id);
  assert.deepEqual(result.input, input);
  assert.deepEqual(result.result, { state: "error", message: msg("error.taskBusy") });
});

test("an archived task blocks only repositories whose worktree paths remain", async (t) => {
  const root = await mkdtemp(`${process.env.TMPDIR ?? "/tmp"}/zp-ref-`);
  t.after(() => rm(root, { recursive: true, force: true }));
  const workspace = join(root, "task");
  await mkdir(join(workspace, "api"), { recursive: true });
  const zootree = new Zootree();
  t.mock.method(zootree, "diagnose", async () => ({ path: "/fixture/zootree", config: "/fixture/config.toml", version: "0.2.5", error: null }));
  t.mock.method(zootree, "list", async () => [{
    name: "calm-fox", title: "Partly cleaned", created_at: "2026-12-04T00:00:00Z", status: "canceled" as const,
    workspace_dir: workspace, branch: "zootree/calm-fox", repos: [{ name: "app", target_branch: "main" }, { name: "api", target_branch: "main" }],
  }]);
  t.mock.method(zootree, "repos", async () => [
    { name: "app", path: join(root, "app"), default_target_branch: null },
    { name: "api", path: join(root, "api"), default_target_branch: null },
  ]);
  const mutate = t.mock.method<Zootree, "mutate", Zootree["mutate"]>(zootree, "mutate", async (path, _body, _accepted, _dispatching, method) => {
    assert.equal(path, "/repos/app"); assert.equal(method, "DELETE");
    return { id: "remove-id", workspace: "repo:app", status: "succeeded", output: [], error: null, canceled: null };
  });
  const board = new BoardService(zootree, new State(join(root, "board.json")));
  const snapshot = await board.snapshot();
  assert.deepEqual(snapshot.repos[0].blockedBy, []);
  assert.deepEqual(snapshot.repos[1].blockedBy, ["Partly cleaned（calm-fox）"]);
  await board.manageRepo({ kind: "remove", name: "app" });
  await assert.rejects(board.manageRepo({ kind: "remove", name: "api" }), errorMatches(/占用/));
  assert.equal(mutate.mock.callCount(), 1);
});
