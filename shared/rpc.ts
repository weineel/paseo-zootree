import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const name = z.string().regex(/^[a-zA-Z0-9_-]+$/);
export const status = z.enum(["pending", "in_progress", "done", "canceled"]);
export const repoRef = z.object({ name, target_branch: z.string().min(1).nullable() });
export const repo = z.object({ name, path: z.string(), default_target_branch: z.string().nullable() });
export const workspace = z.object({
  name, title: z.string(), status, workspace_dir: z.string(),
  branch: z.string(), repos: z.array(repoRef), created_at: z.string(),
});
export const detail = workspace.extend({ description: z.string() });
export const draft = z.object({ title: z.string().trim().min(1), description: z.string() });
const backlogItem = draft.extend({ id: z.string().uuid() });
export const branchSwitch = z.object({
  repo: name, current: z.string(), target: z.string(), workspace_branch: z.string(),
});
export const diagnostics = z.object({
  path: z.string().nullable(), version: z.string().nullable(), config: z.string().nullable(),
  error: z.string().nullable(),
});
const followUp = z.enum(["launch", "reopen", "archive"]);
const card = workspace.extend({
  inReview: z.boolean(), workspaceId: z.string().nullable(), agentId: z.string().nullable(),
  followUp: followUp.nullable(),
});
const workspaceAction = z.object({ name, createdAt: z.string() });
export const action = z.discriminatedUnion("kind", [
  draft.extend({ kind: z.literal("save-backlog"), id: z.string().uuid().optional() }),
  z.object({ kind: z.literal("delete-backlog"), id: z.string().uuid() }),
  draft.extend({
    kind: z.literal("create"), id: z.string().uuid(), fromBacklog: z.boolean(),
    repos: z.array(repoRef.extend({ target_branch: z.string().min(1) })).min(1),
  }),
  workspaceAction.extend({ kind: z.literal("review"), value: z.boolean() }),
  workspaceAction.extend({ kind: z.literal("start"), provider: z.string().min(1) }),
  workspaceAction.extend({ kind: z.literal("open") }),
  workspaceAction.extend({ kind: z.literal("retry") }),
  workspaceAction.extend({
    kind: z.literal("done"), strategy: z.enum(["squash", "rebase", "merge"]), clean: z.boolean(),
    push: z.boolean(), force: z.boolean(), switches: z.array(branchSwitch).optional(),
  }),
  workspaceAction.extend({
    kind: z.literal("cancel"), clean: z.boolean(), confirmed: z.boolean().optional(),
  }),
  workspaceAction.extend({
    kind: z.literal("reopen"), from: z.array(z.string()).optional(),
    overwrite: z.array(name).optional(),
  }),
]);
const outcome = z.discriminatedUnion("state", [
  z.object({ state: z.literal("ok"), workspaceId: z.string().optional(), agentId: z.string().optional() }),
  z.object({ state: z.literal("error"), message: z.string() }),
  z.object({ state: z.literal("switches"), switches: z.array(branchSwitch) }),
  z.object({ state: z.literal("uncommitted"), repos: z.array(name) }),
]);

export const boardRpc = defineRpc({
  name: "board.read", input: z.object({}),
  output: z.object({ diagnostics, backlog: z.array(backlogItem), workspaces: z.array(card), repos: z.array(repo) }),
});
export const branchesRpc = defineRpc({
  name: "board.branches", input: z.object({ name }),
  output: z.object({ branches: z.array(z.string()), error: z.string().nullable() }),
});
export const detailRpc = defineRpc({
  name: "board.detail", input: z.object({ name }),
  output: detail,
});
export const actionRpc = defineRpc({ name: "board.act", input: action, output: outcome });
export const skillProvider = z.enum(["codex", "claude"]);
export const skillRpc = defineRpc({
  name: "skill.manage", input: z.object({ provider: skillProvider, install: z.boolean() }),
  output: z.object({
    status: z.enum(["missing", "installed", "already-installed", "conflict", "error"]),
    path: z.string(), version: z.literal("v0.2.3"), message: z.string(),
  }),
});

export type Action = z.infer<typeof action>;
export type Outcome = z.infer<typeof outcome>;
export type Board = z.infer<typeof boardRpc.output>;
export type Workspace = z.infer<typeof workspace>;
export type Detail = z.infer<typeof detail>;
export type Diagnostics = z.infer<typeof diagnostics>;
export type SkillProvider = z.infer<typeof skillProvider>;

export const draftIdRpc = defineRpc({
  name: "board.draft-id", input: z.object({}), output: z.object({ id: z.string().uuid() }),
});
