import { messageText } from "./message-text.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { test } from "node:test";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { Action } from "../shared/rpc.ts";
import { BoardService } from "../server/board.ts";
import { State } from "../server/state.ts";
import { exec, OperationPending, Zootree, ZootreeError } from "../server/zootree.ts";

const binary = process.env.ZOOTREE_TEST_BIN;

test("Backlog creation times survive edits and service restarts", { skip: !binary }, async (t) => {
  const root = await realpath(await mkdtemp(`${process.env.TMPDIR ?? "/tmp"}/zp-created-`));
  const previous = { HOME: process.env.HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, PASEO_ZOOTREE_BIN: process.env.PASEO_ZOOTREE_BIN };
  process.env.HOME = root;
  process.env.XDG_CONFIG_HOME = join(root, ".config");
  process.env.PASEO_ZOOTREE_BIN = binary;
  t.after(async () => {
    await exec(binary!, ["daemon", "stop"]).catch(() => {});
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    await rm(root, { recursive: true, force: true });
  });
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2030-01-01T00:00:00Z") });
  const state = new State(join(root, "board.json")), paseo = {} as PluginHandlerContext["paseo"];
  let board = new BoardService(undefined, state);
  assert.equal((await board.act({ kind: "save-backlog", title: "First", description: "" }, paseo)).state, "ok");
  const first = (await board.snapshot()).backlog.find((draft) => draft.title === "First")!;
  assert.equal(first.created_at, "2030-01-01T00:00:00.000Z");
  t.mock.timers.setTime(Date.parse("2030-01-02T00:00:00Z"));
  assert.equal((await board.act({ kind: "save-backlog", title: "Second", description: "" }, paseo)).state, "ok");
  board = new BoardService(undefined, new State(join(root, "board.json")));
  t.mock.timers.setTime(Date.parse("2030-01-03T00:00:00Z"));
  assert.equal((await board.act({ kind: "save-backlog", id: first.id, title: "First edited", description: "Changed" }, paseo)).state, "ok");
  board = new BoardService(undefined, new State(join(root, "board.json")));
  const drafts = (await board.snapshot()).backlog;
  assert.equal(drafts.find((draft) => draft.id === first.id)?.created_at, "2030-01-01T00:00:00.000Z");
  assert.equal(drafts.find((draft) => draft.title === "Second")?.created_at, "2030-01-02T00:00:00.000Z");
});

test("an unnamed creation resumes a known operation and never resends an uncertain request", async (t) => {
  const root = await mkdtemp(`${process.env.TMPDIR ?? "/tmp"}/zp-create-`);
  t.after(() => rm(root, { recursive: true, force: true }));
  const state = new State(join(root, "board.json"));
  const paseo = {} as PluginHandlerContext["paseo"];
  const zootree = new Zootree();
  const input = {
    kind: "create", id: randomUUID(), fromBacklog: false, title: "Test", description: "",
    repos: [{ name: "fixture", target_branch: "main" }],
  } satisfies Action;
  const jobId = "operation-fixture";
  let uncertain = true;
  const send = t.mock.method<Zootree, "mutate", Zootree["mutate"]>(zootree, "mutate", async (_path, body, accepted, dispatching) => {
    assert.ok(!("name" in body));
    dispatching?.();
    if (uncertain) throw new Error("connection closed before acceptance was returned");
    accepted?.(jobId);
    throw new OperationPending(jobId, "temporarily unreachable");
  });
  const list = t.mock.method<Zootree, "list", Zootree["list"]>(zootree, "list", async () => []);
  let board = new BoardService(zootree, state);
  assert.equal((await board.act(input, paseo)).state, "error");
  board = new BoardService(zootree, state);
  const replayed = await board.act(input, paseo);
  assert.equal(replayed.state, "error");
  assert.match(messageText(replayed.message), /可能已被 Zootree 接受/);
  assert.equal(send.mock.callCount(), 1);

  uncertain = false;
  const second = { ...input, id: randomUUID() };
  assert.equal((await board.act(second, paseo)).state, "running");
  assert.deepEqual(state.read().creations[second.id], { status: "accepted", operationId: jobId });
  const wait = t.mock.method<Zootree, "wait", Zootree["wait"]>(zootree, "wait", async (id) => {
    assert.equal(id, jobId);
    return { id: jobId, workspace: "tall-dawn", status: "succeeded", error: null, output: [], canceled: null };
  });
  board = new BoardService(zootree, state);
  assert.equal((await board.act(second, paseo)).state, "ok");
  assert.equal((await board.act(second, paseo)).state, "ok");
  assert.equal(wait.mock.callCount(), 1);
  assert.equal(send.mock.callCount(), 2);
  assert.deepEqual(state.read().creations[second.id], { status: "created", name: "tall-dawn" });

  const third = { ...input, id: randomUUID() };
  send.mock.mockImplementationOnce(async (_path, _body, _accepted, dispatching) => {
    dispatching?.();
    throw new ZootreeError({ code: "bad_request", message: "Known rejection" });
  });
  assert.equal((await board.act(third, paseo)).state, "error");
  assert.equal(state.read().creations[third.id], undefined);
  assert.equal((await board.act(third, paseo)).state, "running");
  wait.mock.mockImplementationOnce(async () => {
    const error = { code: "operation_failed", message: "Template write failed" };
    throw new ZootreeError(error, {
      id: jobId, workspace: "calm-fox", status: "failed", error, output: [], canceled: null,
    });
  });
  list.mock.mockImplementationOnce(async () => [{
    name: "calm-fox", title: input.title, status: "pending", workspace_dir: "/fixture/calm-fox",
    branch: "zootree/calm-fox", repos: input.repos, created_at: new Date().toISOString(),
  }]);
  const partial = await board.act(third, paseo);
  assert.equal(partial.state, "error");
  assert.match(messageText(partial.message), /核对已存在的工作区 calm-fox/);
  assert.deepEqual(state.read().creations[third.id], { status: "accepted", operationId: jobId });
});

test("real Zootree lifecycle and retryable Paseo steps", { skip: !binary }, async (t) => {
  const root = await realpath(await mkdtemp(`${process.env.TMPDIR ?? "/tmp"}/zp-test-`));
  const previousHome = process.env.HOME;
  const previousBinary = process.env.PASEO_ZOOTREE_BIN;
  const previousPath = process.env.PATH;
  process.env.HOME = root;
  process.env.PASEO_ZOOTREE_BIN = binary;
  const zt = (...args: string[]) => exec(binary!, args);
  t.after(async () => {
    await zt("daemon", "stop").catch(() => {});
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    if (previousBinary === undefined) delete process.env.PASEO_ZOOTREE_BIN;
    else process.env.PASEO_ZOOTREE_BIN = previousBinary;
    if (previousPath === undefined) delete process.env.PATH;
    else process.env.PATH = previousPath;
    await rm(root, { recursive: true, force: true });
  });

  const git = async (path: string, ...args: string[]) => (await exec("git", ["-C", path, ...args])).stdout.trim();
  const repos = [join(root, "r-a"), join(root, "r-b")];
  for (const [index, path] of repos.entries()) {
    await mkdir(path);
    await git(path, "init", "-b", "main");
    await git(path, "config", "user.email", "fixture@example.invalid");
    await git(path, "config", "user.name", "Fixture");
    await git(path, "config", "commit.gpgsign", "false");
    await git(path, "commit", "--allow-empty", "-m", "Main");
    await git(path, "switch", "-c", "target");
    await git(path, "commit", "--allow-empty", "-m", "Target");
    await git(path, "switch", "main");
    await zt("repo", "add", path, "--name", index ? "r-b" : "r-a", "--default-target-branch", "main");
  }

  const state = new State(join(root, "board.json"));
  let board = new BoardService(undefined, state);
  let openFails = true;
  let titleFails = true;
  let launchFails = true;
  let archiveFails = true;
  let leaveActiveOnArchive = false;
  let openCount = 0;
  let launchCount = 0;
  let archiveCount = 0;
  let active = false;
  let activeDirectory = "";
  let workspaceTitle: string | null = null;
  const taskTitle = "feat(PBI-10017): 支持 MCP Apps 渲染";
  const workspace = {
    id: "workspace-1",
    current() { return { title: workspaceTitle }; },
    async setTitle(title: string) {
      if (titleFails) throw new Error("Paseo title service unavailable");
      workspaceTitle = title;
      return { title };
    },
    async refresh() { return active ? { archivingAt: null, workspaceDirectory: activeDirectory } : null; },
    async archive() {
      archiveCount++;
      if (archiveFails) throw new Error("Paseo archive unavailable");
      if (!leaveActiveOnArchive) active = false;
      return { error: null };
    },
    agents: {
      async create(input: { prompt: string; title: string; config: { provider: string }; idempotencyKey: string }) {
        launchCount++;
        assert.equal(input.config.provider, "codex/model-a");
        assert.equal(input.title, taskTitle);
        assert.equal(input.prompt, `${taskTitle}\n\nFixture details`);
        assert.ok(input.idempotencyKey);
        if (launchFails) throw new Error("Provider unavailable");
        return { id: "agent-1" };
      },
    },
  };
  const paseo = {
    projects: { async list() { return { projects: [] }; } },
    providers: {
      async listAvailable() { return { providers: [{ provider: "codex", available: true }] }; },
      async listModels() { return { models: [{ id: "model-b" }, { id: "model-a", isDefault: true }] }; },
    },
    workspaces: {
      ref() { return workspace; },
      async open(directory: string) {
        openCount++;
        if (openFails) throw new Error("Paseo open unavailable");
        active = true;
        activeDirectory = directory;
        return workspace;
      },
    },
  } as unknown as PluginHandlerContext["paseo"];
  const act = (input: Action) => board.act(input, paseo);
  assert.equal((await act({ kind: "save-backlog", title: "Draft", description: "Fixture details" })).state, "ok");
  const [draft] = (await board.snapshot()).backlog;
  const revised = await act({ kind: "save-backlog", id: draft.id, title: taskTitle, description: draft.description });
  assert.equal(revised.state, "ok");
  const create = {
    kind: "create", id: draft.id, fromBacklog: true, title: taskTitle, description: draft.description,
    repos: [{ name: "r-a", target_branch: "target" }, { name: "r-b", target_branch: "main" }],
  } satisfies Action;
  assert.equal((await act(create)).state, "ok");
  board = new BoardService(undefined, state);
  assert.equal((await act(create)).state, "ok");
  const snapshot = await board.snapshot();
  assert.equal(snapshot.diagnostics.error, null);
  assert.match(snapshot.diagnostics.version!, /^0\.2\.\d+$/);
  assert.equal(snapshot.backlog.length, 0);
  assert.equal(snapshot.workspaces.length, 1);
  const [task] = snapshot.workspaces;
  const target = { name: task.name, createdAt: task.created_at };
  assert.equal(task.status, "pending");
  assert.match(task.name, /^[a-z]+-[a-z]+(?:-\d+)?$/);
  assert.equal(basename(task.workspace_dir), task.name);
  assert.equal(task.branch, `zootree/${task.name}`);
  assert.deepEqual(state.read().creations[draft.id], { status: "created", name: task.name });

  const started = await act({ kind: "start", ...target, provider: "codex" });
  assert.equal(started.state, "error");
  assert.equal((await board.snapshot()).workspaces[0].followUp, "launch");
  const [first, second] = ["r-a", "r-b"].map((repo) => join(task.workspace_dir, repo));
  assert.equal(await git(first, "rev-parse", "HEAD"), await git(repos[0], "rev-parse", "target"));
  assert.equal(await git(second, "rev-parse", "HEAD"), await git(repos[1], "rev-parse", "main"));

  openFails = false;
  board = new BoardService(undefined, state);
  assert.equal((await act({ kind: "retry", ...target })).state, "error");
  assert.equal(launchCount, 0);
  assert.equal(openCount, 2);
  titleFails = false;
  assert.equal((await act({ kind: "retry", ...target })).state, "error");
  assert.equal(workspaceTitle, taskTitle);
  launchFails = false;
  assert.deepEqual(await act({ kind: "retry", ...target }), {
    state: "ok", workspaceId: workspace.id, agentId: "agent-1", warnings: [{ key: "error.projectNameFailed", details: [{ key: "error.projectMissing" }] }],
  });
  workspaceTitle = "手动修改的工作区名";
  assert.equal((await act({ kind: "open", ...target })).state, "ok");
  assert.equal(workspaceTitle, "手动修改的工作区名");
  assert.equal(openCount, 2);
  assert.equal(launchCount, 2);
  assert.equal((await act({ kind: "review", ...target, value: true })).state, "ok");
  board = new BoardService(undefined, state);
  assert.equal((await board.snapshot()).workspaces[0].inReview, true);

  await writeFile(join(first, "input.txt"), "fixture");
  await git(first, "add", "input.txt");
  await git(first, "commit", "-m", "Task code");
  const done = { kind: "done", ...target, clean: true, strategy: "squash", push: false, force: false } satisfies Action;
  const keep = { ...done, clean: false };
  const keepAsk = await act(keep);
  assert.equal(keepAsk.state, "switches");
  if (keepAsk.state !== "switches") return;
  assert.equal((await act({ ...keep, switches: keepAsk.switches })).state, "ok");
  assert.ok((await stat(first)).isDirectory());
  assert.equal((await act({ kind: "reopen", ...target })).state, "ok");
  assert.equal(openCount, 2);
  await git(repos[0], "switch", "main");
  await writeFile(join(first, "second.txt"), "after reopen");
  await git(first, "add", "second.txt");
  await git(first, "commit", "-m", "More task code");
  const ask = await act(done);
  assert.equal(ask.state, "switches");
  if (ask.state !== "switches") return;
  assert.deepEqual(ask.switches.map(({ repo, current, target }) => [repo, current, target]), [["r-a", "main", "target"]]);
  assert.equal(await git(repos[0], "branch", "--show-current"), "main");
  assert.equal((await act({ ...done, switches: ask.switches })).state, "error");
  assert.equal(await git(repos[0], "show", "target:input.txt"), "fixture");
  await assert.rejects(stat(task.workspace_dir), { code: "ENOENT" });
  const finished = (await board.snapshot()).workspaces[0];
  assert.equal(finished.status, "done");
  assert.equal(finished.followUp, "archive");
  archiveFails = false;
  leaveActiveOnArchive = true;
  assert.equal((await act({ kind: "retry", ...target })).state, "error");
  assert.equal((await board.snapshot()).workspaces[0].followUp, "archive");
  leaveActiveOnArchive = false;
  assert.equal((await act({ kind: "retry", ...target })).state, "ok");
  assert.equal(archiveCount, 3);
  assert.equal((await board.snapshot()).workspaces[0].followUp, null);
  assert.equal((await act({ kind: "reopen", ...target })).state, "ok");
  assert.equal((await board.snapshot()).workspaces[0].status, "in_progress");
  assert.equal(launchCount, 2);
  assert.equal((await act({ kind: "reopen", ...target })).state, "ok");
  assert.equal(openCount, 3);

  const fromCli = "outside-paseo";
  await zt("create", "--title", "External", "--name", fromCli, "--branch", "test/external", "--repos", "r-a:target");
  const external = async () => (await board.snapshot()).workspaces.find((entry) => entry.name === fromCli)?.status;
  assert.equal(await external(), "pending");
  await zt("cancel", fromCli);
  assert.equal(await external(), "canceled");

  const moved = join(root, "moved");
  await mkdir(moved);
  for (const [index, repo] of ["r-a", "r-b"].entries()) {
    await git(repos[index], "worktree", "move", join(task.workspace_dir, repo), join(moved, repo));
  }
  const workspaceConfig = (await zt("edit", task.name, "--path")).stdout.trim();
  await writeFile(workspaceConfig, (await readFile(workspaceConfig, "utf8"))
    .replace(/^workspace_dir = .+$/m, `workspace_dir = "${moved}"`));
  assert.equal((await act({ kind: "open", ...target })).state, "ok");
  assert.equal(activeDirectory, moved);

  await zt("cancel", task.name);
  await board.snapshot(paseo);
  for (let i = 0; i < 20 && active; i++) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(active, false, "CLI cleanup also reconciles the associated Paseo workspace");

  const repoConfig = join(root, ".config/zootree/repos/r-a.toml");
  const repoContents = await readFile(repoConfig, "utf8");
  await writeFile(repoConfig, repoContents.replace(/^path = .+$/m, 'path = "~/r-a"'));
  assert.ok((await board.branches("r-a")).branches.includes("target"));
  await writeFile(repoConfig, "path =");
  const degraded = await board.snapshot();
  assert.equal(degraded.diagnostics.error, null);
  assert.ok(degraded.reposError);
  assert.ok(degraded.workspaces.some((entry) => entry.name === task.name));
  await writeFile(repoConfig, repoContents);

  const fixture = "cancel-scoped";
  await zt("create", "--title", "Scoped cancel", "--name", fixture, "--branch", "test/scoped",
    "--repos", "r-a:target,r-b:main");
  await zt("start", fixture, "--no-multiplexer");
  const scope = await board.zootree.info(fixture);
  const scopeTarget = { name: fixture, createdAt: scope.created_at };
  const a = join(scope.workspace_dir, "r-a", "extra.txt");
  await writeFile(a, "first revision");
  assert.equal((await act({ kind: "cancel", ...scopeTarget, clean: false })).state, "ok");
  assert.equal(await readFile(a, "utf8"), "first revision");
  const preview = await act({ kind: "reopen", ...scopeTarget, preview: true, overwrite: ["r-a"] });
  assert.equal(preview.state, "preview");
  if (preview.state === "preview") {
    assert.ok(preview.lines.join("\n").includes(join(scope.workspace_dir, "r-a")));
  }
  assert.equal(await readFile(a, "utf8"), "first revision");
  assert.equal((await board.zootree.info(fixture)).status, "canceled");
  archiveFails = true;
  assert.equal((await act({ kind: "reopen", ...scopeTarget })).state, "ok");

  const cap = await board.zootree.supports("scoped_cancel_confirmation");
  const clean = { kind: "cancel", ...scopeTarget, clean: true } satisfies Action;
  const cancelAfterProcessConfirmation = async (input: Extract<Action, { kind: "cancel" }>) => {
    const result = await act(input);
    return result.state === "cleanup-processes" ? act({ ...input, processes: result.processes }) : result;
  };
  const initial = await cancelAfterProcessConfirmation(clean);
  if (cap) {
    assert.equal(initial.state, "uncommitted");
    if (initial.state !== "uncommitted") return;
    assert.deepEqual(initial.changes.map((change) => change.repo), ["r-a"]);
    await writeFile(a, "changed after confirmation");
    await writeFile(join(scope.workspace_dir, "r-b", "later.txt"), "new dirty repository");
    const second = await cancelAfterProcessConfirmation({ ...clean, changes: initial.changes });
    assert.equal(second.state, "uncommitted");
    if (second.state !== "uncommitted") return;
    assert.deepEqual(second.changes.map((change) => change.repo), ["r-a", "r-b"]);
    assert.notEqual(second.changes[0].fingerprint, initial.changes[0].fingerprint);
    assert.equal(await readFile(a, "utf8"), "changed after confirmation");
    assert.equal((await cancelAfterProcessConfirmation({ ...clean, changes: second.changes })).state, "error", "fixture Paseo archive still fails");
    assert.equal((await board.zootree.info(fixture)).status, "canceled");
    for (const repo of repos) assert.ok(!(await git(repo, "worktree", "list", "--porcelain")).includes(scope.workspace_dir));
    assert.equal((await act({ kind: "reopen", ...scopeTarget })).state, "ok", "failed Paseo archive cannot block Git recovery");
    assert.equal((await act({ kind: "cancel", ...scopeTarget, clean: false })).state, "ok");
    await rm(join(scope.workspace_dir, "r-a"), { recursive: true });
    assert.ok((await git(repos[0], "worktree", "list", "--porcelain")).includes(scope.workspace_dir));
    assert.equal((await act({ kind: "reopen", ...scopeTarget })).state, "ok", "reopen clears an exact missing registration");
    assert.ok((await stat(join(scope.workspace_dir, "r-a"))).isDirectory());
  } else {
    assert.equal(initial.state, "error");
    assert.equal(await readFile(a, "utf8"), "first revision");
  }

  const bin = join(root, "hook-bin");
  await mkdir(bin);
  await writeFile(join(bin, "fixture-hook"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  process.env.PATH = bin + ":" + process.env.PATH;
  await writeFile(join(root, ".config/zootree/config.toml"), '[hooks]\npre_cancel = "fixture-hook"\n');
  assert.equal((await act({ kind: "cancel", ...scopeTarget, clean: false })).state, "ok",
    "Paseo's PATH reaches hooks even when an existing daemon did not inherit it");
  assert.equal((await act({ ...create, id: randomUUID(), fromBacklog: false })).state, "ok");
});

test("a busy Workspace exposes the existing Operation instead of a terminal error", { skip: !binary }, async (t) => {
  const root = await realpath(await mkdtemp(`${process.env.TMPDIR ?? "/tmp"}/zp-busy-`));
  const previousEnv = { HOME: process.env.HOME, PASEO_ZOOTREE_BIN: process.env.PASEO_ZOOTREE_BIN };
  process.env.HOME = root;
  process.env.PASEO_ZOOTREE_BIN = binary;
  const zt = (...args: string[]) => exec(binary!, args);
  t.after(async () => {
    await zt("daemon", "stop").catch(() => {});
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(root, { recursive: true, force: true });
  });

  const repo = join(root, "repo");
  await mkdir(repo);
  await exec("git", ["-C", repo, "init", "-b", "main"]);
  await exec("git", ["-C", repo, "-c", "user.email=fixture@example.invalid", "-c", "user.name=Fixture",
    "commit", "--allow-empty", "-m", "Main"]);
  await zt("repo", "add", repo, "--name", "repo", "--default-target-branch", "main");
  await writeFile(join(root, ".config/zootree/config.toml"), '[hooks]\npost_start = "sleep 2"\n');
  await zt("create", "--title", "Busy fixture", "--name", "busy-fixture", "--branch", "test/busy", "--repos", "repo:main");
  const board = new BoardService(undefined, new State(join(root, "board.json")));
  const task = await board.zootree.info("busy-fixture");
  const running = board.zootree.mutate("/workspaces/busy-fixture/start", { no_multiplexer: true });
  t.after(() => running.catch(() => {}));
  await new Promise((resolve) => setTimeout(resolve, 300));
  const result = await board.act({ kind: "cancel", name: task.name, createdAt: task.created_at, clean: false },
    {} as PluginHandlerContext["paseo"]);
  assert.equal(result.state, "running", JSON.stringify(result));
  const id = randomUUID();
  const paseo = {} as PluginHandlerContext["paseo"];
  assert.equal(board.submit(id, { kind: "cancel", name: task.name, createdAt: task.created_at, clean: false }, paseo).id, id);
  await running;
  let seen;
  for (let i = 0; i < 30; i++) {
    const snapshot = await board.snapshot(paseo);
    seen = snapshot.operations.find((operation) => operation.id === id);
    if (seen?.result) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(seen?.result?.state, "observed");
  assert.equal((await board.zootree.info(task.name)).status, "in_progress");
});
