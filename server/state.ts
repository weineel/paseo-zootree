import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import { boardOperation, draft, name } from "../shared/rpc.ts";

const taskState = z.object({
  createdAt: z.string(),
  inReview: z.boolean().optional(),
  reopened: z.boolean().optional(),
  workspaceId: z.string().optional(),
  archivedInPaseo: z.boolean().optional(),
  agentId: z.string().optional(),
  agentRequest: z.string().optional(),
  provider: z.string().optional(),
  model: z.string().optional(),
  followUp: z.enum(["launch", "reopen", "archive"]).optional(),
});
const trackedOperation = boardOperation.extend({
  dispatched: z.boolean().optional(),
  observing: z.boolean().optional(),
});
export type TrackedOperation = z.infer<typeof trackedOperation>;
const creation = z.discriminatedUnion("status", [
  z.object({ status: z.literal("dispatching") }),
  z.object({ status: z.literal("accepted"), operationId: z.string() }),
  z.object({ status: z.literal("created"), name }),
]);
const boardState = z.object({
  version: z.literal(1),
  backlog: z.array(draft.extend({ id: z.string().uuid() })),
  tasks: z.record(z.string(), taskState),
  creations: z.record(z.string(), creation).default({}),
  operations: z.array(trackedOperation).default([]),
});
export type TaskState = z.infer<typeof taskState>;
type BoardState = z.infer<typeof boardState>;

export class State {
  constructor(private readonly path = join(resolve(process.env.PASEO_HOME ?? join(homedir(), ".paseo")), "zootree-paseo", "board.json")) {}

  read(): BoardState {
    try {
      return boardState.parse(JSON.parse(readFileSync(this.path, "utf8")));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, backlog: [], tasks: {}, creations: {}, operations: [] };
      throw new Error(`无法读取看板数据 ${this.path}（${error instanceof Error ? error.message : String(error)}）`);
    }
  }

  update(change: (state: BoardState) => void): void {
    const state = this.read();
    change(state);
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
