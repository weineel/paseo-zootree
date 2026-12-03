import { expect, test } from "@playwright/test";

for (const action of ["done", "cancel"] as const) test(`${action} explains project cleanup and allows keeping worktrees and Paseo`, async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("zootree-task-calm-forest").click({ button: "right" });
  await page.getByRole("menuitem", { name: action === "done" ? "完成" : "取消任务", exact: true }).click();
  const clean = page.getByRole("checkbox", { name: "清理 worktree 并移除对应 Paseo 项目", exact: true });
  await expect(clean).toBeChecked();
  await expect(page.getByText("保留 worktree 时保留 Paseo 项目；共享项目仅归档本任务工作区，会话历史保留。", { exact: true })).toBeVisible();
  await clean.uncheck();
  await page.getByRole("button", { name: action === "done" ? "合并并完成" : "确认取消任务", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.actions[0])).toMatchObject({ kind: action, clean: false });
});

test("a finished task with pending Paseo cleanup retries only that step", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    window.fixture.board.workspaces.find((task) => task.name === "clear-dawn")!.followUp = "archive";
    window.fixture.refresh();
  });
  const card = page.getByTestId("zootree-task-clear-dawn");
  await card.hover();
  await card.getByRole("button", { name: "重试清理 Paseo 关联", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.actions)).toEqual([
    { kind: "retry", name: "clear-dawn", createdAt: "2026-11-28T00:00:00Z" },
  ]);
});
