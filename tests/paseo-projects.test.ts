import { errorMatches } from "./message-text.ts";
import assert from "node:assert/strict";
import { chmod, mkdtemp, mkdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { removePaseoProject, renamePaseoProject } from "../server/paseo-projects.ts";
import { exec } from "../server/zootree.ts";

function environment(t: TestContext, values: Record<string, string | undefined>) {
  const previous = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
}

test("project removal requires an explicit absolute daemon home", async (t) => {
  environment(t, { PASEO_HOME: undefined });
  await assert.rejects(removePaseoProject("project-1"), errorMatches(/绝对 PASEO_HOME/));
  process.env.PASEO_HOME = "relative-home";
  await assert.rejects(removePaseoProject("project-1"), errorMatches(/绝对 PASEO_HOME/));
});

test("CLI bridge binds the host home, strips competing credentials and verifies the response", { skip: process.platform === "win32" }, async (t) => {
  const root = await realpath(await mkdtemp(`${process.env.TMPDIR ?? "/tmp"}/paseo-cli-bridge-`));
  t.after(() => rm(root, { recursive: true, force: true }));
  const binary = join(root, "paseo-fixture");
  await writeFile(binary, `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
if (args.includes('--help')) console.log('<project-id> --home --json');
else {
  fs.writeFileSync('audit.json', JSON.stringify({args, home: process.env.PASEO_HOME, host: process.env.PASEO_HOST, password: process.env.PASEO_PASSWORD}));
  console.log(JSON.stringify({projectId: process.env.FIXTURE_WRONG_RESPONSE ? 'wrong-project' : args.at(-1)}));
}
`);
  await chmod(binary, 0o755);
  environment(t, { PASEO_HOME: root, PASEO_CLI: binary, PASEO_HOST: "wrong.invalid:9876", PASEO_PASSWORD: "fixture-only", FIXTURE_WRONG_RESPONSE: undefined });
  await removePaseoProject("project-1");
  assert.deepEqual(JSON.parse(await readFile(join(root, "audit.json"), "utf8")), {
    args: ["project", "delete", "--home", root, "--json", "--", "project-1"], home: root,
  });
  process.env.FIXTURE_WRONG_RESPONSE = "1";
  await assert.rejects(removePaseoProject("project-1"), errorMatches(/Paseo 项目操作失败/));
});

const cli = process.env.PASEO_TEST_CLI;
test("real Paseo rename and removal target one isolated home and preserve the other home and directory", { skip: !cli, timeout: 90_000 }, async (t) => {
  const root = await realpath(await mkdtemp(`${process.env.TMPDIR ?? "/tmp"}/paseo-project-integration-`));
  const homes = [join(root, "a"), join(root, "b")], projectPath = join(root, "project");
  await mkdir(projectPath);
  const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("PASEO_")));
  const run = async (home: string, args: string[]) => {
    const { stdout } = await exec(cli!, [...args, "--home", home, "--json"], {
      cwd: root, env: { ...cleanEnv, HOME: root, PASEO_HOME: home }, timeout: 40_000, maxBuffer: 2_097_152,
    });
    return stdout.trim() ? JSON.parse(stdout) : null;
  };
  t.after(async () => {
    for (const home of homes) {
      try { await stat(join(home, "paseo.pid")); }
      catch (error) { if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") continue; throw error; }
      await run(home, ["daemon", "stop", "--timeout", "5", "--force"]);
    }
    await rm(root, { recursive: true, force: true });
  });
  for (const home of homes) {
    await mkdir(home);
    await writeFile(join(home, "config.json"), JSON.stringify({
      daemon: { listen: "127.0.0.1:0", relay: { enabled: false } },
      features: { webUi: { enabled: false }, dictation: { enabled: false }, voiceMode: { enabled: false } },
    }));
    await run(home, ["daemon", "start", "--timeout", "30"]);
    await run(home, ["workspace", "create", "--isolation", "local", "--path", projectPath]);
  }
  const [project] = await run(homes[0], ["project", "ls"]);
  const otherProjects = await run(homes[1], ["project", "ls"]);
  const otherLock = JSON.parse(await readFile(join(homes[1], "paseo.pid"), "utf8"));
  environment(t, { PASEO_HOME: homes[0], PASEO_CLI: cli, PASEO_HOST: otherLock.listen, PASEO_PASSWORD: "wrong-fixture-password" });
  const name = "project (zootree,paseo-zootree)";
  await renamePaseoProject(project.projectId, name, async () => false);
  assert.deepEqual(await run(homes[0], ["project", "ls"]), [project]);
  await renamePaseoProject(project.projectId, name, async () => true);
  const [renamed] = await run(homes[0], ["project", "ls"]);
  assert.equal(renamed.projectId, project.projectId);
  assert.equal(renamed.name, name);
  assert.deepEqual(await run(homes[1], ["project", "ls"]), otherProjects);
  await removePaseoProject(project.projectId);
  assert.deepEqual(await run(homes[0], ["project", "ls"]), []);
  assert.deepEqual(await run(homes[0], ["workspace", "ls"]), []);
  assert.deepEqual(await run(homes[1], ["project", "ls"]), otherProjects);
  assert.equal((await run(homes[1], ["workspace", "ls"])).length, 1);
  assert.ok((await stat(projectPath)).isDirectory());
});
