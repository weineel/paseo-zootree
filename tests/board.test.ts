import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { Action } from "../shared/rpc.ts";
import { BoardService } from "../server/board.ts";
import { State } from "../server/state.ts";
import { exec } from "../server/zootree.ts";

const binary = process.env.ZOOTREE_TEST_BIN;

test("real Zootree lifecycle and retryable Paseo steps", { skip: !binary }, async (t) => {
  const root = await realpath(await mkdtemp("/tmp/zp-test-"));
  const previousHome = process.env.HOME;
  const previousBinary = process.env.ZOOTREE_PASEO_BIN;
  process.env.HOME = root;
  process.env.ZOOTREE_PASEO_BIN = binary;
  const zt = (...args: string[]) => exec(binary!, args);
  t.after(async () => {
    await zt("daemon", "stop").catch(() => {});
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    if (previousBinary === undefined) delete process.env.ZOOTREE_PASEO_BIN;
    else process.env.ZOOTREE_PASEO_BIN = previousBinary;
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
  let launchFails = true;
  let archiveFails = true;
  let openCount = 0;
  let launchCount = 0;
  let archiveCount = 0;
  let active = false;
  const workspace = {
    id: "workspace-1",
    async refresh() { return active ? { archivingAt: null } : null; },
    async archive() {
      archiveCount++;
      if (archiveFails) throw new Error("Paseo archive unavailable");
      active = false;
      return { error: null };
    },
    agents: {
      async create(input: { prompt: string; title: string; config: { provider: string }; idempotencyKey: string }) {
        launchCount++;
        assert.equal(input.config.provider, "codex/model-a");
        assert.equal(input.title, "Multi-repo");
        assert.equal(input.prompt, "Multi-repo\n\nFixture details");
        assert.ok(input.idempotencyKey);
        if (launchFails) throw new Error("Provider unavailable");
        return { id: "agent-1" };
      },
    },
  };
  const paseo = {
    providers: {
      async listAvailable() { return { providers: [{ provider: "codex", available: true }] }; },
      async listModels() { return { models: [{ id: "model-b" }, { id: "model-a", isDefault: true }] }; },
    },
    workspaces: {
      ref() { return workspace; },
      async open() {
        openCount++;
        if (openFails) throw new Error("Paseo open unavailable");
        active = true;
        return workspace;
      },
    },
  } as unknown as PluginHandlerContext["paseo"];
  const act = (input: Action) => board.act(input, paseo);
  assert.equal((await act({ kind: "save-backlog", title: "Draft", description: "Fixture details" })).state, "ok");
  const [draft] = (await board.snapshot()).backlog;
  const revised = await act({ kind: "save-backlog", id: draft.id, title: "Multi-repo", description: draft.description });
  assert.equal(revised.state, "ok");
  const create = {
    kind: "create", id: draft.id, fromBacklog: true, title: "Multi-repo", description: draft.description,
    repos: [{ name: "r-a", target_branch: "target" }, { name: "r-b", target_branch: "main" }],
  } satisfies Action;
  assert.equal((await act(create)).state, "ok");
  assert.equal((await act(create)).state, "ok");
  const snapshot = await board.snapshot();
  assert.equal(snapshot.diagnostics.version, "0.2.3");
  assert.equal(snapshot.backlog.length, 0);
  assert.equal(snapshot.workspaces.length, 1);
  const [task] = snapshot.workspaces;
  const target = { name: task.name, createdAt: task.created_at };
  assert.equal(task.status, "pending");

  const started = await act({ kind: "start", ...target, provider: "codex" });
  assert.equal(started.state, "error");
  assert.equal((await board.snapshot()).workspaces[0].followUp, "launch");
  const [first, second] = ["r-a", "r-b"].map((repo) => join(task.workspace_dir, repo));
  assert.equal(await git(first, "rev-parse", "HEAD"), await git(repos[0], "rev-parse", "target"));
  assert.equal(await git(second, "rev-parse", "HEAD"), await git(repos[1], "rev-parse", "main"));

  openFails = false;
  board = new BoardService(undefined, state);
  assert.equal((await act({ kind: "retry", ...target })).state, "error");
  assert.equal(openCount, 2);
  launchFails = false;
  assert.deepEqual(await act({ kind: "retry", ...target }), { state: "ok", workspaceId: workspace.id, agentId: "agent-1" });
  assert.equal((await act({ kind: "open", ...target })).state, "ok");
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
  assert.equal((await act({ kind: "retry", ...target })).state, "ok");
  assert.equal(archiveCount, 2);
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

  assert.equal((await act({ ...create, id: randomUUID(), fromBacklog: false })).state, "ok");
});
