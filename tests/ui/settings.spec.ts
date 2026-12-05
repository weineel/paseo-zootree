import { expect, test, type Page } from "@playwright/test";

async function openSettings(page: Page) {
  await page.getByRole("button", { name: "插件设置", exact: true }).click();
  await expect(page.getByRole("heading", { name: "仓库管理", exact: true })).toBeVisible();
}

test("settings keeps provider installations separate and reports host diagnostics on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await openSettings(page);
  await expect(page.getByRole("heading")).toHaveText(["仓库管理", "Agent 技能", "连接状态", "Details"]);
  await expect(page.getByTestId("zootree-repo-app").getByText("/fixtures/app", { exact: true })).toBeVisible();
  await expect(page.getByText("Zootree 0.2.3", { exact: true })).toBeVisible();
  await page.getByLabel("Agent", { exact: true }).selectOption("claude");
  await page.getByRole("button", { name: "安装", exact: true }).click();
  await expect(page.getByText("官方技能已安装。请在新会话中检查。", { exact: true })).toBeVisible();
  await page.getByLabel("Agent", { exact: true }).selectOption("codex");
  await expect(page.getByText("尚未安装官方技能。", { exact: true })).toBeVisible();
  await expect(page.getByText("/fixtures/codex/skills/zootree-usage", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("repository search matches name and path and clears back to the full list", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await openSettings(page);
  const search = page.getByRole("textbox", { name: "搜索仓库" });
  const app = page.getByTestId("zootree-repo-app");
  const api = page.getByTestId("zootree-repo-api");
  await expect(app).toBeVisible();
  await expect(api).toBeVisible();

  await search.fill(" APP ");
  await expect(app).toBeVisible();
  await expect(api).toHaveCount(0);
  await search.fill("/FIXTURES/API");
  await expect(api).toBeVisible();
  await expect(app).toHaveCount(0);
  await search.fill("unregistered");
  await expect(page.getByText("没有匹配的仓库。", { exact: true })).toBeVisible();
  await expect(page.getByText("尚未登记仓库", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "添加仓库", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "清空仓库搜索" }).click();
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await expect(app).toBeVisible();
  await expect(api).toBeVisible();
});

test("settings cards align with the host details and repository rows have a compact inset", async ({ page }) => {
  await page.goto("/");
  await openSettings(page);
  const repo = page.getByTestId("zootree-repo-app");
  await expect(repo).toBeVisible();
  const name = await repo.getByText("app", { exact: true }).boundingBox();
  const row = await repo.boundingBox();
  expect(row!.height).toBeLessThanOrEqual(52);
  expect(name!.x - row!.x).toBeGreaterThanOrEqual(12);

  const detailsCard = page.getByTestId("fixture-plugin-details-card");
  for (const { width, inset } of [{ width: 1440, inset: 32 }, { width: 390, inset: 16 }]) {
    await page.setViewportSize({ width, height: 844 });
    // The host fixture applies its responsive inset after the viewport resize.
    await expect.poll(async () => (await detailsCard.boundingBox())?.x).toBe(inset);
    const details = await detailsCard.boundingBox();
    for (const card of ["repository", "skill", "connection"]) {
      const box = await page.getByTestId(`zootree-${card}-settings-card`).boundingBox();
      expect(box!.x).toBeCloseTo(details!.x, 0);
      expect(box!.width).toBeCloseTo(details!.width, 0);
    }
  }
});

test("adding a host repository suggests a name, preserves edits and prevents duplicate submission", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await openSettings(page);
  await page.evaluate(() => { window.fixture.repoFixture.delay = 350; });
  await page.getByRole("button", { name: "添加仓库", exact: true }).click();
  await expect(page.getByText("填写当前 daemon 主机上的 Git 仓库路径。", { exact: true })).toBeVisible();
  await page.getByLabel("Git 仓库路径", { exact: true }).fill("/fixtures/new-app/");
  await expect(page.getByLabel("仓库名称", { exact: true })).toHaveValue("new-app");
  await page.getByLabel("仓库名称", { exact: true }).fill("mobile-app");
  await page.getByLabel("Git 仓库路径", { exact: true }).fill("~/projects/another-app");
  await expect(page.getByLabel("仓库名称", { exact: true })).toHaveValue("mobile-app");
  await page.getByRole("button", { name: "添加", exact: true }).click();
  await expect(page.getByRole("button", { name: "添加", exact: true })).toBeDisabled();
  await expect(page.getByTestId("zootree-repo-mobile-app")).toBeVisible();
  await expect(page.getByText("已添加仓库 mobile-app。", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.fixture.repoFixture.requests)).toEqual([
    { kind: "add", path: "~/projects/another-app", name: "mobile-app" },
  ]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("a rejected repository keeps the input available for correction and retry", async ({ page }) => {
  await page.goto("/");
  await openSettings(page);
  await page.evaluate(() => { window.fixture.repoFixture.error = "该路径不是 Git 仓库。"; });
  await page.getByRole("button", { name: "添加仓库", exact: true }).click();
  await page.getByLabel("Git 仓库路径", { exact: true }).fill("/fixtures/new-app");
  await page.getByRole("button", { name: "添加", exact: true }).click();
  await expect(page.getByText("该路径不是 Git 仓库。", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Git 仓库路径", { exact: true })).toHaveValue("/fixtures/new-app");
  await expect(page.getByLabel("仓库名称", { exact: true })).toHaveValue("new-app");
  await page.evaluate(() => { window.fixture.repoFixture.error = null; });
  await page.getByRole("button", { name: "添加", exact: true }).click();
  await expect(page.getByTestId("zootree-repo-new-app")).toBeVisible();
  expect(await page.evaluate(() => window.fixture.repoFixture.requests.filter((request) => request.kind === "add").length)).toBe(2);
});

test("repository names explain the accepted characters before a request is sent", async ({ page }) => {
  await page.goto("/");
  await openSettings(page);
  await page.getByRole("button", { name: "添加仓库", exact: true }).click();
  await page.getByLabel("Git 仓库路径", { exact: true }).fill("/fixtures/my.app");
  await expect(page.getByText("名称只能包含英文字母、数字、连字符和下划线。", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "添加", exact: true })).toBeDisabled();
  await page.getByLabel("仓库名称", { exact: true }).fill("my-app");
  await expect(page.getByRole("button", { name: "添加", exact: true })).toBeEnabled();
  expect(await page.evaluate(() => window.fixture.repoFixture.requests)).toEqual([]);
});

test("occupied repositories show their tasks and cannot open removal confirmation", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    window.fixture.board.repos[0].blockedBy = ["swift-river", "retained-history"];
    window.fixture.refresh();
  });
  await openSettings(page);
  await expect(page.getByTestId("zootree-repo-app").getByText("占用中：swift-river、retained-history", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "删除仓库 app", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "删除仓库 api", exact: true })).toBeEnabled();
  expect(await page.evaluate(() => window.fixture.repoFixture.requests)).toEqual([]);
});

test("removing a repository uses a small phone confirmation and refreshes the list", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await openSettings(page);
  await page.getByRole("button", { name: "删除仓库 api", exact: true }).click();
  await expect(page.getByText("仅移除仓库登记，源码目录、分支和历史任务会保留。重开历史任务前，需要重新登记此仓库。", { exact: true })).toBeVisible();
  const box = await page.getByTestId("zootree-form-panel").boundingBox();
  expect(box?.width).toBeLessThan(390);
  expect(box?.height).toBeLessThan(844 * .85);
  await page.getByTestId("zootree-form-backdrop").click({ position: { x: 2, y: 2 } });
  await expect(page.getByRole("dialog", { name: "移除仓库登记", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "保留登记", exact: true }).click();
  await expect(page.getByTestId("zootree-repo-api")).toBeVisible();
  expect(await page.evaluate(() => window.fixture.repoFixture.requests)).toEqual([]);
  await page.getByRole("button", { name: "删除仓库 api", exact: true }).click();
  await page.getByRole("button", { name: "移除登记", exact: true }).click();
  await expect(page.getByTestId("zootree-repo-api")).toHaveCount(0);
  await expect(page.getByText("已移除仓库 api 的登记。", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.fixture.repoFixture.requests)).toEqual([{ kind: "remove", name: "api" }]);
});

test("repository list errors can be retried without losing the other settings sections", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => { window.fixture.board.reposError = "仓库配置暂时无法读取"; window.fixture.refresh(); });
  await openSettings(page);
  await expect(page.getByText("读取仓库列表失败：仓库配置暂时无法读取", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Agent 技能", exact: true })).toBeVisible();
  await page.evaluate(() => { window.fixture.board.reposError = null; });
  await page.getByRole("button", { name: "重试读取仓库", exact: true }).click();
  await expect(page.getByText("读取仓库列表失败：仓库配置暂时无法读取", { exact: true })).toHaveCount(0);
  await expect(page.getByTestId("zootree-repo-app")).toBeVisible();
});

test("pending repository operations resume after returning to settings without another add", async ({ page }) => {
  await page.goto("/");
  await openSettings(page);
  await page.evaluate(() => { window.fixture.repoFixture.pendingOperation = true; });
  await page.getByRole("button", { name: "添加仓库", exact: true }).click();
  await page.getByLabel("Git 仓库路径", { exact: true }).fill("/fixtures/async-app");
  await page.getByRole("button", { name: "添加", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.repoFixture.requests.some((request) => request.kind === "status"))).toBe(true);
  await page.evaluate(() => window.fixture.setScreen("board"));
  await openSettings(page);
  await expect(page.getByRole("button", { name: "添加仓库", exact: true })).toBeDisabled();
  await expect(page.getByText("正在添加仓库…", { exact: true })).toBeVisible();
  await page.evaluate(() => { window.fixture.repoFixture.pendingOperation = false; });
  await expect(page.getByTestId("zootree-repo-async-app")).toBeVisible();
  await expect(page.getByRole("button", { name: "添加仓库", exact: true })).toBeEnabled();
  expect(await page.evaluate(() => window.fixture.repoFixture.requests.filter((request) => request.kind === "add").length)).toBe(1);
});

test("leaving settings before the initial response keeps that host submission reserved", async ({ page }) => {
  await page.goto("/");
  await openSettings(page);
  await page.evaluate(() => { window.fixture.repoFixture.delay = 1000; });
  await page.getByRole("button", { name: "添加仓库", exact: true }).click();
  await page.getByLabel("Git 仓库路径", { exact: true }).fill("/fixtures/reserved-app");
  await page.getByRole("button", { name: "添加", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.repoFixture.requests.length)).toBe(1);
  await page.evaluate(() => window.fixture.setScreen("board"));
  await openSettings(page);
  await expect(page.getByRole("button", { name: "添加仓库", exact: true })).toBeDisabled();
  await expect(page.getByText("正在添加仓库…", { exact: true })).toBeVisible();
  await expect(page.getByTestId("zootree-repo-reserved-app")).toBeVisible();
  expect(await page.evaluate(() => window.fixture.repoFixture.requests.filter((request) => request.kind === "add").length)).toBe(1);
});

test("an interrupted status request retries the existing operation without repeating the add", async ({ page }) => {
  await page.goto("/");
  await openSettings(page);
  await page.evaluate(() => { window.fixture.repoFixture.pendingOperation = true; window.fixture.repoFixture.delay = 200; });
  await page.getByRole("button", { name: "添加仓库", exact: true }).click();
  await page.getByLabel("Git 仓库路径", { exact: true }).fill("/fixtures/recovered-app");
  await page.getByRole("button", { name: "添加", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.fixture.repoFixture.requests.some((request) => request.kind === "status"))).toBe(true);
  await page.evaluate(() => { window.fixture.repoFixture.error = "连接暂时断开"; });
  await expect(page.getByRole("button", { name: "重试查询", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "添加", exact: true })).toBeDisabled();
  await page.evaluate(() => { window.fixture.repoFixture.error = null; window.fixture.repoFixture.pendingOperation = false; });
  await page.getByRole("button", { name: "重试查询", exact: true }).click();
  await expect(page.getByTestId("zootree-repo-recovered-app")).toBeVisible();
  expect(await page.evaluate(() => window.fixture.repoFixture.requests.filter((request) => request.kind === "add").length)).toBe(1);
});
