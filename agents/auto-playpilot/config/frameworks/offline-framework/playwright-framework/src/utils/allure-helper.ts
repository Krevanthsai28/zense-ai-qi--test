import { type TestInfo } from "@playwright/test";
import { createLogger } from "../utils/logger";
import { allure } from "allure-playwright/api";

const log = createLogger("AllureHelper");

/**
 * Allure metadata helpers — call from tests to enrich reports.
 *
 * Usage:
 * ```ts
 * import { AllureHelper } from "../src/utils/allure-helper";
 *
 * test("login", async ({ page }) => {
 *   AllureHelper.epic("Authentication");
 *   AllureHelper.feature("Login");
 *   AllureHelper.story("Valid Login");
 *   AllureHelper.severity("critical");
 *   AllureHelper.addStep("Enter credentials");
 * });
 * ```
 */
export class AllureHelper {
  /** Top-level grouping. */
  static epic(name: string): void {
    log.debug(`Allure epic: ${name}`);
    allure.epic(name);
  }

  /** Feature-level grouping. */
  static feature(name: string): void {
    log.debug(`Allure feature: ${name}`);
    allure.feature(name);
  }

  /** Story-level grouping. */
  static story(name: string): void {
    log.debug(`Allure story: ${name}`);
    allure.story(name);
  }

  /** Severity: blocker | critical | normal | minor | trivial. */
  static severity(level: "blocker" | "critical" | "normal" | "minor" | "trivial"): void {
    log.debug(`Allure severity: ${level}`);
    allure.severity(level);
  }

  /** Owner of the test. */
  static owner(name: string): void {
    allure.owner(name);
  }

  /** Tag the test. */
  static tag(tag: string): void {
    allure.tag(tag);
  }

  /** Link to an issue/bug tracker. */
  static issue(name: string, url: string): void {
    allure.issue(name, url);
  }

  /** Link to a TMS test case. */
  static tms(name: string, url: string): void {
    allure.tms(name, url);
  }

  /** Description (supports Markdown). */
  static description(markdown: string): void {
    allure.description(markdown);
  }

  /** Report a step inside a test. */
  static async step(name: string, fn?: () => Promise<void>): Promise<void> {
    log.info(`[Step] ${name}`);
    if (fn) {
      await allure.step(name, async () => {
        await fn();
      });
    } else {
      await allure.step(name, async () => {});
    }
  }

  /** Attach arbitrary data to the report. */
  static async attachment(name: string, content: string | Buffer, type: string): Promise<void> {
    log.debug(`Allure attachment: ${name}`);
    await allure.attachment(name, content, type);
  }

  /** Add a parameter (key-value) to the report. */
  static parameter(name: string, value: string): void {
    allure.parameter(name, value);
  }
}
