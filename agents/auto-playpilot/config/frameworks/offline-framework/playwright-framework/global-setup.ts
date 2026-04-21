import { FullConfig } from "@playwright/test";
import { createLogger } from "../src/utils/logger";

const log = createLogger("GlobalSetup");

/**
 * Runs once before ALL projects/tests.
 *
 * Use this for:
 * - API-based authentication (storageState)
 * - Database seeding
 * - Environment health-checks
 */
async function globalSetup(config: FullConfig): Promise<void> {
  log.info("========== Global Setup Started ==========");
  log.info(`Base URL : ${config.projects[0]?.use?.baseURL}`);
  log.info(`Workers  : ${config.workers}`);
  log.info(`Projects : ${config.projects.map((p) => p.name).join(", ")}`);

  // ----------------------------------------------------------
  // Example: API login → store auth state
  // ----------------------------------------------------------
  // const browser = await chromium.launch();
  // const context = await browser.newContext();
  // const page = await context.newPage();
  // await page.goto(process.env.BASE_URL + "/login");
  // await page.fill("#username", process.env.APP_USERNAME!);
  // await page.fill("#password", process.env.APP_PASSWORD!);
  // await page.click("#loginBtn");
  // await page.waitForURL("**/dashboard");
  // await context.storageState({ path: "test-data/auth/storageState.json" });
  // await browser.close();

  log.info("========== Global Setup Completed ==========");
}

export default globalSetup;
