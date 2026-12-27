import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 10_000 },
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:3100",
    channel: process.env.PW_CHANNEL || "chrome",
    headless: true,
    viewport: { width: 1440, height: 1000 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command:
      "node_modules/.bin/next build && node_modules/.bin/next start -H 127.0.0.1 -p 3100",
    url: "http://127.0.0.1:3100/api/health",
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      NODE_ENV: "production",
      LLM_MOCK: "1",
      // A dedicated database keeps E2E runs away from the local workspace data.
      TURSO_DATABASE_URL: "file:./.data/e2e.db",
      ALLOW_LOCAL_DB: "1",
    },
  },
});
