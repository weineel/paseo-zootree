import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import { messageSchema } from "./messages.ts";

export const name = z.string().regex(/^[a-zA-Z0-9_-]+$/);
export const status = z.enum(["pending", "in_progress", "done", "canceled"]);
export function isArchived(task: { status: z.infer<typeof status> }): boolean {
  return task.status === "done" || task.status === "canceled";
}
export const repoRef = z.object({ name, target_branch: z.string().min(1).nullable() });
export const repo = z.object({ name, path: z.string(), default_target_branch: z.string().nullable() });
const repoPath = z.string().trim().min(1);
const targetBranch = z.string().min(1);
const registeredSelection = z.object({ name, path: repoPath, target_branch: targetBranch });
const pendingSelection = z.object({ pending: z.literal(true), path: repoPath, name: name.optional(), target_branch: targetBranch }).strict();
const backlogSelection = z.union([pendingSelection, registeredSelection.strict()]);
const taskSelection = z.union([pendingSelection, registeredSelection.partial({ path: true }).strict()]);
export type RegisteredSelection = z.infer<typeof registeredSelection>;
export type RepoSelection = z.infer<typeof taskSelection>;
export function sameRepoSelection(a: RegisteredSelection, b: RepoSelection) {
  return a.name === b.name && a.path === b.path && a.target_branch === b.target_branch;
}
export const cleanupOperation = z.enum(["done", "cancel"]);
export const cleanupProcess = z.object({ pid: z.number().int().positive(), command: z.string() });
export const workspace = z.object({
  name, title: z.string(), status, workspace_dir: z.string(),
  branch: z.string(), repos: z.array(repoRef), created_at: z.string(), cleanup_pending: cleanupOperation.optional(),
  cleanup_pending_id: z.string().optional(), reopened_at: z.string().optional(),
});
export const detail = workspace.extend({ description: z.string() });
export function taskPrompt(task: { title: string; description: string }) {
  return [task.title, task.description].filter(Boolean).join("\n\n");
}
export const agentConfig = z.object({
  provider: z.string().min(1),
  modeId: z.string().optional(),
  thinkingOptionId: z.string().optional(),
  options: z.record(z.string(), z.unknown()).optional(),
  systemPrompt: z.string().optional(),
});
export const draft = z.object({ title: z.string().trim().min(1), description: z.string() });
export const backlogItem = draft.extend({ id: z.string().uuid(), created_at: z.string().optional(), repos: z.array(registeredSelection).optional() });
export const branchSwitch = z.object({
  repo: name, current: z.string(), target: z.string(), workspace_branch: z.string(),
});
export const diagnostics = z.object({
  path: z.string().nullable(), version: z.string().nullable(), config: z.string().nullable(),
  error: messageSchema.nullable(),
});
const followUp = z.enum(["launch", "reopen", "archive"]);
export const cancelChange = z.object({ repo: name, fingerprint: z.string() });
const card = workspace.extend({
  inReview: z.boolean(), workspaceId: z.string().nullable(), agentId: z.string().nullable(),
  followUp: followUp.nullable(),
});
const workspaceAction = z.object({ name, createdAt: z.string() });
const cleanupAction = workspaceAction.extend({ continueCleanup: z.string().uuid().optional(), processes: z.array(cleanupProcess).optional() });
export const action = z.discriminatedUnion("kind", [
  draft.extend({ kind: z.literal("save-backlog"), id: z.string().uuid().optional(), repos: z.array(backlogSelection).optional() }),
  z.object({ kind: z.literal("delete-backlog"), id: z.string().uuid() }),
  draft.extend({
    kind: z.literal("create"), id: z.string().uuid(), fromBacklog: z.boolean(),
    repos: z.array(taskSelection).min(1),
  }),
  workspaceAction.extend({ kind: z.literal("review"), value: z.boolean() }),
  workspaceAction.extend({
    kind: z.literal("start"), provider: z.string().min(1).optional(), profileId: z.string().min(1).optional(),
    prompt: z.string().refine((value) => value.trim().length > 0, "Enter a startup prompt.").optional(),
  }).refine((value) => Boolean(value.provider) !== Boolean(value.profileId), "Select a provider or an agent profile."),
  workspaceAction.extend({ kind: z.literal("open") }),
  workspaceAction.extend({ kind: z.literal("retry") }),
  cleanupAction.extend({
    kind: z.literal("done"), strategy: z.enum(["squash", "rebase", "merge"]), clean: z.boolean(),
    push: z.boolean(), force: z.boolean(), repos: z.array(name).optional(), switches: z.array(branchSwitch).optional(),
  }),
  cleanupAction.extend({
    kind: z.literal("cancel"), clean: z.boolean(), changes: z.array(cancelChange).optional(),
  }),
  workspaceAction.extend({ kind: z.literal("delete"), changes: z.array(cancelChange).optional() }),
  workspaceAction.extend({
    kind: z.literal("reopen"), from: z.array(z.string()).optional(),
    overwrite: z.array(name).optional(), preview: z.boolean().optional(),
  }),
]);
export const outcome = z.discriminatedUnion("state", [
  z.object({ state: z.literal("ok"), workspaceId: z.string().optional(), agentId: z.string().optional(), warnings: z.array(messageSchema).optional() }),
  z.object({ state: z.literal("error"), message: messageSchema, cleanup: cleanupOperation.optional(), cleanupId: z.string().optional() }),
  z.object({ state: z.literal("switches"), switches: z.array(branchSwitch) }),
  z.object({ state: z.literal("cleanup-processes"), processes: z.array(cleanupProcess) }),
  z.object({ state: z.literal("uncommitted"), changes: z.array(cancelChange) }),
  z.object({ state: z.literal("preview"), lines: z.array(z.string()) }),
  z.object({ state: z.literal("running"), operationId: z.string(), message: messageSchema.optional() }),
  z.object({ state: z.literal("observed"), message: messageSchema }),
]);

export const boardOperation = z.object({
  id: z.string().uuid(),
  input: action,
  operationId: z.string().optional(),
  result: outcome.optional(),
});
export type BoardOperation = z.infer<typeof boardOperation>;

export const boardRpc = defineRpc({
  name: "board.read", input: z.object({}),
  output: z.object({ diagnostics, backlog: z.array(backlogItem), workspaces: z.array(card),
    repos: z.array(repo.extend({ blockedBy: z.array(messageSchema).optional() })),
    reposError: messageSchema.nullable(), operations: z.array(boardOperation) }),
});
export const laneIds = ["backlog", "pending", "in_progress", "done", "canceled"] as const;
export const laneId = z.enum(laneIds);
export const boardFilter = z.object({ keyword: z.string(), repos: z.array(name), unassigned: z.boolean() });
const laneLimit = z.number().int().positive().default(30);
export const boardLimits = z.object({
  backlog: laneLimit, pending: laneLimit, in_progress: laneLimit, done: laneLimit, canceled: laneLimit,
});
export const boardQueryRequest = z.object({
  clientId: z.string().trim().min(1), filter: boardFilter,
  limits: boardLimits.default({ backlog: 30, pending: 30, in_progress: 30, done: 30, canceled: 30 }),
});
export const boardLog = z.object({
  id: z.string().uuid(), sequence: z.number().int().nonnegative(), createdAt: z.string(),
  severity: z.enum(["info", "success", "warning", "error"]), source: z.string(),
  title: messageSchema, message: messageSchema, operationRecordId: z.string().uuid().optional(),
});
export const logReport = z.object({
  source: z.string().trim().min(1), key: z.string().min(1), severity: boardLog.shape.severity,
  // Omitted: an event. true: a continuous diagnosis. false: that diagnosis recovered.
  title: messageSchema, message: messageSchema, active: z.boolean().optional(),
  readByClientId: z.string().trim().min(1).optional(),
});
const lanePage = z.object({ total: z.number().int().nonnegative(), hasMore: z.boolean() });
export const boardQueryRpc = defineRpc({
  name: "board.query", input: boardQueryRequest,
  output: boardRpc.output.extend({
    operations: z.array(boardOperation.extend({ canContinueCleanup: z.boolean().optional() })),
    querySupported: z.boolean().nullable(), pages: z.record(laneId, lanePage),
    filterRepos: z.array(z.object({ name, registered: z.boolean() })),
    logs: z.array(boardLog), unreadExceptions: z.number().int().nonnegative(), logSequence: z.number().int().nonnegative(),
  }),
});
export const readLogsRpc = defineRpc({
  name: "board.logs.read", input: z.object({ clientId: z.string().trim().min(1), throughSequence: z.number().int().nonnegative() }),
  output: z.object({}),
});
export const reportLogRpc = defineRpc({ name: "board.logs.report", input: logReport, output: z.object({}) });
export type LaneId = z.infer<typeof laneId>;
export type BoardFilter = z.infer<typeof boardFilter>;
export type BoardLimits = z.infer<typeof boardLimits>;
export type BoardQueryRequest = z.infer<typeof boardQueryRequest>;
export type BoardQuery = z.infer<typeof boardQueryRpc.output>;
export type BoardLog = z.infer<typeof boardLog>;
export type LogReport = z.infer<typeof logReport>;
export const repoManageRpc = defineRpc({
  name: "repo.manage",
  input: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("add"), path: repoPath, name: name.optional() }),
    z.object({ kind: z.literal("remove"), name }),
    z.object({ kind: z.literal("status"), operationId: z.string().min(1) }),
  ]),
  output: z.object({ operationId: z.string().optional(), repoName: z.string().optional(), error: messageSchema.optional() }),
});
export type RepoRequest = z.infer<typeof repoManageRpc.input>;
export const inspectRepoRpc = defineRpc({
  name: "repo.inspect", input: z.object({ path: repoPath, name: name.optional() }),
  output: z.union([z.object({ path: repoPath, registered: repo.nullable() }), z.object({ error: messageSchema })]),
});
export const branchesRpc = defineRpc({
  name: "board.branches", input: z.union([z.object({ name }), z.object({ path: repoPath })]),
  output: z.object({ branches: z.array(z.string()), currentBranch: z.string().nullable(), error: messageSchema.nullable() }),
});
export const detailRpc = defineRpc({
  name: "board.detail", input: z.object({ name }),
  output: z.union([detail, z.object({ error: messageSchema })]),
});
export const actionRpc = defineRpc({
  name: "board.act", input: z.object({ id: z.string().uuid(), action }), output: boardOperation,
});
export const stopOperationRpc = defineRpc({
  name: "board.operation-stop", input: z.object({ id: z.string().uuid() }), output: z.object({ error: messageSchema.optional() }),
});
export const dismissOperationRpc = defineRpc({
  name: "board.operation-dismiss", input: z.object({ id: z.string().uuid() }), output: z.object({}),
});
export const skillProvider = z.enum(["codex", "claude"]);
export const skillRpc = defineRpc({
  name: "skill.manage", input: z.object({ provider: skillProvider, install: z.boolean() }),
  output: z.object({
    status: z.enum(["missing", "installed", "already-installed", "conflict", "error"]),
    path: z.string(), version: z.literal("v0.2.3"), message: messageSchema,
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
