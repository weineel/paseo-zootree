import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import files from "../server/official-skill.json" with { type: "json" };
import { manageSkill } from "../server/skills.ts";

test("installs the official tree once per provider and preserves modified files", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zootree-paseo-skill-"));
  const previous = { CODEX_HOME: process.env.CODEX_HOME, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR };
  process.env.CODEX_HOME = join(root, "codex");
  process.env.CLAUDE_CONFIG_DIR = join(root, "claude");
  t.after(async () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(root, { recursive: true, force: true });
  });

  for (const provider of ["codex", "claude"] as const) {
    assert.equal((await manageSkill(provider, false)).status, "missing");
    const [first, retry] = await Promise.all([manageSkill(provider, true), manageSkill(provider, true)]);
    assert.equal(first.status, "installed");
    assert.equal(retry.status, "already-installed");
    const found = (await readdir(first.path, { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name).slice(first.path.length + 1))
      .sort();
    assert.deepEqual(found, Object.keys(files).sort());
    for (const [file, text] of Object.entries(files)) {
      assert.deepEqual(await readFile(join(first.path, file)), Buffer.from(text));
    }
    const reference = join(first.path, "references", "commands.md");
    await writeFile(reference, "custom instructions");
    assert.equal((await manageSkill(provider, true)).status, "conflict");
    assert.equal(await readFile(reference, "utf8"), "custom instructions");
  }
});

test("does not take ownership of an existing same-name directory", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "zootree-paseo-conflict-"));
  const previous = process.env.CODEX_HOME;
  process.env.CODEX_HOME = dir;
  t.after(async () => {
    if (previous === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = previous;
    await rm(dir, { recursive: true, force: true });
  });
  const target = join(dir, "skills", "zootree-usage");
  await mkdir(dirname(target), { recursive: true });
  await mkdir(target);
  assert.equal((await manageSkill("codex", true)).status, "conflict");
  assert.deepEqual(await readdir(target), []);
});
