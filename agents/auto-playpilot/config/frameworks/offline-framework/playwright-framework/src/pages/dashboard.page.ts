import { type Page, type Locator } from "@playwright/test";
import { BasePage } from "./base.page";
import { createLogger } from "../utils/logger";

const log = createLogger("DashboardPage");

/**
 * Page Object for the Dashboard / Home page (post-login).
 * Update selectors to match your application.
 */
export class DashboardPage extends BasePage {
  readonly welcomeMessage: Locator;
  readonly logoutButton: Locator;
  readonly userProfileIcon: Locator;
  readonly notificationBell: Locator;
  readonly searchInput: Locator;

  constructor(page: Page) {
    super(page);
    this.welcomeMessage   = page.locator(".welcome-msg, h2.dashboard-title");
    this.logoutButton     = page.locator("#logoutLink");
    this.userProfileIcon  = page.locator("#userProfile");
    this.notificationBell = page.locator("#notifications");
    this.searchInput      = page.locator("#searchInput");
  }

  async isLoaded(): Promise<boolean> {
    const visible = await this.welcomeMessage.isVisible();
    log.info(`DashboardPage loaded: ${visible}`);
    return visible;
  }

  async getWelcomeText(): Promise<string> {
    const text = (await this.welcomeMessage.textContent()) ?? "";
    log.info(`Welcome text: "${text}"`);
    return text.trim();
  }

  async clickLogout(): Promise<void> {
    log.info("Click Logout");
    await this.logoutButton.click();
  }

  async clickUserProfile(): Promise<void> {
    log.info("Click User Profile");
    await this.userProfileIcon.click();
  }

  async clickNotifications(): Promise<void> {
    log.info("Click Notifications");
    await this.notificationBell.click();
  }

  async search(query: string): Promise<void> {
    log.info(`Search for: "${query}"`);
    await this.searchInput.fill(query);
    await this.searchInput.press("Enter");
  }
}
