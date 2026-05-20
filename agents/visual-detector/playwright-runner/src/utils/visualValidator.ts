import { Page, expect } from '@playwright/test';
import { getEnvConfig } from '../config/envConfig';
import { debug, info } from '../config/logger';

/**
 * Visual validation utilities
 * Handles screenshot comparisons and deterministic testing
 */
export class VisualValidator {
  /**
   * Disable CSS animations and transitions for deterministic screenshots
   */
  static async disableAnimations(page: Page): Promise<void> {
    await page.addStyleTag({
      content: `
        * {
          animation: none !important;
          transition: none !important;
        }
      `,
    });
    debug('✓ CSS animations disabled');
  }

  /**
   * Wait for page to stabilize and be ready for visual testing
   */
  static async waitForPageReady(page: Page, timeout: number = 5000): Promise<void> {
    // domcontentloaded is always reliable — use it first
    await page.waitForLoadState('domcontentloaded', { timeout }).catch(() => {
      debug('domcontentloaded timed out, proceeding anyway...');
    });

    // networkidle is unreliable on sites with background polling — soft fail only
    await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {
      debug('networkidle timed out (expected for sites with background requests), continuing...');
    });
    
    // Give browser time to finish rendering / lazy-load images
    await page.waitForTimeout(800);
    
    debug('✓ Page is ready for visual testing');
  }

  /**
   * Take fullpage screenshot with visual comparison
   * @param page Playwright page object
   * @param testName Name of the test for snapshot naming
   * @param maskSelectors Optional selectors to mask before comparison
   * @param maxDiffPixelRatio Optional override for max diff pixel ratio
   */
  static async captureAndValidate(
    page: Page,
    testName: string,
    maskSelectors?: string[],
    maxDiffPixelRatio?: number
  ): Promise<void> {
    const config = getEnvConfig();
    const diffRatio = maxDiffPixelRatio ?? config.maxDiffPixelRatio;

    info(`Capturing screenshot for: ${testName}`);

    // Disable animations
    await this.disableAnimations(page);

    // Wait for page to be stable
    await this.waitForPageReady(page);

    // Extra stabilisation — wait for layout to fully settle on live sites
    await page.waitForTimeout(1500);

    // Apply masks if provided
    if (maskSelectors && maskSelectors.length > 0) {
      await this.maskElements(page, maskSelectors);
      debug(`Masked ${maskSelectors.length} elements`);
    }

    // Capture screenshot — generous timeout + pixel ratio for live site variance
    try {
      await expect(page).toHaveScreenshot(`${testName}.png`, {
        maxDiffPixelRatio: diffRatio,
        fullPage: true,
        timeout: 30000,
        animations: 'disabled',
      });
      info(`✓ Visual validation passed: ${testName}`);
    } catch (error) {
      info(`✗ Visual validation failed: ${testName}`);
      throw error;
    }
  }

  /**
   * Mask dynamic elements that may change between runs
   * @param page Playwright page object
   * @param selectors CSS selectors to mask
   */
  static async maskElements(page: Page, selectors: string[]): Promise<void> {
    const styleContent = selectors
      .map(
        (selector) => `
      ${selector} {
        background-color: #cccccc !important;
        color: #cccccc !important;
        border-color: #cccccc !important;
      }
    `
      )
      .join('\n');

    await page.addStyleTag({ content: styleContent });
    debug(`✓ Masked ${selectors.length} element selectors`);
  }

  /**
   * Get viewport and device scale configuration
   */
  static getViewportConfig() {
    const config = getEnvConfig();
    return {
      width: config.viewportWidth,
      height: config.viewportHeight,
    };
  }

  /**
   * Get device scale factor
   */
  static getDeviceScaleFactor(): number {
    return getEnvConfig().deviceScaleFactor;
  }

  /**
   * Get color scheme
   */
  static getColorScheme(): 'light' | 'dark' | 'no-preference' {
    return getEnvConfig().colorScheme;
  }
}
