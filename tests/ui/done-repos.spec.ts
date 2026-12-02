import { expect, test, type Page } from "@playwright/test";

async function openCompletion(page: Page) {
  await page.getByTestId("zootree-task-calm-forest").click({ button: "right" });
  await page.getByRole("menuitem", { name: "完成", exact: true }).click();
}

test("repo selection survives resize and exit protection and scopes branch confirmation", async ({ page }) => {
  await page.goto("/");
  await openCompletion(page);
  for (const repo of ["app", "api", "shared"]) await expect(page.getByRole("checkbox", { name: repo, exact: true })).toBeChecked();
  await expect(page.getByText("目标分支：develop", { exact: true })).toBeVisible();
  await expect(page.getByText("清理范围包含全部仓库的 worktree，包括未勾选的仓库。", { exact: true })).toBeVisible();
  await page.getByRole("checkbox", { name: "api", exact: true }).uncheck();
  await page.getByRole("checkbox", { name: "shared", exact: true }).uncheck();
  await page.getByRole("button", { name: "rebase", exact: true }).click();
  await page.getByRole("checkbox", { name: "推送目标分支", exact: true }).check();
  await page.getByRole("checkbox", { name: "清理 worktree 并归档 Paseo 工作区", exact: true }).uncheck();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.keyboard.press("Escape");
  await expect(page.getByText("放弃未保存的修改？", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "继续编辑", exact: true }).click();
  await expect(page.getByText("要合并的仓库（1/3）", { exact: true })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "app", exact: true })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "api", exact: true })).not.toBeChecked();
  await expect(page.getByRole("checkbox", { name: "shared", exact: true })).not.toBeChecked();
  await page.getByRole("button", { name: "合并并完成", exact: true }).click();
  await page.getByRole("button", { name: "确认切换并继续", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.actions.length)).toBe(2);
  const actions = await page.evaluate(() => window.fixture.actions);
  for (const action of actions) expect(action).toMatchObject({ kind: "done", repos: ["app"], strategy: "rebase", push: true, clean: false, force: false });
  expect(actions[1]).toMatchObject({ switches: [{ repo: "app", current: "main", target: "develop", workspace_branch: "zootree/calm-forest" }] });
});

for (const width of [1440, 390]) test(`empty merge selection completes without merging at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.goto("/");
  await openCompletion(page);
  await page.getByRole("button", { name: "merge", exact: true }).click();
  await page.getByRole("checkbox", { name: "推送目标分支", exact: true }).check();
  for (const repo of ["app", "api", "shared"]) await page.getByRole("checkbox", { name: repo, exact: true }).uncheck();
  await expect(page.getByText("要合并的仓库（0/3）", { exact: true })).toBeVisible();
  for (const strategy of ["squash", "rebase", "merge"]) await expect(page.getByRole("button", { name: strategy, exact: true })).toBeDisabled();
  const push = page.getByRole("checkbox", { name: "推送目标分支", exact: true });
  await expect(push).toBeDisabled(); await expect(push).not.toBeChecked();
  await expect(page.getByRole("button", { name: "仅完成任务", exact: true })).toBeEnabled();
  // Selecting a repo again restores the previous merge options.
  await page.getByRole("checkbox", { name: "api", exact: true }).check();
  await expect(push).toBeEnabled(); await expect(push).toBeChecked();
  await expect(page.getByRole("button", { name: "merge", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "合并并完成", exact: true })).toBeEnabled();
  await page.getByRole("checkbox", { name: "api", exact: true }).uncheck();
  const clean = page.getByRole("checkbox", { name: "清理 worktree 并归档 Paseo 工作区", exact: true });
  await expect(clean).toBeEnabled(); await expect(clean).toBeChecked();
  await clean.uncheck();
  await page.getByRole("checkbox", { name: "强制继续（按 Zootree 的规则处理失败）", exact: true }).check();
  await page.getByRole("button", { name: "仅完成任务", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.actions)).toEqual([{
    kind: "done", name: "calm-forest", createdAt: "2026-11-28T00:00:00Z", strategy: "merge", clean: false, push: false, force: true, repos: [],
  }]);
  await expect(page.getByRole("button", { name: "确认切换并继续", exact: true })).toHaveCount(0);
});

test("a single repo remains selectable with an accurate fallback target label", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    window.fixture.board.workspaces.find((task) => task.name === "calm-forest")!.repos = [{ name: "app", target_branch: null }];
    window.fixture.refresh();
  });
  await openCompletion(page);
  await expect(page.getByText("要合并的仓库（1/1）", { exact: true })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "app", exact: true })).toBeChecked();
  await expect(page.getByText("目标分支：使用源仓库当前分支", { exact: true })).toBeVisible();
  await page.getByRole("checkbox", { name: "app", exact: true }).uncheck();
  await expect(page.getByRole("button", { name: "仅完成任务", exact: true })).toBeEnabled();
});
