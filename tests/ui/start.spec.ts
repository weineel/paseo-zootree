import { expect, test, type Page } from "@playwright/test";

async function openStart(page: Page) {
  const card = page.getByTestId("zootree-task-swift-river");
  await card.hover();
  await card.getByRole("button", { name: "启动", exact: true }).click();
}

test("a profile and edited prompt are submitted together and open the native session", async ({ page }) => {
  await page.goto("/");
  await openStart(page);
  const expected = await page.evaluate(() => `${window.fixture.board.workspaces[0].title}\n\n${window.fixture.launchFixture.description}`);
  const prompt = page.getByRole("textbox", { name: "启动 prompt", exact: true });
  await expect(prompt).toHaveValue(expected);
  await expect(page.getByRole("button", { name: "离线配置（provider 不可用）", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Codex", exact: true }).click();
  await page.getByRole("button", { name: "代码审查", exact: true }).click();
  await expect(page.getByText("审查正确性和测试覆盖。", { exact: true })).toBeVisible();
  await prompt.fill("先审查任务的完整实现，再运行针对性测试。\n保留中文和换行。");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(prompt).toHaveValue("先审查任务的完整实现，再运行针对性测试。\n保留中文和换行。");
  await page.getByRole("button", { name: "创建 worktree 并启动会话", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.navigations)).toEqual(["agent-swift-river"]);
  expect(await page.evaluate(() => window.fixture.actions[0])).toEqual({
    kind: "start", name: "swift-river", createdAt: "2026-11-28T00:00:00Z", profileId: "review",
    prompt: "先审查任务的完整实现，再运行针对性测试。\n保留中文和换行。",
  });
});

test("provider selection replaces a profile and prompt can be restored but not left blank", async ({ page }) => {
  await page.goto("/");
  await openStart(page);
  const prompt = page.getByRole("textbox", { name: "启动 prompt", exact: true });
  const expected = await page.evaluate(() => `${window.fixture.board.workspaces[0].title}\n\n${window.fixture.launchFixture.description}`);
  await expect(prompt).toHaveValue(expected);
  await page.getByRole("button", { name: "代码审查", exact: true }).click();
  await page.getByRole("button", { name: "Claude Code", exact: true }).click();
  await prompt.fill(" \n ");
  const start = page.getByRole("button", { name: "创建 worktree 并启动会话", exact: true });
  await expect(start).toBeDisabled();
  await page.getByRole("button", { name: "恢复任务内容", exact: true }).click();
  await expect(prompt).toHaveValue(expected);
  await start.click();
  await expect.poll(() => page.evaluate(() => window.fixture.actions[0])).toMatchObject({ provider: "claude", prompt: expected });
  expect(await page.evaluate(() => window.fixture.actions[0])).not.toHaveProperty("profileId");
});

test("a project naming warning is recorded while the started session opens", async ({ page }) => {
  await page.goto("/");
  const warning = "设置 Paseo 项目名失败。 CLI 暂不可用";
  await page.evaluate((message) => { window.fixture.launchFixture.projectNameWarning = message; }, warning);
  await openStart(page);
  await page.getByRole("button", { name: "Codex", exact: true }).click();
  await page.getByRole("button", { name: "创建 worktree 并启动会话", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.navigations)).toEqual(["agent-swift-river"]);
  await expect(page.getByTestId("zootree-operations-count")).toHaveText("1");
  await page.getByRole("button", { name: "操作日志", exact: true }).click();
  await expect(page.getByText(warning, { exact: true })).toBeVisible();
  await expect(page.getByTestId(/^zootree-operation-/)).toHaveAttribute("data-severity", "warning");
  await expect(page.getByTestId("zootree-operations-count")).toHaveCount(0);
});

test("late task details preserve a prompt already edited by the user", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { window.fixture.launchFixture.detailDelay = 1200; });
  await openStart(page);
  const prompt = page.getByRole("textbox", { name: "启动 prompt", exact: true });
  await prompt.fill("使用我编辑的 prompt");
  await page.getByRole("button", { name: "Codex", exact: true }).click();
  await expect(page.getByRole("button", { name: "恢复任务内容", exact: true })).toBeEnabled();
  await expect(prompt).toHaveValue("使用我编辑的 prompt");
  await page.getByRole("button", { name: "创建 worktree 并启动会话", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.actions[0])).toMatchObject({ provider: "codex", prompt: "使用我编辑的 prompt" });
});

test("profile lookup errors can be retried while provider startup remains available", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { window.fixture.launchFixture.profilesError = "配置服务暂不可用"; });
  await openStart(page);
  await expect(page.getByText("读取 Agent profiles 失败：配置服务暂不可用", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Codex", exact: true }).click();
  await expect(page.getByRole("button", { name: "创建 worktree 并启动会话", exact: true })).toBeEnabled();
  await page.evaluate(() => { window.fixture.launchFixture.profilesError = null; });
  await page.getByRole("button", { name: "重试读取 profiles", exact: true }).click();
  await expect(page.getByRole("button", { name: "代码审查", exact: true })).toBeVisible();
});
