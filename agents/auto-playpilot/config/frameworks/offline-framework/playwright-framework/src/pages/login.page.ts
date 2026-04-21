import { type Page, type Locator } from "@playwright/test";
import { BasePage } from "./base.page";
import { createLogger } from "../utils/logger";

const log = createLogger("LoginPage");

/**
 * Page Object for the Login page.
 *
 * **Update the selectors** below to match your application.
 */
export class LoginPage extends BasePage {
  // ------------------------------------------------------------------ //
  //  Locators                                                            //
  // ------------------------------------------------------------------ //

  readonly usernameInput: Locator;
  readonly passwordInput: Locator;
  readonly loginButton: Locator;
  readonly errorMessage: Locator;
  readonly rememberMeCheckbox: Locator;
  readonly forgotPasswordLink: Locator;
  readonly pageHeading: Locator;

  constructor(page: Page) {
    super(page);
    this.usernameInput       = page.locator("#username");
    this.passwordInput       = page.locator("#password");
    this.loginButton         = page.locator("#loginBtn");
    this.errorMessage        = page.locator(".error-message, .alert-danger");
    this.rememberMeCheckbox  = page.locator("#rememberMe");
    this.forgotPasswordLink  = page.getByRole("link", { name: "Forgot Password?" });
    this.pageHeading         = page.locator("h1");
  }

  // ------------------------------------------------------------------ //
  //  Page load check                                                     //
  // ------------------------------------------------------------------ //

  async isLoaded(): Promise<boolean> {
    const visible = await this.loginButton.isVisible();
    log.info(`LoginPage loaded: ${visible}`);
    return visible;
  }

  // ------------------------------------------------------------------ //
  //  Individual actions                                                  //
  // ------------------------------------------------------------------ //

  async enterUsername(username: string): Promise<void> {
    log.info(`Enter username: ${username}`);
    await this.usernameInput.clear();
    await this.usernameInput.fill(username);
  }

  async enterPassword(password: string): Promise<void> {
    log.info("Enter password: ****");
    await this.passwordInput.clear();
    await this.passwordInput.fill(password);
  }

  async clickLogin(): Promise<void> {
    log.info("Click Login button");
    await this.loginButton.click();
  }

  async checkRememberMe(): Promise<void> {
    log.info("Check Remember Me");
    await this.rememberMeCheckbox.check();
  }

  async clickForgotPassword(): Promise<void> {
    log.info("Click Forgot Password");
    await this.forgotPasswordLink.click();
  }

  // ------------------------------------------------------------------ //
  //  Compound actions                                                    //
  // ------------------------------------------------------------------ //

  async login(username: string, password: string): Promise<void> {
    log.info(`Logging in as: ${username}`);
    await this.enterUsername(username);
    await this.enterPassword(password);
    await this.clickLogin();
    await this.page.waitForLoadState("domcontentloaded");
  }

  // ------------------------------------------------------------------ //
  //  State queries                                                       //
  // ------------------------------------------------------------------ //

  async isErrorDisplayed(): Promise<boolean> {
    return await this.errorMessage.isVisible();
  }

  async getErrorText(): Promise<string> {
    return (await this.errorMessage.textContent()) ?? "";
  }

  async getHeadingText(): Promise<string> {
    return (await this.pageHeading.textContent()) ?? "";
  }
}
