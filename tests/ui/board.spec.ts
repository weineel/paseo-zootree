import { expect, test } from "@playwright/test";

test("five lanes keep previously reviewed tasks in progress", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("zootree-column-in_progress")).toContainText("调整跨端布局与详情交互");
  for (const lane of ["backlog", "pending", "in_progress", "done", "canceled"]) {
    await expect(page.getByTestId(`zootree-column-${lane}`)).toBeAttached();
  }
  await expect(page.getByTestId("zootree-column-review")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "标记评审", exact: true })).toHaveCount(0);
});

test("phone starts on in-progress and keeps the chosen lane after refresh", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const running = page.getByRole("tab", { name: "In Progress 1", exact: true });
  await expect(running).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("调整跨端布局与详情交互", { exact: true })).toBeVisible();
  await expect(page.getByText("完善多仓工作区的启动流程", { exact: true })).not.toBeVisible();
  await page.getByRole("tab", { name: "TODO 1", exact: true }).click();
  await expect(page.getByText("完善多仓工作区的启动流程", { exact: true })).toBeVisible();
  await page.mouse.move(320, 350); await page.mouse.down();
  await page.mouse.move(80, 352, { steps: 8 }); await page.mouse.up();
  await expect(running).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "TODO 1", exact: true }).click();
  await page.evaluate(() => window.fixture.refresh());
  await expect(page.getByRole("tab", { name: "TODO 1", exact: true })).toHaveAttribute("aria-selected", "true");
  expect((await running.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test("card selection previews details and keyboard opening remains a separate action", async ({ page }) => {
  await page.goto("/");
  const card = page.getByTestId("zootree-task-calm-forest");
  await card.click();
  await expect(page.getByTestId("zootree-details")).toContainText("这里是完整的任务描述和工作区信息。");
  await expect.poll(() => page.evaluate(() => window.fixture.navigations)).toEqual([]);
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => window.fixture.navigations)).toEqual(["workspace-calm-forest"]);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("zootree-details")).not.toBeVisible();
  await page.keyboard.press("Space");
  await expect(page.getByTestId("zootree-details")).toBeVisible();
});

test("draft protects unsaved input through resize and Escape", async ({ page }) => {
  await page.goto("/");
  const create = page.getByRole("button", { name: "新建 Backlog", exact: true });
  await expect(create).toBeVisible(); await create.click();
  await page.getByRole("textbox", { name: "标题", exact: true }).fill("保留这份未保存草稿");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("textbox", { name: "标题", exact: true })).toHaveValue("保留这份未保存草稿");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "放弃未保存的修改？", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "继续编辑", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "标题", exact: true })).toHaveValue("保留这份未保存草稿");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "放弃修改", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await page.evaluate(() => window.fixture.actions)).toEqual([]);
});

test("completion menu preserves defaults and branch confirmation requires an explicit decision", async ({ page }) => {
  await page.goto("/");
  const card = page.getByTestId("zootree-task-calm-forest");
  await card.click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "完成", exact: true })).toBeVisible();
  await page.getByRole("menuitem", { name: "完成", exact: true }).click();
  await expect(page.getByRole("button", { name: "squash", exact: true })).toBeFocused();
  await expect(page.getByRole("checkbox", { name: "清理 worktree 并归档 Paseo 工作区" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "推送目标分支" })).not.toBeChecked();
  await page.getByRole("button", { name: "合并并完成", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: "确认操作", exact: true });
  await expect(confirm).toContainText("当前分支 main → 目标分支 develop");
  await page.getByTestId("zootree-form-backdrop").click({ position: { x: 2, y: 2 } });
  await expect(confirm).toBeVisible();
  expect(await page.evaluate(() => window.fixture.actions)).toEqual([{ kind: "done", name: "calm-forest", createdAt: "2026-11-28T00:00:00Z", strategy: "squash", clean: true, push: false, force: false }]);
  await page.getByRole("button", { name: "退出操作", exact: true }).click();
  await expect(confirm).toHaveCount(0);
  expect(await page.evaluate(() => window.fixture.actions.length)).toBe(1);
});

test("background completion preserves another draft and remains available in operation history", async ({ page }) => {
  await page.goto("/"); await expect(page.getByTestId("zootree-task-swift-river")).toBeVisible();
  await page.evaluate(() => window.fixture.setPending(true));
  const card = page.getByTestId("zootree-task-swift-river"); await card.hover();
  await card.getByRole("button", { name: "启动", exact: true }).click();
  await page.getByRole("button", { name: "Codex", exact: true }).click();
  await page.getByRole("button", { name: "创建 worktree 并启动会话", exact: true }).click();
  await page.getByRole("button", { name: "先返回任务列表", exact: true }).click();
  await page.getByRole("button", { name: "新建 Backlog", exact: true }).click();
  await page.getByRole("textbox", { name: "标题", exact: true }).fill("另一份未保存草稿");
  await page.evaluate(() => window.fixture.finishOperation({ state: "ok", workspaceId: "workspace-swift-river", agentId: "agent-swift-river" }));
  await expect(page.getByRole("textbox", { name: "标题", exact: true })).toHaveValue("另一份未保存草稿");
  expect(await page.evaluate(() => window.fixture.navigations)).toEqual([]);
  await page.keyboard.press("Escape"); await page.getByRole("button", { name: "放弃修改", exact: true }).click();
  await expect(page.getByRole("button", { name: "查看结果", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "查看结果", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "操作进度与结果", exact: true })).toContainText("操作已完成。");
  expect(await page.evaluate(() => window.fixture.actions.map((action) => action.kind))).toEqual(["start"]);
});

test("foreground startup still opens the created native session", async ({ page }) => {
  await page.goto("/");
  const card = page.getByTestId("zootree-task-swift-river"); await card.hover();
  await card.getByRole("button", { name: "启动", exact: true }).click();
  await expect(page.getByRole("button", { name: "Codex", exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Codex", exact: true }).click();
  await page.getByRole("button", { name: "创建 worktree 并启动会话", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.navigations)).toEqual(["agent-swift-river"]);
});

test("cancel and reopen put focus on their first form control", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("zootree-task-calm-forest").click({ button: "right" });
  await page.getByRole("menuitem", { name: "取消任务", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "清理 worktree 并归档 Paseo 工作区" })).toBeFocused();
  await page.keyboard.press("Escape");
  const done = page.getByTestId("zootree-task-clear-dawn"); await done.hover();
  await done.getByRole("button", { name: "重开", exact: true }).click();
  await expect(page.getByRole("button", { name: "显示恢复选项", exact: true })).toBeFocused();
});

test("a delayed submission can be left without reopening over a newer form", async ({ page }) => {
  await page.goto("/");
  const card = page.getByTestId("zootree-task-swift-river"); await card.hover();
  await card.getByRole("button", { name: "启动", exact: true }).click();
  await page.getByRole("button", { name: "Codex", exact: true }).click();
  await page.evaluate(() => { window.fixture.setPending(true); window.fixture.setRequestDelay(2000); });
  await page.getByRole("button", { name: "创建 worktree 并启动会话", exact: true }).click();
  await expect(page.getByRole("button", { name: "先返回任务列表", exact: true })).toBeVisible({ timeout: 500 });
  await page.getByRole("button", { name: "先返回任务列表", exact: true }).click();
  await page.getByRole("button", { name: "新建 Backlog", exact: true }).click();
  await page.getByRole("textbox", { name: "标题", exact: true }).fill("新的编辑上下文");
  await expect.poll(() => page.evaluate(() => window.fixture.actions.length)).toBe(1);
  await expect(page.getByRole("textbox", { name: "标题", exact: true })).toHaveValue("新的编辑上下文");
  expect(await page.evaluate(() => window.fixture.navigations)).toEqual([]);
});

test("opening operation history cancels navigation from an earlier slow open", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    window.fixture.board.operations.push({ id: "old-result", input: { kind: "open", name: "old-task", createdAt: "2026-11-28T00:00:00Z" }, result: { state: "ok", warnings: ["历史操作结果"] } });
    window.fixture.setPending(true); window.fixture.refresh();
  });
  const card = page.getByTestId("zootree-task-calm-forest"); await card.hover();
  await card.getByRole("button", { name: "打开工作区", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.actions.length)).toBe(1);
  await page.getByRole("button", { name: "查看结果", exact: true }).click();
  await page.evaluate(() => window.fixture.finishOperation({ state: "ok", workspaceId: "workspace-calm-forest" }));
  await expect(page.getByText("操作已完成。", { exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText("历史操作结果");
  expect(await page.evaluate(() => window.fixture.navigations)).toEqual([]);
});
