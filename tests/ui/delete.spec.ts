import { expect, test } from "@playwright/test";

test("active tasks have no delete action and Cancel tasks can still be deleted", async ({ page }) => {
  await page.goto("/");
  const details = page.getByTestId("zootree-details");
  for (const name of ["swift-river", "calm-forest"]) {
    const card = page.getByTestId(`zootree-task-${name}`);
    await card.click({ button: "right" });
    await expect(page.getByRole("menuitem", { name: "查看详情", exact: true })).toBeFocused();
    await expect(page.getByRole("menuitem", { name: /^删除/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu", { name: "任务操作", exact: true })).toHaveCount(0);
    await card.click();
    await expect(details.getByRole("button", { name: /^删除/ })).toHaveCount(0);
  }
  const card = page.getByTestId("zootree-task-still-cove");
  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "删除", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: "删除任务？", exact: true });
  await expect(confirm).toContainText("尝试新的导航方案");
  await expect(confirm).toContainText("源仓库、任务分支和持久化会话历史将保留。");
  await expect(page.getByRole("button", { name: "取消删除", exact: true })).toBeFocused();
  expect((await page.getByTestId("zootree-form-panel").boundingBox())!.height).toBeLessThan(500);
  await page.getByTestId("zootree-form-backdrop").click({ position: { x: 2, y: 2 } });
  await expect(confirm).toBeVisible();
  await page.getByRole("button", { name: "取消删除", exact: true }).click();
  await expect(confirm).toHaveCount(0);
  expect(await page.evaluate(() => window.fixture.actions)).toEqual([]);
  await card.click();
  await details.getByRole("button", { name: "删除", exact: true }).click();
  await page.getByRole("button", { name: "确认删除", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.actions)).toEqual([
    { kind: "delete", name: "still-cove", createdAt: "2026-11-28T00:00:00Z" },
  ]);
  await expect(card).toHaveCount(0);
});

test("phone Done deletion asks separately before discarding worktree changes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("tab", { name: "Done 1", exact: true }).click();
  const card = page.getByTestId("zootree-task-clear-dawn");
  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "删除", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "删除任务？", exact: true })).toContainText("完成任务状态同步");
  await page.getByRole("button", { name: "取消删除", exact: true }).click();
  expect(await page.evaluate(() => window.fixture.actions)).toEqual([]);
  await page.evaluate(() => {
    window.fixture.deleteFixture.changes = [{ repo: "app", fingerprint: "pending-app-changes" }];
    window.fixture.setPending(true);
  });
  await card.click();
  const removeFromDetails = page.getByTestId("zootree-details").getByRole("button", { name: "删除", exact: true });
  await removeFromDetails.click();
  await page.getByRole("button", { name: "确认删除", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.actions.length)).toBe(1);
  await page.evaluate(() => {
    window.fixture.finishOperation({ state: "uncommitted", changes: window.fixture.deleteFixture.changes });
    window.fixture.setPending(false);
  });
  const confirm = page.getByRole("dialog", { name: "确认操作", exact: true });
  await expect(confirm).toContainText("确认丢弃未提交改动");
  await expect(confirm).toContainText("app");
  await confirm.getByRole("button", { name: "退出操作", exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await expect(card).toBeVisible();
  expect(await page.evaluate(() => window.fixture.actions.length)).toBe(1);

  await card.click();
  await removeFromDetails.click();
  await page.getByRole("button", { name: "确认删除", exact: true }).click();
  const remove = page.getByRole("button", { name: "确认丢弃并删除", exact: true });
  expect((await remove.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await remove.click();
  await expect.poll(() => page.evaluate(() => window.fixture.actions[2])).toEqual({
    kind: "delete", name: "clear-dawn", createdAt: "2026-11-28T00:00:00Z", changes: [{ repo: "app", fingerprint: "pending-app-changes" }],
  });
  await expect(card).toHaveCount(0);
});

test("Backlog can be deleted directly from the card menu and details", async ({ page }) => {
  await page.goto("/");
  const id = "00000000-0000-4000-8000-000000000001";
  const card = page.getByTestId(`zootree-backlog-${id}`);
  await card.click({ button: "right" });
  const menuDelete = page.getByRole("menuitem", { name: "删除", exact: true });
  await expect(menuDelete).toBeVisible();
  await menuDelete.click();
  const confirm = page.getByRole("dialog", { name: "删除 Backlog？", exact: true });
  await expect(confirm).toContainText("梳理后续任务和交付计划");
  await expect(confirm.getByRole("button", { name: "取消删除", exact: true })).toBeFocused();
  await page.evaluate(() => window.fixture.setLocale("en"));
  const englishConfirm = page.getByRole("dialog", { name: "Delete Backlog?", exact: true });
  await expect(englishConfirm.getByRole("button", { name: "Confirm deletion", exact: true })).toBeVisible();
  await englishConfirm.getByRole("button", { name: "Cancel deletion", exact: true }).click();
  await expect(englishConfirm).toHaveCount(0);
  await expect(card).toBeFocused();
  expect(await page.evaluate(() => window.fixture.actions)).toEqual([]);

  await page.evaluate(() => window.fixture.setLocale("zh-CN"));
  await card.click();
  await page.getByTestId("zootree-details").getByRole("button", { name: "删除", exact: true }).click();
  await confirm.getByRole("button", { name: "确认删除", exact: true }).click();
  await expect(card).toHaveCount(0);
  await expect(page.getByTestId("zootree-task-clear-dawn")).toBeAttached();
  expect(await page.evaluate(() => window.fixture.actions)).toEqual([{ kind: "delete-backlog", id }]);
});
