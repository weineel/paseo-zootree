import { expect, test } from "@playwright/test";

test("侧栏品牌图标随主题和选中状态继承颜色，点击打开看板", async ({ page }) => {
  await page.goto("/sidebar");
  const row = page.getByRole("button", { name: "Zootree", exact: true });
  const icon = row.getByTestId("sidebar-icon").locator("svg");
  await expect(icon).toBeVisible();
  await expect(icon.locator("rect").first()).toBeAttached();
  await expect(row).not.toHaveAttribute("aria-current", "page");

  const expectInheritedColor = async () => {
    const [buttonColor, stroke] = await Promise.all([
      row.evaluate((element) => getComputedStyle(element).color),
      icon.locator("rect").first().evaluate((element) => getComputedStyle(element).stroke),
    ]);
    expect(stroke).toBe(buttonColor);
  };
  await expectInheritedColor();
  await row.click();
  await expect(row).toHaveAttribute("aria-current", "page");
  await expectInheritedColor();
  await page.getByRole("button", { name: "切换主题" }).click();
  await expect(icon).toBeVisible();
  await expectInheritedColor();
  await page.getByRole("button", { name: "离开看板" }).click();
  await expect(row).not.toHaveAttribute("aria-current", "page");
  await expectInheritedColor();
});
