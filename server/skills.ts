import { msg, errorMessage } from "../shared/messages.ts";
import { link, lstat, mkdir, mkdtemp, readFile, readdir, rm, rmdir, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { SkillProvider } from "../shared/rpc.ts";
import files from "./official-skill.json" with { type: "json" };

const version = "v0.2.3" as const;
const entries = Object.entries(files);
const skillDirectories = ["agents", "references"];
const locks = new Map<string, Promise<unknown>>();

async function inspect(path: string): Promise<"missing" | "already-installed" | "conflict"> {
  try {
    if (!(await lstat(path)).isDirectory()) return "conflict";
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "missing";
    throw error;
  }
  try {
    const expectedRoot = ["SKILL.md", ...skillDirectories].sort().join("\n");
    if ((await readdir(path)).sort().join("\n") !== expectedRoot) return "conflict";
    for (const directory of skillDirectories) {
      if (!(await lstat(join(path, directory))).isDirectory()) return "conflict";
      const expected = entries.filter(([name]) => dirname(name) === directory)
        .map(([name]) => name.split("/")[1]).sort().join("\n");
      if ((await readdir(join(path, directory))).sort().join("\n") !== expected) return "conflict";
    }
    for (const [name, contents] of entries) {
      const target = join(path, name);
      if (!(await lstat(target)).isFile() || !(await readFile(target)).equals(Buffer.from(contents))) {
        return "conflict";
      }
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "conflict";
    throw error;
  }
  return "already-installed";
}

async function installFiles(path: string) {
  await mkdir(dirname(path), { recursive: true });
  const staged = await mkdtemp(join(dirname(path), ".zootree-usage-"));
  try {
    for (const directory of skillDirectories) await mkdir(join(staged, directory));
    for (const [name, contents] of entries) {
      await writeFile(join(staged, name), contents, { flag: "wx" });
    }

    try {
      await mkdir(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") return inspect(path);
      throw error;
    }
    const directories = [path];
    const written: string[] = [];
    try {
      for (const directory of skillDirectories) {
        const target = join(path, directory);
        await mkdir(target);
        directories.push(target);
      }
      // Link complete files without replacing any entry. Publish SKILL.md last.
      const files = [...entries.map(([name]) => name).filter((name) => name !== "SKILL.md"), "SKILL.md"];
      for (const name of files) {
        const target = join(path, name);
        await link(join(staged, name), target);
        written.push(target);
      }
      return "installed" as const;
    } catch (error) {
      await Promise.allSettled(written.map((file) => unlink(file)));
      for (const directory of directories.reverse()) await rmdir(directory).catch(() => {});
      throw error;
    }
  } finally {
    await rm(staged, { recursive: true, force: true });
  }
}

export async function manageSkill(provider: SkillProvider, install: boolean) {
  const root = provider === "codex"
    ? process.env.CODEX_HOME || join(homedir(), ".codex")
    : process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
  const path = resolve(root, "skills", "zootree-usage");
  const previous = locks.get(path);
  const action = (async () => {
    await previous;
    try {
      const current = await inspect(path);
      const status = install && current === "missing" ? await installFiles(path) : current;
      const messages = {
        missing: msg("skill.available"),
        installed: msg("skill.installed"),
        "already-installed": msg("skill.alreadyInstalled"),
        conflict: msg("skill.conflict"),
      };
      return { status, path, version, message: messages[status] };
    } catch (error) {
      return { status: "error" as const, path, version, message: msg("error.skillUnavailable", undefined, [errorMessage(error)]) };
    }
  })();
  locks.set(path, action);
  try {
    return await action;
  } finally {
    if (locks.get(path) === action) locks.delete(path);
  }
}
