/**
 * visual-validation-lt-android.spec.ts
 *
 * Runs visual validation tests on a LambdaTest real Android device.
 * All configuration is read from environment variables — no hardcoded
 * credentials, device names, or URLs.
 *
 * Required env vars (set by backend env_service):
 *   LT_USERNAME, LT_ACCESS_KEY, LT_DEVICE_NAME, LT_PLATFORM_VERSION,
 *   BASE_URL, RUN_ID
 *
 * Optional env vars:
 *   HTTP_AUTH_USERNAME, HTTP_AUTH_PASSWORD
 */

import { test, expect, type TestInfo } from "@playwright/test";
import { _android } from "playwright";
import { ElementSnapshot, ValidationTextTarget } from "../src/pages/GenericPage";
import { ProductPage as AppPage } from "../src/pages/ProductPage";
import { info } from "../src/config/logger";
import * as fs from "fs";
import * as path from "path";
import type { AndroidDevice, BrowserContext, Page } from "playwright";

// ---------------------------------------------------------------------------
// Validate required environment variables
// ---------------------------------------------------------------------------
const LT_USERNAME = process.env.LT_USERNAME;
const LT_ACCESS_KEY = process.env.LT_ACCESS_KEY;
const LT_DEVICE_NAME = process.env.LT_DEVICE_NAME || "Galaxy S25";
const LT_PLATFORM_VERSION = process.env.LT_PLATFORM_VERSION || "15";
const BASE_URL = process.env.BASE_URL;
const RUN_ID = process.env.RUN_ID || "unknown";

if (!LT_USERNAME || !LT_ACCESS_KEY) {
  throw new Error(
    "LT_USERNAME and LT_ACCESS_KEY env vars are required for cloud device testing.",
  );
}
if (!BASE_URL) {
  throw new Error("BASE_URL env var is required.");
}

// Build target URL with optional HTTP Basic Auth
const HTTP_AUTH_USER = process.env.HTTP_AUTH_USERNAME;
const HTTP_AUTH_PASS = process.env.HTTP_AUTH_PASSWORD || "";
let TARGET_URL = BASE_URL;
if (HTTP_AUTH_USER) {
  const urlObj = new URL(BASE_URL);
  urlObj.username = HTTP_AUTH_USER;
  urlObj.password = HTTP_AUTH_PASS;
  TARGET_URL = urlObj.toString();
}

// Cookie domain for pre-setting consent cookies
function extractCookieDomain(url: string): string {
  try {
    const hostname = new URL(url).hostname.replace(/^www\./, "");
    return `.${hostname}`;
  } catch {
    return ".localhost";
  }
}
const COOKIE_DOMAIN = extractCookieDomain(BASE_URL);

// ---------------------------------------------------------------------------
// LambdaTest capabilities
// ---------------------------------------------------------------------------
const LT_CAPABILITIES = {
  "LT:Options": {
    platformName: "android",
    deviceName: LT_DEVICE_NAME,
    platformVersion: LT_PLATFORM_VERSION,
    isRealMobile: true,
    build: `Figma Visual Validation — ${RUN_ID}`,
    name: `Visual Validation Android — ${LT_DEVICE_NAME}`,
    user: LT_USERNAME,
    accessKey: LT_ACCESS_KEY,
    network: true,
    video: true,
    console: true,
    projectName: "Design Comparison Agent",
  },
};

const LT_WSS_ENDPOINT = `wss://cdp.lambdatest.com/playwright?capabilities=${encodeURIComponent(
  JSON.stringify(LT_CAPABILITIES),
)}`;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
interface LTSession {
  device: AndroidDevice;
  context: BrowserContext;
  page: Page;
}

interface AttributeComparison {
  element: string;
  field: string;
  expected: string | number | null;
  actual: string | number | null;
  status: "pass" | "fail";
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function buildTargets(): ValidationTextTarget[] {
  return AppPage.loadValidationTextTargets();
}

async function waitForPageReady(page: Page): Promise<void> {
  try {
    await page
      .locator("body")
      .waitFor({ state: "visible", timeout: 45000 });
    await page
      .waitForLoadState("domcontentloaded", { timeout: 45000 })
      .catch(() => {});
    try {
      await page.waitForLoadState("networkidle", { timeout: 15000 });
    } catch {
      // networkidle timeout is acceptable on slow mobile connections
    }
    await page.evaluate(async (): Promise<void> => {
      const allImages: HTMLImageElement[] = Array.from(document.images);
      if (allImages.length > 0) {
        await Promise.race([
          Promise.all(
            allImages.map(
              (image) =>
                new Promise<void>((resolve) => {
                  if (image.complete) {
                    resolve();
                  } else {
                    image.addEventListener("load", () => resolve(), {
                      once: true,
                    });
                    image.addEventListener("error", () => resolve(), {
                      once: true,
                    });
                  }
                }),
            ),
          ),
          new Promise<void>((resolve) => setTimeout(resolve, 10000)),
        ]);
      }
    });
    await page.waitForTimeout(3000);
    await page.evaluate(
      (): Promise<void> =>
        new Promise<void>((resolve) => {
          if (document.readyState === "complete") {
            resolve();
          } else {
            window.addEventListener("load", () => resolve(), { once: true });
            setTimeout(resolve, 5000);
          }
        }),
    );
    info("Page fully loaded and ready");
  } catch {
    info("Page readiness wait completed with fallback timing");
  }
}

async function setLTStatus(
  page: Page,
  status: "passed" | "failed",
  remark: string,
): Promise<void> {
  await page
    .evaluate(
      (_: unknown) => {},
      `lambdatest_action: ${JSON.stringify({
        action: "setTestStatus",
        arguments: { status, remark },
      })}`,
    )
    .catch(() => {});
}

async function createLTSession(): Promise<LTSession> {
  info(
    `Connecting to LambdaTest — ${LT_DEVICE_NAME} / Android ${LT_PLATFORM_VERSION}...`,
  );
  const device: AndroidDevice = await _android.connect(LT_WSS_ENDPOINT);
  info(`Connected — model: ${device.model()}, serial: ${device.serial()}`);

  info("Force stopping Chrome...");
  await device.shell("am force-stop com.android.chrome");

  info("Launching browser context...");
  const context: BrowserContext = await device.launchBrowser();
  const page: Page = await context.newPage();

  info("LambdaTest real device session ready");
  return { device, context, page };
}

/**
 * Apply the same cookie/popup/region handling as the desktop fixture:
 * 1. Block OneTrust and consent vendor scripts at the network level
 * 2. Pre-set consent + country/region cookies on the context
 * 3. Inject init script to hide overlay elements and set storage flags
 */
async function prepareContextForOverlays(
  context: BrowserContext,
): Promise<void> {
  // Layer 1: Block consent scripts at network level
  await context.route(
    /cdn\.cookielaw\.org|onetrust\.com|optanon|cookielaw/i,
    (route) => route.abort("blockedbyclient"),
  );
  await context.route(
    /cookieconsent|cookie-consent|cookie-banner|consent-manager|cookiepro/i,
    (route) => {
      if (route.request().resourceType() === "script") {
        route.abort("blockedbyclient");
      } else {
        route.continue();
      }
    },
  );

  // Layer 2: Pre-set cookies — consent + country/region selection
  const cookieBase = {
    domain: COOKIE_DOMAIN,
    path: "/",
    sameSite: "Lax" as const,
    secure: true,
    httpOnly: false,
  };
  await context.addCookies([
    { ...cookieBase, name: "OptanonConsent", value: "isGeoEnabled=1&datestamp=" + new Date().toISOString() + "&version=202501&groups=C0001:1%7CC0002:1%7CC0003:1%7CC0004:1" },
    { ...cookieBase, name: "OptanonAlertBoxClosed", value: new Date().toISOString() },
    { ...cookieBase, name: "cookieconsent", value: "necessary%7Cfunctional%7Canalytical%7Cmarketing" },
    { ...cookieBase, name: "countryCode", value: "IN" },
    { ...cookieBase, name: "selectedLocale", value: "in/en" },
    { ...cookieBase, name: "MK_COUNTRY_SELECTED", value: "true" },
    { ...cookieBase, name: "geo_country", value: "IN" },
    { ...cookieBase, name: "country_selected", value: "true" },
    { ...cookieBase, name: "region_selected", value: "true" },
    { ...cookieBase, name: "locale", value: "en_IN" },
    { ...cookieBase, name: "shipping_country", value: "IN" },
    { ...cookieBase, name: "store_selector_dismissed", value: "true" },
  ]);

  // Layer 3: Inject init script — storage flags + CSS overlay hiding
  await context.addInitScript(() => {
    localStorage.setItem("OptanonConsent", "isGeoEnabled=1");
    localStorage.setItem("OptanonAlertBoxClosed", "true");
    localStorage.setItem("cookieconsent", "necessary|functional|analytical|marketing");
    localStorage.setItem("countrySelected", "true");
    localStorage.setItem("MK_COUNTRY_SELECTED", "true");
    localStorage.setItem("selectedLocale", "in/en");
    localStorage.setItem("countryCode", "IN");
    localStorage.setItem("geo_country", "IN");
    localStorage.setItem("region_selected", "true");
    localStorage.setItem("country_selected", "true");
    localStorage.setItem("store_selector_dismissed", "true");
    localStorage.setItem("locale", "en_IN");
    localStorage.setItem("shipping_country", "IN");
    sessionStorage.setItem("countrySelected", "true");
    sessionStorage.setItem("region_selected", "true");
    sessionStorage.setItem("geo_popup_dismissed", "true");
    sessionStorage.setItem("store_selector_dismissed", "true");

    const hideOverlays = () => {
      const selectors = [
        "#onetrust-banner-sdk", "#onetrust-consent-sdk", ".onetrust-pcm-container",
        ".cookie-banner", ".cookie-consent", '[data-testid="cookie-banner"]',
        ".cookie-notice", ".consent-banner",
        '[class*="countrySelector"]', '[class*="CountrySelector"]',
        '[class*="country-selector"]', '[class*="country-modal"]',
        '[class*="region-selector"]', '[class*="region-modal"]',
        '[class*="geo-redirect"]', '[class*="locale-selector"]',
        '[class*="ship-to-modal"]', '[class*="shipTo"]',
        '[data-testid="country-modal"]', '[data-testid="region-modal"]',
        ".modal--country", ".modal--region",
      ];
      selectors.forEach((sel) => {
        document.querySelectorAll(sel).forEach((el) => {
          (el as HTMLElement).style.display = "none";
          (el as HTMLElement).style.visibility = "hidden";
        });
      });
      document.querySelectorAll(
        '[role="dialog"], .modal, [class*="overlay"], [class*="popup"], [class*="Modal"], [class*="drawer"]'
      ).forEach((el) => {
        const h = el as HTMLElement;
        const s = window.getComputedStyle(h);
        if (s.display === "none" || s.visibility === "hidden") return;
        const t = (h.innerText || "").toLowerCase();
        if (
          t.includes("select your country") || t.includes("choose your country") ||
          t.includes("ship to") || t.includes("deliver to") ||
          t.includes("shopping from") || t.includes("we noticed you")
        ) {
          h.style.display = "none";
          document.body.style.overflow = "";
          document.documentElement.style.overflow = "";
        }
      });
      document.querySelectorAll('.modal-backdrop, [class*="backdrop"], [class*="Backdrop"]').forEach((el) => {
        if (window.getComputedStyle(el as HTMLElement).display !== "none") {
          (el as HTMLElement).style.display = "none";
        }
      });
    };
    hideOverlays();
    window.addEventListener("load", hideOverlays);
    window.addEventListener("DOMContentLoaded", hideOverlays);
    const iv = setInterval(hideOverlays, 500);
    setTimeout(() => clearInterval(iv), 10000);
  });

  info("Context prepared: consent scripts blocked, cookies set, overlay hiding injected");
}

/**
 * Capture a full-page screenshot on a real device by scrolling in viewport-
 * height increments and stitching the tiles via the browser's Canvas API.
 *
 * Why: fullPage:true and CDP captureBeyondViewport both produce tiled/
 * repeated images on LambdaTest real Android devices. Manual scroll-and-
 * stitch is the only reliable approach.
 *
 * Steps:
 *  1. Neutralise fixed/sticky headers so they don't appear in every tile
 *  2. Scroll + viewport screenshot at each position → Buffer[]
 *  3. Serve tiles via page.route() (avoids CDP message size limits)
 *  4. Stitch in-browser on a <canvas> → export PNG base64
 */
async function captureFullPageByScrolling(page: Page): Promise<Buffer> {
  // Lock horizontal overflow only — do NOT hide fixed/sticky elements.
  // Instead we measure their height and crop the overlap during stitching.
  await page.addStyleTag({
    content: `html, body { overflow-x: hidden !important; max-width: 100vw !important; }`,
  });

  // Measure combined height of fixed/sticky elements at the top of the viewport
  // (e.g. header bars) so we can crop them from tiles 2+ during stitching.
  const stickyTopHeight = await page.evaluate(() => {
    let maxBottom = 0;
    document.querySelectorAll("*").forEach((el) => {
      const s = window.getComputedStyle(el);
      if (s.position === "fixed" || s.position === "sticky") {
        const rect = el.getBoundingClientRect();
        // Only count elements pinned near the top of the viewport
        if (rect.top < 100 && rect.height > 0 && rect.height < 200) {
          maxBottom = Math.max(maxBottom, rect.bottom);
        }
      }
    });
    return Math.ceil(maxBottom);
  });
  info(`Sticky header height: ${stickyTopHeight}px`);

  // Slowly scroll through the entire page to trigger ALL lazy-loaded images,
  // then scroll back to top and wait for everything to render.
  const preScrollHeight = await page.evaluate(() =>
    Math.max(document.body.scrollHeight, document.documentElement.scrollHeight),
  );
  const preVpHeight = await page.evaluate(() => window.innerHeight);
  for (let sy = 0; sy < preScrollHeight; sy += preVpHeight) {
    await page.evaluate((y) => window.scrollTo(0, y), sy);
    await page.waitForTimeout(500);
  }
  // Pause at the bottom for any final lazy loads
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(1500);

  // Scroll back to top
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(1500);

  // Wait for all images to finish loading
  await page.evaluate(async () => {
    const imgs = Array.from(document.images);
    await Promise.race([
      Promise.all(
        imgs.map(
          (img) =>
            new Promise<void>((resolve) => {
              if (img.complete) return resolve();
              img.addEventListener("load", () => resolve(), { once: true });
              img.addEventListener("error", () => resolve(), { once: true });
            }),
        ),
      ),
      new Promise<void>((resolve) => setTimeout(resolve, 5000)),
    ]);
  });
  await page.waitForTimeout(1000);

  const dims = await page.evaluate(() => ({
    scrollHeight: Math.max(
      document.body.scrollHeight,
      document.documentElement.scrollHeight,
    ),
    viewportHeight: window.innerHeight,
    viewportWidth: window.innerWidth,
  }));
  info(
    `Scroll-stitch: ${dims.viewportWidth}x${dims.scrollHeight} (vp ${dims.viewportHeight})`,
  );

  // Capture viewport tiles. Scroll by (viewportHeight - stickyTopHeight) so
  // consecutive tiles overlap by exactly the header height. During stitching
  // we crop the sticky header from tiles 1+ to produce a clean full-page image.
  const step = dims.viewportHeight - stickyTopHeight;
  const tiles: Buffer[] = [];
  const scrollPositions: number[] = [];
  let y = 0;
  while (y < dims.scrollHeight) {
    await page.evaluate((scrollY) => window.scrollTo(0, scrollY), y);
    await page.waitForTimeout(400);
    const actualY = await page.evaluate(() => window.scrollY);
    tiles.push(await page.screenshot({ fullPage: false }));
    scrollPositions.push(actualY);
    y += step;
  }
  info(`Captured ${tiles.length} viewport tiles (step=${step}, stickyH=${stickyTopHeight})`);

  // Serve tiles via page.route()
  const STITCH_HOST = "http://stitch-tiles.local";
  for (let i = 0; i < tiles.length; i++) {
    const buf = tiles[i];
    await page.route(`${STITCH_HOST}/tile-${i}.png`, async (route) => {
      await route.fulfill({ contentType: "image/png", body: buf });
    });
  }
  await page.route(`${STITCH_HOST}/`, async (route) => {
    await route.fulfill({
      contentType: "text/html",
      body: "<html><body></body></html>",
    });
  });
  await page.goto(`${STITCH_HOST}/`, { waitUntil: "load" });

  // Stitch on Canvas — crop the sticky header from tiles 1+ so the header
  // appears only once (from tile 0) and the rest of the content flows cleanly.
  const stitchedBase64 = await page.evaluate(
    async ({
      count,
      scrollPositionsCSS,
      totalScrollHeight,
      vpHeight,
      stickyH,
      host,
    }: {
      count: number;
      scrollPositionsCSS: number[];
      totalScrollHeight: number;
      vpHeight: number;
      stickyH: number;
      host: string;
    }) => {
      const imgs: HTMLImageElement[] = [];
      for (let i = 0; i < count; i++) {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const im = new Image();
          im.onload = () => resolve(im);
          im.onerror = () => reject(new Error(`tile ${i} failed`));
          im.src = `${host}/tile-${i}.png`;
        });
        imgs.push(img);
      }

      const tilePixelW = imgs[0].naturalWidth;
      const tilePixelH = imgs[0].naturalHeight;
      const dpr = tilePixelH / vpHeight;
      const stickyPixelH = Math.round(stickyH * dpr);
      const totalPixelH = Math.round(totalScrollHeight * dpr);

      const canvas = document.createElement("canvas");
      canvas.width = tilePixelW;
      canvas.height = totalPixelH;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, tilePixelW, totalPixelH);

      for (let i = 0; i < imgs.length; i++) {
        if (i === 0) {
          // First tile: draw the full viewport including the header
          const drawH = Math.min(tilePixelH, totalPixelH);
          ctx.drawImage(imgs[i], 0, 0, tilePixelW, drawH, 0, 0, tilePixelW, drawH);
        } else {
          // Subsequent tiles: crop off the sticky header area at the top.
          // The source starts at stickyPixelH (skip the repeated header).
          // The destination is at scrollPosition + stickyH (where new content starts).
          const srcY = stickyPixelH;
          const srcH = tilePixelH - stickyPixelH;
          const dstY = Math.round((scrollPositionsCSS[i] + stickyH) * dpr);
          const remaining = totalPixelH - dstY;
          const drawH = Math.min(srcH, remaining);
          if (drawH > 0) {
            ctx.drawImage(
              imgs[i],
              0, srcY, tilePixelW, drawH,
              0, dstY, tilePixelW, drawH,
            );
          }
        }
      }

      return canvas.toDataURL("image/png").split(",")[1];
    },
    {
      count: tiles.length,
      scrollPositionsCSS: scrollPositions,
      totalScrollHeight: dims.scrollHeight,
      vpHeight: dims.viewportHeight,
      stickyH: stickyTopHeight,
      host: STITCH_HOST,
    },
  );

  info("Canvas stitch complete");
  return Buffer.from(stitchedBase64, "base64");
}

async function disposeLTSession(session: LTSession | null): Promise<void> {
  if (!session) return;
  await session.page.close().catch(() => {});
  await session.context.close().catch(() => {});
  await session.device.close().catch(() => {});
  info("LambdaTest session cleaned up");
}

async function captureHighlightedScreenshot(
  page: Page,
  snapshot: ElementSnapshot | null,
  label: string,
  status: "pass" | "fail" = "fail",
): Promise<Buffer | null> {
  const color = status === "fail" ? "#e53e3e" : "#16a34a";
  const bgColor =
    status === "fail" ? "rgba(229,62,62,0.08)" : "rgba(22,163,74,0.08)";
  if (!snapshot) return null;
  try {
    await page.evaluate(
      ({ x, y, w, h }) => {
        window.scrollTo({
          top: Math.max(0, y - window.innerHeight / 2 + h / 2),
          behavior: "instant",
        });
      },
      { x: snapshot.x, y: snapshot.y, w: snapshot.width, h: snapshot.height },
    );
    await page.waitForTimeout(200);

    await page.evaluate(
      ({ x, y, w, h, lbl, clr, bg }) => {
        const scrollY = window.scrollY;
        const viewportY = y - scrollY;
        const overlay = document.createElement("div");
        overlay.id = "__visual_highlight__";
        overlay.style.cssText = [
          "position:fixed",
          `left:${x}px`,
          `top:${viewportY}px`,
          `width:${w}px`,
          `height:${h}px`,
          `border:3px solid ${clr}`,
          `background:${bg}`,
          "z-index:2147483647",
          "pointer-events:none",
          "border-radius:4px",
        ].join(";");
        const tag = document.createElement("div");
        tag.textContent = lbl;
        tag.style.cssText = [
          "position:absolute",
          "top:-26px",
          "left:0",
          `background:${clr}`,
          "color:#fff",
          "font:bold 11px/1 sans-serif",
          "padding:3px 8px",
          "border-radius:3px 3px 0 0",
          "white-space:nowrap",
        ].join(";");
        overlay.appendChild(tag);
        document.body.appendChild(overlay);
      },
      {
        x: snapshot.x,
        y: snapshot.y,
        w: snapshot.width,
        h: snapshot.height,
        lbl: label,
        clr: color,
        bg: bgColor,
      },
    );

    const screenshot = await page.screenshot({ fullPage: false });

    await page.evaluate(() => {
      const el = document.getElementById("__visual_highlight__");
      if (el) el.remove();
    });

    return screenshot;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------
test.describe(
  `Page Validation on LambdaTest (${LT_DEVICE_NAME} / Android ${LT_PLATFORM_VERSION})`,
  () => {
    test.setTimeout(600_000);
    // Traces can't be replayed on real devices — disable to avoid
    // broken trace viewer links in the HTML report.
    test.use({ trace: "off" });

    let appPage: AppPage;
    let page: Page;
    let session: LTSession | null = null;

    test.beforeEach(async () => {
      session = await createLTSession();
      page = session.page;
      appPage = new AppPage(page);

      // Apply the same cookie/popup/region handling as the desktop fixture
      await prepareContextForOverlays(session.context);

      await page.goto(TARGET_URL, { waitUntil: "commit", timeout: 60000 });
      await waitForPageReady(page);

      // Active dismissal as defensive fallback (same as BasePage.navigate)
      await appPage.acceptCookies().catch(() => {});
      await appPage.dismissLoginPopup().catch(() => {});
      await appPage.dismissRegionPopup().catch(() => {});
    });

    test.afterEach(async () => {
      await disposeLTSession(session);
      session = null;
    });

    // -----------------------------------------------------------------------
    // Test 1 — UI element attribute validation
    // -----------------------------------------------------------------------
    test("should verify all UI element attributes on real device", async (
      {},
      testInfo: TestInfo,
    ) => {
      info("Test 1: UI element attributes verification on LambdaTest real device");

      await page.evaluate(() =>
        window.scrollTo({ top: 0, left: 0, behavior: "instant" }),
      );
      await page.waitForTimeout(500);

      const targets = buildTargets();
      const allComparisons: AttributeComparison[] = [];
      const targetResults: Array<{
        target: ValidationTextTarget;
        actualElement: ElementSnapshot | null;
        hasFail: boolean;
      }> = [];

      for (const target of targets) {
        await page.evaluate(() =>
          window.scrollTo({ top: 0, left: 0, behavior: "instant" }),
        );
        await page.waitForTimeout(200);

        const locator = appPage.resolveFigmaTextLocator(target);
        const actualElement = await appPage.captureSnapshotForLocator(locator);

        if (!actualElement) {
          allComparisons.push({
            element: target.name,
            field: "presence",
            expected: "visible",
            actual: "not found or hidden",
            status: "fail",
          });
          targetResults.push({ target, actualElement: null, hasFail: true });
          continue;
        }

        let actualText = actualElement.text;
        let textMatch = true;
        try {
          await expect(locator.first()).toHaveText(target.text, {
            useInnerText: true,
            timeout: 2500,
          });
        } catch {
          textMatch = false;
          actualText =
            (await locator
              .first()
              .innerText()
              .catch(async () => await locator.first().textContent())) ||
            actualElement.text;
        }

        const tagMatch = actualElement.tag === target.expectedTag;
        const widthValid = actualElement.width > 0;
        const heightValid = actualElement.height > 0;

        allComparisons.push({
          element: target.name,
          field: "text",
          expected: target.text,
          actual: actualText,
          status: textMatch ? "pass" : "fail",
        });
        allComparisons.push({
          element: target.name,
          field: "tag",
          expected: target.expectedTag,
          actual: actualElement.tag,
          status: tagMatch ? "pass" : "fail",
        });
        allComparisons.push({
          element: target.name,
          field: "width",
          expected: "> 0",
          actual: actualElement.width.toFixed(2),
          status: widthValid ? "pass" : "fail",
        });
        allComparisons.push({
          element: target.name,
          field: "height",
          expected: "> 0",
          actual: actualElement.height.toFixed(2),
          status: heightValid ? "pass" : "fail",
        });

        targetResults.push({
          target,
          actualElement,
          hasFail: !(textMatch && tagMatch && widthValid && heightValid),
        });

        info(
          `  ${target.name}: tag=${actualElement.tag}, width=${actualElement.width.toFixed(0)}px, height=${actualElement.height.toFixed(0)}px`,
        );
      }

      for (const { target, actualElement, hasFail } of targetResults) {
        if (!actualElement) continue;

        const highlightBuf = await captureHighlightedScreenshot(
          page,
          actualElement,
          target.name,
          hasFail ? "fail" : "pass",
        );

        if (highlightBuf) {
          await testInfo.attach(
            `element-highlight-${hasFail ? "FAIL" : "PASS"}-${target.name}`,
            { body: highlightBuf, contentType: "image/png" },
          );
        }
      }

      await testInfo.attach("attribute-comparisons", {
        body: JSON.stringify(allComparisons, null, 2),
        contentType: "application/json",
      });

      const presenceFailures = allComparisons.filter(
        (c) => c.status === "fail" && c.field === "presence",
      );
      const contentFailures = allComparisons.filter(
        (c) => c.status === "fail" && c.field !== "presence",
      );
      const allFailures = allComparisons.filter((c) => c.status === "fail");

      if (presenceFailures.length > 0) {
        info(
          `${presenceFailures.length} Figma element(s) NOT FOUND on live page:\n` +
            presenceFailures.map((f) => `     - ${f.element}`).join("\n"),
        );
      }
      if (contentFailures.length > 0) {
        info(
          `${contentFailures.length} element(s) found but content/dimension MISMATCH:\n` +
            contentFailures
              .map(
                (f) =>
                  `     - ${f.element} [${f.field}] expected="${f.expected}" actual="${f.actual}"`,
              )
              .join("\n"),
        );
      }

      const foundCount = targets.length - presenceFailures.length;
      info(
        `UI element check: ${foundCount}/${targets.length} found, ` +
          `${presenceFailures.length} missing, ${contentFailures.length} content mismatches`,
      );

      if (allFailures.length > 0) {
        await setLTStatus(
          page,
          "failed",
          `${allFailures.length} validation failures`,
        );
      } else {
        await setLTStatus(
          page,
          "passed",
          `All ${targets.length} element checks passed`,
        );
      }

      // Hard-fail on any presence or content mismatch
      expect(allFailures).toEqual([]);
    });

    // -----------------------------------------------------------------------
    // Test 2 — Visual / pixel comparison against Figma baseline
    // -----------------------------------------------------------------------
    test("should verify visual image comparison on real device", async (
      {},
      testInfo: TestInfo,
    ) => {
      info(
        "Test 2: Visual image comparison on LambdaTest real device — Figma design vs live page",
      );

      const figmaBaselinePath = path.join(
        __dirname,
        "..",
        "baseline",
        "figma-page-baseline.png",
      );

      if (!fs.existsSync(figmaBaselinePath)) {
        info(
          `Figma baseline not found at ${figmaBaselinePath} — skipping visual comparison`,
        );
        testInfo.annotations.push({
          type: "warning",
          description: `Figma baseline missing: ${figmaBaselinePath}`,
        });
        return;
      }

      // Step 1: Capture live page full-page screenshot via scroll-and-stitch.
      await page.evaluate(() =>
        window.scrollTo({ top: 0, left: 0, behavior: "instant" }),
      );
      await page.waitForTimeout(400);
      await page.addStyleTag({
        content: `
          * { animation: none !important; transition: none !important; }
          ::-webkit-scrollbar { display: none !important; width: 0 !important; }
          html { scrollbar-width: none !important; -ms-overflow-style: none !important; }
        `,
      });
      await page.waitForTimeout(800);

      info("Capturing live full page via scroll-and-stitch...");
      const liveBuffer = await captureFullPageByScrolling(page);
      info(`Live page stitched screenshot: ${liveBuffer.length} bytes`);

      // Step 2: Resize the Figma PNG to match the live screenshot pixel width.
      // Figma exports at scale=2.0 (e.g. 720px for 360px viewport) but the
      // device captures at its native DPR (e.g. 3x = 1080px). Matching widths
      // ensures the Playwright report shows a proper side-by-side comparison.
      const figmaBuffer = fs.readFileSync(figmaBaselinePath);

      // Serve both images via page.route, resize Figma on canvas to match actual width
      const RESIZE_HOST = "http://resize-figma.local";
      await page.route(`${RESIZE_HOST}/figma.png`, async (route) => {
        await route.fulfill({ contentType: "image/png", body: figmaBuffer });
      });
      await page.route(`${RESIZE_HOST}/actual.png`, async (route) => {
        await route.fulfill({ contentType: "image/png", body: liveBuffer });
      });
      await page.route(`${RESIZE_HOST}/`, async (route) => {
        await route.fulfill({
          contentType: "text/html",
          body: "<html><body></body></html>",
        });
      });
      // Navigate to the resize host (stitch already navigated away from the live page)
      await page.goto(`${RESIZE_HOST}/`, { waitUntil: "load" });

      const resizedFigmaBase64 = await page.evaluate(
        async (host: string) => {
          // Load both images to get dimensions
          const loadImg = (src: string) =>
            new Promise<HTMLImageElement>((resolve, reject) => {
              const img = new Image();
              img.onload = () => resolve(img);
              img.onerror = reject;
              img.src = src;
            });

          const [figmaImg, actualImg] = await Promise.all([
            loadImg(`${host}/figma.png`),
            loadImg(`${host}/actual.png`),
          ]);

          // Resize Figma to match actual width, scale height proportionally
          const targetW = actualImg.naturalWidth;
          const scale = targetW / figmaImg.naturalWidth;
          const targetH = Math.round(figmaImg.naturalHeight * scale);

          const canvas = document.createElement("canvas");
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext("2d")!;
          ctx.drawImage(figmaImg, 0, 0, targetW, targetH);

          return canvas.toDataURL("image/png").split(",")[1];
        },
        RESIZE_HOST,
      );
      const resizedFigmaBuffer = Buffer.from(resizedFigmaBase64, "base64");
      info(
        `Figma resized to match device DPR: ${figmaBuffer.length} → ${resizedFigmaBuffer.length} bytes`,
      );

      info(
        `Comparison: expected=${resizedFigmaBuffer.length} bytes, actual=${liveBuffer.length} bytes`,
      );

      // Write resized Figma as the snapshot baseline. toMatchSnapshot
      // generates the expected/actual/diff in the Playwright HTML report.
      const snapshotDir = path.join(
        __dirname,
        "visual-validation-lt-android.spec.ts-snapshots",
      );
      fs.mkdirSync(snapshotDir, { recursive: true });
      const platform =
        process.platform === "win32"
          ? "win32"
          : process.platform === "darwin"
            ? "darwin"
            : "linux";
      const snapshotFile = path.join(
        snapshotDir,
        `product-page-viewport-${testInfo.project.name}-${platform}.png`,
      );
      fs.writeFileSync(snapshotFile, resizedFigmaBuffer);

      await setLTStatus(
        page,
        "failed",
        "Visual comparison: Figma design differs from live site",
      );
      expect(liveBuffer).toMatchSnapshot("product-page-viewport.png");
    });
  },
);
