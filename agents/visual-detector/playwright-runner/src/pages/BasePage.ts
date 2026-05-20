import { Page } from '@playwright/test';
import { getEnvConfig } from '../config/envConfig';
import { info, debug, error as logError } from '../config/logger';

/**
 * Base Page Object Model class
 * Provides common functionality for all page objects
 */
export class BasePage {
  protected page: Page;
  protected baseUrl: string;
  protected cookieBannerSelectors = [
    // OneTrust (most common)
    '#onetrust-accept-btn-handler',
    '[id*="accept-btn"]',
    '[id*="accept-all"]',
    '[id*="consent"]',
    // Generic selectors
    '[data-testid*="accept"]',
    '[aria-label*="Accept all"]',
    '[aria-label*="Accept All"]',
    'button[aria-label*="Accept"]',
    // Text-based (case-insensitive via Playwright locator)
    'button:has-text("Accept all cookies")',
    'button:has-text("Accept All Cookies")',
    'button:has-text("Accept All")',
    'button:has-text("Accept all")',
    'button:has-text("Accept Cookies")',
    'button:has-text("Accept")',
    'button:has-text("I Agree")',
    'button:has-text("Agree All")',
    'button:has-text("Allow All")',
    'button:has-text("Allow all")',
    'button:has-text("Got it")',
    'a:has-text("Accept All")',
    'a:has-text("Accept all")',
    // Role-based
    '[role="button"]:has-text("Accept")',
    '[role="button"]:has-text("Allow")',
  ];

  constructor(page: Page) {
    this.page = page;
    this.baseUrl = getEnvConfig().baseUrl;
  }

  /**
   * Navigate to a path using baseUrl from envConfig
   * DO NOT use Playwright baseURL config
   */
  async navigate(path?: string): Promise<void> {
    const url = path ? `${this.baseUrl}${path}` : this.baseUrl;
    info(`Navigating to: ${url}`);

    // domcontentloaded is fast and reliable; we wait for network separately
    await this.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });

    // Some staging sites (e.g. stg.michaelkors.com) redirect to a different
    // domain on first visit but stay on the original URL on the second hit
    // in the same browser session. Detect this and retry.
    try {
      const targetHost = new URL(url).hostname;
      const currentHost = new URL(this.page.url()).hostname;
      if (targetHost !== currentHost && targetHost.includes('stg.')) {
        info(`Redirect detected (${targetHost} → ${currentHost}). Re-navigating to original URL...`);
        await this.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      }
    } catch { /* URL parse failed — skip redirect check */ }

    // Soft-wait for network to calm down (don't block on it)
    await this.page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {
      debug('networkidle did not settle — continuing (expected for live sites)');
    });

    // Dismiss cookie banner FIRST before anything else appears
    await this.acceptCookies();

    // Then dismiss any login / sign-in popups
    await this.dismissLoginPopup();

    // Then dismiss any region/country selection popups
    await this.dismissRegionPopup();

    // Check for Access Denied or other blocking pages
    await this.checkForBlockingPages();

      // Scroll back to top — popup dismissal (scrollIntoViewIfNeeded) may have shifted the page,
      // which would corrupt page-coordinate calculations in spatial element checks.
      await this.scrollToTop();

      debug('✓ Navigation complete');
    }

    /**
     * Reset scroll position to the very top of the page.
     * Must be called after any popup/banner dismissal that may have scrolled the page,
     * so that element y-coordinates are deterministic for spatial constraint checks.
     */
    async scrollToTop(): Promise<void> {
      await this.page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
      await this.page.waitForTimeout(300);
      debug('✓ Scrolled to top');
    }

  /**
   * Dismiss login / sign-in popup if present
   */
  async dismissLoginPopup(): Promise<void> {
    const closeSelectors = [
      // Close / X buttons
      '[aria-label="Close"]',
      '[aria-label="close"]',
      '[aria-label="Dismiss"]',
      'button[class*="close"]',
      'button[class*="modal__close"]',
      '.modal__close',
      '.modal-close',
      '.close-button',
      '.signin-modal .close',
      '.login-modal .close',
      '[data-testid="modal-close"]',
      '[data-dismiss="modal"]',
      // "No thanks" / skip login links
      'button:has-text("No Thanks")',
      'button:has-text("No thanks")',
      'button:has-text("Skip")',
      'button:has-text("Maybe Later")',
      'a:has-text("No Thanks")',
      'a:has-text("Skip")',
    ];

    for (const selector of closeSelectors) {
      try {
        const el = this.page.locator(selector).first();
        const isVisible = await el.isVisible({ timeout: 1000 }).catch(() => false);
        if (isVisible) {
          info(`🔐 Dismissing login/modal popup via: ${selector}`);
          await el.click({ timeout: 2000, force: true });
          await this.page.waitForTimeout(600);
          info('✅ Login/modal popup dismissed');
          return;
        }
      } catch {
        // try next
      }
    }
    debug('No login popup detected');
  }

  /**
   * Check if page is blocked (Access Denied, 403, etc.) and throw clear error
   */
  private async checkForBlockingPages(): Promise<void> {
    try {
      const title = await this.page.title();
      const bodyText = await this.page.locator('body').innerText();
      
      if (title.includes('Access Denied') || bodyText.includes('Access Denied') || 
          bodyText.includes('403 Forbidden') || bodyText.includes('You don\'t have permission')) {
        throw new Error(
          `🔒 Page is BLOCKED - Site returned Access Denied/403 to Playwright.\n` +
          `This is an external blocker (site's anti-bot protection).\n` +
          `Element-based tests cannot proceed. Title: ${title}`
        );
      }
    } catch (e) {
      if (e instanceof Error && e.message.includes('🔒 Page is BLOCKED')) {
        throw e; // Re-throw our own error
      }
      // Ignore other errors during check
    }
  }

  /**
   * Accept cookie consent banner when present.
   * Handles OneTrust (most common) and other cookie vendors
   */
  async acceptCookies(): Promise<void> {
    // Wait for page to settle
    await this.page.waitForTimeout(1000);

    // First, try the most specific OneTrust selector with aggressive clicking
    try {
      const oneTrustBtn = this.page.locator('#onetrust-accept-btn-handler').first();
      const isVisible = await oneTrustBtn.isVisible({ timeout: 2000 }).catch(() => false);
      
      if (isVisible) {
        info('🍪 Found OneTrust cookie button');
        try {
          // Ensure it's scrolled into view and clickable
          await oneTrustBtn.scrollIntoViewIfNeeded({ timeout: 2000 });
          await this.page.waitForTimeout(500);
          
          // Try regular click first
          await oneTrustBtn.click({ timeout: 3000, force: false });
          info('✅ Cookie banner accepted via OneTrust button');
          await this.page.waitForTimeout(1000);
          return;
        } catch (e) {
          info(`⚠️  OneTrust click failed: ${(e as Error).message}, trying force click...`);
          try {
            // Force click if regular click fails
            await oneTrustBtn.click({ timeout: 3000, force: true });
            info('✅ Cookie banner accepted via force click');
            await this.page.waitForTimeout(1000);
            return;
          } catch {
            info('Force click also failed, trying keyboard...');
          }
        }
      }
    } catch (e) {
      debug(`OneTrust selector failed: ${(e as Error).message}`);
    }

    // Try other known selectors
    for (const selector of this.cookieBannerSelectors) {
      try {
        const button = this.page.locator(selector).first();
        const isVisible = await button.isVisible({ timeout: 1500 }).catch(() => false);
        
        if (isVisible) {
          info(`🍪 Found cookie button using selector: ${selector}`);
          try {
            await button.scrollIntoViewIfNeeded({ timeout: 2000 });
            await this.page.waitForTimeout(300);
            await button.click({ timeout: 2000, force: false });
            info('✅ Cookie banner accepted');
            await this.page.waitForTimeout(1000);
            return;
          } catch {
            // Try force click
            try {
              await button.click({ timeout: 2000, force: true });
              info('✅ Cookie banner accepted via force click');
              await this.page.waitForTimeout(1000);
              return;
            } catch {
              // Continue to next selector
            }
          }
        }
      } catch (e) {
        debug(`Selector check failed: ${selector}`);
      }
    }

    // Fallback: Find any visible button with accept/allow text
    try {
      const allButtons = await this.page.locator('button').all();
      for (const btn of allButtons) {
        try {
          const text = await btn.innerText({ timeout: 500 }).catch(() => '');
          const isVisible = await btn.isVisible({ timeout: 500 }).catch(() => false);
          
          if (isVisible && (text.toLowerCase().includes('accept') || text.toLowerCase().includes('allow'))) {
            info(`🍪 Found cookie button by text: "${text}"`);
            try {
              await btn.click({ timeout: 2000, force: true });
              info('✅ Cookie banner accepted via text matching');
              await this.page.waitForTimeout(1000);
              return;
            } catch {
              // Continue to next button
            }
          }
        } catch {
          // Continue to next button
        }
      }
    } catch {
      // Ignore fallback errors
    }

    info('ⓘ No cookie banner found or already dismissed');
    debug('Cookie acceptance complete');
  }

  /**
   * Dismiss "Select your region" or country selection popup if present.
   * Handles common geolocation/region selection modals, side panels, and slide-in drawers.
   * Called once after navigation, then again after a delay to catch lazy-loaded popups.
   */
  async dismissRegionPopup(): Promise<void> {
    // First pass — immediate check
    const dismissed = await this._tryDismissRegionPopup();
    if (dismissed) return;

    // Second pass — some sites show the popup after a 2-5s delay (lazy geo-IP lookup)
    await this.page.waitForTimeout(3000);
    const dismissedLate = await this._tryDismissRegionPopup();
    if (dismissedLate) return;

    debug('No region popup detected');
  }

  /**
   * Single attempt to find and dismiss a region/country popup.
   * Returns true if something was dismissed.
   */
  private async _tryDismissRegionPopup(): Promise<boolean> {
    const regionSelectors = [
      // Close / X buttons inside country/region containers
      '[class*="countrySelector"] button[class*="close"]',
      '[class*="CountrySelector"] button[class*="close"]',
      '[class*="country-selector"] button[class*="close"]',
      '[class*="region-selector"] button[class*="close"]',
      '[class*="geo-redirect"] button[class*="close"]',
      '[class*="countryModal"] button[class*="close"]',
      '[class*="CountryModal"] button[class*="close"]',
      '[class*="country-modal"] button[class*="close"]',
      '[class*="regionModal"] button[class*="close"]',
      '[class*="locale-selector"] button[class*="close"]',
      '[class*="localeSwitcher"] button[class*="close"]',
      '[class*="ship-to"] button[class*="close"]',
      // Aria-label close inside country/region containers
      '[class*="country"] [aria-label="Close"]',
      '[class*="country"] [aria-label="close"]',
      '[class*="region"] [aria-label="Close"]',
      '[class*="region"] [aria-label="close"]',
      '[class*="locale"] [aria-label="Close"]',
      '[class*="ship"] [aria-label="Close"]',
      // data-testid patterns
      '[data-testid="region-modal"] [aria-label="Close"]',
      '[data-testid="region-modal"] .close',
      '[data-testid="country-modal"] button',
      '[data-testid="geo-modal"] button',
      '[data-testid="locale-modal"] button',
      // Generic dialog close buttons
      '[role="dialog"] [aria-label="Close"]',
      '[role="dialog"] button[class*="close"]',
      // Left panel / slide-in drawer close buttons
      '[class*="drawer"] [aria-label="Close"]',
      '[class*="drawer"] button[class*="close"]',
      '[class*="panel"] [aria-label="Close"]',
      '[class*="sidebar"] [aria-label="Close"]',
      '[class*="slideIn"] [aria-label="Close"]',
      '[class*="slide-in"] [aria-label="Close"]',
      // "Stay on site" / "Continue shopping" type buttons
      'button:has-text("Stay on")',
      'button:has-text("Continue shopping")',
      'button:has-text("Stay here")',
      'button:has-text("Shop now")',
      'button:has-text("No, thanks")',
      'button:has-text("No thanks")',
      'button:has-text("Dismiss")',
      'a:has-text("No, thanks")',
      'a:has-text("Stay here")',
      'a:has-text("Stay on")',
      // Country-specific confirm buttons (user picks "India" etc.)
      '[class*="country"] button:has-text("Continue")',
      '[class*="country"] button:has-text("Confirm")',
      '[class*="region"] button:has-text("Continue")',
      '[class*="region"] button:has-text("Confirm")',
      '[class*="locale"] button:has-text("Continue")',
      // Generic confirm/continue buttons (lower priority — only if modal visible)
      'button:has-text("Continue")',
      'button:has-text("Confirm")',
      'button:has-text("Done")',
      'button:has-text("OK")',
      'a:has-text("Continue")',
    ];

    for (const selector of regionSelectors) {
      try {
        const el = this.page.locator(selector).first();
        const isVisible = await el.isVisible({ timeout: 800 }).catch(() => false);
        if (isVisible) {
          info(`🌍 Dismissing region/country popup via: ${selector}`);
          await el.click({ timeout: 2000, force: true });
          await this.page.waitForTimeout(800);
          info('✅ Region popup dismissed');
          return true;
        }
      } catch {
        // try next
      }
    }

    // JS-based fallback: scan visible dialogs/overlays/panels for country-related text
    try {
      const dismissed = await this.page.evaluate(() => {
        const candidates = Array.from(
          document.querySelectorAll(
            '[role="dialog"], .modal, [class*="overlay"], [class*="popup"], [class*="Modal"], ' +
            '[class*="drawer"], [class*="panel"], [class*="sidebar"], [class*="slide"], ' +
            '[class*="country"], [class*="region"], [class*="locale"], [class*="geo"]'
          ),
        );
        for (const el of candidates) {
          const htmlEl = el as HTMLElement;
          const style = window.getComputedStyle(htmlEl);
          if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
          const rect = htmlEl.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;
          const text = (htmlEl.innerText || '').toLowerCase();
          if (
            text.includes('country') || text.includes('region') ||
            text.includes('where are you') || text.includes('select your') ||
            text.includes('ship to') || text.includes('shopping from') ||
            text.includes('deliver to') || text.includes('choose your') ||
            text.includes('location') || text.includes('we noticed')
          ) {
            // Try to find a close/dismiss button
            const closeBtn = htmlEl.querySelector(
              '[aria-label="Close"], [aria-label="close"], [aria-label="Dismiss"], ' +
              'button[class*="close"], .close-btn, .modal__close, ' +
              'button[class*="dismiss"], [data-dismiss]'
            ) as HTMLElement | null;
            if (closeBtn) {
              closeBtn.click();
            } else {
              // Look for a "stay" / "continue" button
              const stayBtn = Array.from(htmlEl.querySelectorAll('button, a')).find(b => {
                const btnText = (b as HTMLElement).innerText?.toLowerCase() || '';
                return btnText.includes('stay') || btnText.includes('continue') ||
                       btnText.includes('no') || btnText.includes('dismiss') ||
                       btnText.includes('close') || btnText.includes('confirm');
              }) as HTMLElement | null;
              if (stayBtn) {
                stayBtn.click();
              } else {
                // Last resort: hide it and its backdrop
                htmlEl.style.display = 'none';
                const backdrop = document.querySelector(
                  '.modal-backdrop, [class*="backdrop"], [class*="overlay"], [class*="Overlay"]'
                ) as HTMLElement | null;
                if (backdrop) backdrop.style.display = 'none';
                // Also remove body scroll lock
                document.body.style.overflow = '';
                document.documentElement.style.overflow = '';
              }
            }
            return true;
          }
        }
        return false;
      });
      if (dismissed) {
        info('✅ Region popup dismissed via JS fallback');
        await this.page.waitForTimeout(600);
        return true;
      }
    } catch {
      // ignore
    }

    return false;
  }

  /**
   * Wait for element to be visible
   */
  async waitForElement(selector: string, timeout: number = 10000): Promise<void> {
    debug(`Waiting for element: ${selector}`);
    await this.page.waitForSelector(selector, { timeout, state: 'visible' });
    debug(`✓ Element visible: ${selector}`);
  }

  /**
   * Get element locator with priority: data-testid > semantic HTML > css class
   */
  protected getLocator(identifier: string, defaultSelector?: string) {
    // Try data-testid first
    let locator = this.page.getByTestId(identifier);
    
    // If provided a default selector, use that
    if (defaultSelector) {
      locator = this.page.locator(defaultSelector);
    }

    return locator;
  }

  /**
   * Check if element exists
   */
  async isElementVisible(selector: string): Promise<boolean> {
    try {
      const element = this.page.locator(selector);
      return await element.isVisible({ timeout: 5000 });
    } catch {
      return false;
    }
  }

  /**
   * Get element text
   */
  async getElementText(selector: string): Promise<string> {
    debug(`Getting text from: ${selector}`);
    const text = await this.page.locator(selector).textContent();
    return text || '';
  }

  /**
   * Get element attribute
   */
  async getElementAttribute(selector: string, attribute: string): Promise<string | null> {
    debug(`Getting attribute "${attribute}" from: ${selector}`);
    return await this.page.locator(selector).getAttribute(attribute);
  }

  /**
   * Click element
   */
  async clickElement(selector: string): Promise<void> {
    info(`Clicking element: ${selector}`);
    await this.page.locator(selector).click();
    debug('✓ Element clicked');
  }

  /**
   * Fill input field
   */
  async fillInput(selector: string, text: string): Promise<void> {
    info(`Filling input: ${selector}`);
    await this.page.locator(selector).fill(text);
    debug('✓ Input filled');
  }

  /**
   * Select option from dropdown
   */
  async selectOption(selector: string, option: string): Promise<void> {
    info(`Selecting option: ${option}`);
    await this.page.selectOption(selector, option);
    debug('✓ Option selected');
  }

  /**
   * Wait for specific timeout
   */
  async wait(ms: number): Promise<void> {
    await this.page.waitForTimeout(ms);
  }

  /**
   * Get page title
   */
  async getPageTitle(): Promise<string> {
    return await this.page.title();
  }

  /**
   * Get current URL
   */
  async getCurrentUrl(): Promise<string> {
    return this.page.url();
  }

  /**
   * Close page/context
   */
  async close(): Promise<void> {
    await this.page.close();
  }
}
