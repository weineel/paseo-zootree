import { messageText } from "./message-text.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { msg } from "../shared/messages.ts";
import { boardQueryRpc, type Workspace } from "../shared/rpc.ts";
import { BoardService } from "../server/board.ts";
import { BoardLogs } from "../server/logs.ts";
import { State } from "../server/state.ts";
import { exec, Zootree, type Operation } from "../server/zootree.ts";

const request = (clientId = "desktop") => boardQueryRpc.input.parse({ clientId, filter: { keyword: "", repos: [], unassigned: false } });
async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(process.cwd(), ".tmp-board-query-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "board.json"), zootree = new Zootree();
  t.mock.method(zootree, "diagnose", async () => ({ path: "/fixture/zootree", version: "0.2.5", config: "/fixture/config", error: null }));
  t.mock.method(zootree, "list", async () => []);
  t.mock.method(zootree, "repos", async () => []);
  t.mock.method(zootree, "supports", async () => true);
  t.mock.method(zootree, "queryWorkspaces", async () => ({ items: [], total: 0, next_cursor: null, has_more: false }));
  const state = new State(path);
  return { path, zootree, state, board: new BoardService(zootree, state) };
}

test("board queries default to thirty cards per lane and reject invalid limits", () => {
  const request = { clientId: "desktop", filter: { keyword: "", repos: [], unassigned: false } };
  assert.deepEqual(boardQueryRpc.input.parse(request).limits, {
    backlog: 30, pending: 30, in_progress: 30, done: 30, canceled: 30,
  });
  assert.equal(boardQueryRpc.input.safeParse({ ...request, limits: { pending: 0 } }).success, false);
  assert.equal(boardQueryRpc.input.safeParse({ ...request, limits: { pending: 2.5 } }).success, false);
});

test("host logs survive service restarts and viewing clears only that client's exception count", async (t) => {
  const f = await fixture(t);
  f.board.reportLog({ source: "connection", key: "read", severity: "error", title: "读取失败", message: "连接已断开" });
  f.board.reportLog({ source: "interface", key: "success", severity: "success", title: "操作完成", message: "已保存" });
  const initial = await f.board.query(request());
  assert.equal(initial.unreadExceptions, 1);
  assert.equal(initial.logs.length, 2);
  f.board.readLogs("desktop", initial.logSequence);
  const restarted = new BoardService(f.zootree, new State(f.path));
  assert.equal((await restarted.query(request())).unreadExceptions, 0);
  const mobile = await restarted.query(request("mobile"));
  assert.equal(mobile.unreadExceptions, 1);
  assert.deepEqual(mobile.logs.map(log => log.title), ["操作完成", "读取失败"]);
});

test("upgrading an active diagnosis preserves historical text and the read watermark", async (t) => {
  const f = await fixture(t);
  const legacy = { source: "fixture-connection", key: "current", severity: "warning", active: true } as const;
  f.board.reportLog({ ...legacy, title: "Zootree 连接异常", message: "socket closed" });
  const old = (await f.board.query(request())).logs[0];
  f.board.readLogs("desktop", old.sequence);
  const restarted = new BoardService(f.zootree, new State(f.path));
  const title = { key: "connection.failed" };
  for (let count = 0; count < 2; count++) restarted.reportLog({ ...legacy, title, message: "socket closed" });
  const upgraded = await restarted.query(request());
  assert.deepEqual(upgraded.logs, [old]);
  assert.equal(upgraded.unreadExceptions, 0);
  restarted.reportLog({ ...legacy, title, message: "connection refused" });
  const changed = await restarted.query(request());
  assert.deepEqual(changed.logs.map(({ title, message }) => ({ title, message })), [
    { title, message: "connection refused" }, { title: old.title, message: old.message },
  ]);
  assert.equal(changed.unreadExceptions, 1);
});

test("the first structured installation report distinguishes an unchanged diagnosis from a new failure", async (t) => {
  const f = await fixture(t);
  const report = { source: "zootree.installation", key: "current", severity: "error", active: true } as const;
  const oldHelp = "请在 Paseo daemon 主机安装 Zootree 0.2.3，并将 zootree 加入 daemon 的 PATH，或设置 PASEO_ZOOTREE_BIN 为可执行文件绝对路径后重启 daemon。https://github.com/weineel/zootree/releases/tag/v0.2.3";
  const oldText = `Zootree 0.2.2 不兼容，要求 0.2 系列且至少为 0.2.3。 ${oldHelp}`;
  const title = msg("connection.setupFailed");
  const missing = msg("error.zootreeNotFound", undefined, [msg("connection.installHelp")]);
  const incompatible = msg("error.zootreeVersion", { version: "0.2.2", minimum: "0.2.3" }, [msg("connection.installHelp")]);
  for (const [index, firstReport] of [missing, incompatible].entries()) {
    const logs = new BoardLogs(new State(`${f.path}-${index}`));
    logs.report({ ...report, title: "Zootree 安装或配置异常", message: oldText });
    logs.read("desktop", logs.view("desktop").logSequence);
    logs.report({ ...report, title, message: firstReport });
    const updated = logs.view("desktop");
    assert.deepEqual(updated.logs.map((log) => log.message), index === 0 ? [missing, oldText] : [oldText]);
    assert.equal(updated.unreadExceptions, index === 0 ? 1 : 0);
  }
});

test("a continuous diagnosis is logged once, and a recurrence after recovery becomes unread again", async (t) => {
  const f = await fixture(t);
  const error = { source: "connection", key: "read", severity: "warning", title: "连接不稳定", message: "请求超时", active: true } as const;
  f.board.reportLog(error);
  const first = await f.board.query(request());
  f.board.readLogs("desktop", first.logSequence);
  const restarted = new BoardService(f.zootree, new State(f.path));
  restarted.reportLog(error);
  const unchanged = await restarted.query(request());
  assert.equal(unchanged.logs.length, 1);
  assert.equal(unchanged.logSequence, first.logSequence);
  assert.equal(unchanged.unreadExceptions, 0);
  restarted.reportLog({ ...error, active: false });
  restarted.reportLog(error);
  const recurring = await restarted.query(request());
  assert.equal(recurring.logs.length, 2);
  assert.notEqual(recurring.logs[0].id, recurring.logs[1].id);
  assert.equal(recurring.unreadExceptions, 1);
  restarted.readLogs("desktop", Number.MAX_SAFE_INTEGER);
  restarted.reportLog({ ...error, key: "next" });
  restarted.readLogs("desktop", 0);
  assert.equal((await restarted.query(request())).unreadExceptions, 1);
});

test("uploading one locally viewed exception does not mark another host exception or another client's logs as read", async (t) => {
  const f = await fixture(t);
  f.board.reportLog({ source: "host", key: "other", severity: "error", title: "另一个主机异常", message: "尚未查看" });
  const uploaded = { source: "client-action", key: "offline", severity: "error", title: "离线请求失败", message: "已在客户端看过", readByClientId: "desktop" } as const;
  f.board.reportLog(uploaded);
  const desktop = await f.board.query(request());
  assert.equal(desktop.unreadExceptions, 1);
  assert.equal((await f.board.query(request("mobile"))).unreadExceptions, 2);
  const restarted = new BoardService(f.zootree, new State(f.path));
  restarted.reportLog(uploaded);
  assert.equal((await restarted.query(request())).unreadExceptions, 1);
  assert.equal((await restarted.query(request("mobile"))).unreadExceptions, 2);
  restarted.reportLog({ ...uploaded, message: "后来发生的新状态", readByClientId: undefined });
  assert.equal((await restarted.query(request())).unreadExceptions, 2);
});

test("an operation updates one retained log from running to error without creating a duplicate notice", async (t) => {
  const f = await fixture(t), id = randomUUID();
  let reject!: (reason: Error) => void;
  const pending = new Promise<Operation>((_resolve, fail) => { reject = fail; });
  t.mock.method(f.zootree, "mutate", () => pending);
  f.board.submit(id, { kind: "create", id: randomUUID(), fromBacklog: false, title: "New task", description: "", repos: [{ name: "fixture", target_branch: "main" }] }, {} as PluginHandlerContext["paseo"]);
  const running = await f.board.query(request());
  assert.equal(running.logs.length, 1);
  assert.equal(running.logs[0].operationRecordId, id);
  assert.equal(running.logs[0].severity, "info");
  f.board.readLogs("desktop", running.logSequence);
  reject(new Error("创建失败"));
  await new Promise<void>((resolve) => setImmediate(resolve));
  const failed = await f.board.query(request());
  assert.equal(failed.logs.length, 1);
  assert.equal(failed.logs[0].id, running.logs[0].id);
  assert.equal(failed.logs[0].severity, "error");
  assert.match(messageText(failed.logs[0].message), /创建失败/);
  assert.ok(failed.logs[0].sequence > running.logSequence);
  assert.equal(failed.unreadExceptions, 1);
  f.board.dismiss(id);
  assert.equal((await f.board.query(request())).logs.length, 1);
});

test("Backlog queries search descriptions across selected repositories before paging and keep the full repository inventory", async (t) => {
  const f = await fixture(t);
  t.mock.method(f.zootree, "repos", async () => [{ name: "alpha", path: "/fixture/alpha", default_target_branch: "main" }]);
  f.state.update((state) => {
    state.backlog = Array.from({ length: 35 }, (_, i) => ({
      id: randomUUID(), title: `草稿 ${i}`, description: "包含 NEEDLE 的描述", created_at: new Date(Date.UTC(2030, 0, 1, 0, 0, 35 - i)).toISOString(),
      repos: [{ name: i % 2 ? "alpha" : "beta", path: "/fixture/source", target_branch: "main" }],
    }));
    state.backlog.push({ id: randomUUID(), title: "未关联想法", description: "needle" });
    state.backlog.push({ id: randomUUID(), title: "历史草稿", description: "不匹配关键词", repos: [{ name: "legacy", path: "/fixture/legacy", target_branch: "main" }] });
  });
  const input = { ...request(), filter: { keyword: " needle ", repos: ["alpha", "beta"], unassigned: false } };
  const first = await f.board.query(input);
  assert.equal(first.backlog.length, 30);
  assert.deepEqual(first.pages.backlog, { total: 35, hasMore: true });
  assert.equal(first.backlog[0].title, "草稿 0");
  assert.deepEqual(first.filterRepos, [{ name: "alpha", registered: true }, { name: "beta", registered: false }, { name: "legacy", registered: false }]);
  const more = await f.board.query({ ...input, limits: { ...input.limits, backlog: 60 } });
  assert.equal(more.backlog.length, 35);
  assert.deepEqual(more.pages.backlog, { total: 35, hasMore: false });
  const unassigned = await f.board.query({ ...input, filter: { ...input.filter, repos: [], unassigned: true } });
  assert.deepEqual(unassigned.backlog.map((draft) => draft.title), ["未关联想法"]);
  assert.equal((await f.board.snapshot()).backlog.length, 37);
});

test("an older daemon preserves complete browsing and reports one explicit upgrade warning", async (t) => {
  const f = await fixture(t);
  t.mock.method(f.zootree, "supports", async () => false);
  f.state.update((state) => {
    state.backlog = ["First", "Second"].map((title) => ({ id: randomUUID(), title, description: "" }));
  });
  const input = { ...request(), filter: { keyword: "does not match", repos: ["missing"], unassigned: false }, limits: { ...request().limits, backlog: 1 } };
  const first = await f.board.query(input);
  assert.equal(first.querySupported, false);
  assert.equal(first.backlog.length, 2);
  assert.deepEqual(first.pages.backlog, { total: 2, hasMore: false });
  assert.equal(first.unreadExceptions, 1);
  assert.match(messageText(first.logs[0].message), /升级/);
  const again = await f.board.query(input);
  assert.equal(again.logs.length, 1);
  assert.equal(again.logSequence, first.logSequence);
});

test("a failed filtered query exposes an error instead of substituting unfiltered snapshot cards", async (t) => {
  const f = await fixture(t);
  const task: Workspace = { name: "hidden-task", title: "Unrelated title", status: "pending", workspace_dir: "/fixture/hidden-task", branch: "task/hidden", created_at: "2030-01-01T00:00:00Z", repos: [{ name: "legacy", target_branch: "main" }] };
  t.mock.method(f.zootree, "list", async () => [task]);
  let failed = true;
  t.mock.method<Zootree, "queryWorkspaces", Zootree["queryWorkspaces"]>(f.zootree, "queryWorkspaces", async ({ status }) => {
    if (failed) throw new Error("查询暂时不可用");
    return { items: status === "pending" ? [{ ...task, name: "matched-task" }] : [], total: status === "pending" ? 1 : 0, next_cursor: null, has_more: false };
  });
  const input = { ...request(), filter: { keyword: "description match", repos: [], unassigned: false } };
  const unavailable = await f.board.query(input);
  assert.equal(unavailable.querySupported, true);
  assert.equal(unavailable.workspaces.length, 0);
  assert.match(messageText(unavailable.diagnostics.error ?? ""), /查询暂时不可用/);
  assert.equal(unavailable.unreadExceptions, 1);
  f.board.readLogs("desktop", unavailable.logSequence);
  failed = false;
  const recovered = await f.board.query(input);
  assert.deepEqual(recovered.workspaces.map((entry) => entry.name), ["matched-task"]);
  assert.deepEqual(recovered.pages.pending, { total: 1, hasMore: false });
  assert.equal(recovered.diagnostics.error, null);
  assert.equal(recovered.unreadExceptions, 0);
  assert.deepEqual(recovered.filterRepos, [{ name: "legacy", registered: false }]);
});

test("a temporary complete-list failure keeps supported filtered queries and expanded sixty-card limits", async (t) => {
  const f = await fixture(t);
  let failed = false;
  t.mock.method(f.zootree, "list", async () => { if (failed) throw new Error("完整列表暂时不可用"); return []; });
  f.state.update((state) => {
    state.backlog = Array.from({ length: 65 }, (_, i) => ({ id: randomUUID(), title: `Matching ${i}`, description: "needle" }));
    state.backlog.push({ id: randomUUID(), title: "Unrelated", description: "different" });
  });
  const input = { ...request(), filter: { keyword: "needle", repos: [], unassigned: false }, limits: { ...request().limits, backlog: 60, pending: 60 } };
  const initial = await f.board.query(input);
  assert.equal(initial.querySupported, true);
  assert.equal(initial.backlog.length, 60);
  failed = true;
  const unavailable = await f.board.query(input);
  assert.equal(unavailable.querySupported, true);
  assert.equal(unavailable.backlog.length, 60);
  assert.deepEqual(unavailable.pages.backlog, { total: 65, hasMore: true });
  assert.ok(unavailable.backlog.every((draft) => draft.description === "needle"));
  failed = false;
  const recovered = await f.board.query(input);
  assert.equal(recovered.querySupported, true);
  assert.equal(recovered.backlog.length, 60);
  assert.deepEqual(recovered.pages.backlog, { total: 65, hasMore: true });
});

test("history retention protects active diagnoses and unfinished operations without resurrecting expired results", async (t) => {
  const f = await fixture(t), running = randomUUID(), confirmation = randomUUID(), processConfirmation = randomUUID(), finished = randomUUID();
  f.state.update((state) => {
    state.operations = [
      { id: running, input: { kind: "save-backlog", title: "Pending", description: "" } },
      { id: confirmation, input: { kind: "cancel", name: "waiting-task", createdAt: "2030-01-01T00:00:00Z", clean: true }, result: { state: "uncommitted", changes: [] } },
      { id: processConfirmation, input: { kind: "cancel", name: "running-process", createdAt: "2030-01-01T00:00:00Z", clean: true }, result: { state: "cleanup-processes", processes: [{ pid: 42000, command: "node" }] } },
      { id: finished, input: { kind: "save-backlog", title: "Finished", description: "" }, result: { state: "error", message: "Old failure" } },
    ];
  });
  f.board.reportLog({ source: "connection", key: "persistent", severity: "error", title: "持续异常", message: "仍在断开", active: true });
  const before = await f.board.query(request());
  assert.equal(before.logs.find((log) => log.operationRecordId === processConfirmation)?.severity, "warning");
  f.board.readLogs("desktop", before.logSequence);
  for (let i = 0; i < 205; i++) f.board.reportLog({ source: "events", key: String(i), severity: "success", title: `Success ${i}`, message: "Saved" });
  const retained = await f.board.query(request());
  assert.equal(retained.logs.length, 200);
  assert.ok(retained.logs.some((log) => log.title === "持续异常"));
  assert.ok(retained.logs.some((log) => log.operationRecordId === running));
  assert.ok(retained.logs.some((log) => log.operationRecordId === confirmation));
  assert.ok(retained.logs.some((log) => log.operationRecordId === processConfirmation));
  assert.equal(retained.logs.some((log) => log.operationRecordId === finished), false);
  assert.equal(retained.unreadExceptions, 0);
  assert.ok(retained.operations.some((operation) => operation.id === confirmation));
});

test("diagnostic failures keep saved Backlog usable and recurring failures become new exceptions", async (t) => {
  const f = await fixture(t);
  let installationFailed = true, connectionFailed = false;
  t.mock.method(f.zootree, "diagnose", async () => ({ path: null, config: null, version: null, error: installationFailed ? "Zootree 未安装" : null }));
  t.mock.method(f.zootree, "supports", async () => { if (installationFailed) throw new Error("Zootree 未安装"); if (connectionFailed) throw new Error("Daemon 连接中断"); return true; });
  const paseo = {} as PluginHandlerContext["paseo"];
  assert.equal((await f.board.act({ kind: "save-backlog", title: "离线草稿", description: "" }, paseo)).state, "ok");
  const offline = await f.board.query(request());
  assert.equal(offline.querySupported, null);
  assert.equal(offline.backlog[0].title, "离线草稿");
  assert.equal(offline.unreadExceptions, 1);
  f.board.readLogs("desktop", offline.logSequence);
  assert.equal((await f.board.query(request())).logSequence, offline.logSequence);
  installationFailed = false; connectionFailed = true;
  const disconnected = await f.board.query(request());
  assert.equal(disconnected.querySupported, null);
  assert.equal(disconnected.backlog.length, 1);
  assert.match(messageText(disconnected.logs[0].message), /连接中断/);
  connectionFailed = false;
  const healthy = await f.board.query(request());
  assert.equal(healthy.querySupported, true);
  assert.equal(healthy.diagnostics.error, null);
  f.board.readLogs("desktop", healthy.logSequence);
  installationFailed = true;
  const recurrence = await f.board.query(request());
  assert.equal(recurrence.unreadExceptions, 1);
  assert.equal(recurrence.logs.filter((log) => log.source === "zootree.installation").length, 2);
});

test("workspace and repository read failures retain their own diagnosis through recovery", async (t) => {
  for (const kind of ["workspaces", "repositories"] as const) await t.test(kind, async (child) => {
    const f = await fixture(child);
    let failed = true;
    const read = async () => { if (failed) throw new Error(`${kind} unavailable`); return []; };
    if (kind === "workspaces") child.mock.method(f.zootree, "list", read);
    else child.mock.method(f.zootree, "repos", read);
    const initial = await f.board.query(request());
    assert.equal(initial.logs.length, 1);
    assert.equal(initial.logs[0].source, `zootree.${kind}`);
    assert.equal(initial.logs[0].severity, kind === "workspaces" ? "error" : "warning");
    assert.equal((await f.board.query(request())).logSequence, initial.logSequence);
    failed = false;
    const recovered = await f.board.query(request());
    f.board.readLogs("desktop", recovered.logSequence);
    failed = true;
    const recurring = await f.board.query(request());
    assert.equal(recurring.logs.length, 2);
    assert.equal(recurring.unreadExceptions, 1);
  });
});

test("adding operation history never expires a running operation or a confirmation awaiting the user", async (t) => {
  const f = await fixture(t), running = randomUUID(), confirmation = randomUUID(), processConfirmation = randomUUID();
  f.state.update((state) => {
    const input = { kind: "save-backlog", title: "Old", description: "" } as const;
    state.operations = [
      { id: running, input },
      { id: confirmation, input: { kind: "cancel", name: "waiting", createdAt: "2030-01-01T00:00:00Z", clean: true }, result: { state: "uncommitted", changes: [] } },
      { id: processConfirmation, input: { kind: "cancel", name: "running-process", createdAt: "2030-01-01T00:00:00Z", clean: true }, result: { state: "cleanup-processes", processes: [{ pid: 42000, command: "node" }] } },
      ...Array.from({ length: 45 }, () => ({ id: randomUUID(), input, result: { state: "ok" as const } })),
    ];
  });
  f.board.submit(randomUUID(), { kind: "save-backlog", title: "New", description: "" }, {} as PluginHandlerContext["paseo"]);
  const result = await f.board.query(request());
  assert.ok(result.operations.some((job) => job.id === running));
  assert.ok(result.operations.some((job) => job.id === confirmation));
  assert.ok(result.operations.some((job) => job.id === processConfirmation));
  assert.equal(result.operations.length, 44);
});

test("Backlog deletion reports a pending save and succeeds when retried", async (t) => {
  const { board } = await fixture(t);
  const paseo = {} as PluginHandlerContext["paseo"];
  await board.act({ kind: "save-backlog", title: "Draft", description: "" }, paseo);
  const [{ id }] = (await board.query(request())).backlog;
  const saveId = randomUUID();
  board.submit(saveId, { kind: "save-backlog", id, title: "Edited draft", description: "", repos: [] }, paseo);
  const deleteId = randomUUID();
  const input = { kind: "delete-backlog", id } as const;
  const blocked = board.submit(deleteId, input, paseo);
  assert.equal(blocked.id, deleteId);
  assert.deepEqual(blocked.result, { state: "error", message: msg("error.taskBusy") });
  assert.deepEqual(board.submit(deleteId, input, paseo).result, blocked.result);
  await new Promise<void>((resolve) => setImmediate(resolve));
  const saved = await board.query(request());
  assert.equal(saved.operations.find((job) => job.id === saveId)?.result?.state, "ok");
  assert.equal(saved.operations.filter((job) => job.id === deleteId).length, 1);
  assert.equal(saved.backlog[0].title, "Edited draft");

  const retry = randomUUID();
  board.submit(retry, input, paseo);
  await new Promise<void>((resolve) => setImmediate(resolve));
  const deleted = await board.query(request());
  assert.equal(deleted.operations.find((job) => job.id === retry)?.result?.state, "ok");
  assert.deepEqual(deleted.backlog, []);
});

const binary = process.env.ZOOTREE_TEST_BIN;
test("real Zootree description queries return per-lane totals while complete snapshots stay complete", { skip: !binary }, async (t) => {
  const directory = await realpath(await mkdtemp(join(process.cwd(), ".q")));
  const previous = { HOME: process.env.HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, PASEO_ZOOTREE_BIN: process.env.PASEO_ZOOTREE_BIN, TMPDIR: process.env.TMPDIR };
  process.env.HOME = directory; process.env.XDG_CONFIG_HOME = join(directory, ".config");
  process.env.PASEO_ZOOTREE_BIN = binary; process.env.TMPDIR = directory;
  let verified = false;
  t.after(async () => {
    if (verified) await exec(binary!, ["daemon", "stop"]).catch(() => {});
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    await rm(directory, { recursive: true, force: true });
  });
  const config = join(directory, ".config", "zootree");
  assert.equal((await exec(binary!, ["config", "path"])).stdout.trim(), join(config, "config.toml"));
  verified = true;
  await mkdir(config, { recursive: true });
  await writeFile(join(config, "config.toml"), `workspace_root = ${JSON.stringify(join(directory, "w"))}\n`);
  for (const name of ["alpha", "beta"]) {
    const path = join(directory, name);
    await mkdir(path);
    await exec("git", ["-C", path, "init", "-b", "main"]);
    await exec("git", ["-C", path, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", "commit", "--allow-empty", "-m", "Initial"]);
    await exec(binary!, ["repo", "add", path, "--name", name]);
  }
  const board = new BoardService(undefined, new State(join(directory, "board.json"))), paseo = {} as PluginHandlerContext["paseo"];
  for (const [title, repo] of [["Alpha first", "alpha"], ["Alpha second", "alpha"], ["Beta task", "beta"]]) {
    assert.equal((await board.act({ kind: "create", id: randomUUID(), fromBacklog: false, title, description: "needle 专用：只存在于描述中", repos: [{ name: repo, target_branch: "main" }] }, paseo)).state, "ok");
  }
  await board.act({ kind: "save-backlog", title: "草稿", description: "needle 专用：只存在于描述中" }, paseo);
  const input = { ...request(), filter: { keyword: "NEEDLE 专用", repos: ["alpha"], unassigned: true }, limits: { ...request().limits, pending: 1 } };
  const first = await board.query(input);
  assert.equal(first.querySupported, true);
  assert.equal(first.workspaces.length, 1);
  assert.deepEqual(first.pages.pending, { total: 2, hasMore: true });
  assert.equal(first.backlog.length, 1);
  assert.equal((await board.snapshot()).workspaces.length, 3);
  const more = await board.query({ ...input, filter: { ...input.filter, repos: ["alpha", "beta"] }, limits: { ...input.limits, pending: 60 } });
  assert.deepEqual(more.workspaces.map((task) => task.title).sort(), ["Alpha first", "Alpha second", "Beta task"]);
  assert.deepEqual(more.pages.pending, { total: 3, hasMore: false });
});
