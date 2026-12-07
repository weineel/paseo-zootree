import { errorMatches } from "./message-text.ts";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { State } from "../server/state.ts";

function profile(t: import("node:test").TestContext) {
  const root = mkdtempSync(join(tmpdir(), "paseo-zootree-state-"));
  const previous = process.env.PASEO_HOME;
  process.env.PASEO_HOME = root;
  t.after(() => {
    if (previous === undefined) delete process.env.PASEO_HOME;
    else process.env.PASEO_HOME = previous;
    rmSync(root, { recursive: true, force: true });
  });
  return { old: join(root, "zootree-paseo", "board.json"), current: join(root, "paseo-zootree", "board.json") };
}

function save(path: string, contents: string) {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, contents);
}

const previousBoard = JSON.stringify({
  version: 1,
  backlog: [{ id: "edc9ec0c-3c4c-4945-bf97-2cb1127aec33", title: "旧草稿", description: "原有内容" }],
  tasks: { "calm-fox": { createdAt: "2026-01-01T00:00:00Z", workspaceId: "paseo-workspace" } },
  creations: {},
  operations: [],
});

test("旧看板完整迁移到新路径后删除旧文件", (t) => {
  const paths = profile(t);
  save(paths.old, previousBoard);
  const state = new State().read();
  assert.equal(state.backlog[0].title, "旧草稿");
  assert.equal(state.tasks["calm-fox"].workspaceId, "paseo-workspace");
  assert.equal(readFileSync(paths.current, "utf8"), previousBoard);
  assert.equal(existsSync(paths.old), false);
});

test("旧看板格式损坏时明确报错并保留旧文件", (t) => {
  const paths = profile(t);
  save(paths.old, "not json");
  assert.throws(() => new State().read(), errorMatches(/无法读取或迁移看板数据/));
  assert.equal(readFileSync(paths.old, "utf8"), "not json");
  assert.equal(existsSync(paths.current), false);
});

test("迁移写入失败时明确报错并保留旧文件", (t) => {
  const paths = profile(t);
  save(paths.old, previousBoard);
  const directory = join(paths.current, "..");
  // The descriptor filesystem cannot create arbitrary files, including as root.
  symlinkSync("/dev/fd", directory);
  assert.throws(() => new State().read(), errorMatches(/无法读取或迁移看板数据/));
  assert.equal(readFileSync(paths.old, "utf8"), previousBoard);
  assert.equal(existsSync(paths.current), false);
});

test("目标目录同步失败时保留旧文件并报告错误", (t) => {
  const paths = profile(t);
  save(paths.old, previousBoard);
  const script = `
    import fs from "node:fs";
    import { syncBuiltinESMExports } from "node:module";
    let calls = 0;
    const sync = fs.fsyncSync;
    fs.fsyncSync = (...args) => {
      if (++calls === 2) throw new Error("模拟目录同步失败");
      return sync(...args);
    };
    syncBuiltinESMExports();
    const { State } = await import("./server/state.ts");
    try { new State().read(); process.exitCode = 1; }
    catch (error) { if (!String(error).includes("模拟目录同步失败")) throw error; }
  `;
  const result = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", "--experimental-transform-types", "--input-type=module", "-e", script], {
    env: process.env,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(paths.old, "utf8"), previousBoard);
  assert.equal(readFileSync(paths.current, "utf8"), previousBoard);
});

test("新旧看板同时存在时使用新数据，保留旧数据并提示", (t) => {
  const paths = profile(t);
  save(paths.old, previousBoard);
  save(paths.current, JSON.stringify({ version: 1, backlog: [], tasks: {} }));
  const warn = t.mock.method(console, "warn", () => {});
  const state = new State();
  assert.deepEqual(state.read().backlog, []);
  state.read();
  assert.equal(readFileSync(paths.old, "utf8"), previousBoard);
  assert.equal(warn.mock.callCount(), 1);
  assert.match(String(warn.mock.calls[0].arguments[0]), /新旧看板数据同时存在/);
});
