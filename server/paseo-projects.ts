import { isAbsolute } from "node:path";
import { execCommand } from "@getpaseo/plugin/server";
import { z } from "zod";
import { message } from "./zootree.ts";

// The public plugin SDK 0.17.5 exposes project reads, while mutations use the host CLI.
async function runProjectCommand(command: "delete" | "rename", args: string[], response: z.ZodType,
  shouldWrite?: () => Promise<boolean>): Promise<void> {
  const action = command === "delete" ? "移除" : "改名";
  const home = process.env.PASEO_HOME;
  if (!home || !isAbsolute(home)) throw new Error(`缺少插件宿主的绝对 PASEO_HOME，无法确定要${action}项目的 Paseo 实例。`);
  const binary = process.env.PASEO_CLI?.trim() || "paseo";
  if (binary !== "paseo" && !isAbsolute(binary)) throw new Error("宿主 PASEO_CLI 必须是可执行文件的绝对路径。");
  const env = { ...process.env };
  delete env.PASEO_HOST;
  delete env.PASEO_PASSWORD;
  try {
    const options = { env, cwd: home, timeout: 30_000, maxBuffer: 1_048_576 };
    const help = await execCommand(binary, ["project", command, "--help"], options);
    if (!["<project-id>", "--home", "--json"].every((flag) => help.stdout.includes(flag))) {
      throw new Error(`Paseo CLI 不支持按 daemon home 执行项目${action}，请更新 Paseo CLI（已验证 0.18.2）。`);
    }
    if (shouldWrite && !await shouldWrite()) return;
    const { stdout } = await execCommand(binary, ["project", command, "--home", home, "--json", "--", ...args], options);
    response.parse(JSON.parse(stdout));
  } catch (error) {
    throw new Error(`Paseo 项目${action}失败，请检查宿主 Paseo CLI。 ${message(error)}`);
  }
}

export function removePaseoProject(projectId: string): Promise<void> {
  return runProjectCommand("delete", [projectId], z.object({ projectId: z.literal(projectId) }));
}

export function renamePaseoProject(projectId: string, name: string, isStillDefault: () => Promise<boolean>): Promise<void> {
  return runProjectCommand("rename", [projectId, name], z.object({ projectId: z.literal(projectId), name: z.literal(name) }), isStillDefault);
}
