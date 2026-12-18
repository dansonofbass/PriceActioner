const { defineConfig } = require("@playwright/test");
module.exports = defineConfig({
  testDir: "./tests/browser",
  testMatch: "*.spec.cjs",
  workers: 1,
  timeout: 45000,
  outputDir: "../artifacts/frontend-refactor/browser-tests",
  reporter: [
    ["list"],
    [
      "json",
      { outputFile: "../artifacts/frontend-refactor/browser-results.json" },
    ],
  ],
  use: {
    baseURL: process.env.TEST_BASE_URL || "http://127.0.0.1:3101",
    viewport: { width: 1440, height: 1000 },
    locale: "en-US",
    timezoneId: "Asia/Yerevan",
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    },
    screenshot: "only-on-failure",
  },
});
