import { isAbsolute } from "node:path";
import { execCommand } from "@getpaseo/plugin/server";
import { z } from "zod";
import { message } from "./zootree.ts";

/** The public plugin SDK has no project removal API in Paseo 0.17.5. */
export async function removePaseoProject(projectId: string): Promise<void> {
  const home = process.env.PASEO_HOME;
  if (!home || !isAbsolute(home)) throw new Error("缺少插件宿主的绝对 PASEO_HOME，无法确定要移除项目的 Paseo 实例。");
  const binary = process.env.PASEO_CLI?.trim() || "paseo";
  if (binary !== "paseo" && !isAbsolute(binary)) throw new Error("宿主 PASEO_CLI 必须是可执行文件的绝对路径。");
  const env = { ...process.env };
  delete env.PASEO_HOST;
  delete env.PASEO_PASSWORD;
  try {
    const options = { env, cwd: home, timeout: 30_000, maxBuffer: 1_048_576 };
    const help = await execCommand(binary, ["project", "delete", "--help"], options);
    if (!["<project-id>", "--home", "--json"].every((flag) => help.stdout.includes(flag))) {
      throw new Error("Paseo CLI 不支持按 daemon home 移除项目，请更新 Paseo CLI（已验证 0.18.2）。");
    }
    const { stdout } = await execCommand(binary, ["project", "delete", "--home", home, "--json", "--", projectId], options);
    z.object({ projectId: z.literal(projectId) }).parse(JSON.parse(stdout));
  } catch (error) {
    throw new Error(`Paseo 项目移除失败，请检查宿主 Paseo CLI。 ${message(error)}`);
  }
}
