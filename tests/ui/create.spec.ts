import { expect, test } from "@playwright/test";

test("adding a repository in the TODO form keeps it local until saving", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.evaluate(() => { window.fixture.board.repos = []; window.fixture.refresh(); });
  await page.getByRole("tab", { name: "TODO 1", exact: true }).click();
  await page.getByRole("button", { name: "新建 TODO", exact: true }).click();
  await page.getByRole("textbox", { name: "标题", exact: true }).fill("使用尚未登记的仓库");
  await page.getByRole("button", { name: "添加仓库", exact: true }).click();
  await page.getByRole("textbox", { name: "Git 仓库路径", exact: true }).fill("/fixtures/new-api");
  await page.getByRole("button", { name: "加入选择", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "new-api", exact: true })).toBeChecked();
  await page.getByRole("button", { name: "new-api · main", exact: true }).click();
  await page.getByRole("button", { name: "new-api → develop", exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => ({ actions: window.fixture.actions, repos: window.fixture.board.repos }))).toEqual({ actions: [], repos: [] });
  await page.getByRole("button", { name: "创建 TODO", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.actions[0])).toMatchObject({ title: "使用尚未登记的仓库",
    repos: [{ name: "new-api", path: "/fixtures/new-api", pending: true, target_branch: "develop" }] });
});

test("adding a path with an existing registration uses its name", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { window.fixture.board.repos[0].path = "/fixtures/仓库目录"; window.fixture.refresh(); });
  await page.getByRole("button", { name: "新建 TODO", exact: true }).click();
  await page.getByRole("button", { name: "添加仓库", exact: true }).click();
  await page.getByRole("textbox", { name: "Git 仓库路径", exact: true }).fill("/fixtures/仓库目录");
  await page.getByRole("button", { name: "加入选择", exact: true }).click({ timeout: 2500 });
  await expect(page.getByRole("checkbox", { name: "app", exact: true })).toBeChecked();
  await expect(page.getByRole("button", { name: "app · feature/mobile", exact: true })).toBeVisible();
});

test("Backlog brings saved repositories and branches into TODO and permits changing both", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "新建 Backlog", exact: true }).click();
  await page.getByRole("textbox", { name: "标题", exact: true }).fill("带目标分支的草稿");
  await page.getByRole("checkbox", { name: "app", exact: true }).check();
  await page.getByRole("button", { name: "app · feature/mobile", exact: true }).click();
  await page.getByRole("button", { name: "app → develop", exact: true }).click();
  await page.getByRole("button", { name: "保存 Backlog", exact: true }).click();
  const card = page.getByTestId(/^zootree-backlog-/).filter({ hasText: "带目标分支的草稿" });
  await expect(card).toBeVisible();
  await page.evaluate(() => { window.fixture.branchFixture.app.currentBranch = "main"; });
  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "转 TODO", exact: true }).click();
  await expect(page.getByRole("button", { name: "app · develop", exact: true })).toBeVisible();
  await page.getByRole("checkbox", { name: "app", exact: true }).uncheck();
  await page.getByRole("checkbox", { name: "api", exact: true }).check();
  await page.getByRole("button", { name: "api · main", exact: true }).click();
  await page.getByRole("button", { name: "api → feature/mobile", exact: true }).click();
  await page.getByRole("button", { name: "创建 TODO", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.actions.at(-1))).toMatchObject({ fromBacklog: true,
    repos: [{ name: "api", path: "/fixtures/api", target_branch: "feature/mobile" }] });
});

test("returning from a failed save refreshes branch choices and keeps the draft", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "新建 TODO", exact: true }).click();
  await page.getByRole("textbox", { name: "标题", exact: true }).fill("分支重试");
  await page.getByRole("checkbox", { name: "app", exact: true }).check();
  await page.evaluate(() => window.fixture.setPending(true));
  await page.getByRole("button", { name: "创建 TODO", exact: true }).click();
  await expect(page.getByText("操作进行中", { exact: true })).toBeVisible();
  await page.evaluate(() => {
    const fixture = window.fixture;
    fixture.branchFixture.app.branches = ["replacement"];
    fixture.branchFixture.app.currentBranch = "replacement";
    fixture.board.operations.at(-1)!.result = { state: "error", message: "原目标分支已删除。" };
    fixture.setPending(false);
  });
  await page.getByRole("button", { name: "返回表单", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "标题", exact: true })).toHaveValue("分支重试");
  await expect(page.getByText("目标分支 feature/mobile 已不存在，请重新选择。", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "创建 TODO", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "app · feature/mobile", exact: true }).click();
  await page.getByRole("button", { name: "app → replacement", exact: true }).click();
  await expect(page.getByRole("button", { name: "创建 TODO", exact: true })).toBeEnabled();
});

test("selecting repositories is sufficient to create TODO using each current branch", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "新建 TODO", exact: true }).click();
  await page.getByRole("textbox", { name: "标题", exact: true }).fill("仅选仓库创建");
  await page.getByRole("checkbox", { name: "app", exact: true }).check();
  await page.getByRole("checkbox", { name: "api", exact: true }).check();
  const create = page.getByRole("button", { name: "创建 TODO", exact: true });
  await expect(create).toBeEnabled();
  await expect(page.getByRole("button", { name: "app · feature/mobile", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "api · main", exact: true })).toBeVisible();
  await create.click();
  await expect.poll(() => page.evaluate(() => window.fixture.actions[0])).toMatchObject({
    kind: "create", title: "仅选仓库创建", repos: [
      { name: "app", target_branch: "feature/mobile" }, { name: "api", target_branch: "main" },
    ],
  });
});

test("detached HEAD requires an explicit local branch before creating TODO", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.evaluate(() => { window.fixture.branchFixture.app.currentBranch = null; });
  await page.getByRole("tab", { name: "TODO 1", exact: true }).click();
  await page.getByRole("button", { name: "新建 TODO", exact: true }).click();
  await page.getByRole("textbox", { name: "标题", exact: true }).fill("指定目标分支");
  await page.getByRole("checkbox", { name: "app", exact: true }).check();
  await expect(page.getByText("当前未检出本地分支，请手动选择目标分支。", { exact: true })).toBeVisible();
  const create = page.getByRole("button", { name: "创建 TODO", exact: true });
  await expect(create).toBeDisabled();
  await page.getByRole("button", { name: "app → develop", exact: true }).click();
  await create.click();
  await expect.poll(() => page.evaluate(() => window.fixture.actions[0])).toMatchObject({ repos: [{ name: "app", target_branch: "develop" }] });
});

test("failed branch reads require retry and preserve explicit choices on refresh", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { window.fixture.branchFixture.app.error = "仓库暂不可读"; });
  await page.getByRole("button", { name: "新建 TODO", exact: true }).click();
  await page.getByRole("textbox", { name: "标题", exact: true }).fill("重试分支读取");
  await page.getByRole("checkbox", { name: "app", exact: true }).check();
  await expect(page.getByText("仓库暂不可读", { exact: true })).toBeVisible();
  const create = page.getByRole("button", { name: "创建 TODO", exact: true });
  await expect(create).toBeDisabled();
  await page.evaluate(() => { window.fixture.branchFixture.app.error = null; });
  await page.getByRole("button", { name: "重试读取分支", exact: true }).click();
  await page.getByRole("button", { name: "app · feature/mobile", exact: true }).click();
  await page.getByRole("button", { name: "app → main", exact: true }).click();
  await page.evaluate(() => { window.fixture.branchFixture.app.currentBranch = "develop"; window.fixture.refresh(); });
  await page.getByRole("button", { name: "app · main", exact: true }).click();
  await expect(page.getByText("当前分支：develop", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "app · main", exact: true })).toBeVisible();
  await create.click();
  await expect.poll(() => page.evaluate(() => window.fixture.actions[0])).toMatchObject({ repos: [{ name: "app", target_branch: "main" }] });
});

test("reselecting a repository reads its latest current branch", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "新建 TODO", exact: true }).click();
  await page.getByRole("textbox", { name: "标题", exact: true }).fill("重新选择仓库");
  const repo = page.getByRole("checkbox", { name: "app", exact: true });
  await repo.check();
  await expect(page.getByRole("button", { name: "app · feature/mobile", exact: true })).toBeVisible();
  await repo.uncheck();
  await page.evaluate(() => { window.fixture.branchFixture.app.currentBranch = "develop"; });
  await repo.check();
  await expect(page.getByRole("button", { name: "app · develop", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "创建 TODO", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.actions[0])).toMatchObject({ repos: [{ name: "app", target_branch: "develop" }] });
});

test("repository filtering preserves pending defaults and chosen branches in compact rows", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { window.fixture.branchFixture.app.delay = 600; });
  await page.getByRole("button", { name: "新建 TODO", exact: true }).click();
  await page.getByRole("textbox", { name: "标题", exact: true }).fill("搜索选择多个仓库");
  await page.getByRole("checkbox", { name: "app", exact: true }).check();
  const search = page.getByRole("textbox", { name: "搜索仓库", exact: true });
  await search.fill("API");
  await expect(page.getByRole("checkbox", { name: "app", exact: true })).not.toBeVisible();
  await page.getByRole("checkbox", { name: "api", exact: true }).check();
  await expect(page.getByText("已选 2 / 2 个仓库", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "创建 TODO", exact: true })).toBeEnabled();
  await search.fill("/fixtures/app");
  const branch = page.getByRole("button", { name: "app · feature/mobile", exact: true });
  await expect(branch).toBeVisible();
  expect((await page.getByTestId("zootree-repo-app").boundingBox())!.height).toBeLessThanOrEqual(72);
  await branch.click();
  await page.getByRole("textbox", { name: "搜索 app 的分支", exact: true }).fill("DEV");
  await expect(page.getByRole("button", { name: "app → main", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "app → develop", exact: true }).click();
  await search.fill("does-not-exist");
  await expect(page.getByText("没有匹配的仓库。已选仓库和目标分支仍会保留。", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "创建 TODO", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.actions[0])).toMatchObject({
    repos: [{ name: "app", target_branch: "develop" }, { name: "api", target_branch: "main" }],
  });
});

test("long repository and branch labels stay within a phone form", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.evaluate(() => {
    const repo = window.fixture.board.repos[0];
    repo.name = "a-very-long-repository-name-with-many-parts";
    repo.path = "/fixtures/a/deeply/nested/path/to/a-very-long-repository-name-with-many-parts";
    window.fixture.branchFixture[repo.name] = { branches: ["feature/a-very-long-topic-with-many-parts"], currentBranch: "feature/a-very-long-topic-with-many-parts", error: null, delay: 0 };
    window.fixture.refresh();
  });
  await page.getByRole("tab", { name: "TODO 1", exact: true }).click();
  await page.getByRole("button", { name: "新建 TODO", exact: true }).click();
  const repo = page.getByRole("checkbox", { name: "a-very-long-repository-name-with-many-parts", exact: true });
  await repo.check();
  const branch = page.getByRole("button", { name: "a-very-long-repository-name-with-many-parts · feature/a-very-long-topic-with-many-parts", exact: true });
  await expect(branch).toBeVisible();
  expect((await repo.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect((await branch.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const row = await page.getByTestId("zootree-repo-a-very-long-repository-name-with-many-parts").boundingBox();
  const control = await branch.boundingBox();
  expect(control!.x + control!.width).toBeLessThanOrEqual(row!.x + row!.width + 1);
});
