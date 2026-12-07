import { messageText } from "./message-text.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { BoardService } from "../server/board.ts";
import { State } from "../server/state.ts";
import { exec, OperationPending, Zootree, ZootreeError } from "../server/zootree.ts";

const binary = process.env.ZOOTREE_TEST_BIN;
const paseo = {} as PluginHandlerContext["paseo"];

async function fixture(t: TestContext) {
  const root = await realpath(await mkdtemp(`${process.env.TMPDIR ?? "/tmp"}/zp-rs-`));
  const previous = { HOME: process.env.HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, PASEO_ZOOTREE_BIN: process.env.PASEO_ZOOTREE_BIN };
  process.env.HOME = root;
  process.env.XDG_CONFIG_HOME = join(root, ".config");
  process.env.PASEO_ZOOTREE_BIN = binary;
  let fixtureConfigVerified = false;
  t.after(async () => {
    if (fixtureConfigVerified) await exec(binary!, ["daemon", "stop"]).catch(() => {});
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    await rm(root, { recursive: true, force: true });
  });
  const path = join(root, "api");
  const config = join(root, ".config", "zootree");
  assert.equal((await exec(binary!, ["config", "path"])).stdout.trim(), join(config, "config.toml"));
  fixtureConfigVerified = true;
  await mkdir(config, { recursive: true });
  await writeFile(join(config, "config.toml"), `workspace_root = ${JSON.stringify(join(root, "workspaces"))}\n`);
  await mkdir(path);
  const git = (...args: string[]) => exec("git", ["-C", path, ...args]);
  await git("init", "-b", "main");
  await git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", "commit", "--allow-empty", "-m", "Initial");
  await git("branch", "develop");
  const statePath = join(root, "board.json");
  const openBoard = () => new BoardService(undefined, new State(statePath));
  return { openBoard, root, path, git };
}

test("saving Backlog registers a selected repository and restores its target branch", { skip: !binary }, async (t) => {
  const { openBoard, path } = await fixture(t);
  const board = openBoard();
  const repos = [{ pending: true as const, name: "api", path, target_branch: "develop" }];
  assert.deepEqual(await board.repositories.inspect(path), { path, registered: null });
  assert.deepEqual(await board.repositories.branches({ path }), { branches: ["develop", "main"], currentBranch: "main" });
  assert.deepEqual((await board.snapshot()).repos, []);
  assert.deepEqual(await board.act({ kind: "save-backlog", title: "Add endpoint", description: "", repos }, paseo), { state: "ok" });
  const saved = await openBoard().snapshot();
  assert.deepEqual(saved.repos.map((repo) => repo.name), ["api"]);
  assert.deepEqual(saved.backlog[0].repos, [{ name: "api", path, target_branch: "develop" }]);
  const input = { kind: "create" as const, id: saved.backlog[0].id, fromBacklog: true, title: "Add endpoint", description: "",
    repos: [{ name: "api", path, target_branch: "main" }] };
  assert.deepEqual(await board.act(input, paseo), { state: "ok" });
  const converted = await board.snapshot();
  assert.deepEqual(converted.backlog, []);
  assert.deepEqual(converted.workspaces[0].repos, [{ name: "api", target_branch: "main" }]);
});

test("concurrent form saves reuse one registration for a symlink and the real directory", { skip: !binary }, async (t) => {
  const { openBoard, path, root } = await fixture(t);
  const board = openBoard();
  const alias = join(root, "alias");
  await symlink(path, alias);
  const save = (title: string, source: string, branch: string) => board.act({ kind: "save-backlog", title, description: "",
    repos: [{ pending: true, path: source, name: title, target_branch: branch }] }, paseo);
  assert.deepEqual(await Promise.all([save("first", path, "main"), save("second", alias, "develop")]), [{ state: "ok" }, { state: "ok" }]);
  const visible = await board.snapshot();
  assert.equal(visible.repos.length, 1);
  assert.deepEqual(visible.backlog.find((item) => item.title === "first")?.repos, [{ name: visible.repos[0].name, path, target_branch: "main" }]);
  assert.deepEqual(visible.backlog.find((item) => item.title === "second")?.repos, [{ name: visible.repos[0].name, path, target_branch: "develop" }]);
});

test("an unavailable saved branch permits editing Backlog but blocks conversion until reselected", { skip: !binary }, async (t) => {
  const { openBoard, path, git } = await fixture(t);
  const board = openBoard();
  const first = await board.act({ kind: "save-backlog", title: "Original", description: "",
    repos: [{ pending: true, name: "api", path, target_branch: "develop" }] }, paseo);
  assert.deepEqual(first, { state: "ok" });
  const { id, repos } = (await board.snapshot()).backlog[0];
  assert.ok(repos);
  await git("branch", "-D", "develop");
  assert.deepEqual(await board.act({ kind: "save-backlog", id, title: "Edited", description: "", repos }, paseo), { state: "ok" });
  const converted = { kind: "create" as const, id, fromBacklog: true, title: "Edited", description: "", repos };
  const rejected = await board.act(converted, paseo);
  assert.equal(rejected.state, "error");
  assert.match(messageText(rejected.message), /develop.*不存在/);
  assert.equal((await board.snapshot()).backlog[0].title, "Edited");
  assert.deepEqual(await board.act({ ...converted, repos: [{ name: "api", path, target_branch: "main" }] }, paseo), { state: "ok" });
});

test("workspace creation can be retried after registration succeeds and the workspace write fails", { skip: !binary }, async (t) => {
  const { openBoard, path } = await fixture(t);
  let board = openBoard();
  const mutate = board.zootree.mutate.bind(board.zootree);
  t.mock.method<Zootree, "mutate", Zootree["mutate"]>(board.zootree, "mutate", async (target, body, accepted, dispatching, method) => {
    if (target === "/workspaces") {
      dispatching?.();
      throw new ZootreeError({ code: "bad_request", message: "保存任务失败" });
    }
    return mutate(target, body, accepted, dispatching, method);
  });
  const input = { kind: "create" as const, id: randomUUID(), fromBacklog: false, title: "Retry", description: "",
    repos: [{ pending: true as const, name: "api", path, target_branch: "main" }] };
  const failed = await board.act(input, paseo);
  assert.equal(failed.state, "error");
  assert.match(messageText(failed.message), /已登记仓库 api[\s\S]*保存任务失败/);
  board = openBoard();
  assert.deepEqual(await board.act(input, paseo), { state: "ok" });
  const saved = await board.snapshot();
  assert.deepEqual(saved.repos.map((repo) => repo.name), ["api"]);
  assert.equal(saved.workspaces.length, 1);
});

test("retry after restart waits for the accepted registration before saving Backlog", { skip: !binary }, async (t) => {
  const { openBoard, path } = await fixture(t);
  let board = openBoard();
  const request = { kind: "save-backlog" as const, title: "Retry pending registration", description: "",
    repos: [{ pending: true as const, path, name: "api", target_branch: "main" }] };
  t.mock.method<Zootree, "mutate", Zootree["mutate"]>(board.zootree, "mutate", async (_path, _body, accepted) => {
    accepted?.("existing-registration");
    throw new OperationPending("existing-registration", "暂时读不到登记结果");
  });
  const interrupted = await board.act(request, paseo);
  assert.equal(interrupted.state, "error");
  assert.match(messageText(interrupted.message), /暂时读不到登记结果/);

  board = openBoard();
  const mutate = board.zootree.mutate.bind(board.zootree);
  t.mock.method(board.zootree, "mutate", async () => { throw new Error("不应再次提交登记"); });
  const wait = board.zootree.wait.bind(board.zootree);
  t.mock.method<Zootree, "wait", Zootree["wait"]>(board.zootree, "wait", (id, ...args) => id === "existing-registration"
    ? mutate("/repos", { name: "api", path }) : wait(id, ...args));
  assert.deepEqual(await board.act(request, paseo), { state: "ok" });
  assert.deepEqual((await board.snapshot()).backlog[0].repos, [{ name: "api", path, target_branch: "main" }]);
});

test("a lost acceptance response does not permit another registration while the daemon is still running", { skip: !binary }, async (t) => {
  const { openBoard, path } = await fixture(t);
  const first = openBoard();
  const request = { kind: "save-backlog" as const, title: "Resume uncertain registration", description: "",
    repos: [{ pending: true as const, path, name: "api", target_branch: "main" }] };
  t.mock.method<Zootree, "mutate", Zootree["mutate"]>(first.zootree, "mutate", async (_path, _body, _accepted, dispatching) => {
    dispatching?.(await first.zootree.daemonStartedAt());
    throw new Error("登记响应丢失");
  });
  assert.equal((await first.act(request, paseo)).state, "error");
  const second = openBoard();
  const alternative = { ...request, repos: [{ ...request.repos[0], name: "another-name" }] };
  const uncertain = await second.act(alternative, paseo);
  assert.equal(uncertain.state, "error");
  assert.match(messageText(uncertain.message), /无法确认.*登记请求/);
  assert.deepEqual((await second.snapshot()).repos, []);

  await second.zootree.mutate("/repos", { path, name: "api" });
  assert.deepEqual(await second.act(alternative, paseo), { state: "ok" });
  const saved = await second.snapshot();
  assert.deepEqual(saved.repos.map((repo) => repo.name), ["api"]);
  assert.deepEqual(saved.backlog[0].repos, [{ name: "api", path, target_branch: "main" }]);
});

test("invalid default names are reported before registering any selected repository", { skip: !binary }, async (t) => {
  const { openBoard, path, root } = await fixture(t);
  const invalid = join(root, "api.v2");
  await exec("git", ["clone", "--quiet", path, invalid]);
  const board = openBoard();
  const failed = await board.act({ kind: "save-backlog", title: "Two repositories", description: "", repos: [
    { pending: true, path, name: "api", target_branch: "main" },
    { pending: true, path: invalid, target_branch: "main" },
  ] }, paseo);
  assert.equal(failed.state, "error");
  assert.match(messageText(failed.message), /api\.v2.*名称/);
  const saved = await board.snapshot();
  assert.deepEqual(saved.repos, []);
  assert.deepEqual(saved.backlog, []);
});

test("a saved TODO with a failed follow-up is reconciled with its Backlog draft", { skip: !binary }, async (t) => {
  const { openBoard, path } = await fixture(t);
  const board = openBoard();
  await board.act({ kind: "save-backlog", title: "Promote once", description: "" }, paseo);
  const { id, title, description } = (await board.snapshot()).backlog[0];
  const mutate = board.zootree.mutate.bind(board.zootree);
  t.mock.method<Zootree, "mutate", Zootree["mutate"]>(board.zootree, "mutate", async (route, ...args) => {
    const result = await mutate(route, ...args);
    if (route !== "/workspaces") return result;
    const error = { code: "operation_failed", message: "保存最近模板失败" };
    throw new ZootreeError(error, { ...result, status: "failed", error });
  });
  const action = { kind: "create" as const, id, fromBacklog: true, title, description,
    repos: [{ pending: true as const, path, name: "api", target_branch: "main" }] };
  const saved = await board.act(action, paseo);
  assert.equal(saved.state, "ok");
  assert.match(messageText(saved.warnings?.[0] ?? ""), /已创建[\s\S]*保存最近模板失败/);
  assert.deepEqual(await board.act(action, paseo), { state: "ok" });
  assert.deepEqual((await board.snapshot()).backlog, []);
  assert.equal((await board.snapshot()).workspaces.length, 1);
});

for (const written of [true, false]) {
  test(`creation recovers a lost operation after the workspace ${written ? "was written" : "was never written"}`, { skip: !binary }, async (t) => {
    const { openBoard, path } = await fixture(t);
    const first = openBoard();
    await first.act({ kind: "save-backlog", title: "After daemon restart", description: "" }, paseo);
    const { id, title, description } = (await first.snapshot()).backlog[0];
    const input = { kind: "create" as const, id, fromBacklog: true, title, description,
      repos: [{ pending: true as const, path, name: "api", target_branch: "main" }] };
    const mutate = first.zootree.mutate.bind(first.zootree);
    let expiredId = "lost-creation";
    t.mock.method<Zootree, "mutate", Zootree["mutate"]>(first.zootree, "mutate", async (route, body, accepted, dispatching, method) => {
      if (route !== "/workspaces") return mutate(route, body, accepted, dispatching, method);
      if (written) expiredId = (await mutate(route, body, accepted, dispatching, method)).id;
      else accepted?.(expiredId, "unwritten-workspace");
      throw new OperationPending(expiredId, "Zootree disconnected");
    });
    assert.equal((await first.act(input, paseo)).state, "running");

    const second = openBoard();
    const wait = second.zootree.wait.bind(second.zootree);
    t.mock.method<Zootree, "wait", Zootree["wait"]>(second.zootree, "wait", async (id, ...args) => {
      if (id === expiredId) throw new ZootreeError({ code: "not_found", message: "操作记录已丢失" });
      return wait(id, ...args);
    });
    const resumed = await second.act(input, paseo);
    if (written) {
      assert.equal(resumed.state, "ok");
      assert.match(messageText(resumed.warnings?.[0] ?? ""), /已创建[\s\S]*操作记录已丢失/);
    } else {
      assert.equal(resumed.state, "error");
      assert.match(messageText(resumed.message), /未找到.*重试/);
      assert.deepEqual(await second.act(input, paseo), { state: "ok" });
    }
    const saved = await second.snapshot();
    assert.deepEqual(saved.backlog, []);
    assert.equal(saved.workspaces.length, 1);
    assert.deepEqual(saved.repos.map((repo) => repo.name), ["api"]);
  });
}
