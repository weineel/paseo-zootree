import { expect, test, type Page } from "@playwright/test";
import type { BoardOperation, Outcome } from "../../shared/rpc.ts";

const record = (id: string, result?: Outcome): BoardOperation => ({
  id, input: { kind: "open", name: `task-${id}`, createdAt: "2026-11-28T00:00:00Z" },
  ...(result ? { result } : { operationId: `operation-${id}` }),
});
const history = () => Array.from({ length: 12 }, (_, i) => record(`history-${i}`, { state: "ok", warnings: [`历史结果 ${i}`] }));
async function openBoard(page: Page, operations: BoardOperation[]) {
  await page.addInitScript((value) => { window.fixtureInitialOperations = value; }, operations);
  await page.goto("/");
  await expect(page.getByTestId("zootree-task-calm-forest")).toBeVisible();
}

test("records stay collapsed without taking lane space and expose older active operations first", async ({ page }) => {
  await openBoard(page, [record("running"), record("confirm", { state: "preview", lines: ["覆盖 app"] }), ...history()]);
  const lane = page.getByTestId("zootree-column-in_progress"), before = await lane.boundingBox();
  await expect(page.getByTestId("zootree-operations")).toHaveCount(0);
  await expect(page.getByTestId("zootree-operations-count")).toHaveText("12");
  await expect(page.getByTestId("zootree-operations-alert")).toHaveCount(0);
  await page.getByRole("button", { name: "操作日志", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "操作日志", exact: true })).toBeVisible();
  const list = page.getByTestId("zootree-operations-list");
  await expect(list.locator('[data-testid^="zootree-operation-"]')).toHaveCount(14);
  await expect.poll(() => list.locator('[data-testid^="zootree-operation-"]').evaluateAll((rows) => rows.map((row) => row.getAttribute("data-testid")))).toEqual([
    "zootree-operation-confirm", "zootree-operation-running", ...history().reverse().map((job) => `zootree-operation-${job.id}`),
  ]);
  await expect(page.getByTestId("zootree-operation-running")).toContainText("打开工作区");
  const panel = await page.getByRole("dialog", { name: "操作日志", exact: true }).boundingBox();
  expect(panel!.width).toBeLessThanOrEqual(440); expect(panel!.height).toBeLessThanOrEqual(480);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("zootree-operations")).toHaveCount(0);
  expect(await lane.boundingBox()).toEqual(before);
  await expect(page.getByRole("button", { name: "操作日志", exact: true })).toBeFocused();
});

test("historical and new failures stay unread until reading logs", async ({ page }) => {
  await openBoard(page, [record("old-failure", { state: "error", message: "旧失败" })]);
  await expect(page.getByTestId("zootree-operations-count")).toHaveText("1");
  const failedCreation: BoardOperation = { id: "new-failure", input: { kind: "create", id: "draft", fromBacklog: false,
    title: "尚未创建成功的任务", description: "", repos: [{ name: "app", target_branch: "main" }] }, result: { state: "error", message: "新失败" } };
  await page.evaluate((job) => { window.fixture.board.operations.push(job); window.fixture.refresh(); }, failedCreation);
  await expect(page.getByTestId("zootree-operations-count")).toHaveText("2");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "操作日志", exact: true }).click();
  await expect(page.getByTestId("zootree-operation-old-failure")).toContainText("未完成");
  await expect(page.getByTestId("zootree-operation-new-failure")).toContainText("尚未创建成功的任务");
  await expect(page.getByTestId("zootree-operations-alert")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.evaluate(() => window.fixture.refresh());
  await expect(page.getByTestId("zootree-operations-alert")).toHaveCount(0);
});

test("confirmation stays signaled until explicit exit and returns to records without another action", async ({ page }) => {
  const job: BoardOperation = { id: "confirm", input: { kind: "done", name: "calm-forest", createdAt: "2026-11-28T00:00:00Z", strategy: "squash", clean: true, push: false, force: false },
    result: { state: "switches", switches: [{ repo: "app", current: "main", target: "develop", workspace_branch: "zootree/calm-forest" }] } };
  await openBoard(page, [job]);
  await page.getByRole("button", { name: "操作日志", exact: true }).click();
  await expect(page.getByTestId("zootree-operations-count")).toHaveCount(0);
  await page.getByRole("button", { name: "查看确认", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "确认操作", exact: true })).toContainText("当前分支 main → 目标分支 develop");
  const panel = await page.getByTestId("zootree-form-panel").boundingBox();
  expect(panel!.width).toBeLessThanOrEqual(520);
  expect(panel!.height).toBeLessThan(500);
  await page.getByTestId("zootree-form-backdrop").click({ position: { x: 2, y: 2 } });
  await expect(page.getByRole("dialog", { name: "确认操作", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "退出操作", exact: true }).click();
  await expect(page.getByTestId("zootree-operations")).toContainText("暂无操作日志");
  await expect(page.getByTestId("zootree-operations-alert")).toHaveCount(0);
  expect(await page.evaluate(() => window.fixture.actions)).toEqual([]);
});

for (const width of [1440, 390]) {
  test(`records preserve scroll through result viewing at width ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await openBoard(page, history());
    await page.getByRole("button", { name: "操作日志", exact: true }).click();
    const list = page.getByTestId("zootree-operations-list");
    await list.evaluate((element) => { element.scrollTop = 500; element.dispatchEvent(new Event("scroll")); });
    await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBeGreaterThan(300);
    const row = list.getByTestId("zootree-operation-history-7");
    await row.scrollIntoViewIfNeeded();
    const offset = await list.evaluate((element) => element.scrollTop);
    await row.getByRole("button", { name: "查看结果", exact: true }).click();
    const position = await page.evaluate(() => window.fixture.navigations.length);
    await expect(page.getByRole("dialog", { name: "操作进度与结果", exact: true })).toContainText("历史结果 7");
    await expect(list).toHaveCount(0);
    await page.getByRole("button", { name: "返回操作日志", exact: true }).click();
    await expect(list).toBeVisible();
    await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBe(offset);
    expect(await page.evaluate(() => window.fixture.navigations.length)).toBe(position);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "操作日志", exact: true })).toBeFocused();
    await page.getByRole("button", { name: "操作日志", exact: true }).click();
    await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBe(offset);
  });
}

test("floating records trap keyboard focus, preserve selection and close from the backdrop", async ({ page }) => {
  await openBoard(page, [record("result", { state: "ok" })]);
  const card = page.getByTestId("zootree-task-calm-forest"); await card.click();
  await page.getByRole("button", { name: "操作日志", exact: true }).click();
  const close = page.getByRole("button", { name: "关闭操作日志", exact: true });
  await expect(close).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(page.getByRole("button", { name: "查看结果", exact: true })).toBeFocused();
  await page.keyboard.press("Tab"); await expect(close).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(card).toHaveAttribute("aria-current", "true");
  await page.getByTestId("zootree-operations-backdrop").click({ position: { x: 2, y: 200 } });
  await expect(page.getByTestId("zootree-operations")).toHaveCount(0);
  await expect(card).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("button", { name: "操作日志", exact: true })).toBeFocused();
});

test("touch records keep their context across resizing and preserve stop and background completion", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openBoard(page, [record("running")]);
  await page.evaluate(() => window.fixture.setTheme("dark"));
  await page.getByRole("button", { name: "操作日志", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "操作日志", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "请求停止", exact: true }).click();
  await expect(page.getByText("已请求停止，正在等待 Zootree 的最终结果。", { exact: true })).toBeAttached();
  await expect(page.getByTestId("zootree-operations-count")).toHaveCount(0);
  await page.setViewportSize({ width: 840, height: 844 });
  await expect(page.getByTestId("zootree-operation-running")).toBeVisible();
  await page.getByRole("button", { name: "查看进度", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "操作进度与结果", exact: true })).toContainText("正在跟踪 Zootree 操作");
  await page.getByRole("button", { name: "返回操作日志", exact: true }).click();
  await expect(page.getByTestId("zootree-operations")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.evaluate(() => window.fixture.finishOperation({ state: "ok", workspaceId: "workspace-running" }));
  await expect(page.getByTestId("zootree-operations-count")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await page.evaluate(() => window.fixture.navigations)).toEqual([]);
});

test("opening the record list cancels navigation from an earlier pending open", async ({ page }) => {
  await openBoard(page, []);
  await page.evaluate(() => window.fixture.setPending(true));
  const card = page.getByTestId("zootree-task-calm-forest"); await card.hover();
  await card.getByRole("button", { name: "打开工作区", exact: true }).click();
  await expect(page.getByTestId("zootree-operations-count")).toHaveCount(0);
  await page.getByRole("button", { name: "操作日志", exact: true }).click();
  await page.evaluate(() => window.fixture.finishOperation({ state: "ok", workspaceId: "workspace-calm-forest" }));
  await expect(page.getByTestId("zootree-operations")).toContainText("已结束");
  expect(await page.evaluate(() => window.fixture.navigations)).toEqual([]);
});

test("a delayed TODO preparation does not replace records opened while waiting", async ({ page }) => {
  await openBoard(page, [record("result", { state: "ok" })]);
  await page.evaluate(() => window.fixture.setDraftDelay(1000));
  const create = page.getByRole("button", { name: "新建 TODO", exact: true, includeHidden: true });
  await create.click();
  await expect(create).toBeDisabled();
  await page.getByRole("button", { name: "操作日志", exact: true }).click();
  await expect(page.getByTestId("zootree-operations")).toBeVisible();
  await expect(create).toBeEnabled();
  await expect(page.getByTestId("zootree-operations")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "创建 TODO", exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => window.fixture.actions)).toEqual([]);
});

test("closing records after desktop details resize to a phone returns to the board", async ({ page }) => {
  await openBoard(page, [record("result", { state: "ok" })]);
  await page.getByTestId("zootree-task-calm-forest").click();
  await expect(page.getByTestId("zootree-details")).toBeVisible();
  await page.getByRole("button", { name: "操作日志", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId("zootree-operations")).toBeVisible();
  await page.getByRole("button", { name: "关闭", exact: true }).click();
  await expect(page.getByTestId("zootree-operations")).toHaveCount(0);
  // A host sheet commits its content in a detached root on the following frame.
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(page.getByRole("dialog", { name: "任务详情", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "操作日志", exact: true })).toBeFocused();
  await expect(page.getByRole("tab", { name: "In Progress 1", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "操作日志", exact: true }).click();
  await expect(page.getByTestId("zootree-operations")).toBeVisible();
});

test("a failed cancellation can continue cleanup from logs when filters hide its task", async ({ page }) => {
  const id = "654872fa-ddb0-4a90-b4d1-34d3cf910606";
  const input = { kind: "cancel", name: "calm-forest", createdAt: "2026-11-28T00:00:00Z", clean: true } as const;
  const job: BoardOperation = { id, input, result: { state: "error", message: "目录仍在，Git 登记已移除。", cleanup: "cancel" } };
  await openBoard(page, [job]);
  await page.evaluate(() => {
    const task = window.fixture.board.workspaces.find((entry) => entry.name === "calm-forest");
    if (task) task.cleanup_pending = "cancel";
    window.fixture.refresh();
  });
  await page.getByRole("textbox", { name: "任务关键词" }).fill("unrelated task");
  await expect(page.getByTestId("zootree-task-calm-forest")).toHaveCount(0);
  await page.getByRole("button", { name: "操作日志", exact: true }).click();
  await page.getByRole("button", { name: "查看结果", exact: true }).click();
  await page.getByRole("button", { name: "继续清理", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.actions)).toEqual([{ ...input, continueCleanup: id }]);
});

test("cleanup preflight shows the process and allows the user to continue", async ({ page }) => {
  const input = { kind: "cancel", name: "calm-forest", createdAt: "2026-11-28T00:00:00Z", clean: true } as const;
  const processes = [{ pid: 42000, command: "node" }];
  await openBoard(page, [{ id: "54e86dfa-1c86-4a87-be04-d90d690b5f55", input, result: { state: "cleanup-processes", processes } }]);
  await page.getByRole("button", { name: "操作日志", exact: true }).click();
  await page.getByRole("button", { name: "查看确认", exact: true }).click();
  await expect(page.getByText("node (PID 42000)")).toBeVisible();
  await page.getByRole("button", { name: "继续操作", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.actions)).toEqual([{ ...input, processes }]);
});
