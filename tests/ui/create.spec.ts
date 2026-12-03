import { expect, test } from "@playwright/test";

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
