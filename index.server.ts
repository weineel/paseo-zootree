import { randomUUID } from "node:crypto";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { actionRpc, boardRpc, branchesRpc, detailRpc, draftIdRpc, dismissOperationRpc, stopOperationRpc, skillRpc, repoManageRpc } from "./shared/rpc.ts";
import { BoardService } from "./server/board.ts";
import { manageSkill } from "./server/skills.ts";
import { message } from "./server/zootree.ts";

export default function contribute(server: PluginServerContext) {
  const board = new BoardService();
  server.handle(draftIdRpc, () => ({ id: randomUUID() }));
  server.handle(boardRpc, (_, { paseo }) => board.snapshot(paseo));
  server.handle(detailRpc, ({ name }) => board.zootree.info(name));
  server.handle(branchesRpc, async ({ name }) => {
    try {
      return { ...await board.branches(name), error: null };
    } catch (error) {
      return { branches: [], currentBranch: null, error: message(error) };
    }
  });
  server.handle(actionRpc, ({ id, action }, { paseo }) => board.submit(id, action, paseo));
  server.handle(stopOperationRpc, async ({ id }) => {
    await board.stop(id);
    return {};
  });
  server.handle(dismissOperationRpc, ({ id }) => {
    board.dismiss(id);
    return {};
  });
  server.handle(skillRpc, ({ provider, install }) => manageSkill(provider, install));
  server.handle(repoManageRpc, (request) => board.manageRepo(request));
  return () => {};
}
