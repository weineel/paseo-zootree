import { expect, test } from "@playwright/test";
import type { BoardOperation, Outcome } from "../../shared/rpc.ts";

test("closing saved Backlog edits preserves the saved draft and discards only this edit", async ({ page }) => {
  await page.goto("/");
  const card = page.getByTestId("zootree-backlog-00000000-0000-4000-8000-000000000001");
  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "编辑", exact: true }).click();
  const title = page.getByRole("textbox", { name: "标题", exact: true });
  await title.fill("不保存本次编辑");
  await page.getByRole("button", { name: "关闭", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(card).toContainText("梳理后续任务和交付计划");
  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "编辑", exact: true }).click();
  await expect(title).toHaveValue("梳理后续任务和交付计划");
  await title.fill("遮罩关闭也直接放弃");
  await page.getByTestId("zootree-form-backdrop").click({ position: { x: 2, y: 2 } });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await page.evaluate(() => window.fixture.actions)).toEqual([]);
});

test("deleting saved Backlog requires a small confirmation and cancellation preserves edits", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("tab", { name: "Backlog 1", exact: true }).click();
  const card = page.getByTestId("zootree-backlog-00000000-0000-4000-8000-000000000001");
  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "编辑", exact: true }).click();
  await page.getByRole("textbox", { name: "标题", exact: true }).fill("尚未保存的编辑");
  await page.getByRole("button", { name: "删除 Backlog", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: "删除 Backlog？", exact: true });
  await expect(confirm).toContainText("梳理后续任务和交付计划");
  const panel = await page.getByTestId("zootree-form-panel").boundingBox();
  expect(panel!.width).toBeLessThanOrEqual(358);
  expect(panel!.height).toBeLessThan(400);
  expect(await page.evaluate(() => window.fixture.actions)).toEqual([]);
  await page.getByRole("button", { name: "取消删除", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "标题", exact: true })).toHaveValue("尚未保存的编辑");
  await page.getByRole("button", { name: "删除 Backlog", exact: true }).click();
  await page.getByRole("button", { name: "确认删除 Backlog", exact: true }).click();
  await expect(card).toHaveCount(0);
  expect(await page.evaluate(() => window.fixture.actions)).toEqual([{ kind: "delete-backlog", id: "00000000-0000-4000-8000-000000000001" }]);
});

const confirmations: Outcome[] = [
  { state: "switches", switches: [{ repo: "app", current: "main", target: "develop", workspace_branch: "zootree/calm-forest" }] },
  { state: "uncommitted", changes: [{ repo: "app", fingerprint: "fixture" }] },
  { state: "preview", lines: ["即将覆盖 app worktree"] },
];
for (const width of [1440, 390]) for (const result of confirmations) {
  test(`${result.state} confirmation fits its content with margins at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const job: BoardOperation = { id: "confirm", input: { kind: "open", name: "calm-forest", createdAt: "2026-11-28T00:00:00Z" }, result };
    await page.addInitScript((operation) => { window.fixtureInitialOperations = [operation]; }, job);
    await page.goto("/");
    await page.getByRole("button", { name: "操作记录", exact: true }).click();
    await page.getByRole("button", { name: "查看确认", exact: true }).click();
    const panel = await page.getByTestId("zootree-form-panel").boundingBox();
    expect(panel!.width).toBeLessThanOrEqual(Math.min(480, width - 32));
    expect(panel!.height).toBeLessThan(450);
    expect(panel!.y).toBeGreaterThan(16);
    await page.getByRole("button", { name: "关闭", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "确认操作", exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => window.fixture.actions)).toEqual([]);
  });
}

test("a long confirmation scrolls within the small dialog and keeps its buttons visible", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const job: BoardOperation = { id: "long-confirm", input: { kind: "reopen", name: "clear-dawn", createdAt: "2026-11-28T00:00:00Z" },
    result: { state: "preview", lines: Array.from({ length: 60 }, (_, i) => `覆盖仓库 repo-${i} 中的文件`) } };
  await page.addInitScript((operation) => { window.fixtureInitialOperations = [operation]; }, job);
  await page.goto("/");
  await page.getByRole("button", { name: "操作记录", exact: true }).click();
  await page.getByRole("button", { name: "查看确认", exact: true }).click();
  const panel = await page.getByTestId("zootree-form-panel").boundingBox();
  expect(panel!.height).toBeLessThanOrEqual(718);
  await expect(page.getByRole("button", { name: "确认覆盖并重开", exact: true })).toBeInViewport();
  const last = page.getByText("覆盖仓库 repo-59 中的文件", { exact: true });
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  await expect(page.getByRole("button", { name: "退出操作", exact: true })).toBeInViewport();
});
