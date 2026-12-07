import { msg, MessageError, errorMessage } from "../shared/messages.ts";
import { isAbsolute } from "node:path";
import { execCommand } from "@getpaseo/plugin/server";
import { z } from "zod";

// The public plugin SDK 0.17.5 exposes project reads, while mutations use the host CLI.
async function runProjectCommand(command: "delete" | "rename", args: string[], response: z.ZodType,
  shouldWrite?: () => Promise<boolean>): Promise<void> {
  const home = process.env.PASEO_HOME;
  if (!home || !isAbsolute(home)) throw new MessageError(msg("error.paseoHomeMissing"));
  const binary = process.env.PASEO_CLI?.trim() || "paseo";
  if (binary !== "paseo" && !isAbsolute(binary)) throw new MessageError(msg("error.paseoCliPath"));
  const env = { ...process.env };
  delete env.PASEO_HOST;
  delete env.PASEO_PASSWORD;
  try {
    const options = { env, cwd: home, timeout: 30_000, maxBuffer: 1_048_576 };
    const help = await execCommand(binary, ["project", command, "--help"], options);
    if (!["<project-id>", "--home", "--json"].every((flag) => help.stdout.includes(flag))) {
      throw new MessageError(msg("error.paseoCliProjectUnsupported"));
    }
    if (shouldWrite && !await shouldWrite()) return;
    const { stdout } = await execCommand(binary, ["project", command, "--home", home, "--json", "--", ...args], options);
    response.parse(JSON.parse(stdout));
  } catch (error) {
    throw new MessageError(msg("error.paseoCliProjectFailed", undefined, [errorMessage(error)]));
  }
}

export function removePaseoProject(projectId: string): Promise<void> {
  return runProjectCommand("delete", [projectId], z.object({ projectId: z.literal(projectId) }));
}

export function renamePaseoProject(projectId: string, name: string, isStillDefault: () => Promise<boolean>): Promise<void> {
  return runProjectCommand("rename", [projectId, name], z.object({ projectId: z.literal(projectId), name: z.literal(name) }), isStillDefault);
}
