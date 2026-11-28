import { expect, test } from "@playwright/test";

test("settings keeps provider installations separate and reports host diagnostics on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "插件设置", exact: true }).click();
  await expect(page.getByText("Zootree 0.2.3", { exact: true })).toBeVisible();
  await page.getByLabel("Agent", { exact: true }).selectOption("claude");
  await page.getByRole("button", { name: "安装", exact: true }).click();
  await expect(page.getByText("官方技能已安装。请在新会话中检查。", { exact: true })).toBeVisible();
  await page.getByLabel("Agent", { exact: true }).selectOption("codex");
  await expect(page.getByText("尚未安装官方技能。", { exact: true })).toBeVisible();
  await expect(page.getByText("/fixtures/codex/skills/zootree-usage", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
