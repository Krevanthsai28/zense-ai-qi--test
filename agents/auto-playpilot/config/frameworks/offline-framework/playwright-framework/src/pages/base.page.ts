import { type Page } from "@playwright/test";
import { createLogger } from "../utils/logger";

const log = createLogger("BasePage");

/**
 * Abstract base class for all Page Objects.
 *
 * Provides:
 * - Reference to the current `page`
 * - `navigateTo()` for going to a specific route
 * - `isLoaded()` — must be implemented by each concrete page
 */
export abstract class BasePage {
  constructor(protected page: Page) {}

  /** Each concrete Page must define how to verify it has loaded. */
  abstract isLoaded(): Promise<boolean>;

  /** Navigate to a path relative to the baseURL. */
  async navigateTo(path: string): Promise<void> {
    log.info(`Navigating to: ${path}`);
    await this.page.goto(path);
    await this.page.waitForLoadState("domcontentloaded");
  }

  /** Returns the current page URL. */
  async getUrl(): Promise<string> {
    return this.page.url();
  }

  /** Returns the current page title. */
  async getTitle(): Promise<string> {
    return this.page.title();
  }
}
