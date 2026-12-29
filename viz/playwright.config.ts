import { defineConfig } from "@playwright/test";

const port = Number(process.env.LAB_TEST_PORT ?? 5190);
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./tests/browser",
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL,
    channel: "chrome",
    headless: true,
    viewport: { width: 1440, height: 900 },
  },
  webServer: process.env.LAB_TEST_EXTERNAL_SERVER ? undefined : {
    command: process.env.LAB_TEST_DEV ? `npx vite --host 127.0.0.1 --port ${port}` : `npm run preview -- --port ${port}`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
