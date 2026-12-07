import { expect, test } from "@playwright/test";

test("switching Paseo language updates the open board form and preserves the draft", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "新建 Backlog" }).click();
  await page.getByRole("textbox", { name: "标题" }).fill("Keep this draft");
  await page.evaluate(() => window.fixture.setLocale("en"));
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Keep this draft");
  await expect(page.getByRole("button", { name: "Save to Backlog" })).toBeVisible();
});

test("old log text and raw diagnostics survive a language change beside a localized record", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "操作日志" }).waitFor();
  await page.evaluate(async () => {
    Object.assign(window.fixture.queryFixture, {
      sequence: 2,
      logs: [
        { id: "older-log", sequence: 1, createdAt: "2026-12-01T09:00:00Z", source: "operation", severity: "error",
          title: "旧的任务记录", message: "旧记录中的中文诊断" },
        { id: "newer-log", sequence: 2, createdAt: "2026-12-05T09:00:00Z", source: "operation", severity: "error",
          title: { key: "action.startTask" },
          message: { key: "error.startBranchMissing", values: { repo: "frontend", branch: "feature/boards" }, details: ["fatal: invalid reference"] } },
      ],
    });
    await window.fixture.refresh();
  });
  await page.getByRole("button", { name: "操作日志" }).click();
  await expect(page.getByTestId("zootree-log-newer-log")).toContainText("仓库 frontend 的目标分支 feature/boards 已不存在");
  await page.evaluate(() => window.fixture.setLocale("en"));
  await expect(page.getByTestId("zootree-log-newer-log")).toContainText("Target branch feature/boards for repository frontend no longer exists.");
  await expect(page.getByTestId("zootree-log-newer-log")).toContainText("fatal: invalid reference");
  await expect(page.getByTestId("zootree-log-older-log")).toContainText("旧记录中的中文诊断");
});

test("all supported languages reach plugin settings, with English fallback for an unknown locale", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "插件设置" }).click();
  for (const [locale, title] of Object.entries({
    en: "Repository management", "zh-CN": "仓库管理", ar: "إدارة المستودعات", es: "Gestión de repositorios",
    fr: "Gestion des dépôts", ja: "リポジトリ管理", ko: "저장소 관리", "pt-BR": "Gerenciamento de repositórios",
    ru: "Управление репозиториями", it: "Repository management",
  })) {
    await page.evaluate((value) => window.fixture.setLocale(value), locale);
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  }
});

test("Arabic aligns a narrow form right-to-left while keeping draft text editable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("tab", { name: /Backlog/ }).click();
  await page.getByRole("button", { name: "新建 Backlog" }).click();
  await page.evaluate(() => window.fixture.setLocale("ar"));
  const title = page.getByRole("textbox", { name: "العنوان" });
  await expect(page.getByTestId("zootree-form-panel")).toHaveCSS("direction", "rtl");
  await expect(title).toHaveCSS("text-align", "right");
  await title.fill("feature/rtl-forms");
  await expect(title).toHaveValue("feature/rtl-forms");
  await expect(page.getByRole("button", { name: "حفظ في Backlog" })).toBeInViewport();
});

test("Arabic mirrors lane order and keyboard movement together", async ({ page }) => {
  await page.goto("/");
  const current = page.getByTestId("zootree-task-calm-forest");
  const next = page.getByTestId("zootree-task-clear-dawn");
  await expect(current).toBeVisible();
  await page.evaluate(() => window.fixture.setLocale("ar"));
  await expect(page.getByTestId("zootree-screen")).toHaveCSS("direction", "rtl");
  expect((await next.boundingBox())!.x).toBeLessThan((await current.boundingBox())!.x);
  await current.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(next).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(current).toBeFocused();
});
