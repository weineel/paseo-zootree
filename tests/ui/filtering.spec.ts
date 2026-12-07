import { expect, test } from "@playwright/test";

test("keyword searches descriptions across lanes and repo choices include historical and unassigned tasks", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "任务关键词" })).toBeVisible();
  await page.getByRole("textbox", { name: "任务关键词" }).fill("游标");
  await expect(page.getByTestId("zootree-column-pending")).toContainText("描述命中任务");
  await expect(page.getByTestId("zootree-task-calm-forest")).toHaveCount(0);
  await page.getByRole("button", { name: /^关联仓库/ }).click();
  await expect(page.getByRole("checkbox", { name: "legacy（已移除登记）" })).toBeVisible();
  await page.getByRole("checkbox", { name: "legacy（已移除登记）" }).click();
  await expect(page.getByTestId("zootree-column-pending")).toContainText("描述命中任务");
  await page.getByRole("checkbox", { name: "未关联仓库" }).click();
  await expect(page.getByTestId("zootree-column-backlog")).toContainText("无仓草稿");
});

test("each lane loads thirty more, refresh keeps limits and filtering resets them without switching details", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("zootree-column-done").getByTestId(/^zootree-task-/)).toHaveCount(30);
  const done = page.getByTestId("zootree-column-done");
  await done.getByRole("button", { name: "加载更多" }).scrollIntoViewIfNeeded();
  await done.getByRole("button", { name: "加载更多" }).click();
  await expect(done.getByTestId(/^zootree-task-/)).toHaveCount(60);
  await page.getByRole("button", { name: "刷新", exact: true }).click();
  await expect(done.getByTestId(/^zootree-task-/)).toHaveCount(60);
  await page.getByTestId("zootree-task-calm-forest").click();
  await page.getByRole("textbox", { name: "任务关键词" }).fill("分页");
  await expect(done.getByTestId(/^zootree-task-/)).toHaveCount(30);
  await expect(page.getByTestId("zootree-details")).not.toBeVisible();
  await expect(done.getByText("已加载 30 / 共 65", { exact: true })).toBeVisible();
});

test("unread warnings and errors clear on opening logs and keep their colors", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("zootree-operations-count")).toHaveText("2");
  await page.getByRole("button", { name: "操作日志", exact: true }).click();
  await expect(page.getByTestId("zootree-operations-count")).toHaveCount(0);
  await expect(page.getByTestId("zootree-log-fixture-warning")).toContainText("黄色警告");
  await expect(page.getByTestId("zootree-log-fixture-error")).toContainText("红色错误");
  await expect(page.getByTestId("zootree-log-fixture-warning")).toHaveAttribute("data-severity", "warning");
  await expect(page.getByText("黄色警告", { exact: true })).toHaveCSS("color", "rgb(168, 115, 32)");
  await expect(page.getByText("红色错误", { exact: true })).toHaveCSS("color", "rgb(203, 69, 69)");
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.getByTestId("zootree-operations-count")).toHaveCount(0);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { window.fixtureFiltering = true; });
});

test("filters survive returning to the board and remain isolated per host", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("textbox", { name: "任务关键词" }).fill("游标");
  await expect(page.getByTestId("zootree-task-description-hit")).toBeVisible();
  const originalClient = await page.evaluate(() => localStorage.getItem("paseo-zootree.client-id"));
  await page.evaluate(() => window.fixture.setHost("second-host"));
  await expect(page.getByRole("textbox", { name: "任务关键词" })).toHaveValue("");
  await page.evaluate(() => window.fixture.setHost("fixture-host"));
  await expect(page.getByRole("textbox", { name: "任务关键词" })).toHaveValue("游标");
  expect(await page.evaluate(() => localStorage.getItem("paseo-zootree.client-id"))).toBe(originalClient);
});

test("read watermarks belong to one client while diagnostics stay deduplicated", async ({ page }) => {
  await page.goto("/");
  const original = await page.evaluate(() => localStorage.getItem("paseo-zootree.client-id"));
  await page.getByRole("button", { name: "操作日志", exact: true }).click();
  await expect(page.getByTestId("zootree-operations-count")).toHaveCount(0);
  await page.evaluate(() => localStorage.setItem("paseo-zootree.client-id", "another-client"));
  await page.reload();
  await expect(page.getByTestId("zootree-operations-count")).toHaveText("2");
  await page.getByRole("button", { name: "刷新", exact: true }).click();
  await expect(page.getByTestId("zootree-operations-count")).toHaveText("2");
  await page.evaluate((id) => localStorage.setItem("paseo-zootree.client-id", id!), original);
  await page.reload();
  await expect(page.getByTestId("zootree-operations-count")).toHaveCount(0);
});

test("unsupported daemons keep complete browsing and disable filtering and pagination", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { window.fixture.queryFixture.supported = false; window.fixture.refresh(); });
  await expect(page.getByTestId("zootree-column-done").getByTestId(/^zootree-task-/)).toHaveCount(65);
  await expect(page.getByRole("textbox", { name: "任务关键词" })).toBeDisabled();
  await expect(page.getByRole("button", { name: /^关联仓库/ })).toBeDisabled();
  await expect(page.getByRole("button", { name: "加载更多", exact: true })).toHaveCount(0);
});

test("small phone filters fit the viewport and queries remain available through the panel", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/");
  await page.getByRole("button", { name: "筛选", exact: true }).click();
  await page.getByRole("textbox", { name: "任务关键词" }).fill("游标");
  await page.getByRole("button", { name: "完成筛选", exact: true }).click();
  await page.getByRole("tab", { name: "TODO 1", exact: true }).click();
  await expect(page.getByTestId("zootree-task-description-hit")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  const log = await page.getByRole("button", { name: "操作日志", exact: true }).boundingBox();
  expect(log!.x + log!.width).toBeLessThanOrEqual(320);
});

test("a failed query remains visible in logs even when reporting is also unavailable", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { window.fixture.queryFixture.error = "主机离线"; window.fixture.queryFixture.reportError = "无法上报"; window.fixture.refresh(); });
  await expect(page.getByTestId("zootree-operations-count")).toHaveText("3");
  await page.getByRole("button", { name: "操作日志", exact: true }).click();
  await expect(page.getByTestId("zootree-operations")).toContainText("主机离线");
  await expect(page.getByTestId("zootree-operations-count")).toHaveCount(0);
  expect(await page.evaluate(() => window.fixture.queryFixture.logs.length)).toBe(2);
});

test("returning from settings preserves expanded lanes and their scroll position", async ({ page }) => {
  await page.goto("/");
  const done = page.getByTestId("zootree-column-done");
  await done.getByRole("button", { name: "加载更多", exact: true }).scrollIntoViewIfNeeded();
  await done.getByRole("button", { name: "加载更多", exact: true }).click();
  await expect(done.getByTestId(/^zootree-task-/)).toHaveCount(60);
  const scroller = page.getByTestId("zootree-lane-scroll-done");
  await scroller.evaluate((node) => { node.scrollTop = 300; node.dispatchEvent(new Event("scroll")); });
  await expect.poll(() => scroller.evaluate((node) => node.scrollTop)).toBe(300);
  await page.getByRole("button", { name: "插件设置", exact: true }).click();
  await page.evaluate(() => window.fixture.setScreen("board"));
  await expect(done.getByTestId(/^zootree-task-/)).toHaveCount(60);
  await page.getByRole("button", { name: "刷新", exact: true }).click();
  await expect(done.getByTestId(/^zootree-task-/)).toHaveCount(60);
  await expect.poll(() => scroller.evaluate((node) => node.scrollTop)).toBe(300);
});

test("a locally visible failed report is persisted before its recovery and survives returning", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { window.fixture.queryFixture.error = "临时断线"; window.fixture.queryFixture.reportError = "无法上报"; window.fixture.refresh(); });
  await page.getByRole("button", { name: "操作日志", exact: true }).click();
  await expect(page.getByTestId("zootree-operations")).toContainText("临时断线");
  await page.keyboard.press("Escape");
  await page.evaluate(() => { window.fixture.queryFixture.error = null; window.fixture.queryFixture.reportError = null; window.fixture.refresh(); });
  await expect.poll(() => page.evaluate(() => window.fixture.queryFixture.logs.some((log) => log.message === "临时断线"))).toBe(true);
  await page.getByRole("button", { name: "插件设置", exact: true }).click();
  await page.evaluate(() => window.fixture.setScreen("board"));
  await page.getByRole("button", { name: "操作日志", exact: true }).click();
  await expect(page.getByTestId("zootree-operations")).toContainText("临时断线");
});

test("desktop search and repo icon stay centered and match the toolbar control sizing", async ({ page }) => {
  await page.goto("/");
  const screen = page.getByTestId("zootree-screen");
  const searchIcon = page.getByRole("textbox", { name: "任务关键词" }).locator("..").locator("svg");
  const trigger = page.getByRole("button", { name: "关联仓库", exact: true });
  const settings = page.getByRole("button", { name: "插件设置", exact: true });
  await expect(trigger).toHaveText("");
  for (const width of [1440, 736]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(async () => {
      const [board, search, repos] = await Promise.all([screen.boundingBox(), searchIcon.locator("..").boundingBox(), trigger.boundingBox()]);
      if (!board || !search || !repos) return Infinity;
      return Math.abs((search.x + repos.x + repos.width) / 2 - (board.x + board.width / 2));
    }).toBeLessThan(2);
    const [repos, gear] = await Promise.all([trigger.boundingBox(), settings.boundingBox()]);
    expect(repos!.width).toBe(gear!.width);
    expect(repos!.height).toBe(gear!.height);
    const [repoIcon, settingsIcon] = await Promise.all([trigger.locator("svg").boundingBox(), settings.locator("svg").boundingBox()]);
    expect(repoIcon!.width).toBe(settingsIcon!.width);
    expect(repoIcon!.height).toBe(settingsIcon!.height);
  }
});

test("desktop repo choices open by their trigger and retain the selected count", async ({ page }) => {
  await page.setViewportSize({ width: 736, height: 900 });
  await page.goto("/");
  const trigger = page.getByRole("button", { name: "关联仓库", exact: true });
  const button = (await trigger.boundingBox())!;
  await trigger.click();
  const panel = (await page.getByTestId("zootree-filter-panel").boundingBox())!;
  expect(panel.y).toBeGreaterThan(button.y + button.height);
  expect(panel.y).toBeLessThan(button.y + button.height + 100);
  await expect(page.getByRole("button", { name: "关闭筛选", exact: true })).toBeFocused();
  await page.getByRole("checkbox", { name: "app", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "关联仓库 · 1", exact: true })).toBeFocused();
  const settings = (await page.getByRole("button", { name: "插件设置", exact: true }).boundingBox())!;
  expect(settings.x + settings.width).toBeLessThanOrEqual(736);
});

test("remounting a still failing remote read preserves its original log and read state", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { window.fixture.launchFixture.profilesError = "持续配置断线"; window.fixture.launchFixture.profilesDelay = 200; });
  const card = page.getByTestId("zootree-task-swift-river");
  const openStart = async () => { await card.hover(); await card.getByRole("button", { name: "启动", exact: true }).click(); };
  await openStart();
  await expect(page.getByRole("dialog", { name: "启动任务", exact: true })).toContainText("持续配置断线");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "操作日志", exact: true }).click();
  await expect(page.getByTestId("zootree-operations").getByText("持续配置断线", { exact: true })).toHaveCount(1);
  await expect(page.getByTestId("zootree-operations-count")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await openStart();
  await expect(page.getByRole("dialog", { name: "启动任务", exact: true })).toContainText("持续配置断线");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("zootree-operations-count")).toHaveCount(0);
  await page.getByRole("button", { name: "操作日志", exact: true }).click();
  await expect(page.getByTestId("zootree-operations").getByText("持续配置断线", { exact: true })).toHaveCount(1);
});

test("uploading a viewed local exception keeps a different new remote exception unread", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { window.fixture.queryFixture.error = "已查看的本地断线"; window.fixture.queryFixture.reportError = "无法上报"; window.fixture.refresh(); });
  await page.getByRole("button", { name: "操作日志", exact: true }).click();
  await expect(page.getByTestId("zootree-operations")).toContainText("已查看的本地断线");
  await expect(page.getByTestId("zootree-operations-count")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    const fixture = window.fixture.queryFixture;
    fixture.logs.push({ id: "another-error", sequence: ++fixture.sequence, createdAt: new Date().toISOString(), source: "diagnostic", severity: "error", title: "新的主机错误", message: "上传本地日志期间出现" });
    fixture.error = null; fixture.reportError = null; window.fixture.refresh();
  });
  await expect.poll(() => page.evaluate(() => window.fixture.queryFixture.logs.some((log) => log.message === "已查看的本地断线"))).toBe(true);
  await expect(page.getByTestId("zootree-operations-count")).toHaveText("1");
  await page.getByRole("button", { name: "操作日志", exact: true }).click();
  await expect(page.getByTestId("zootree-operations").getByText("已查看的本地断线", { exact: true })).toHaveCount(1);
  await expect(page.getByTestId("zootree-operations")).toContainText("新的主机错误");
});

test("an unavailable snapshot preserves the same filtered sixty tasks and reading position", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("textbox", { name: "任务关键词" }).fill("分页");
  await expect(page.getByTestId("zootree-task-calm-forest")).toHaveCount(0);
  const done = page.getByTestId("zootree-column-done"), scroller = page.getByTestId("zootree-lane-scroll-done");
  await expect(done.getByTestId(/^zootree-task-/)).toHaveCount(30);
  await done.getByRole("button", { name: "加载更多", exact: true }).scrollIntoViewIfNeeded();
  await done.getByRole("button", { name: "加载更多", exact: true }).click();
  await expect(done.getByTestId(/^zootree-task-/)).toHaveCount(60);
  await scroller.evaluate((node) => { node.scrollTop = 300; node.dispatchEvent(new Event("scroll")); });
  await expect.poll(() => scroller.evaluate((node) => node.scrollTop)).toBe(300);
  await page.evaluate(() => { window.fixture.queryFixture.unavailable = true; window.fixture.refresh(); });
  await expect(page.getByRole("textbox", { name: "任务关键词" })).toBeDisabled();
  await expect(page.getByRole("textbox", { name: "任务关键词" })).toHaveValue("分页");
  await expect(done.getByTestId(/^zootree-task-/)).toHaveCount(60);
  await expect.poll(() => scroller.evaluate((node) => node.scrollTop)).toBe(300);
  await page.getByRole("button", { name: "插件设置", exact: true }).click();
  await page.evaluate(() => window.fixture.setScreen("board"));
  await expect(page.getByRole("textbox", { name: "任务关键词" })).toHaveValue("分页");
  await expect(done.getByTestId(/^zootree-task-/)).toHaveCount(60);
  await expect.poll(() => scroller.evaluate((node) => node.scrollTop)).toBe(300);
  await page.evaluate(() => { window.fixture.queryFixture.unavailable = false; window.fixture.refresh(); });
  await expect(page.getByRole("textbox", { name: "任务关键词" })).toBeEnabled();
  await expect(done.getByTestId(/^zootree-task-/)).toHaveCount(60);
  await expect.poll(() => scroller.evaluate((node) => node.scrollTop)).toBe(300);
});


test("a viewed offline diagnostic and its later identical recurrence keep separate read states", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { window.fixture.queryFixture.error = "同文案周期错误"; window.fixture.queryFixture.reportError = "暂不可上报"; window.fixture.refresh(); });
  await page.getByRole("button", { name: "操作日志", exact: true }).click();
  await expect(page.getByTestId("zootree-operations")).toContainText("同文案周期错误");
  await expect(page.getByTestId("zootree-operations-count")).toHaveCount(0);
  await page.keyboard.press("Escape");
  const refresh = page.getByRole("button", { name: "刷新", exact: true });
  await page.evaluate(() => { window.fixture.queryFixture.error = null; });
  await refresh.click(); await expect(refresh).toBeEnabled();
  await page.evaluate(() => { window.fixture.queryFixture.error = "同文案周期错误"; });
  await refresh.click(); await expect(refresh).toBeEnabled();
  await expect(page.getByTestId("zootree-operations-count")).toHaveText("1");
  await page.evaluate(() => { window.fixture.queryFixture.error = null; window.fixture.queryFixture.reportError = null; });
  await refresh.click(); await expect(refresh).toBeEnabled();
  await expect.poll(() => page.evaluate(() => window.fixture.queryFixture.logs.filter((log) => log.message === "同文案周期错误").length)).toBe(2);
  await expect(page.getByTestId("zootree-operations-count")).toHaveText("1");
  await page.getByRole("button", { name: "操作日志", exact: true }).click();
  await expect(page.getByTestId("zootree-operations").getByText("同文案周期错误", { exact: true })).toHaveCount(2);
});
