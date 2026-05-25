/**
 * android-scroll-screenshot.ts
 *
 * Standalone script (not a Playwright test runner spec) that:
 *  1. Connects to a running Android emulator via ADB + CDP.
 *  2. Navigates to the MK staging URL.
 *  3. Waits for the page to fully load.
 *  4. Scrolls through the page viewport-by-viewport, waits for lazy content
 *     to render at each position, and captures a screenshot of each strip.
 *  5. Saves every individual strip to  src/screenshot/strip-NNN.png.
 *  6. Stitches all strips into a single full-page composite and saves it as
 *     src/screenshot/full-page.png.
 *
 * Run from the playwright-runner/ directory:
 *   npx ts-node tests/android-scroll-screenshot.ts
 */

import { _android, chromium } from 'playwright';
import type { AndroidDevice, Browser, BrowserContext, Page, CDPSession } from 'playwright';
import { execSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

// ── Config ────────────────────────────────────────────────────────────────────

const TARGET_URL =
  'https://Storefront:MK2022@stg.michaelkors.com/outlet/?__siteDate=202605110531&__sourceCode=&__customerGroup=%22mobile%22';

const CHROME_PACKAGE  = 'com.android.chrome';
const CHROME_ACTIVITY = 'com.google.android.apps.chrome.Main';
const CHROME_DEBUG_PORT = 9222;

// Output folder (relative to playwright-runner/).
const SCREENSHOT_DIR = path.resolve(__dirname, '..', 'src', 'screenshot');

// Milliseconds to wait after each scroll before capturing.
const SCROLL_SETTLE_MS = 600;

// Extra wait for lazy images after each scroll (capped at this many ms).
const IMAGE_LOAD_TIMEOUT_MS = 3000;

// Additional wait after each programmatic scroll so the emulator viewport fully settles.
const POST_SCROLL_STABILIZE_MS = 2500;

// ── Entry point ───────────────────────────────────────────────────────────────

(async (): Promise<void> => {
  log('=== Android Emulator Scroll Screenshot ===');

  // Prepare output directory.
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  log(`Screenshots will be saved to: ${SCREENSHOT_DIR}`);

  // Connect to the emulator.
  const { device, browser, context, page, cdp } = await connectToEmulator();

  try {
    // Navigate to the target page.
    log(`Navigating to: ${TARGET_URL}`);
    await page.goto(TARGET_URL, { waitUntil: 'commit', timeout: 60_000 });

    // Wait for the full page to be ready.
    await waitForPageReady(page);

    // First pass: scroll to the bottom to trigger all lazy content, then
    // measure the stable full-page height.
    const totalHeight = await settlePageHeight(page);
    log(`Full page height after settling: ${totalHeight}px`);

    // Second pass: scroll back to top and take strip screenshots.
    log('Starting scroll-and-capture pass...');
    const { strips, viewportWidth } = await captureStrips(page, cdp, totalHeight);

    // Stitch strips into a full-page composite.
    log('Stitching strips into full-page image...');
    await stitchAndSave(strips, viewportWidth, SCREENSHOT_DIR);

    log('Done ✓');
  } finally {
    await cleanup(page, browser, device);
  }
})().catch((err: unknown) => {
  console.error('Fatal error:', err);
  process.exit(1);
});

// ── ADB / CDP helpers ─────────────────────────────────────────────────────────

interface EmulatorSession {
  device:  AndroidDevice;
  browser: Browser;
  context: BrowserContext;
  page:    Page;
  cdp:     CDPSession;
}

async function connectToEmulator(): Promise<EmulatorSession> {
  log('Looking for connected Android devices/emulators via ADB...');
  const devices: AndroidDevice[] = await _android.devices();

  if (devices.length === 0) {
    throw new Error(
      'No Android devices/emulators found. Make sure the emulator is running and ADB is available.',
    );
  }

  const device = devices[0];
  log(`Connected to device: ${device.serial()}`);

  log('Force-stopping Chrome...');
  await device.shell(`am force-stop ${CHROME_PACKAGE}`);

  log('Starting Chrome...');
  await device.shell(`am start -n ${CHROME_PACKAGE}/${CHROME_ACTIVITY}`);

  log('Forwarding debug port...');
  adb(`-s ${device.serial()} forward tcp:${CHROME_DEBUG_PORT} localabstract:chrome_devtools_remote`);

  log('Waiting for Chrome DevTools endpoint...');
  await waitForDebugEndpoint();

  log('Connecting via CDP...');
  const browser: Browser = await chromium.connectOverCDP(`http://127.0.0.1:${CHROME_DEBUG_PORT}`);
  const context: BrowserContext = browser.contexts()[0];

  if (!context) {
    await browser.close().catch(() => {});
    await device.close().catch(() => {});
    throw new Error('No browser context available after CDP connect.');
  }

  const page: Page = context.pages()[0] ?? (await context.newPage());

  // Handle popups, alerts, and confirm dialogs automatically.
  page.on('dialog', async (dialog) => {
    log(`⚠️  Dialog detected: ${dialog.type()} - "${dialog.message()}"`);
    await dialog.dismiss(); // Dismiss the dialog
    log('  ✓ Dialog dismissed');
  });

  // Ignore SSL errors (self-signed staging certs).
  const cdp: CDPSession = await context.newCDPSession(page);
  await cdp.send('Security.setIgnoreCertificateErrors', { ignore: true });

  log('Chrome attached ✓');
  return { device, browser, context, page, cdp };
}

async function cleanup(page: Page, browser: Browser, device: AndroidDevice): Promise<void> {
  log('Cleaning up...');
  await page.close().catch(() => {});
  await browser.close().catch(() => {});
  adb(`forward --remove tcp:${CHROME_DEBUG_PORT}`);
  await device.close().catch(() => {});
  log('Cleanup done ✓');
}

function adb(command: string): void {
  execSync(`adb ${command}`, { stdio: 'pipe' });
}

async function waitForDebugEndpoint(retries = 30, intervalMs = 2000): Promise<void> {
  for (let i = 0; i < retries; i += 1) {
    try {
      const out = execSync(`curl -sf http://127.0.0.1:${CHROME_DEBUG_PORT}/json`, {
        encoding: 'utf-8',
        stdio: 'pipe',
      });
      if (out.trim()) return;
    } catch {
      if (i === retries - 1) throw new Error('Chrome DevTools endpoint never became ready.');
    }
    await sleep(intervalMs);
  }
}

// ── Page readiness ────────────────────────────────────────────────────────────

async function waitForPageReady(page: Page): Promise<void> {
  try {
    await page.locator('body').waitFor({ state: 'visible', timeout: 45_000 });
    await page.waitForLoadState('domcontentloaded', { timeout: 45_000 }).catch(() => {});

    try {
      await page.waitForLoadState('networkidle', { timeout: 15_000 });
    } catch {
      // Acceptable — e-commerce pages rarely fully idle.
    }

    // Wait for above-the-fold images.
    await page.evaluate(async () => {
      const imgs = Array.from(document.images) as HTMLImageElement[];
      if (imgs.length === 0) return;
      await Promise.race([
        Promise.all(
          imgs.map(
            (img) =>
              new Promise<void>((res) => {
                if (img.complete) { res(); return; }
                img.addEventListener('load',  () => res(), { once: true });
                img.addEventListener('error', () => res(), { once: true });
              }),
          ),
        ),
        new Promise<void>((res) => setTimeout(res, 10_000)),
      ]);
    });

    await page.waitForTimeout(2000);
    log('Page fully loaded and ready ✓');
  } catch {
    log('⚠️  Page readiness wait fell through to fallback timing.');
  }
}

// ── Height settling ───────────────────────────────────────────────────────────

/**
 * Scroll the page top → bottom in steps until scrollHeight stops growing
 * across two consecutive passes, then return the stable height.
 */
async function settlePageHeight(page: Page): Promise<number> {
  log('Settling page height (triggering lazy sections)...');

  let lastHeight = -1;
  const maxPasses = 6;

  for (let pass = 0; pass < maxPasses; pass += 1) {
    const height: number = await page.evaluate(async () => {
      const getH = () =>
        Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0);

      let h = getH();
      const STEP = 500;
      for (let y = 0; y <= h; y += STEP) {
        window.scrollTo({ top: y, left: 0, behavior: 'instant' });
        await new Promise<void>((r) => setTimeout(r, 150));
        h = getH(); // re-read in case new content appended
      }
      window.scrollTo({ top: h, left: 0, behavior: 'instant' });
      await new Promise<void>((r) => setTimeout(r, 800));
      const final = getH();
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      await new Promise<void>((r) => setTimeout(r, 200));
      return final;
    });

    if (height === lastHeight) {
      log(`Height settled at ${height}px after ${pass + 1} pass(es) ✓`);
      return height;
    }
    log(`  pass ${pass + 1}: height = ${height}px (was ${lastHeight}px)`);
    lastHeight = height;
  }

  log(`⚠️  Height did not fully settle; using ${lastHeight}px`);
  return lastHeight;
}

// ── Header / footer detection & hiding ──────────────────────────────────────

/**
 * Returns the combined pixel height (CSS px) of all fixed/sticky elements
 * anchored to the top of the viewport (header bar).
 */
async function detectStickyHeaderHeight(page: Page): Promise<number> {
  return page.evaluate((): number => {
    const fixed = Array.from(document.querySelectorAll<HTMLElement>('*')).filter((el) => {
      const style = window.getComputedStyle(el);
      const pos = style.position;
      if (pos !== 'fixed' && pos !== 'sticky') return false;
      const rect = el.getBoundingClientRect();
      // Must be anchored near the top and span most of the viewport width.
      return rect.top <= 10 && rect.width > window.innerWidth * 0.5 && rect.height > 0;
    });
    return fixed.reduce((max, el) => Math.max(max, el.getBoundingClientRect().bottom), 0);
  });
}

/**
 * Returns the combined pixel height of all fixed/sticky elements
 * anchored to the BOTTOM of the viewport (footer bar).
 */
async function detectStickyFooterHeight(page: Page): Promise<number> {
  return page.evaluate((): number => {
    const fixed = Array.from(document.querySelectorAll<HTMLElement>('*')).filter((el) => {
      const style = window.getComputedStyle(el);
      const pos = style.position;
      if (pos !== 'fixed' && pos !== 'sticky') return false;
      const rect = el.getBoundingClientRect();
      const vph = window.innerHeight;
      // Must be anchored near the bottom and span most of the viewport width.
      return (
        rect.bottom >= vph - 10 &&
        rect.top > vph * 0.5 &&
        rect.width > window.innerWidth * 0.5 &&
        rect.height > 0
      );
    });
    return fixed.reduce(
      (maxH, el) => Math.max(maxH, window.innerHeight - el.getBoundingClientRect().top),
      0,
    );
  });
}

/**
 * Temporarily hide all fixed/sticky elements so they do not appear in
 * strip screenshots.  Returns a cleanup function that restores them.
 */
async function hideStickyElements(page: Page): Promise<() => Promise<void>> {
  await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>('*')).filter((el) => {
      const pos = window.getComputedStyle(el).position;
      return pos === 'fixed' || pos === 'sticky';
    });
    els.forEach((el) => {
      (el as any).__prevVisibility = el.style.visibility;
      el.style.visibility = 'hidden';
    });
  });

  return async () => {
    await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll<HTMLElement>('*')).filter(
        (el) => (el as any).__prevVisibility !== undefined,
      );
      els.forEach((el) => {
        el.style.visibility = (el as any).__prevVisibility;
        delete (el as any).__prevVisibility;
      });
    });
  };
}

/**
 * Temporarily hide the page header element (for strips 2+).
 * Returns both a cleanup function and the CSS pixel height of the hidden header
 * so the caller can compensate the scroll position after reflow.
 */
async function hidePageHeader(page: Page): Promise<{ restore: () => Promise<void>; headerHeight: number }> {
  const headerHeight = await page.evaluate(() => {
    // Common header selectors for e-commerce sites
    const headerSelectors = [
      'header',
      '[role="banner"]',
      '.header',
      '.site-header',
      '.top-bar',
      '.navbar',
      'nav',
    ];

    for (const selector of headerSelectors) {
      const headerEl = document.querySelector<HTMLElement>(selector);
      if (!headerEl) continue;

      // Accept headers at top of the viewport (sticky headers when scrolled keep rect.top ≈ 0)
      // OR at top of the document (static headers where docTop is near 0).
      const rect = headerEl.getBoundingClientRect();
      const docTop = rect.top + window.scrollY; // absolute position in document
      if ((rect.top <= 50 || docTop <= 200) && headerEl.offsetHeight > 0) {
        const h = headerEl.offsetHeight;
        (headerEl as any).__headerHidden = true;
        (headerEl as any).__prevHeaderDisplay = headerEl.style.display;
        headerEl.style.display = 'none';
        return h; // return the header height for scroll compensation
      }
    }
    return 0;
  });

  const restore = async () => {
    await page.evaluate(() => {
      const headerSelectors = [
        'header',
        '[role="banner"]',
        '.header',
        '.site-header',
        '.top-bar',
        '.navbar',
        'nav',
      ];

      for (const selector of headerSelectors) {
        const headerEl = document.querySelector<HTMLElement>(selector);
        if (!headerEl || !(headerEl as any).__headerHidden) continue;
        headerEl.style.display = (headerEl as any).__prevHeaderDisplay;
        delete (headerEl as any).__headerHidden;
        delete (headerEl as any).__prevHeaderDisplay;
        return;
      }
    });
  };

  return { restore, headerHeight };
}

async function scrollToAndStabilize(page: Page, targetTop: number): Promise<number> {
  // Clamp targetTop to the maximum scrollable height.
  const maxScrollTop = await page.evaluate(() => {
    const maxScroll = Math.max(
      document.documentElement.scrollHeight - window.innerHeight,
      0,
    );
    return maxScroll;
  });

  const clampedTargetTop = Math.min(targetTop, maxScrollTop);

  await page.evaluate((nextTop: number) => {
    window.scrollTo({ top: nextTop, left: 0, behavior: 'instant' });
  }, clampedTargetTop);

  await page.waitForFunction(
    (expectedTop: number) => Math.abs(window.scrollY - expectedTop) <= 2,
    clampedTargetTop,
    { timeout: 10_000 },
  ).catch(() => {});

  await sleep(POST_SCROLL_STABILIZE_MS);

  return page.evaluate(() => window.scrollY);
}

async function cropStripBuffer(
  buffer: Buffer,
  rows: number,
  viewportWidth: number,
): Promise<Buffer> {
  let PNG: any;
  try {
    PNG = require('pngjs').PNG;
  } catch {
    return buffer;
  }

  const parsed = await new Promise<any>((resolve, reject) => {
    const img = new PNG();
    img.parse(buffer, (err: Error | null, data: any) => {
      if (err) reject(err);
      else resolve(data);
    });
  });

  // On the emulator the screenshot height scale is larger than the width scale,
  // which leaves a white band in every strip. Derive the content height from the
  // image width scale so the crop matches the actual rendered page pixels.
  const pixelScale = parsed.width / viewportWidth;
  const cropHeight = Math.max(1, Math.min(parsed.height, Math.round(rows * pixelScale)));

  if (cropHeight >= parsed.height) {
    return buffer;
  }

  const cropped = new PNG({ width: parsed.width, height: cropHeight, bitDepth: 8, colorType: 6 });
  const bytesPerRow = parsed.width * 4;

  for (let y = 0; y < cropHeight; y += 1) {
    const srcStart = y * bytesPerRow;
    const srcEnd = srcStart + bytesPerRow;
    const dstStart = y * bytesPerRow;
    cropped.data.set(parsed.data.slice(srcStart, srcEnd), dstStart);
  }

  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    cropped
      .pack()
      .on('data', (chunk: Buffer) => chunks.push(chunk))
      .on('end', () => resolve(Buffer.concat(chunks)))
      .on('error', reject);
  });
}

// ── Scroll-and-capture ────────────────────────────────────────────────────────

interface Strip {
  /** Raw PNG buffer of the full viewport screenshot. */
  buffer: Buffer;
  /** How many pixel rows from the TOP of this screenshot to keep in the stitch. */
  rows: number;
  /** Index (0-based). */
  index: number;
  /** Scroll position when this strip was captured (viewport pixels). */
  scrollTop: number;
}

async function captureStrips(
  page: Page,
  cdp: CDPSession,
  totalHeight: number,
): Promise<{ strips: Strip[]; viewportWidth: number }> {
  const { width: vw, height: vh } = await page.evaluate(() => ({
    width:  window.innerWidth,
    height: window.innerHeight,
  }));
  log(`Viewport: ${vw}×${vh}px  |  Page height: ${totalHeight}px`);

  // Detect fixed header / footer heights before hiding them.
  const headerHeight = await detectStickyHeaderHeight(page);
  const footerHeight = await detectStickyFooterHeight(page);
  log(`Detected sticky header: ${headerHeight}px  |  sticky footer: ${footerHeight}px`);

  // Scroll back to top.
  await scrollToAndStabilize(page, 0);

  const strips: Strip[] = [];
  let scrollTop = 0;

  while (true) {
    // Re-read scrollHeight in case the page grew after a scroll.
    const liveHeight: number = await page.evaluate(() =>
      Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0),
    );
    const effectiveHeight = Math.max(totalHeight, liveHeight);

    // Get the actual current scroll position.
    const actualScrollTop = await page.evaluate(() => window.scrollY);
    
    // Calculate max scrollable distance.
    const maxScrollable: number = await page.evaluate(() =>
      Math.max(document.documentElement.scrollHeight - window.innerHeight, 0),
    );

    // If we're already at or very close to the bottom, capture the final strip.
    if (actualScrollTop >= maxScrollable - 10) {
      const bottom = effectiveHeight;
      const rows = Math.max(bottom - actualScrollTop, 1);
      const index = strips.length;

      log(
        `  [strip ${index + 1}] targetTop=${scrollTop}px actualTop=${Math.round(actualScrollTop)}px bottom=${bottom}px / ${effectiveHeight}px rows=${rows}px (FINAL - at bottom)`,
      );

      // ── Wait for content at this scroll position ──────────────────────────
      await sleep(SCROLL_SETTLE_MS);
      await page.evaluate(async (timeout: number) => {
        const imgs = Array.from(document.images) as HTMLImageElement[];
        await Promise.race([
          Promise.all(
            imgs.map(
              (img) =>
                new Promise<void>((res) => {
                  if (img.complete) { res(); return; }
                  img.addEventListener('load',  () => res(), { once: true });
                  img.addEventListener('error', () => res(), { once: true });
                }),
            ),
          ),
          new Promise<void>((res) => setTimeout(res, timeout)),
        ]);
      }, IMAGE_LOAD_TIMEOUT_MS);
      await sleep(300);

      // ── Capture the viewport ───────────────────────────────────────
      let restoreSticky: (() => Promise<void>) | null = null;
      let restoreHeader: (() => Promise<void>) | null = null;
      
      // For strip 1 (index 0): keep header visible. For strips 2+ hide both
      if (index >= 1) {
        restoreSticky = await hideStickyElements(page);
        const { restore, headerHeight } = await hidePageHeader(page);
        restoreHeader = restore;
        // Compensate scroll: hiding the header causes page reflow (content shifts up
        // by headerHeight). Scroll up by that amount to keep the same content in view.
        if (headerHeight > 0) {
          const currentScroll = await page.evaluate(() => window.scrollY);
          await page.evaluate((top: number) => {
            window.scrollTo({ top, left: 0, behavior: 'instant' });
          }, Math.max(0, currentScroll - headerHeight));
          await sleep(150); // allow repaint after scroll adjust
        }
      }
      
      await sleep(100); // allow repaint after hiding
      const result = await cdp.send('Page.captureScreenshot', { format: 'png' });
      
      if (restoreHeader) await restoreHeader();
      if (restoreSticky) await restoreSticky();
      const rawBuf = Buffer.from((result as { data: string }).data, 'base64');
      const buf = await cropStripBuffer(rawBuf, rows, vw);

      // Save individual strip.
      const stripFile = path.join(SCREENSHOT_DIR, `strip-${String(index + 1).padStart(3, '0')}.png`);
      fs.writeFileSync(stripFile, buf);
      
      // Parse PNG to get actual captured dimensions.
      let PNG: any;
      try {
        PNG = require('pngjs').PNG;
        const tempImg = new PNG();
        await new Promise<void>((resolve, reject) => {
          tempImg.parse(buf, (err: Error | null) => {
            if (err) reject(err);
            else resolve();
          });
        });
        log(`    ✓ saved ${path.basename(stripFile)}  (${buf.length} bytes) [actual size: ${tempImg.width}×${tempImg.height}px]`);
      } catch {
        log(`    ✓ saved ${path.basename(stripFile)}  (${buf.length} bytes)`);
      }

      strips.push({ buffer: buf, rows, index, scrollTop: Math.round(actualScrollTop) });
      log(`  Reached bottom after ${strips.length} strip(s) ✓`);
      break;
    }

    // Integer boundaries to prevent floating-point drift.
    const top    = Math.round(scrollTop);
    const bottom = Math.min(top + vh, effectiveHeight);
    const rows   = bottom - top;
    const index  = strips.length;

    log(
      `  [strip ${index + 1}] targetTop=${top}px actualTop=${Math.round(actualScrollTop)}px bottom=${bottom}px / ${effectiveHeight}px rows=${rows}px`,
    );

    // ── Wait for content at this scroll position ──────────────────────────
    // 1. Fixed settle delay.
    await sleep(SCROLL_SETTLE_MS);

    // 2. Wait for any newly-visible lazy images.
    await page.evaluate(async (timeout: number) => {
      const imgs = Array.from(document.images) as HTMLImageElement[];
      await Promise.race([
        Promise.all(
          imgs.map(
            (img) =>
              new Promise<void>((res) => {
                if (img.complete) { res(); return; }
                img.addEventListener('load',  () => res(), { once: true });
                img.addEventListener('error', () => res(), { once: true });
              }),
          ),
        ),
        new Promise<void>((res) => setTimeout(res, timeout)),
      ]);
    }, IMAGE_LOAD_TIMEOUT_MS);

    // Extra settle after images load.
    await sleep(300);

    // ── Capture the viewport ───────────────────────────────────────
    let restoreSticky: (() => Promise<void>) | null = null;
    let restoreHeader: (() => Promise<void>) | null = null;
    
    // For strip 1 (index 0): keep everything visible. For strips 2+ hide both sticky and header
    if (index >= 1) {
      restoreSticky = await hideStickyElements(page);
      const { restore, headerHeight } = await hidePageHeader(page);
      restoreHeader = restore;
      // Compensate scroll: hiding the header causes page reflow (content shifts up
      // by headerHeight). Scroll up by that amount to keep the same content in view.
      if (headerHeight > 0) {
        const currentScroll = await page.evaluate(() => window.scrollY);
        await page.evaluate((top: number) => {
          window.scrollTo({ top, left: 0, behavior: 'instant' });
        }, Math.max(0, currentScroll - headerHeight));
        await sleep(150); // allow repaint after scroll adjust
      }
    }
    
    await sleep(100); // allow repaint after hiding
    const result = await cdp.send('Page.captureScreenshot', { format: 'png' });
    
    if (restoreHeader) await restoreHeader();
    if (restoreSticky) await restoreSticky();
    const rawBuf = Buffer.from((result as { data: string }).data, 'base64');
    const buf = await cropStripBuffer(rawBuf, rows, vw);

    // Save individual strip.
    const stripFile = path.join(SCREENSHOT_DIR, `strip-${String(index + 1).padStart(3, '0')}.png`);
    fs.writeFileSync(stripFile, buf);
    
    // Parse PNG to get actual captured dimensions.
    let PNG: any;
    try {
      PNG = require('pngjs').PNG;
      const tempImg = new PNG();
      await new Promise<void>((resolve, reject) => {
        tempImg.parse(buf, (err: Error | null) => {
          if (err) reject(err);
          else resolve();
        });
      });
      log(`    ✓ saved ${path.basename(stripFile)}  (${buf.length} bytes) [actual size: ${tempImg.width}×${tempImg.height}px]`);
    } catch {
      log(`    ✓ saved ${path.basename(stripFile)}  (${buf.length} bytes)`);
    }

    strips.push({ buffer: buf, rows, index, scrollTop: Math.round(actualScrollTop) });

    // Reached the bottom?
    if (bottom >= effectiveHeight || strips.length > 50) {
      log(`  Reached bottom after ${strips.length} strip(s) ✓`);
      break;
    }

    // Scroll to the next position and loop.
    scrollTop = top + vh;
    const settledTop = await scrollToAndStabilize(page, scrollTop);
    log(`    ↳ settled at scrollY=${Math.round(settledTop)}px before next capture`);
  }

  return { strips, viewportWidth: vw };
}

// ── PNG stitching ─────────────────────────────────────────────────────────────

/**
 * Find visual overlap at the boundary between two consecutive strips.
 * Compares bottom rows of stripA with top rows of stripB and returns
 * the number of matching rows found.
 */
function compareRows(imgA: any, rowA: number, imgB: any, rowB: number, tolerance = 15): number {
  const bpr = imgA.width * 4;
  const startA = rowA * bpr;
  const startB = rowB * bpr;

  let matchCount = 0;
  for (let i = 0; i < bpr; i += 4) {
    const r1 = imgA.data[startA + i];
    const g1 = imgA.data[startA + i + 1];
    const b1 = imgA.data[startA + i + 2];
    const a1 = imgA.data[startA + i + 3];

    const r2 = imgB.data[startB + i];
    const g2 = imgB.data[startB + i + 1];
    const b2 = imgB.data[startB + i + 2];
    const a2 = imgB.data[startB + i + 3];

    if (
      Math.abs(r1 - r2) <= tolerance &&
      Math.abs(g1 - g2) <= tolerance &&
      Math.abs(b1 - b2) <= tolerance &&
      Math.abs(a1 - a2) <= tolerance
    ) {
      matchCount += 1;
    }
  }

  return matchCount / (bpr / 4);
}

async function findVisualOverlapAtBoundary(
  imgA: any,
  imgB: any,
): Promise<{ rows: number; similarity: number }> {
  const maxSearchRows = Math.min(imgA.height, imgB.height, 300);
  const minOverlapRows = 20;
  const sampleCount = 24;

  let bestRows = 0;
  let bestSimilarity = 0;

  for (let overlapRows = minOverlapRows; overlapRows <= maxSearchRows; overlapRows += 1) {
    let similarityTotal = 0;

    for (let sampleIndex = 0; sampleIndex < sampleCount; sampleIndex += 1) {
      const ratio = sampleIndex / Math.max(sampleCount - 1, 1);
      const offset = Math.min(overlapRows - 1, Math.round(ratio * (overlapRows - 1)));
      const rowA = imgA.height - overlapRows + offset;
      const rowB = offset;

      similarityTotal += compareRows(imgA, rowA, imgB, rowB);
    }

    const averageSimilarity = similarityTotal / sampleCount;
    if (averageSimilarity > bestSimilarity) {
      bestSimilarity = averageSimilarity;
      bestRows = overlapRows;
    }
  }

  return { rows: bestRows, similarity: bestSimilarity };
}

/**
 * Remove overlapping rows from a strip image.
 * Returns a new buffer with the first `removeRows` pixels removed from the top.
 */
async function removeOverlapFromStrip(stripBuffer: Buffer, removeRows: number): Promise<Buffer> {
  if (removeRows <= 0) {
    return stripBuffer;
  }

  let PNG: any;
  try {
    PNG = require('pngjs').PNG;
  } catch {
    return stripBuffer;
  }

  const img = await new Promise<any>((resolve, reject) => {
    const pngImg = new PNG();
    pngImg.parse(stripBuffer, (err: Error | null, data: any) => {
      if (err) reject(err);
      else resolve(data);
    });
  });

  const newHeight = Math.max(1, img.height - removeRows);
  const cropped = new PNG({ width: img.width, height: newHeight, bitDepth: 8, colorType: 6 });
  const bytesPerRow = img.width * 4;

  // Copy rows starting from `removeRows` onwards.
  for (let y = 0; y < newHeight; y += 1) {
    const srcStart = (removeRows + y) * bytesPerRow;
    const srcEnd = srcStart + bytesPerRow;
    const dstStart = y * bytesPerRow;
    cropped.data.set(img.data.slice(srcStart, srcEnd), dstStart);
  }

  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    cropped
      .pack()
      .on('data', (chunk: Buffer) => chunks.push(chunk))
      .on('end', () => resolve(Buffer.concat(chunks)))
      .on('error', reject);
  });
}

async function stitchAndSave(strips: Strip[], viewportWidth: number, dir: string): Promise<void> {
  // Try to use pngjs for proper pixel-level stitching.
  let PNG: any;
  try {
    PNG = require('pngjs').PNG;
  } catch {
    log('⚠️  pngjs not found — saving strips individually only (run: npm install pngjs).');
    return;
  }

  // Calculate overlaps based on scroll positions and viewport height.
  log('Calculating overlaps based on scroll positions and visual inspection...');
  const dedupedStrips: { buffer: Buffer; rows: number; index: number; scrollTop: number }[] = [];
  let viewportHeight = 0; // Will be determined from first strip

  for (let i = 0; i < strips.length; i += 1) {
    let stripBuffer = strips[i].buffer;
    const scrollTop = strips[i].scrollTop;
    const rows = strips[i].rows;

    // Determine viewport height from first strip (should be consistent).
    if (i === 0 && viewportHeight === 0) {
      viewportHeight = rows;
      log(`  Viewport height: ${viewportHeight}px`);
    }

    // Calculate overlap with previous strip based on scroll positions.
    if (i > 0) {
      const prevScrollTop = dedupedStrips[i - 1].scrollTop;
      const prevRows = dedupedStrips[i - 1].rows;

      // Overlap in viewport coordinates.
      let overlapViewport = Math.max(0, prevScrollTop + prevRows - scrollTop);

      // Get the pixel scale from the previous strip's PNG.
      const prevImg = await new Promise<any>((resolve, reject) => {
        const img = new PNG();
        img.parse(dedupedStrips[i - 1].buffer, (err: Error | null, data: any) => {
          if (err) reject(err);
          else resolve(data);
        });
      });

      const pixelScale = prevImg.width / viewportWidth;
      let overlapPixels = Math.round(overlapViewport * pixelScale);

      const currImg = await new Promise<any>((resolve, reject) => {
        const img = new PNG();
        img.parse(stripBuffer, (err: Error | null, data: any) => {
          if (err) reject(err);
          else resolve(data);
        });
      });

      if (prevImg.width === currImg.width) {
        const visualOverlap = await findVisualOverlapAtBoundary(prevImg, currImg);
        if (visualOverlap.similarity >= 0.95 && visualOverlap.rows > overlapPixels) {
          overlapPixels = visualOverlap.rows;
          overlapViewport = Math.round(overlapPixels / pixelScale);
          log(
            `  Strip ${i + 1}: Visual overlap ${visualOverlap.rows}px at similarity ${visualOverlap.similarity.toFixed(3)} is larger than scroll overlap. Using visual alignment.`,
          );
        }
      }

      if (overlapPixels > 0) {
        log(
          `  Strip ${i + 1}: Scroll overlap ${overlapViewport}px (viewport) = ${overlapPixels}px (image). Removing...`,
        );
        stripBuffer = await removeOverlapFromStrip(stripBuffer, overlapPixels);

        const originalSize = strips[i].buffer.length;
        const newSize = stripBuffer.length;
        log(
          `    Original: ${originalSize} bytes → After dedup: ${newSize} bytes (reduced by ${originalSize - newSize} bytes)`,
        );
      }
    }

    dedupedStrips.push({
      buffer: stripBuffer,
      rows,
      index: strips[i].index,
      scrollTop,
    });
  }

  // Parse all strip buffers in parallel.
  const parsed: { img: any; rows: number; index: number }[] = await Promise.all(
    dedupedStrips.map(
      ({ buffer, rows, index }) =>
        new Promise<{ img: any; rows: number; index: number }>((resolve, reject) => {
          const img = new PNG();
          img.parse(buffer, (err: Error | null, data: any) => {
            if (err) reject(err);
            else resolve({ img: data, rows, index });
          });
        }),
    ),
  );

  // Get actual image width from the first strip (all should be identical).
  const width = parsed.length > 0 ? parsed[0].img.width : viewportWidth;
  
  // Validate dimensions: all strips should have the same width.
  for (const { img, index } of parsed) {
    const stripWidth = img.width;
    if (stripWidth !== width) {
      log(`⚠️  Strip ${index + 1} has width ${stripWidth}px but expected ${width}px. Adjusting...`);
    }
  }

  // Use FULL HEIGHT of all strips (includes device pixel ratio scaling)
  const totalRows  = parsed.reduce((sum, { img }) => sum + img.height, 0);
  log(`Concatenating ${parsed.length} strip(s) vertically → ${width}×${totalRows}px composite`);

  // Create output PNG with correct dimensions and allocate data buffer.
  const out = new PNG({ width, height: totalRows, bitDepth: 8, colorType: 6 });
  // Ensure data buffer is allocated and sized correctly.
  if (!out.data || out.data.length !== width * totalRows * 4) {
    out.data = Buffer.alloc(width * totalRows * 4);
  }
  const BPR = width * 4; // bytes per row (RGBA)

  let dstRow = 0;
  for (const { img, rows, index } of parsed) {
    const srcBPR = img.width * 4; // source bytes per row (may differ if strip width differs)
    
    // Copy the FULL HEIGHT of the captured PNG, not just the calculated viewport rows.
    // The PNG is much larger due to device pixel ratio scaling (e.g., 2282px actual vs 789px viewport).
    const fullHeight = img.height;
    
    for (let y = 0; y < fullHeight; y += 1) {
      const srcStart = y * srcBPR;
      const srcEnd   = srcStart + Math.min(BPR, srcBPR); // don't exceed src row length
      const src = (img.data as Uint8Array).slice(srcStart, srcEnd);
      
      const dstStart = (dstRow + y) * BPR;
      out.data.set(src, dstStart);
      
      // If src row is shorter than expected, zero-pad the rest.
      if (src.length < BPR) {
        out.data.fill(0, dstStart + src.length, dstStart + BPR);
      }
    }
    
    log(`  [strip ${index + 1}] Concatenated ${fullHeight} rows to composite (${fullHeight * BPR} bytes)`);
    dstRow += fullHeight;
  }
  log(`✓ All ${parsed.length} strips concatenated vertically into single image`);

  const fullPageFile = path.join(dir, 'full-page.png');
  await new Promise<void>((resolve, reject) => {
    const chunks: Buffer[] = [];
    out
      .pack()
      .on('data', (c: Buffer) => chunks.push(c))
      .on('end', () => {
        fs.writeFileSync(fullPageFile, Buffer.concat(chunks));
        log(`Full-page composite saved → ${fullPageFile} ✓`);
        log(`Final composite: ${out.width}×${out.height}px (${out.data.length} bytes)`);
        resolve();
      })
      .on('error', reject);
  });
}

// ── Utilities ─────────────────────────────────────────────────────────────────

function log(msg: string): void {
  console.log(`[${new Date().toISOString()}] ${msg}`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
