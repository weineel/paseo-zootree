import { expect, test } from "@playwright/test";

test("only canceled tasks offer permanent deletion and canceling confirmation does nothing", async ({ page }) => {
  await page.goto("/");
  for (const name of ["swift-river", "calm-forest", "clear-dawn"]) {
    await page.getByTestId(`zootree-task-${name}`).click({ button: "right" });
    await expect(page.getByRole("menuitem", { name: "查看详情", exact: true })).toBeFocused();
    await expect(page.getByRole("menuitem", { name: "删除任务", exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu", { name: "任务操作", exact: true })).toHaveCount(0);
  }
  const card = page.getByTestId("zootree-task-still-cove");
  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "删除任务", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: "删除取消任务？", exact: true });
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
  await page.getByTestId("zootree-details").getByRole("button", { name: "删除任务", exact: true }).click();
  await page.getByRole("button", { name: "确认删除任务", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.actions)).toEqual([
    { kind: "delete", name: "still-cove", createdAt: "2026-11-28T00:00:00Z" },
  ]);
  await expect(card).toHaveCount(0);
});

test("phone deletion asks separately before discarding scoped worktree changes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("tab", { name: "Cancel 1", exact: true }).click();
  await page.getByTestId("zootree-task-still-cove").click();
  await page.getByTestId("zootree-details").getByRole("button", { name: "删除任务", exact: true }).click();
  await page.evaluate(() => window.fixture.setPending(true));
  await page.getByRole("button", { name: "确认删除任务", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.actions.length)).toBe(1);
  await page.evaluate(() => {
    window.fixture.finishOperation({ state: "uncommitted", changes: [{ repo: "app", fingerprint: "pending-app-changes" }] });
    window.fixture.setPending(false);
  });
  const confirm = page.getByRole("dialog", { name: "确认操作", exact: true });
  await expect(confirm).toContainText("确认丢弃未提交改动");
  await expect(confirm).toContainText("app");
  const remove = page.getByRole("button", { name: "确认丢弃并删除", exact: true });
  expect((await remove.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await remove.click();
  await expect.poll(() => page.evaluate(() => window.fixture.actions[1])).toEqual({
    kind: "delete", name: "still-cove", createdAt: "2026-11-28T00:00:00Z", changes: [{ repo: "app", fingerprint: "pending-app-changes" }],
  });
  await expect(page.getByTestId("zootree-task-still-cove")).toHaveCount(0);
});
