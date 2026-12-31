// playwright.config.ts
import { defineConfig, devices } from "@playwright/test";

const PORT = 3000;

// Tests read guides from a fixture folder, never from the real ./content (set before the server starts).
process.env.CONTENT_DIR = "e2e/fixtures/content";
// Tests pin "today" (todayKST) so the fixture approvals (asOf 2026-12-31, expires 2027-06-30) and
// review dates never expire. Ignored in production, like CONTENT_DIR (lib/content/env.ts). Workers
// and the scripts the tests spawn inherit it; the dev server gets it through webServer.env.
process.env.CONTENT_TODAY = "2026-12-31";

export default defineConfig({
  testDir: "./e2e",
  // Requests the fixture guide pages once, one at a time, after the dev server is up and before the
  // workers start (skipped with PW_UNIT=1): see e2e/global-setup.ts.
  globalSetup: "./e2e/global-setup.ts",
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
  // PW_UNIT=1 runs pure unit specs without starting the dev server.
  webServer: process.env.PW_UNIT ? undefined : {
    command: "pnpm dev",
    url: `http://localhost:${PORT}`,
    reuseExistingServer: true,
    env: { CONTENT_DIR: "e2e/fixtures/content", CONTENT_TODAY: "2026-12-31" },
    timeout: 120_000,
  },
});
