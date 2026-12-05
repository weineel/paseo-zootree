import { expect, test } from "@playwright/test";

test("details adapt from side panel to sheet to phone without losing the selected task", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("zootree-task-calm-forest").click();
  const details = page.getByTestId("zootree-details");
  await expect(details).toContainText("调整跨端布局与详情交互");
  let box = await page.getByTestId("zootree-detail-panel").boundingBox();
  expect(box!.width).toBeLessThan(720);
  await page.setViewportSize({ width: 840, height: 900 });
  await expect(details).toContainText("调整跨端布局与详情交互");
  box = await page.getByTestId("zootree-detail-panel").boundingBox();
  expect(box!.width).toBeLessThan(500);
  await page.setViewportSize({ width: 700, height: 900 });
  await expect(page.getByRole("button", { name: "展开详情面板", exact: true })).toBeVisible();
  box = await page.getByTestId("zootree-detail-panel").boundingBox();
  expect(box!.width).toBeGreaterThan(640); expect(box!.y).toBeGreaterThan(200);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("dialog", { name: "任务详情", exact: true })).toContainText("调整跨端布局与详情交互");
  await page.getByRole("button", { name: "关闭", exact: true }).click();
  await expect(page.getByRole("tab", { name: "In Progress 1", exact: true })).toHaveAttribute("aria-selected", "true");
});

test.describe("touch tablet", () => {
  test.use({ hasTouch: true, viewport: { width: 820, height: 1180 } });
  test("actions work without hover and theme/reduced-motion updates stay readable", async ({ page }) => {
    await page.goto("/");
    const card = page.getByTestId("zootree-task-calm-forest");
    await expect(card.getByTestId("zootree-card-actions")).toHaveCSS("position", "relative");
    const open = card.getByRole("button", { name: "打开工作区", exact: true });
    await open.tap();
    await expect.poll(() => page.evaluate(() => window.fixture.navigations)).toEqual(["workspace-calm-forest"]);
    expect((await open.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() => window.fixture.setTheme("dark"));
    await expect(page.getByTestId("zootree-screen")).toHaveCSS("background-color", "rgb(21, 24, 21)");
    await page.evaluate(() => {
      const task = window.fixture.board.workspaces.find((task) => task.name === "swift-river")!;
      task.status = "done"; window.fixture.refresh();
    });
    await expect(page.getByTestId("zootree-column-done").getByTestId("zootree-task-swift-river")).toBeAttached();
    await expect.poll(() => page.getByTestId("zootree-task-swift-river").evaluate((element) => element.getAnimations().length)).toBe(0);
  });
});

test.describe("touch phone", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test("a tap opens host details with theme and queries available in the detached overlay", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("zootree-task-calm-forest").tap();
    await expect(page.getByTestId("zootree-details")).toContainText("这里是完整的任务描述和工作区信息。");
    expect((await page.getByTestId("zootree-details").boundingBox())!.height).toBeGreaterThan(500);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("zootree-details")).toHaveCount(0);
    await page.getByTestId("zootree-task-calm-forest").getByRole("button", { name: "更多操作", exact: true }).tap();
    await page.getByRole("menuitem", { name: "完成", exact: true }).tap();
    await expect(page.getByRole("button", { name: "合并并完成", exact: true })).toBeVisible();
    expect((await page.getByRole("dialog").boundingBox())!.height).toBeGreaterThanOrEqual(844);
    const clean = page.getByRole("checkbox", { name: "清理 worktree 并移除对应 Paseo 项目" });
    await clean.tap(); await expect(clean).not.toBeChecked();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByTestId("zootree-task-calm-forest").getByRole("button", { name: "更多操作", exact: true }).tap();
    await page.getByRole("menuitem", { name: "完成", exact: true }).tap();
    await expect(clean).toBeChecked();
  });
});
