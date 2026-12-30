// playwright.config.ts
import { defineConfig, devices } from "@playwright/test";

const PORT = 3000;

// Tests read guides from a fixture folder, never from the real ./content (set before the server starts).
process.env.CONTENT_DIR = "e2e/fixtures/content";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  // The dev server compiles pages and resizes images on demand; with the default (half the CPU
  // cores) a small machine overloads it and unrelated tests time out. Two workers is steady.
  workers: 2,
  retries: process.env.CI ? 2 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // 이미 떠 있는 dev 서버가 있으면 재사용, 없으면 자동 기동
  webServer: {
    command: "pnpm dev",
    url: `http://localhost:${PORT}`,
    reuseExistingServer: true,
    env: { CONTENT_DIR: "e2e/fixtures/content" },
    timeout: 120_000,
  },
});
