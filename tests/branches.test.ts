import { messageText } from "./message-text.ts";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, realpath, rm } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { BoardService } from "../server/board.ts";
import { State } from "../server/state.ts";
import { exec } from "../server/zootree.ts";

const binary = process.env.ZOOTREE_TEST_BIN;

test("repository branch choices report the current branch and distinguish detached HEAD", { skip: !binary }, async (t) => {
  const root = await realpath(await mkdtemp(`${process.env.TMPDIR ?? "/tmp"}/zp-br-`));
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
  const repo = join(root, "app");
  await mkdir(repo);
  const git = (...args: string[]) => exec("git", ["-C", repo, ...args]);
  await git("init", "-b", "main");
  await git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", "commit", "--allow-empty", "-m", "Initial");
  await exec(binary!, ["repo", "add", repo, "--name", "app", "--default-target-branch", "main"]);
  await git("switch", "-c", "feature/a");
  const board = new BoardService(undefined, new State(join(root, "board.json")));
  assert.deepEqual(await board.branches("app"), { branches: ["feature/a", "main"], currentBranch: "feature/a" });
  await git("switch", "--detach");
  assert.deepEqual(await board.branches("app"), { branches: ["feature/a", "main"], currentBranch: null });

  await t.test("a saved target branch must exist before startup and can be restored for retry", async () => {
    await git("switch", "main");
    await exec(binary!, ["create", "--title", "Saved target", "--description", "Branch fixture", "--name", "saved-target", "--repos", "app:feature/a"]);
    const task = await board.zootree.info("saved-target");
    await git("branch", "-D", "feature/a");
    const ref = { id: "branch-workspace", current: () => ({ title: task.title }), agents: { create: async () => ({ id: "branch-agent" }) } };
    const paseo = {
      providers: {
        listAvailable: async () => ({ providers: [{ provider: "codex", available: true }] }),
        listModels: async () => ({ models: [{ id: "fixture", isDefault: true }] }),
      },
      workspaces: { open: async () => ref },
    } as unknown as PluginHandlerContext["paseo"];
    const start = { kind: "start", name: task.name, createdAt: task.created_at, provider: "codex" } as const;
    const rejected = await board.act(start, paseo);
    assert.equal(rejected.state, "error");
    if (rejected.state === "error") assert.match(messageText(rejected.message), /app.*feature\/a.*恢复/);
    assert.equal((await board.zootree.info(task.name)).status, "pending");
    await git("branch", "feature/a", "main");
    assert.equal((await board.act(start, paseo)).state, "ok");
    const started = await board.zootree.info(task.name);
    assert.equal(started.status, "in_progress");
    assert.equal(started.repos[0].target_branch, "feature/a");
  });
});
