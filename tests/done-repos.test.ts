import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { action, type Action } from "../shared/rpc.ts";
import { BoardService } from "../server/board.ts";
import { State } from "../server/state.ts";
import { exec, ZootreeError } from "../server/zootree.ts";

const binary = process.env.ZOOTREE_TEST_BIN;

test("completed tasks can be deleted with or without a retained worktree", { skip: !binary }, async (t) => {
  const root = await realpath(await mkdtemp(`${process.env.TMPDIR ?? "/tmp"}/zp-dd-`));
  const previous = { HOME: process.env.HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, PASEO_ZOOTREE_BIN: process.env.PASEO_ZOOTREE_BIN };
  process.env.HOME = root;
  process.env.XDG_CONFIG_HOME = join(root, ".config");
  process.env.PASEO_ZOOTREE_BIN = binary;
  const zt = (...args: string[]) => exec(binary!, args);
  t.after(async () => {
    await zt("daemon", "stop").catch(() => {});
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    await rm(root, { recursive: true, force: true });
  });

  const repo = join(root, "source");
  const git = async (...args: string[]) => (await exec("git", ["-C", repo, ...args])).stdout.trim();
  await mkdir(repo);
  await git("init", "-b", "main");
  await git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", "commit", "--allow-empty", "-m", "Initial");
  await zt("repo", "add", repo, "--name", "app");
  const board = new BoardService(undefined, new State(join(root, "board.json")));
  const sourceHead = await git("rev-parse", "main");

  for (const { name, clean } of [{ name: "done-clean", clean: true }, { name: "done-retained", clean: false }]) {
    await t.test(name, async () => {
      await zt("create", "--name", name, "--title", name, "--description", "Deletion fixture", "--repos", "app:main");
      await zt("start", name, "--no-multiplexer");
      const task = await board.zootree.info(name);
      const target = { name, createdAt: task.created_at };
      let active = true, failArchive = true;
      const ref = {
        id: `paseo-${name}`,
        current: () => ({ title: name }),
        async refresh() { return active ? { workspaceDirectory: task.workspace_dir, archivingAt: null } : null; },
        async archive() {
          if (failArchive) return { error: "Paseo archive unavailable" };
          active = false;
          return { error: null };
        },
      };
      const paseo = {
        projects: { async list() { return { projects: [] }; } },
        workspaces: { async open() { return ref; }, ref() { return ref; } },
      } as unknown as PluginHandlerContext["paseo"];
      if (!clean) assert.equal((await board.act({ kind: "open", ...target }, paseo)).state, "ok");
      assert.equal((await board.act({ kind: "done", ...target, strategy: "squash", clean, force: false, push: false, repos: [] }, paseo)).state, "ok");
      const request = { kind: "delete", ...target } satisfies Action;
      if (clean) {
        await assert.rejects(stat(task.workspace_dir), { code: "ENOENT" });
        assert.deepEqual(await board.act(request, paseo), { state: "ok" });
      } else {
        const file = join(task.workspace_dir, "app", "draft.txt");
        await writeFile(file, "uncommitted work");
        const confirmation = await board.act(request, paseo);
        assert.equal(confirmation.state, "uncommitted", JSON.stringify(confirmation));
        assert.equal(await readFile(file, "utf8"), "uncommitted work");
        assert.equal((await board.zootree.info(name)).status, "done");
        const blocked = await board.act({ ...request, changes: confirmation.changes }, paseo);
        assert.equal(blocked.state, "error");
        assert.equal((await board.zootree.info(name)).status, "done", "keep the task while Paseo cleanup can be retried");
        await assert.rejects(stat(task.workspace_dir), { code: "ENOENT" });
        // Reopening outside Paseo keeps the task identity but creates new worktree registrations.
        await zt("reopen", name, "--no-multiplexer");
        const reopened = await board.zootree.info(name);
        assert.equal(reopened.created_at, task.created_at);
        assert.ok(reopened.reopened_at);
        assert.equal((await board.act({ kind: "done", ...target, strategy: "squash", clean: false, force: false, push: false, repos: [] }, paseo)).state, "ok");
        await rm(task.workspace_dir, { recursive: true });
        assert.ok((await git("worktree", "list", "--porcelain")).includes(task.workspace_dir));

        failArchive = false;
        const id = randomUUID();
        board.submit(id, request, paseo);
        const result = async () => (await board.snapshot()).operations.find((job) => job.id === id)?.result;
        let outcome = await result();
        for (let attempt = 0; !outcome && attempt < 100; attempt++) {
          await new Promise((resolve) => setTimeout(resolve, 50));
          outcome = await result();
        }
        assert.deepEqual(outcome, { state: "ok" });
        assert.equal(active, false);
      }
      await assert.rejects(board.zootree.info(name), (error) => error instanceof ZootreeError && error.detail.code === "not_found");
      await assert.rejects(stat(task.workspace_dir), { code: "ENOENT" });
      assert.ok(!(await git("worktree", "list", "--porcelain")).includes(task.workspace_dir));
      assert.equal(await git("rev-parse", "main"), sourceHead);
      assert.equal(await git("rev-parse", task.branch), sourceHead);
    });
  }
});

test("real completion scopes merge and push while preserving whole-task cleanup and archive retry", { skip: !binary }, async (t) => {
  const root = await realpath(await mkdtemp(`${process.env.TMPDIR ?? "/tmp"}/zp-dr-`));
  const previous = { HOME: process.env.HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, PASEO_ZOOTREE_BIN: process.env.PASEO_ZOOTREE_BIN };
  process.env.HOME = root;
  process.env.XDG_CONFIG_HOME = join(root, ".config");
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

  const repos = [join(root, "r-a"), join(root, "r-b")];
  const remotes = repos.map((repo) => `${repo}.git`);
  for (const [index, repo] of repos.entries()) {
    await mkdir(repo);
    await git(repo, "init", "-b", "main");
    await git(repo, "config", "user.email", "fixture@example.invalid");
    await git(repo, "config", "user.name", "Fixture");
    await git(repo, "config", "commit.gpgsign", "false");
    await git(repo, "commit", "--allow-empty", "-m", "Initial");
    await git(repo, "branch", "target");
    await exec("git", ["clone", "--bare", repo, remotes[index]]);
    await git(repo, "remote", "add", "origin", remotes[index]);
    await zt("repo", "add", repo, "--name", index ? "r-b" : "r-a", "--default-target-branch", "main");
  }
  const board = new BoardService(undefined, new State(join(root, "board.json")));
  const cases = [
    { name: "selected-clean", repos: ["r-a"], clean: true },
    { name: "selected-keep", repos: ["r-a"], clean: false },
    { name: "empty-clean", repos: [], clean: true },
    { name: "empty-keep", repos: [], clean: false },
    { name: "legacy-all", repos: undefined, clean: true },
  ];
  for (const entry of cases) await t.test(entry.name, async () => {
    await git(repos[0], "switch", "main");
    await zt("create", "--title", entry.name, "--description", "Completion fixture", "--name", entry.name,
      "--branch", `test/${entry.name}`, "--repos", "r-a:target,r-b:main");
    await zt("start", entry.name, "--no-multiplexer");
    const task = await board.zootree.info(entry.name);
    const target = { name: task.name, createdAt: task.created_at };
    const worktrees = ["r-a", "r-b"].map((repo) => join(task.workspace_dir, repo));
    const before = await Promise.all(repos.map((repo, index) => git(repo, "rev-parse", index ? "main" : "target")));
    const remoteBefore = await Promise.all(remotes.map((repo, index) => git(repo, "rev-parse", index ? "main" : "target")));
    for (const worktree of worktrees) {
      await writeFile(join(worktree, `${entry.name}.txt`), entry.name);
      await git(worktree, "add", ".");
      await git(worktree, "commit", "-m", `Changes for ${entry.name}`);
    }
    let active = true, archiveFails = true, archiveCount = 0;
    const ref = {
      id: "paseo-completion-fixture",
      current() { return { title: entry.name }; },
      async refresh() { return active ? { workspaceDirectory: task.workspace_dir, archivingAt: null } : null; },
      async archive() { archiveCount++; if (archiveFails) throw new Error("Archive unavailable"); active = false; return { error: null }; },
    };
    const paseo = { projects: { async list() { return { projects: [] }; } }, workspaces: { async open() { return ref; }, ref() { return ref; } } } as unknown as PluginHandlerContext["paseo"];
    const done = action.parse({
      kind: "done", ...target, strategy: "squash", clean: entry.clean, force: false, push: true,
      ...(entry.repos === undefined ? {} : { repos: entry.repos }),
    });
    if (done.kind !== "done") throw new Error("Expected a completion action");
    if (entry.name === "selected-clean") {
      assert.equal((await board.act({ kind: "open", ...target }, paseo)).state, "ok");
      // Cleanup must still protect dirty worktrees outside the selected merge scope.
      const dirty = join(worktrees[1], "uncommitted.txt");
      await writeFile(dirty, "keep until explicitly handled");
      assert.equal((await board.act(done, paseo)).state, "error");
      assert.equal(await git(repos[0], "rev-parse", "target"), before[0]);
      assert.equal((await board.zootree.info(task.name)).status, "in_progress");
      await rm(dirty);
    }
    let result = await board.act(done, paseo);
    if (entry.repos === undefined || entry.repos.length) {
      assert.equal(result.state, "switches");
      if (result.state !== "switches") return;
      assert.deepEqual(result.switches.map((item) => item.repo), ["r-a"]);
      result = await board.act({ ...done, switches: result.switches }, paseo);
    }
    assert.equal(result.state, entry.name === "selected-clean" ? "error" : "ok");
    assert.equal((await board.zootree.info(task.name)).status, "done");
    for (const [index, repo] of repos.entries()) {
      const selected = entry.repos === undefined || entry.repos.includes(index ? "r-b" : "r-a");
      const branch = index ? "main" : "target";
      const after = await git(repo, "rev-parse", branch);
      const remoteAfter = await git(remotes[index], "rev-parse", branch);
      if (selected) {
        assert.notEqual(after, before[index]);
        assert.equal(remoteAfter, after);
        assert.equal(await git(repo, "show", `${branch}:${entry.name}.txt`), entry.name);
      } else {
        assert.equal(after, before[index]);
        assert.equal(remoteAfter, remoteBefore[index]);
      }
      if (entry.clean) await assert.rejects(stat(worktrees[index]), { code: "ENOENT" });
      else assert.ok((await stat(worktrees[index])).isDirectory());
    }
    if (entry.repos?.length === 0) assert.equal(await git(repos[0], "branch", "--show-current"), "main");
    if (entry.name === "selected-clean") {
      const merged = await git(repos[0], "rev-parse", "target");
      archiveFails = false;
      assert.equal((await board.act({ kind: "retry", ...target }, paseo)).state, "ok");
      assert.equal(archiveCount, 2);
      assert.equal(active, false);
      assert.equal(await git(repos[0], "rev-parse", "target"), merged);
    }
  });
});

test("old cancellation evidence reaches real Zootree and its backup reaches the board", { skip: !binary }, async (t) => {
  const root = await realpath(await mkdtemp(`${process.env.TMPDIR ?? "/tmp"}/zp-recover-`));
  const previous = { HOME: process.env.HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, PASEO_ZOOTREE_BIN: process.env.PASEO_ZOOTREE_BIN };
  process.env.HOME = root;
  process.env.XDG_CONFIG_HOME = join(root, ".config");
  process.env.PASEO_ZOOTREE_BIN = binary;
  const zt = (...args: string[]) => exec(binary!, args);
  t.after(async () => {
    await zt("daemon", "stop").catch(() => {});
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    await rm(root, { recursive: true, force: true });
  });

  const source = join(root, "source");
  await mkdir(source);
  const git = (...args: string[]) => exec("git", ["-C", source, ...args]);
  await git("init", "-b", "main");
  await git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", "commit", "--allow-empty", "-m", "Initial");
  await zt("repo", "add", source, "--name", "app", "--default-target-branch", "main");
  await zt("create", "--title", "Recover cancellation", "--description", "Fixture", "--name", "recover",
    "--branch", "test/recover", "--repos", "app:main");
  await zt("start", "recover", "--no-multiplexer");

  const state = new State(join(root, "board.json")), board = new BoardService(undefined, state);
  const task = await board.zootree.info("recover");
  const worktree = join(task.workspace_dir, "app"), held = join(root, "held");
  await writeFile(join(worktree, "keep-me"), "remaining files");
  await rename(worktree, held);
  await git("worktree", "remove", "--force", worktree);
  await rename(held, worktree);
  const id = "983d4b42-dd62-45d4-97a1-745cc938768e";
  const input = { kind: "cancel", clean: true, name: task.name, createdAt: task.created_at } as const;
  state.update((data) => data.operations.push({
    id, input, result: { state: "error",
      message: `git command failed:\n  command: git -C ${source} worktree remove --force ${worktree}\n  error: error: failed to delete '${worktree}': Directory not empty` },
  }));

  await assert.rejects(exec("git", ["-C", worktree, "status", "--porcelain", "-z", "--untracked-files=all"]), (error: Error & { stderr?: string }) => {
    assert.match(error.stderr ?? "", /fatal: not a git repository/);
    state.update((data) => data.operations.push({
      id: "aab593e1-b3db-4071-954d-2ad3743937f0", input,
      result: { state: "error", message: `git command failed:\n  command: git -C ${worktree} status --porcelain -z --untracked-files=all\n  error: ${error.stderr?.trim()}` },
    }));
    return true;
  });
  const snapshot = await board.snapshot();
  assert.equal(snapshot.workspaces[0].cleanup_pending, "cancel");
  const paseo = {} as PluginHandlerContext["paseo"];
  const result = await board.act({ ...input, continueCleanup: id }, paseo);
  assert.equal(result.state, "ok", JSON.stringify(result));
  if (result.state !== "ok") return;
  const backup = result.warnings?.find((line): line is import("../shared/messages.ts").LocalizedMessage => typeof line === "object" && line.key === "cleanup.backupPath")
    ?.values?.path;
  assert.equal(typeof backup, "string");
  if (typeof backup !== "string") return;
  assert.equal(await readFile(join(backup, "keep-me"), "utf8"), "remaining files");
  assert.equal((await board.zootree.info(task.name)).status, "canceled");
  await assert.rejects(stat(task.workspace_dir), { code: "ENOENT" });
});
