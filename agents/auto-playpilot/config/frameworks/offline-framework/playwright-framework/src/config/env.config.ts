import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.resolve(process.cwd(), ".env") });

/**
 * Centralised config — reads from .env / process.env.
 * CI systems override any value via environment variables.
 */
export const config = {
  // App
  baseUrl: process.env.BASE_URL || "https://www.example.com",

  // Credentials
  username: process.env.APP_USERNAME || "testuser",
  password: process.env.APP_PASSWORD || "testpass",

  // Browser
  browser: process.env.BROWSER || "chromium",
  headless: process.env.HEADLESS !== "false",

  // Timeouts (ms)
  defaultTimeout: parseInt(process.env.DEFAULT_TIMEOUT || "30000"),
  navigationTimeout: parseInt(process.env.NAVIGATION_TIMEOUT || "30000"),
  expectTimeout: parseInt(process.env.EXPECT_TIMEOUT || "10000"),

  // Viewport
  viewportWidth: parseInt(process.env.VIEWPORT_WIDTH || "1920"),
  viewportHeight: parseInt(process.env.VIEWPORT_HEIGHT || "1080"),

  // Paths
  allureResultsDir: process.env.ALLURE_RESULTS_DIR || "allure-results",
  testDataDir: path.resolve(process.cwd(), "test-data"),
};
