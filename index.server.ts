import { randomUUID } from "node:crypto";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { actionRpc, boardRpc, boardQueryRpc, readLogsRpc, reportLogRpc, branchesRpc, detailRpc, draftIdRpc, dismissOperationRpc, stopOperationRpc, skillRpc, repoManageRpc, inspectRepoRpc } from "./shared/rpc.ts";
import { BoardService } from "./server/board.ts";
import { manageSkill } from "./server/skills.ts";
import { errorMessage } from "./shared/messages.ts";

async function readResult<T>(read: () => Promise<T>) {
  try { return await read(); }
  catch (error) { return { error: errorMessage(error) }; }
}

export default function contribute(server: PluginServerContext) {
  const board = new BoardService();
  server.handle(draftIdRpc, () => ({ id: randomUUID() }));
  server.handle(boardRpc, (_, { paseo }) => board.snapshot(paseo));
  server.handle(boardQueryRpc, (request, { paseo }) => board.query(request, paseo));
  server.handle(readLogsRpc, ({ clientId, throughSequence }) => { board.readLogs(clientId, throughSequence); return {}; });
  server.handle(reportLogRpc, (request) => { board.reportLog(request); return {}; });
  server.handle(detailRpc, ({ name }) => readResult(() => board.zootree.info(name)));
  server.handle(branchesRpc, async (source) => {
    try {
      return { ...await board.repositories.branches(source), error: null };
    } catch (error) {
      return { branches: [], currentBranch: null, error: errorMessage(error) };
    }
  });
  server.handle(actionRpc, ({ id, action }, { paseo }) => board.submit(id, action, paseo));
  server.handle(stopOperationRpc, ({ id }) => readResult(async () => {
    await board.stop(id);
    return {};
  }));
  server.handle(dismissOperationRpc, ({ id }) => {
    board.dismiss(id);
    return {};
  });
  server.handle(skillRpc, ({ provider, install }) => manageSkill(provider, install));
  server.handle(repoManageRpc, (request) => readResult(() => board.manageRepo(request)));
  server.handle(inspectRepoRpc, ({ path, name }) => readResult(() => board.repositories.inspect(path, name)));
  return () => {};
}
