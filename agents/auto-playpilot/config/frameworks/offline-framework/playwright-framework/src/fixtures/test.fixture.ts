import { test as base, type Page } from "@playwright/test";
import { BrowserActions } from "../helpers/browser-actions";
import { LoginPage } from "../pages/login.page";
import { DashboardPage } from "../pages/dashboard.page";
import { createLogger } from "../utils/logger";

const log = createLogger("Fixtures");

/**
 * Custom type declarations for all fixture-injected objects.
 */
export type FrameworkFixtures = {
  /** Reusable browser-action helper bound to the current page. */
  actions: BrowserActions;

  /** Pre-built LoginPage POM. */
  loginPage: LoginPage;

  /** Pre-built DashboardPage POM. */
  dashboardPage: DashboardPage;

  /** A second browser page for multi-tab / multi-window tests. */
  secondPage: Page;
};

/**
 * Extended Playwright `test` with custom fixtures.
 *
 * Usage in test files:
 * ```ts
 * import { test, expect } from "../src/fixtures/test.fixture";
 *
 * test("example", async ({ actions, loginPage }) => {
 *   await loginPage.navigateTo("/login");
 *   await actions.fill("#username", "admin");
 * });
 * ```
 */
export const test = base.extend<FrameworkFixtures>({
  // ================================================================== //
  //  BrowserActions — bound to current page                             //
  // ================================================================== //
  actions: async ({ page }, use) => {
    log.info("Initialising BrowserActions fixture");
    const actions = new BrowserActions(page);
    await use(actions);
    log.info("BrowserActions fixture torn down");
  },

  // ================================================================== //
  //  Page Objects                                                       //
  // ================================================================== //
  loginPage: async ({ page }, use) => {
    log.info("Initialising LoginPage fixture");
    await use(new LoginPage(page));
  },

  dashboardPage: async ({ page }, use) => {
    log.info("Initialising DashboardPage fixture");
    await use(new DashboardPage(page));
  },

  // ================================================================== //
  //  Second browser page (multi-tab / multi-window tests)               //
  // ================================================================== //
  secondPage: async ({ context }, use) => {
    log.info("Creating second page for multi-window test");
    const secondPage = await context.newPage();
    await use(secondPage);
    await secondPage.close();
    log.info("Second page closed");
  },
});

/**
 * Re-export `expect` so test files only need one import.
 */
export { expect } from "@playwright/test";
