import { messageText } from "./message-text.ts";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { PaseoWorkspaceAgentCreateOptions } from "@getpaseo/client";
import { action, type Detail } from "../shared/rpc.ts";
import { BoardService } from "../server/board.ts";
import { State } from "../server/state.ts";
import { Zootree } from "../server/zootree.ts";

async function fixture(t: TestContext) {
  const root = await realpath(await mkdtemp(`${process.env.TMPDIR ?? "/tmp"}/paseo-zootree-start-`));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, "calm-fox");
  await mkdir(directory);
  const task: Detail = {
    name: "calm-fox", created_at: "2026-12-03T00:00:00Z", status: "pending", workspace_dir: directory,
    title: "实现任务", description: "完整描述\n第二行", branch: "zootree/calm-fox", repos: [],
  };
  const statePath = join(root, "board.json"), state = new State(statePath), zootree = new Zootree();
  t.mock.method<Zootree, "info", Zootree["info"]>(zootree, "info", async () => ({ ...task }));
  const mutate = t.mock.method<Zootree, "mutate", Zootree["mutate"]>(zootree, "mutate", async (path, body, accepted) => {
    assert.equal(path, "/workspaces/calm-fox/start");
    assert.deepEqual(body, { no_multiplexer: true, run_agent: false });
    accepted?.("start-operation");
    task.status = "in_progress";
    return { id: "start-operation", workspace: task.name, status: "succeeded", error: null, output: [], canceled: null };
  });
  const calls: PaseoWorkspaceAgentCreateOptions[] = [];
  const controls = {
    fail: false, renameFails: false, manualProjectNameDuringRename: null as string | null, configReads: 0,
    profiles: [{ id: "review", name: "代码审查", provider: "codex", model: "review-model", modeId: "plan",
      thinkingOptionId: "high", featureValues: { legacy: true, shared: "old" }, options: { shared: "new", service_tier: "fast" },
      systemPrompt: "认真检查边界条件。", notes: "这些是选择建议，不应作为任务 prompt。" }],
  };
  const project = {
    projectId: "project-fixture", projectRootPath: directory, projectDisplayName: task.name,
    projectCustomName: null as string | null,
  };
  const renameProject = t.mock.fn(async (id: string, name: string, isStillDefault: () => Promise<boolean>) => {
    assert.equal(id, project.projectId);
    if (controls.manualProjectNameDuringRename !== null) {
      project.projectDisplayName = project.projectCustomName = controls.manualProjectNameDuringRename;
    }
    if (!await isStillDefault()) return;
    if (controls.renameFails) throw new Error("CLI 暂不可用");
    project.projectDisplayName = project.projectCustomName = name;
  });
  const ref = {
    id: "workspace-fixture", projectId: project.projectId, current: () => ({ title: task.title }),
    refresh: async () => ({ workspaceDirectory: directory, archivingAt: null }),
    agents: { async create(input: PaseoWorkspaceAgentCreateOptions) {
      calls.push(structuredClone(input));
      if (controls.fail) throw new Error("会话启动暂不可用");
      return { id: "agent-fixture" };
    } },
  };
  const paseo = {
    config: { async get() { controls.configReads++; return { config: { agentProfiles: controls.profiles } }; } },
    providers: {
      async listAvailable() { return { providers: [{ provider: "codex", available: true }] }; },
      async listModels() { return { models: [{ id: "review-model" }, { id: "default-model", isDefault: true }] }; },
    },
    projects: { list: async () => ({ projects: [project] }) },
    workspaces: { open: async () => ref, ref: () => ref },
  } as unknown as PluginHandlerContext["paseo"];
  return { state, statePath, task, zootree, mutate, calls, controls, project, renameProject, paseo,
    board: new BoardService(zootree, state, undefined, renameProject), target: { name: task.name, createdAt: task.created_at } };
}

test("launch appends every registered repo name in task order and skips an already named project on retry", async (t) => {
  const f = await fixture(t);
  f.task.repos = [{ name: "zootree", target_branch: null }, { name: "paseo-zootree", target_branch: null }];
  f.controls.fail = true;
  assert.equal((await f.board.act({ kind: "start", ...f.target, provider: "codex" }, f.paseo)).state, "error");
  assert.equal(f.project.projectDisplayName, "calm-fox (zootree,paseo-zootree)");
  f.controls.fail = false;
  const board = new BoardService(f.zootree, new State(f.statePath), undefined, f.renameProject);
  assert.equal((await board.act({ kind: "retry", ...f.target }, f.paseo)).state, "ok");
  assert.equal(f.renameProject.mock.callCount(), 1);
  assert.equal(f.mutate.mock.callCount(), 1);
  assert.equal(f.calls[1].title, f.task.title);
});

test("a single-repo project rename failure is reported alongside a successful agent launch", async (t) => {
  const f = await fixture(t);
  f.task.repos = [{ name: "registered-alias", target_branch: null }];
  f.controls.renameFails = true;
  assert.deepEqual(await f.board.act({ kind: "start", ...f.target, provider: "codex" }, f.paseo), {
    state: "ok", workspaceId: "workspace-fixture", agentId: "agent-fixture",
    warnings: [{ key: "error.projectNameFailed", details: ["CLI 暂不可用"] }],
  });
  assert.deepEqual(f.renameProject.mock.calls[0].arguments.slice(0, 2), [f.project.projectId, "calm-fox (registered-alias)"]);
  assert.equal(f.calls.length, 1);
});

test("launch preserves a custom project name set while preparing the automatic rename", async (t) => {
  const f = await fixture(t);
  f.task.repos = [{ name: "zootree", target_branch: null }];
  f.controls.manualProjectNameDuringRename = "手动设置的项目名";
  assert.deepEqual(await f.board.act({ kind: "start", ...f.target, provider: "codex" }, f.paseo), {
    state: "ok", workspaceId: "workspace-fixture", agentId: "agent-fixture",
  });
  assert.equal(f.project.projectDisplayName, "手动设置的项目名");
});

test("launch preserves shared and custom project names, and normal open skips naming", async (t) => {
  await t.test("shared project", async (t) => {
    const f = await fixture(t);
    f.task.repos = [{ name: "zootree", target_branch: null }];
    f.project.projectRootPath = dirname(f.task.workspace_dir);
    f.project.projectDisplayName = basename(f.project.projectRootPath);
    assert.equal((await f.board.act({ kind: "start", ...f.target, provider: "codex" }, f.paseo)).state, "ok");
    assert.equal(f.renameProject.mock.callCount(), 0);
  });
  await t.test("custom name equal to the directory name", async (t) => {
    const f = await fixture(t);
    f.task.repos = [{ name: "zootree", target_branch: null }];
    f.project.projectCustomName = f.task.name;
    assert.equal((await f.board.act({ kind: "start", ...f.target, provider: "codex" }, f.paseo)).state, "ok");
    assert.equal(f.renameProject.mock.callCount(), 0);
  });
  await t.test("normal open", async (t) => {
    const f = await fixture(t);
    f.task.repos = [{ name: "zootree", target_branch: null }];
    f.task.status = "in_progress";
    assert.equal((await f.board.act({ kind: "open", ...f.target }, f.paseo)).state, "ok");
    assert.equal(f.renameProject.mock.callCount(), 0);
  });
});

test("profile settings and an exact custom prompt survive restart and launch retry", async (t) => {
  const f = await fixture(t);
  f.controls.fail = true;
  const prompt = "  自定义任务\n保留空格、中文和换行。\n";
  const result = await f.board.act(action.parse({ kind: "start", ...f.target, profileId: "review", prompt }), f.paseo);
  assert.equal(result.state, "error");
  const expected = {
    provider: "codex/review-model", modeId: "plan", thinkingOptionId: "high",
    options: { legacy: true, shared: "new", service_tier: "fast" }, systemPrompt: "认真检查边界条件。",
  };
  assert.deepEqual(f.calls[0].config, expected);
  assert.equal(f.calls[0].prompt, prompt);
  assert.equal(f.state.read().tasks[f.task.name].followUp, "launch");

  f.controls.profiles = [];
  f.controls.fail = false;
  f.task.description = "任务描述已变更";
  const board = new BoardService(f.zootree, new State(f.statePath));
  assert.deepEqual(await board.act({ kind: "retry", ...f.target }, f.paseo), {
    state: "ok", workspaceId: "workspace-fixture", agentId: "agent-fixture",
  });
  assert.deepEqual(f.calls[1], f.calls[0]);
  assert.deepEqual(f.calls[1].config, expected);
  assert.equal(f.controls.configReads, 1);
  assert.equal(f.mutate.mock.callCount(), 1);
  assert.equal((await board.act({ kind: "start", ...f.target, provider: "codex" }, f.paseo)).state, "ok");
  assert.equal(f.calls.length, 2);
});

test("a provider launch keeps the existing default model and task prompt behavior", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.board.act(action.parse({ kind: "start", ...f.target, provider: "codex" }), f.paseo)).state, "ok");
  assert.deepEqual(f.calls[0].config, { provider: "codex/default-model" });
  assert.equal(f.calls[0].prompt, "实现任务\n\n完整描述\n第二行");
  assert.equal(f.controls.configReads, 0);
});

test("profiles without a model use the provider default", async (t) => {
  const f = await fixture(t);
  Reflect.deleteProperty(f.controls.profiles[0], "model");
  assert.equal((await f.board.act({ kind: "start", ...f.target, profileId: "review" }, f.paseo)).state, "ok");
  assert.equal(f.calls[0].config.provider, "codex/default-model");
  assert.equal(f.calls[0].prompt, "实现任务\n\n完整描述\n第二行");
});

test("invalid profile selections are rejected before creating worktrees", async (t) => {
  for (const reason of ["missing", "provider", "model"]) await t.test(reason, async (t) => {
    const f = await fixture(t);
    if (reason === "missing") f.controls.profiles = [];
    if (reason === "provider") f.controls.profiles[0].provider = "offline";
    if (reason === "model") f.controls.profiles[0].model = "removed-model";
    const result = await f.board.act({ kind: "start", ...f.target, profileId: "review" }, f.paseo);
    assert.equal(result.state, "error");
    if (result.state === "error") assert.match(messageText(result.message), /不存在|不可用/);
    assert.equal(f.mutate.mock.callCount(), 0);
    assert.equal(f.calls.length, 0);
  });
});

test("pending launches saved by earlier versions remain recoverable", async (t) => {
  const f = await fixture(t);
  f.task.status = "in_progress";
  f.state.update((state) => {
    state.tasks[f.task.name] = { createdAt: f.task.created_at, followUp: "launch",
      provider: "codex", model: "review-model", agentRequest: "legacy-request" };
  });
  const board = new BoardService(f.zootree, new State(f.statePath));
  assert.equal((await board.act({ kind: "retry", ...f.target }, f.paseo)).state, "ok");
  assert.deepEqual(f.calls[0].config, { provider: "codex/review-model" });
  assert.equal(f.calls[0].prompt, "实现任务\n\n完整描述\n第二行");
  assert.equal(f.calls[0].idempotencyKey, "legacy-request");
});

test("start requests require one launch selection and reject blank custom prompts", () => {
  const input = { kind: "start", name: "calm-fox", createdAt: "2026-12-03T00:00:00Z" };
  assert.equal(action.safeParse(input).success, false);
  assert.equal(action.safeParse({ ...input, provider: "codex", profileId: "review" }).success, false);
  assert.equal(action.safeParse({ ...input, provider: "codex", prompt: " \n " }).success, false);
});
