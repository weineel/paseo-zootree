import { msg, MessageError, errorMessage } from "../shared/messages.ts";
import { randomUUID } from "node:crypto";
import { closeSync, existsSync, fsyncSync, linkSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import { agentConfig, backlogItem, boardLog, boardOperation, name, repoRef } from "../shared/rpc.ts";

const taskState = z.object({
  createdAt: z.string(),
  inReview: z.boolean().optional(),
  reopened: z.boolean().optional(),
  workspaceId: z.string().optional(),
  projectId: z.string().optional(),
  workspacePath: z.string().optional(),
  workspaceSourcePath: z.string().optional(),
  workspaceTitlePending: z.boolean().optional(),
  paseoCleanupComplete: z.boolean().optional(),
  deleteRequested: z.boolean().optional(),
  deleteCleanupFor: z.string().optional(),
  deleteWorktreesCleaned: z.boolean().optional(),
  archivedInPaseo: z.boolean().optional(),
  agentId: z.string().optional(),
  agentRequest: z.string().optional(),
  provider: z.string().optional(),
  model: z.string().optional(),
  agentConfig: agentConfig.optional(),
  prompt: z.string().optional(),
  followUp: z.enum(["launch", "reopen", "archive"]).optional(),
});
const trackedOperation = boardOperation.extend({
  dispatched: z.boolean().optional(),
  observing: z.boolean().optional(),
  logId: z.string().uuid().optional(),
});
export type TrackedOperation = z.infer<typeof trackedOperation>;
const creation = z.discriminatedUnion("status", [
  z.object({ status: z.literal("dispatching") }),
  z.object({ status: z.literal("accepted"), operationId: z.string(), registeredRepos: z.array(name).optional(),
    expected: z.object({ workspace: name, title: z.string(), repos: z.array(repoRef) }).optional() }),
  z.object({ status: z.literal("created"), name }),
]);
const repoOperation = z.discriminatedUnion("status", [
  z.object({ status: z.literal("dispatching"), startedAt: z.string().optional() }),
  z.object({ status: z.literal("accepted"), id: z.string() }),
]);
export type RepoOperation = z.infer<typeof repoOperation>;
const boardState = z.object({
  version: z.literal(1),
  backlog: z.array(backlogItem),
  tasks: z.record(z.string(), taskState),
  creations: z.record(z.string(), creation).default({}),
  repoOperations: z.record(z.string(), repoOperation).default({}),
  operations: z.array(trackedOperation).default([]),
  logs: z.array(boardLog.extend({ upgradedReport: z.string().optional() })).default([]),
  logSequence: z.number().int().nonnegative().default(0),
  logReadThrough: z.record(z.string(), z.number().int().nonnegative()).default({}),
  logReadEntries: z.record(z.string(), z.record(z.string(), z.number().int().nonnegative())).default({}),
  activeLogs: z.record(z.string(), z.string()).default({}),
  logKeys: z.record(z.string(), z.string()).default({}),
});
export type TaskState = z.infer<typeof taskState>;
export type BoardState = z.infer<typeof boardState>;

function syncDirectory(path: string): void {
  const fd = openSync(path, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

export class State {
  private readonly path: string;
  private readonly legacyPath?: string;
  private warnedAboutConflict = false;

  constructor(path?: string) {
    const home = resolve(process.env.PASEO_HOME ?? join(homedir(), ".paseo"));
    this.path = path ?? join(home, "paseo-zootree", "board.json");
    this.legacyPath = path === undefined ? join(home, "zootree-paseo", "board.json") : undefined;
  }

  private warnAboutConflict(): void {
    if (!this.warnedAboutConflict) {
      console.warn(`新旧看板数据同时存在，使用 ${this.path}；旧文件 ${this.legacyPath} 已保留，请检查后手动处理。`);
      this.warnedAboutConflict = true;
    }
  }

  private migrateLegacy(): BoardState | undefined {
    if (!this.legacyPath) return undefined;
    let contents: string;
    try {
      contents = readFileSync(this.legacyPath, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
    const state = boardState.parse(JSON.parse(contents));
    mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
    const temp = `${this.path}.${randomUUID()}.tmp`;
    try {
      const fd = openSync(temp, "wx", 0o600);
      try {
        writeFileSync(fd, contents);
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      try {
        // Atomically publish without replacing a new board created by another process.
        linkSync(temp, this.path);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        this.warnAboutConflict();
        return boardState.parse(JSON.parse(readFileSync(this.path, "utf8")));
      }
      // Persist the file link and its containing directory before removing the source.
      syncDirectory(dirname(this.path));
      syncDirectory(dirname(dirname(this.path)));
      unlinkSync(this.legacyPath);
      return state;
    } finally {
      rmSync(temp, { force: true });
    }
  }

  read(): BoardState {
    try {
      let contents: string;
      try {
        contents = readFileSync(this.path, "utf8");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          return this.migrateLegacy() ?? boardState.parse({ version: 1, backlog: [], tasks: {} });
        }
        throw error;
      }
      const state = boardState.parse(JSON.parse(contents));
      if (this.legacyPath && existsSync(this.legacyPath)) this.warnAboutConflict();
      return state;
    } catch (error) {
      throw new MessageError(msg("error.boardState", { path: this.path }, [errorMessage(error)]));
    }
  }

  update(change: (state: BoardState) => void): void {
    const state = this.read();
    const before = JSON.stringify(state);
    change(state);
    if (JSON.stringify(state) === before) return;
    mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
    const temp = `${this.path}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temp, JSON.stringify(state, null, 2) + "\n", { flag: "wx", mode: 0o600 });
      renameSync(temp, this.path);
    } finally {
      rmSync(temp, { force: true });
    }
  }
}
