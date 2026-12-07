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

test("desktop and phone cards omit repeated stage labels", async ({ page }) => {
  const stages = /^(草稿|TODO|In Progress|Done|Cancel)$/;
  const cards = page.getByTestId(/^zootree-(backlog|task)-/);
  await page.goto("/");
  await expect(cards).toHaveCount(5);
  await expect(cards.getByText(stages)).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  for (const lane of ["Backlog", "TODO", "In Progress", "Done", "Cancel"]) {
    await page.getByRole("tab", { name: `${lane} 1`, exact: true }).click();
    await expect(cards).toBeVisible();
    await expect(cards.getByText(stages)).toHaveCount(0);
    await expect(cards.getByRole("button", { name: "更多操作", exact: true })).toBeVisible();
  }
});

test("desktop card shortcuts overlay the bottom right without resizing the card", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const card = page.getByTestId("zootree-task-swift-river");
  const shortcuts = card.getByTestId("zootree-card-actions");
  await expect(card).toBeVisible();
  await expect(shortcuts).toBeHidden();
  const bounds = (await card.boundingBox())!;
  const lastLine = (await card.getByText("+1 个仓库", { exact: true }).boundingBox())!;
  expect(bounds.y + bounds.height - (lastLine.y + lastLine.height)).toBeLessThan(18);

  await card.hover();
  await expect(shortcuts).toBeVisible();
  await expect(shortcuts).toHaveCSS("position", "absolute");
  const actions = (await shortcuts.boundingBox())!;
  const hoveredBounds = (await card.boundingBox())!;
  const rightInset = hoveredBounds.x + hoveredBounds.width - (actions.x + actions.width);
  const bottomInset = hoveredBounds.y + hoveredBounds.height - (actions.y + actions.height);
  expect(rightInset).toBeGreaterThanOrEqual(0);
  expect(rightInset).toBeLessThan(12);
  expect(bottomInset).toBeGreaterThanOrEqual(0);
  expect(bottomInset).toBeLessThan(12);
  expect(hoveredBounds.height).toBe(bounds.height);

  await card.click({ position: { x: 20, y: 12 } });
  await page.getByRole("button", { name: "刷新", exact: true }).hover();
  await expect(shortcuts).toBeHidden();

  await page.getByTestId("zootree-screen").focus();
  await page.keyboard.press("ArrowDown");
  await expect(card).toBeFocused();
  await expect(shortcuts).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(shortcuts.getByRole("button", { name: "更多操作", exact: true })).toBeFocused();
});

test("creation buttons sit in their lanes and restore focus after closing", async ({ page }) => {
  await page.goto("/");
  const backlog = page.getByTestId("zootree-column-backlog").getByRole("button", { name: "新建 Backlog", exact: true });
  const todo = page.getByTestId("zootree-column-pending").getByRole("button", { name: "新建 TODO", exact: true });
  await expect(backlog).toBeVisible(); await expect(todo).toBeVisible();
  expect(await page.getByRole("button", { name: "新建 Backlog", exact: true }).count()).toBe(1);
  expect(await page.getByRole("button", { name: "新建 TODO", exact: true }).count()).toBe(1);
  const lane = await page.getByTestId("zootree-column-backlog").boundingBox(), plus = await backlog.boundingBox();
  expect(plus!.x).toBeGreaterThan(lane!.x + lane!.width / 2);
  expect(plus!.y).toBeLessThan(lane!.y + 20);
  await backlog.click(); await page.keyboard.press("Escape");
  await expect(backlog).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(backlog).toBeVisible();
  await expect(page.getByRole("button", { name: "新建 TODO", exact: true })).toHaveCount(0);
  await page.getByRole("tab", { name: "TODO 1", exact: true }).click();
  await expect(page.getByRole("button", { name: "新建 TODO", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "新建 Backlog", exact: true })).toHaveCount(0);
  await page.getByRole("tab", { name: "Cancel 1", exact: true }).click();
  await expect(page.getByRole("button", { name: /^新建 / })).toHaveCount(0);
});

test("each lane shows newest tasks first and editing preserves creation order", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    const board = window.fixture.board;
    board.workspaces = board.workspaces.flatMap((task) => [
      { ...task, name: `${task.name}-older`, created_at: "2026-11-30T12:00:00+08:00" },
      { ...task, name: `${task.name}-recent`, created_at: "2026-11-29T22:30:00-08:00" },
      { ...task, name: `${task.name}-legacy`, created_at: "2026-11-30T05:30:00Z" },
      { ...task, name: `${task.name}-tied`, created_at: "2026-11-30T06:30:00Z" },
    ]);
    board.backlog = [
      { id: "00000000-0000-4000-8000-000000000001", title: "旧版无时间草稿", description: "" },
      Object.assign({ id: "00000000-0000-4000-8000-000000000002", title: "较旧草稿", description: "" }, { created_at: "2026-11-30T04:00:00Z" }),
      Object.assign({ id: "00000000-0000-4000-8000-000000000003", title: "最近草稿", description: "" }, { created_at: "2026-11-30T06:30:00Z" }),
      Object.assign({ id: "00000000-0000-4000-8000-000000000004", title: "同时间草稿", description: "" }, { created_at: "2026-11-30T06:30:00Z" }),
      Object.assign({ id: "00000000-0000-4000-8000-000000000005", title: "无效时间草稿", description: "" }, { created_at: "unknown" }),
    ];
    window.fixture.refresh();
  });
  for (const [lane, name] of [["pending", "swift-river"], ["in_progress", "calm-forest"], ["done", "clear-dawn"], ["canceled", "still-cove"]]) {
    await expect.poll(() => page.getByTestId(`zootree-column-${lane}`).locator('[data-testid^="zootree-task-"]')
      .evaluateAll((cards) => cards.map((card) => card.getAttribute("data-testid")))).toEqual(
        [`zootree-task-${name}-recent`, `zootree-task-${name}-tied`, `zootree-task-${name}-legacy`, `zootree-task-${name}-older`]);
  }
  await expect.poll(() => page.getByTestId("zootree-column-backlog").locator('[data-testid^="zootree-backlog-"]')
    .evaluateAll((cards) => cards.map((card) => card.getAttribute("aria-label")))).toEqual([
    "查看 最近草稿 的详情", "查看 同时间草稿 的详情", "查看 较旧草稿 的详情", "查看 旧版无时间草稿 的详情", "查看 无效时间草稿 的详情",
  ]);
  const selected = page.getByTestId("zootree-task-swift-river-recent"); await selected.click();
  await page.clock.setFixedTime(new Date("2030-01-01T00:00:00Z"));
  await page.getByTestId("zootree-backlog-00000000-0000-4000-8000-000000000002").click({ button: "right" });
  await page.getByRole("menuitem", { name: "编辑", exact: true }).click();
  await page.getByRole("textbox", { name: "标题", exact: true }).fill("较旧草稿已编辑");
  await page.getByRole("button", { name: "保存 Backlog", exact: true }).click();
  await expect.poll(() => page.getByTestId("zootree-column-backlog").locator('[data-testid^="zootree-backlog-"]')
    .evaluateAll((cards) => cards.map((card) => card.getAttribute("aria-label")))).toEqual([
      "查看 最近草稿 的详情", "查看 同时间草稿 的详情", "查看 较旧草稿已编辑 的详情", "查看 旧版无时间草稿 的详情", "查看 无效时间草稿 的详情",
    ]);
  await expect(selected).toHaveAttribute("aria-current", "true");
  await expect(page.getByTestId("zootree-details")).toContainText("swift-river-recent");
});

test("phone keeps the chosen lane and newest-first order after refresh", async ({ page }) => {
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
  await page.evaluate(() => {
    const original = window.fixture.board.workspaces.find((task) => task.name === "swift-river")!;
    window.fixture.board.workspaces.push({ ...original, name: "new-todo", created_at: "2030-01-01T00:00:00Z" });
    window.fixture.refresh();
  });
  await expect(page.getByRole("tab", { name: "TODO 2", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => page.getByTestId("zootree-mobile-lane").locator('[data-testid^="zootree-task-"]')
    .evaluateAll((cards) => cards.map((card) => card.getAttribute("data-testid")))).toEqual(["zootree-task-new-todo", "zootree-task-swift-river"]);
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

test("draft survives resize and closing discards edits without confirmation", async ({ page }) => {
  await page.goto("/");
  const create = page.getByRole("button", { name: "新建 Backlog", exact: true });
  await expect(create).toBeVisible(); await create.click();
  await page.getByRole("textbox", { name: "标题", exact: true }).fill("保留这份未保存草稿");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("textbox", { name: "标题", exact: true })).toHaveValue("保留这份未保存草稿");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await page.evaluate(() => window.fixture.actions)).toEqual([]);
  await create.click();
  await expect(page.getByRole("textbox", { name: "标题", exact: true })).toHaveValue("");
});

test("completion menu preserves defaults and branch confirmation requires an explicit decision", async ({ page }) => {
  await page.goto("/");
  const card = page.getByTestId("zootree-task-calm-forest");
  await card.click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "完成", exact: true })).toBeVisible();
  await page.getByRole("menuitem", { name: "完成", exact: true }).click();
  await expect(page.getByRole("button", { name: "squash", exact: true })).toBeFocused();
  await expect(page.getByRole("checkbox", { name: "清理 worktree 并移除对应 Paseo 项目" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "推送目标分支" })).not.toBeChecked();
  await page.getByRole("button", { name: "合并并完成", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: "确认操作", exact: true });
  await expect(confirm).toContainText("当前分支 main → 目标分支 develop");
  await page.getByTestId("zootree-form-backdrop").click({ position: { x: 2, y: 2 } });
  await expect(confirm).toBeVisible();
  expect(await page.evaluate(() => window.fixture.actions)).toEqual([{ kind: "done", name: "calm-forest", createdAt: "2026-11-28T00:00:00Z", strategy: "squash", clean: true, push: false, force: false, repos: ["app", "api", "shared"] }]);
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
  await expect(card.getByText("处理中…", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "新建 Backlog", exact: true }).click();
  await page.getByRole("textbox", { name: "标题", exact: true }).fill("另一份未保存草稿");
  await page.evaluate(() => window.fixture.finishOperation({ state: "ok", workspaceId: "workspace-swift-river", agentId: "agent-swift-river" }));
  await expect(page.getByRole("textbox", { name: "标题", exact: true })).toHaveValue("另一份未保存草稿");
  expect(await page.evaluate(() => window.fixture.navigations)).toEqual([]);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "操作日志", exact: true }).click();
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
  await expect(page.getByRole("checkbox", { name: "清理 worktree 并移除对应 Paseo 项目" })).toBeFocused();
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
  await page.getByRole("button", { name: "操作日志", exact: true }).click();
  await page.getByRole("button", { name: "查看结果", exact: true }).click();
  await page.evaluate(() => window.fixture.finishOperation({ state: "ok", workspaceId: "workspace-calm-forest" }));
  await expect(page.getByRole("dialog")).toContainText("历史操作结果");
  await page.getByRole("button", { name: "返回操作日志", exact: true }).click();
  await expect(page.getByTestId("zootree-operations")).toContainText("操作已完成。");
  expect(await page.evaluate(() => window.fixture.navigations)).toEqual([]);
});
