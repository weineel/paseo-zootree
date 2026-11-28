import { defineConfig, chromium } from "@playwright/test";
import { existsSync } from "node:fs";

const systemChrome = process.platform === "darwin" && existsSync("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
export default defineConfig({
  testDir: "./tests/ui", testMatch: "**/*.spec.ts", fullyParallel: false, workers: 1,
  timeout: 20_000, expect: { timeout: 5000 }, reporter: "list",
  use: { baseURL: "http://127.0.0.1:4179", viewport: { width: 1440, height: 900 },
    headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } }
      : !existsSync(chromium.executablePath()) && systemChrome ? { channel: "chrome" } : {}),
    screenshot: "only-on-failure", trace: "retain-on-failure" },
  webServer: { command: "node tests/ui/server.mjs", url: "http://127.0.0.1:4179", reuseExistingServer: !process.env.CI },
});
