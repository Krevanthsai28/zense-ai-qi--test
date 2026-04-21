import { defineConfig, devices } from "@playwright/test";
import dotenv from "dotenv";
import path from "path";

// Load .env file
dotenv.config({ path: path.resolve(__dirname, ".env") });

export default defineConfig({
  // ============================================================
  // Test directories & global config
  // ============================================================
  testDir: "./tests",
  outputDir: "./test-results",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : parseInt(process.env.RETRIES || "1"),
  workers: process.env.CI ? 2 : parseInt(process.env.WORKERS || "4"),

  // ============================================================
  // Timeouts
  // ============================================================
  timeout: parseInt(process.env.DEFAULT_TIMEOUT || "30000"),
  expect: {
    timeout: parseInt(process.env.EXPECT_TIMEOUT || "10000"),
  },

  // ============================================================
  // Reporters — Playwright HTML + Allure
  // ============================================================
  reporter: [
    ["list"],
    [
      "html",
      {
        outputFolder: "playwright-report",
        open: "never",
      },
    ],
    [
      "allure-playwright",
      {
        detail: true,
        outputFolder: process.env.ALLURE_RESULTS_DIR || "allure-results",
        suiteTitle: true,
        environmentInfo: {
          OS: process.platform,
          NODE_VERSION: process.version,
          BASE_URL: process.env.BASE_URL || "https://www.example.com",
        },
      },
    ],
  ],

  // ============================================================
  // Shared settings for all projects
  // ============================================================
  use: {
    baseURL: process.env.BASE_URL || "https://www.example.com",
    headless: process.env.HEADLESS !== "false",
    viewport: {
      width: parseInt(process.env.VIEWPORT_WIDTH || "1920"),
      height: parseInt(process.env.VIEWPORT_HEIGHT || "1080"),
    },
    navigationTimeout: parseInt(process.env.NAVIGATION_TIMEOUT || "30000"),
    actionTimeout: parseInt(process.env.DEFAULT_TIMEOUT || "30000"),

    // Artifacts on failure
    screenshot: process.env.SCREENSHOT_ON_FAILURE === "true" ? "only-on-failure" : "off",
    video: (process.env.VIDEO_ON_FAILURE as "retain-on-failure" | "on" | "off") || "retain-on-failure",
    trace: (process.env.TRACE_ON_FAILURE as "retain-on-failure" | "on" | "off") || "retain-on-failure",

    // Extra HTTP headers, locale
    locale: "en-US",
    timezoneId: "America/New_York",
    ignoreHTTPSErrors: true,
  },

  // ============================================================
  // Browser projects
  // ============================================================
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "firefox",
      use: { ...devices["Desktop Firefox"] },
    },
    {
      name: "webkit",
      use: { ...devices["Desktop Safari"] },
    },
    // Mobile viewports
    {
      name: "mobile-chrome",
      use: { ...devices["Pixel 5"] },
    },
    {
      name: "mobile-safari",
      use: { ...devices["iPhone 13"] },
    },
  ],
});
