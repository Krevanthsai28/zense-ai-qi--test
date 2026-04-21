import { type Page, type Locator, type FrameLocator, type BrowserContext, expect } from "@playwright/test";
import { createLogger } from "../utils/logger";

const log = createLogger("BrowserActions");

/**
 * Comprehensive reusable browser-action helper for Playwright.
 *
 * Covers:
 *  - Click / Double-click / Right-click / Force-click
 *  - Type / Fill / Clear / Press keys
 *  - Dropdowns, Checkboxes, Radio buttons, File upload
 *  - Navigation (goto, back, forward, reload)
 *  - Alerts / Dialogs
 *  - Frames / iFrames
 *  - Windows / Tabs
 *  - Scrolling
 *  - Mouse actions (hover, drag-and-drop)
 *  - Wait helpers
 *  - Assertions (soft & hard)
 *  - Screenshots
 *  - JavaScript evaluation
 *  - Element queries
 */
export class BrowserActions {
  constructor(private page: Page) {}

  // ================================================================== //
  //  CLICK ACTIONS                                                      //
  // ================================================================== //

  async click(locator: string | Locator, options?: { timeout?: number }): Promise<void> {
    const loc = this.resolve(locator);
    log.info(`Click → ${this.describe(locator)}`);
    await loc.click(options);
  }

  async doubleClick(locator: string | Locator): Promise<void> {
    const loc = this.resolve(locator);
    log.info(`Double-click → ${this.describe(locator)}`);
    await loc.dblclick();
  }

  async rightClick(locator: string | Locator): Promise<void> {
    const loc = this.resolve(locator);
    log.info(`Right-click → ${this.describe(locator)}`);
    await loc.click({ button: "right" });
  }

  async forceClick(locator: string | Locator): Promise<void> {
    const loc = this.resolve(locator);
    log.info(`Force-click → ${this.describe(locator)}`);
    await loc.click({ force: true });
  }

  async clickAndWaitForNavigation(locator: string | Locator): Promise<void> {
    const loc = this.resolve(locator);
    log.info(`Click + wait for navigation → ${this.describe(locator)}`);
    await Promise.all([this.page.waitForLoadState("networkidle"), loc.click()]);
  }

  // ================================================================== //
  //  TYPE / INPUT ACTIONS                                               //
  // ================================================================== //

  /** Clears and fills a field (instant — no key events). */
  async fill(locator: string | Locator, value: string): Promise<void> {
    const loc = this.resolve(locator);
    log.info(`Fill "${value}" → ${this.describe(locator)}`);
    await loc.fill(value);
  }

  /** Types character by character (triggers key events). */
  async type(locator: string | Locator, text: string, options?: { delay?: number }): Promise<void> {
    const loc = this.resolve(locator);
    log.info(`Type "${text}" → ${this.describe(locator)}`);
    await loc.pressSequentially(text, options);
  }

  /** Clears the input value. */
  async clear(locator: string | Locator): Promise<void> {
    const loc = this.resolve(locator);
    log.info(`Clear → ${this.describe(locator)}`);
    await loc.clear();
  }

  /** Clears then fills the field. */
  async clearAndFill(locator: string | Locator, value: string): Promise<void> {
    const loc = this.resolve(locator);
    log.info(`ClearAndFill "${value}" → ${this.describe(locator)}`);
    await loc.clear();
    await loc.fill(value);
  }

  /** Sends a keyboard key (Enter, Tab, Escape, etc.). */
  async pressKey(key: string, locator?: string | Locator): Promise<void> {
    if (locator) {
      log.info(`PressKey "${key}" → ${this.describe(locator)}`);
      await this.resolve(locator).press(key);
    } else {
      log.info(`PressKey "${key}" on page`);
      await this.page.keyboard.press(key);
    }
  }

  async pressEnter(locator?: string | Locator): Promise<void> {
    await this.pressKey("Enter", locator);
  }

  async pressTab(locator?: string | Locator): Promise<void> {
    await this.pressKey("Tab", locator);
  }

  async pressEscape(locator?: string | Locator): Promise<void> {
    await this.pressKey("Escape", locator);
  }

  /** Uploads file(s) via a file input (supports hidden inputs). */
  async uploadFile(locator: string | Locator, filePaths: string | string[]): Promise<void> {
    const loc = this.resolve(locator);
    log.info(`Upload file(s) → ${this.describe(locator)}`);
    await loc.setInputFiles(filePaths);
  }

  // ================================================================== //
  //  ELEMENT PROPERTY READING                                           //
  // ================================================================== //

  async getText(locator: string | Locator): Promise<string> {
    const text = (await this.resolve(locator).textContent()) ?? "";
    log.debug(`getText(${this.describe(locator)}) = "${text}"`);
    return text.trim();
  }

  async getInnerText(locator: string | Locator): Promise<string> {
    const text = await this.resolve(locator).innerText();
    log.debug(`getInnerText(${this.describe(locator)}) = "${text}"`);
    return text.trim();
  }

  async getInputValue(locator: string | Locator): Promise<string> {
    const val = await this.resolve(locator).inputValue();
    log.debug(`getInputValue(${this.describe(locator)}) = "${val}"`);
    return val;
  }

  async getAttribute(locator: string | Locator, attribute: string): Promise<string | null> {
    const val = await this.resolve(locator).getAttribute(attribute);
    log.debug(`getAttribute(${this.describe(locator)}, "${attribute}") = "${val}"`);
    return val;
  }

  async isVisible(locator: string | Locator): Promise<boolean> {
    const visible = await this.resolve(locator).isVisible();
    log.debug(`isVisible(${this.describe(locator)}) = ${visible}`);
    return visible;
  }

  async isEnabled(locator: string | Locator): Promise<boolean> {
    const enabled = await this.resolve(locator).isEnabled();
    log.debug(`isEnabled(${this.describe(locator)}) = ${enabled}`);
    return enabled;
  }

  async isChecked(locator: string | Locator): Promise<boolean> {
    const checked = await this.resolve(locator).isChecked();
    log.debug(`isChecked(${this.describe(locator)}) = ${checked}`);
    return checked;
  }

  async isHidden(locator: string | Locator): Promise<boolean> {
    const hidden = await this.resolve(locator).isHidden();
    log.debug(`isHidden(${this.describe(locator)}) = ${hidden}`);
    return hidden;
  }

  async count(locator: string | Locator): Promise<number> {
    const c = await this.resolve(locator).count();
    log.debug(`count(${this.describe(locator)}) = ${c}`);
    return c;
  }

  async getAllTexts(locator: string | Locator): Promise<string[]> {
    const texts = await this.resolve(locator).allTextContents();
    log.debug(`getAllTexts(${this.describe(locator)}) = ${texts.length} items`);
    return texts.map((t) => t.trim());
  }

  // ================================================================== //
  //  CHECKBOX / RADIO                                                   //
  // ================================================================== //

  async check(locator: string | Locator): Promise<void> {
    const loc = this.resolve(locator);
    log.info(`Check → ${this.describe(locator)}`);
    await loc.check();
  }

  async uncheck(locator: string | Locator): Promise<void> {
    const loc = this.resolve(locator);
    log.info(`Uncheck → ${this.describe(locator)}`);
    await loc.uncheck();
  }

  async setChecked(locator: string | Locator, checked: boolean): Promise<void> {
    const loc = this.resolve(locator);
    log.info(`setChecked(${checked}) → ${this.describe(locator)}`);
    await loc.setChecked(checked);
  }

  // ================================================================== //
  //  DROPDOWNS (SELECT element)                                         //
  // ================================================================== //

  async selectByLabel(locator: string | Locator, label: string): Promise<void> {
    log.info(`Select by label "${label}" → ${this.describe(locator)}`);
    await this.resolve(locator).selectOption({ label });
  }

  async selectByValue(locator: string | Locator, value: string): Promise<void> {
    log.info(`Select by value "${value}" → ${this.describe(locator)}`);
    await this.resolve(locator).selectOption({ value });
  }

  async selectByIndex(locator: string | Locator, index: number): Promise<void> {
    log.info(`Select by index ${index} → ${this.describe(locator)}`);
    await this.resolve(locator).selectOption({ index });
  }

  async selectByText(locator: string | Locator, text: string): Promise<void> {
    log.info(`Select by text "${text}" → ${this.describe(locator)}`);
    await this.resolve(locator).selectOption(text);
  }

  /** Returns all <option> texts in a <select>. */
  async getDropdownOptions(locator: string | Locator): Promise<string[]> {
    const options = this.resolve(locator).locator("option");
    return await options.allTextContents();
  }

  // ================================================================== //
  //  NAVIGATION                                                         //
  // ================================================================== //

  async goto(url: string, options?: { waitUntil?: "load" | "domcontentloaded" | "networkidle" }): Promise<void> {
    log.info(`Navigate to: ${url}`);
    await this.page.goto(url, options);
  }

  async goBack(): Promise<void> {
    log.info("Navigate back");
    await this.page.goBack();
  }

  async goForward(): Promise<void> {
    log.info("Navigate forward");
    await this.page.goForward();
  }

  async reload(): Promise<void> {
    log.info("Page reload");
    await this.page.reload();
  }

  async getCurrentUrl(): Promise<string> {
    return this.page.url();
  }

  async getTitle(): Promise<string> {
    return this.page.title();
  }

  // ================================================================== //
  //  DIALOGS / ALERTS                                                   //
  // ================================================================== //

  /** Registers a handler that auto-accepts the next dialog. */
  async acceptDialog(inputText?: string): Promise<string> {
    return new Promise((resolve) => {
      this.page.once("dialog", async (dialog) => {
        const message = dialog.message();
        log.info(`Dialog accepted: "${message}"`);
        if (inputText !== undefined) {
          await dialog.accept(inputText);
        } else {
          await dialog.accept();
        }
        resolve(message);
      });
    });
  }

  /** Registers a handler that auto-dismisses the next dialog. */
  async dismissDialog(): Promise<string> {
    return new Promise((resolve) => {
      this.page.once("dialog", async (dialog) => {
        const message = dialog.message();
        log.info(`Dialog dismissed: "${message}"`);
        await dialog.dismiss();
        resolve(message);
      });
    });
  }

  // ================================================================== //
  //  FRAMES                                                             //
  // ================================================================== //

  /** Returns a FrameLocator for the given iframe selector. */
  frameLocator(selector: string): FrameLocator {
    log.info(`Switch to frame: ${selector}`);
    return this.page.frameLocator(selector);
  }

  /** Clicks an element inside an iframe. */
  async clickInFrame(frameSelector: string, elementSelector: string): Promise<void> {
    log.info(`Click in frame "${frameSelector}" → ${elementSelector}`);
    await this.page.frameLocator(frameSelector).locator(elementSelector).click();
  }

  /** Fills an element inside an iframe. */
  async fillInFrame(frameSelector: string, elementSelector: string, value: string): Promise<void> {
    log.info(`Fill in frame "${frameSelector}" → ${elementSelector}`);
    await this.page.frameLocator(frameSelector).locator(elementSelector).fill(value);
  }

  // ================================================================== //
  //  WINDOWS / TABS                                                     //
  // ================================================================== //

  /** Clicks something that opens a new tab, returns the new Page. */
  async clickAndWaitForNewTab(locator: string | Locator): Promise<Page> {
    const loc = this.resolve(locator);
    log.info(`Click and wait for new tab → ${this.describe(locator)}`);
    const [newPage] = await Promise.all([this.page.context().waitForEvent("page"), loc.click()]);
    await newPage.waitForLoadState();
    log.info(`New tab opened: ${newPage.url()}`);
    return newPage;
  }

  /** Closes the current page. */
  async closeCurrentPage(): Promise<void> {
    log.info("Closing current page");
    await this.page.close();
  }

  /** Returns all pages in the browser context. */
  getAllPages(): Page[] {
    return this.page.context().pages();
  }

  // ================================================================== //
  //  SCROLLING                                                          //
  // ================================================================== //

  async scrollToElement(locator: string | Locator): Promise<void> {
    log.info(`Scroll to element → ${this.describe(locator)}`);
    await this.resolve(locator).scrollIntoViewIfNeeded();
  }

  async scrollToTop(): Promise<void> {
    log.info("Scroll to top");
    await this.page.evaluate(() => window.scrollTo(0, 0));
  }

  async scrollToBottom(): Promise<void> {
    log.info("Scroll to bottom");
    await this.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  }

  async scrollBy(x: number, y: number): Promise<void> {
    log.info(`Scroll by (${x}, ${y})`);
    await this.page.evaluate(([dx, dy]) => window.scrollBy(dx, dy), [x, y]);
  }

  // ================================================================== //
  //  MOUSE ACTIONS                                                      //
  // ================================================================== //

  async hover(locator: string | Locator): Promise<void> {
    log.info(`Hover → ${this.describe(locator)}`);
    await this.resolve(locator).hover();
  }

  async dragAndDrop(source: string | Locator, target: string | Locator): Promise<void> {
    log.info(`Drag from ${this.describe(source)} to ${this.describe(target)}`);
    await this.resolve(source).dragTo(this.resolve(target));
  }

  // ================================================================== //
  //  WAIT HELPERS                                                       //
  // ================================================================== //

  async waitForVisible(locator: string | Locator, timeout?: number): Promise<void> {
    log.debug(`Wait visible → ${this.describe(locator)}`);
    await this.resolve(locator).waitFor({ state: "visible", timeout });
  }

  async waitForHidden(locator: string | Locator, timeout?: number): Promise<void> {
    log.debug(`Wait hidden → ${this.describe(locator)}`);
    await this.resolve(locator).waitFor({ state: "hidden", timeout });
  }

  async waitForAttached(locator: string | Locator, timeout?: number): Promise<void> {
    log.debug(`Wait attached → ${this.describe(locator)}`);
    await this.resolve(locator).waitFor({ state: "attached", timeout });
  }

  async waitForDetached(locator: string | Locator, timeout?: number): Promise<void> {
    log.debug(`Wait detached → ${this.describe(locator)}`);
    await this.resolve(locator).waitFor({ state: "detached", timeout });
  }

  async waitForLoadState(state: "load" | "domcontentloaded" | "networkidle" = "load"): Promise<void> {
    log.debug(`Wait for load state: ${state}`);
    await this.page.waitForLoadState(state);
  }

  async waitForUrl(urlOrPattern: string | RegExp, timeout?: number): Promise<void> {
    log.debug(`Wait for URL: ${urlOrPattern}`);
    await this.page.waitForURL(urlOrPattern, { timeout });
  }

  async waitForResponse(urlOrPredicate: string | RegExp, timeout?: number): Promise<void> {
    log.debug(`Wait for response: ${urlOrPredicate}`);
    await this.page.waitForResponse(urlOrPredicate, { timeout });
  }

  async waitForTimeout(ms: number): Promise<void> {
    log.warn(`Hard wait ${ms}ms — prefer explicit waits`);
    await this.page.waitForTimeout(ms);
  }

  // ================================================================== //
  //  ASSERTIONS (convenience wrappers)                                  //
  // ================================================================== //

  async expectVisible(locator: string | Locator, timeout?: number): Promise<void> {
    log.info(`Assert visible → ${this.describe(locator)}`);
    await expect(this.resolve(locator)).toBeVisible({ timeout });
  }

  async expectHidden(locator: string | Locator, timeout?: number): Promise<void> {
    log.info(`Assert hidden → ${this.describe(locator)}`);
    await expect(this.resolve(locator)).toBeHidden({ timeout });
  }

  async expectText(locator: string | Locator, expected: string | RegExp): Promise<void> {
    log.info(`Assert text "${expected}" → ${this.describe(locator)}`);
    await expect(this.resolve(locator)).toHaveText(expected);
  }

  async expectValue(locator: string | Locator, expected: string | RegExp): Promise<void> {
    log.info(`Assert value "${expected}" → ${this.describe(locator)}`);
    await expect(this.resolve(locator)).toHaveValue(expected);
  }

  async expectEnabled(locator: string | Locator): Promise<void> {
    log.info(`Assert enabled → ${this.describe(locator)}`);
    await expect(this.resolve(locator)).toBeEnabled();
  }

  async expectDisabled(locator: string | Locator): Promise<void> {
    log.info(`Assert disabled → ${this.describe(locator)}`);
    await expect(this.resolve(locator)).toBeDisabled();
  }

  async expectChecked(locator: string | Locator): Promise<void> {
    log.info(`Assert checked → ${this.describe(locator)}`);
    await expect(this.resolve(locator)).toBeChecked();
  }

  async expectUrl(expected: string | RegExp): Promise<void> {
    log.info(`Assert URL: ${expected}`);
    await expect(this.page).toHaveURL(expected);
  }

  async expectTitle(expected: string | RegExp): Promise<void> {
    log.info(`Assert title: ${expected}`);
    await expect(this.page).toHaveTitle(expected);
  }

  async expectCount(locator: string | Locator, expected: number): Promise<void> {
    log.info(`Assert count ${expected} → ${this.describe(locator)}`);
    await expect(this.resolve(locator)).toHaveCount(expected);
  }

  async expectContainsText(locator: string | Locator, expected: string): Promise<void> {
    log.info(`Assert contains text "${expected}" → ${this.describe(locator)}`);
    await expect(this.resolve(locator)).toContainText(expected);
  }

  async expectAttribute(locator: string | Locator, attr: string, value: string | RegExp): Promise<void> {
    log.info(`Assert attribute "${attr}" = "${value}" → ${this.describe(locator)}`);
    await expect(this.resolve(locator)).toHaveAttribute(attr, value);
  }

  // ================================================================== //
  //  SCREENSHOTS                                                        //
  // ================================================================== //

  async takeScreenshot(name: string): Promise<Buffer> {
    log.info(`Screenshot: ${name}`);
    return this.page.screenshot({ path: `test-results/screenshots/${name}.png`, fullPage: true });
  }

  async takeElementScreenshot(locator: string | Locator, name: string): Promise<Buffer> {
    log.info(`Element screenshot: ${name}`);
    return this.resolve(locator).screenshot({ path: `test-results/screenshots/${name}.png` });
  }

  // ================================================================== //
  //  JAVASCRIPT EVALUATION                                              //
  // ================================================================== //

  async evaluate<T>(expression: string | ((...args: any[]) => T), ...args: any[]): Promise<T> {
    log.debug("evaluate JS expression");
    return this.page.evaluate(expression, ...args);
  }

  // ================================================================== //
  //  LOCATOR RESOLUTION                                                 //
  // ================================================================== //

  /** Resolves a string selector or existing Locator to a Locator. */
  private resolve(locator: string | Locator): Locator {
    return typeof locator === "string" ? this.page.locator(locator) : locator;
  }

  /** Human-readable description for logs. */
  private describe(locator: string | Locator): string {
    return typeof locator === "string" ? locator : locator.toString();
  }
}
