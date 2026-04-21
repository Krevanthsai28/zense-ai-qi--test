import { FullConfig } from "@playwright/test";
import { createLogger } from "../src/utils/logger";

const log = createLogger("GlobalTeardown");

/**
 * Runs once after ALL tests complete.
 * Use for cleanup: temp files, database resets, etc.
 */
async function globalTeardown(config: FullConfig): Promise<void> {
  log.info("========== Global Teardown Started ==========");

  // Example: clean up any temp data
  // await cleanupDatabase();

  log.info("========== Global Teardown Completed ==========");
}

export default globalTeardown;
