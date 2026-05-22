import { defineConfig, devices } from '@playwright/test';
import path from 'path';

const htmlReportFolder = path.join(__dirname, 'playwright-report');

/**
 * Production-ready Playwright configuration
 * Focuses on visual regression testing with deterministic output
 */

// HTTP Basic Auth credentials (passed from backend env when target site requires server-level auth)
const httpCredentials = process.env.HTTP_AUTH_USERNAME
  ? { username: process.env.HTTP_AUTH_USERNAME, password: process.env.HTTP_AUTH_PASSWORD || '' }
  : undefined;

export default defineConfig({
  testDir: './tests',
  /* Run tests in files in parallel */
  fullyParallel: true,
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Retry strategy */
  retries: process.env.CI ? 0 : 0,
  /* Opt out of parallel execution for visual tests to reduce noise */
  workers: process.env.CI ? 1 : 1,
  /* Global setup and teardown */
  globalSetup: require.resolve('./global-setup.ts'),
  globalTeardown: require.resolve('./global-teardown.ts'),
  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  reporter: [
    ['html', { outputFolder: htmlReportFolder }],
    ['allure-playwright'],
    ['json', { outputFile: 'test-results/test-results.json' }],
    ['list'],
    ['./src/reporters/custom-html-reporter.ts', { outputFile: 'reports/custom-visual-report.html' }],
  ],
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    /* Base URL to construct the URLs from */
    baseURL: process.env.BASE_URL || 'https://www.michaelkors.global',
    /* Collect trace when retrying the failed test */
    trace: 'on-first-retry',
    /* Screenshot on every test */
    screenshot: 'on',
    /* Video disabled — 'retain-on-failure' causes a screencast crash when
       the test timeout fires and the browser closes before the recorder finalises */
    video: 'off',
    /* HTTP Basic Auth — server-level auth (e.g. staging sites behind nginx/apache basic auth) */
    httpCredentials,
  },

  /* Configure projects for major browsers */
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        /* Viewport from env (backend sets these per device profile) */
        viewport: {
          width: parseInt(process.env.VIEWPORT_WIDTH || '1440', 10),
          height: parseInt(process.env.VIEWPORT_HEIGHT || '900', 10),
        },
        deviceScaleFactor: parseInt(process.env.DEVICE_SCALE_FACTOR || '1', 10),
        colorScheme: 'light',
      },
    },
  ],

  /* Run your local dev server before starting the tests */
  // webServer: {
  //   command: 'npm run dev',
  //   url: 'http://127.0.0.1:3000',
  //   reuseExistingServer: !process.env.CI,
  // },

  /* Global timeout — 120s per test; live sites (Michael Kors) can take >30s to load */
  timeout: 120000,
});
