/**
 * visual-validation-lt-ios.spec.ts
 *
 * Runs visual validation tests on a LambdaTest real iOS device using WebKit.
 * All configuration is read from environment variables — no hardcoded
 * credentials, device names, or URLs.
 *
 * Key difference from the Android spec:
 *   - Uses webkit.connect() instead of _android.connect()
 *   - Platform capabilities target iOS + Safari
 *   - No Android device shell commands or ADB
 *
 * Required env vars (set by backend env_service):
 *   LT_USERNAME, LT_ACCESS_KEY, LT_DEVICE_NAME, LT_PLATFORM_VERSION,
 *   BASE_URL, RUN_ID
 *
 * Optional env vars:
 *   HTTP_AUTH_USERNAME, HTTP_AUTH_PASSWORD
 */

import { test, expect, type TestInfo } from "@playwright/test";
import { webkit } from "playwright";
import { ElementSnapshot, ValidationTextTarget } from "../src/pages/GenericPage";
import { ProductPage as AppPage } from "../src/pages/ProductPage";
import { info } from "../src/config/logger";
import * as fs from "fs";
import * as path from "path";
import type { Browser, BrowserContext, Page } from "playwright";

// ---------------------------------------------------------------------------
// Validate required environment variables
// ---------------------------------------------------------------------------
const LT_USERNAME = process.env.LT_USERNAME;
const LT_ACCESS_KEY = process.env.LT_ACCESS_KEY;
const LT_DEVICE_NAME = process.env.LT_DEVICE_NAME || "iPhone 16 Pro";
const LT_PLATFORM_VERSION = process.env.LT_PLATFORM_VERSION || "18";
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

// Safe sleep that doesn't use page.waitForTimeout — the Playwright WebKit
// protocol on LambdaTest real devices rejects waitForTimeout with
// "expected number, got undefined" on Playwright 1.57.
function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// HTTP Basic Auth — on real iOS Safari, none of the standard Playwright auth
// mechanisms work (httpCredentials hangs, URL-embedded creds fail, setExtraHTTPHeaders
// breaks the connection). Instead, we navigate twice: the first visit triggers the
// redirect/auth flow and sets session cookies, the second visit lands on the target.
const HTTP_AUTH_USER = process.env.HTTP_AUTH_USERNAME;
const HTTP_AUTH_PASS = process.env.HTTP_AUTH_PASSWORD || "";
const TARGET_URL = BASE_URL;

// ---------------------------------------------------------------------------
// LambdaTest capabilities — iOS / Safari
// ---------------------------------------------------------------------------
const LT_CAPABILITIES = {
  "LT:Options": {
    platformName: "ios",
    deviceName: LT_DEVICE_NAME,
    platformVersion: LT_PLATFORM_VERSION,
    isRealMobile: true,
    build: `Figma Visual Validation — ${RUN_ID}`,
    name: `Visual Validation iOS — ${LT_DEVICE_NAME}`,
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
  browser: Browser;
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
    await sleep(3000);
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

async function createLTSession(retries = 2): Promise<LTSession> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      info(
        `Connecting to LambdaTest — ${LT_DEVICE_NAME} / iOS ${LT_PLATFORM_VERSION}...${attempt > 0 ? ` (retry ${attempt})` : ""}`,
      );

      const browser: Browser = await webkit.connect(LT_WSS_ENDPOINT);
      info("WebKit connected");

      // Match the official LambdaTest sample exactly: hasTouch + isMobile.
      // Do NOT pass viewport or deviceScaleFactor.
      const context: BrowserContext = await browser.newContext({
        ignoreHTTPSErrors: true,
      });
      info("Browser context created");

      const page: Page = await context.newPage();
      info("New page created");

      info("LambdaTest iOS real device session ready");
      return { browser, context, page };
    } catch (e) {
      info(`Session creation failed: ${e}`);
      if (attempt === retries) throw e;
      await sleep(3000);
    }
  }
  throw new Error("createLTSession: unreachable");
}

/**
 * Apply cookie/popup/region handling for iOS real devices.
 *
 * NOTE: context.route() (network interception) is NOT used here because
 * WebKit on real iOS devices via LambdaTest does not reliably support it —
 * it causes the session to hang before page.goto() executes.
 * Instead we rely on cookies + init scripts + in-page dismissal.
 */
async function prepareContextForOverlays(
  context: BrowserContext,
): Promise<void> {
  // Layer 1: SKIPPED for iOS — context.route() hangs WebKit on real devices.
  // Cookie consent scripts will be handled by in-page dismissal instead.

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
 * Scroll-and-stitch full-page screenshot for real devices using pngjs.
 * Browser-agnostic — works with Chrome, WebKit (Safari), and Firefox.
 * See the Android spec for the detailed rationale.
 */
async function captureFullPageByScrolling(page: Page): Promise<Buffer> {
  const PNG = require("pngjs").PNG;
  const SCROLL_SETTLE_MS = 600;
  const IMAGE_LOAD_TIMEOUT_MS = 3000;
  const POST_SCROLL_STABILIZE_MS = 2500;

  async function scrollToAndStabilize(targetTop: number): Promise<number> {
    const maxScrollTop = await page.evaluate(() =>
      Math.max(document.documentElement.scrollHeight - window.innerHeight, 0),
    );
    const clamped = Math.min(targetTop, maxScrollTop);
    await page.evaluate((t: number) => window.scrollTo({ top: t, left: 0, behavior: "instant" }), clamped);
    await page.waitForFunction(
      (expected: number) => Math.abs(window.scrollY - expected) <= 2, clamped, { timeout: 10_000 },
    ).catch(() => {});
    await sleep(POST_SCROLL_STABILIZE_MS);
    return page.evaluate(() => window.scrollY);
  }

  async function detectStickyHeaderHeight(): Promise<number> {
    return page.evaluate((): number => {
      const fixed = Array.from(document.querySelectorAll<HTMLElement>("*")).filter((el) => {
        const style = window.getComputedStyle(el);
        if (style.position !== "fixed" && style.position !== "sticky") return false;
        const rect = el.getBoundingClientRect();
        return rect.top <= 10 && rect.width > window.innerWidth * 0.5 && rect.height > 0;
      });
      return fixed.reduce((max, el) => Math.max(max, el.getBoundingClientRect().bottom), 0);
    });
  }

  async function hideStickyElements(): Promise<() => Promise<void>> {
    await page.evaluate(() => {
      Array.from(document.querySelectorAll<HTMLElement>("*"))
        .filter((el) => { const p = window.getComputedStyle(el).position; return p === "fixed" || p === "sticky"; })
        .forEach((el) => { (el as any).__prevVis = el.style.visibility; el.style.visibility = "hidden"; });
    });
    return async () => {
      await page.evaluate(() => {
        Array.from(document.querySelectorAll<HTMLElement>("*"))
          .filter((el) => (el as any).__prevVis !== undefined)
          .forEach((el) => { el.style.visibility = (el as any).__prevVis; delete (el as any).__prevVis; });
      });
    };
  }

  async function hidePageHeader(): Promise<{ restore: () => Promise<void>; headerHeight: number }> {
    const headerHeight = await page.evaluate(() => {
      for (const sel of ["header", '[role="banner"]', ".header", ".site-header", ".navbar", "nav"]) {
        const el = document.querySelector<HTMLElement>(sel);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        const docTop = rect.top + window.scrollY;
        if ((rect.top <= 50 || docTop <= 200) && el.offsetHeight > 0) {
          const h = el.offsetHeight;
          (el as any).__hdrHidden = true;
          (el as any).__prevDisplay = el.style.display;
          el.style.display = "none";
          return h;
        }
      }
      return 0;
    });
    const restore = async () => {
      await page.evaluate(() => {
        for (const sel of ["header", '[role="banner"]', ".header", ".site-header", ".navbar", "nav"]) {
          const el = document.querySelector<HTMLElement>(sel);
          if (!el || !(el as any).__hdrHidden) continue;
          el.style.display = (el as any).__prevDisplay;
          delete (el as any).__hdrHidden; delete (el as any).__prevDisplay;
          return;
        }
      });
    };
    return { restore, headerHeight };
  }

  async function cropStripBuffer(buffer: Buffer, rows: number, vpWidth: number): Promise<Buffer> {
    const parsed = await new Promise<any>((res, rej) => {
      const img = new PNG(); img.parse(buffer, (e: Error | null, d: any) => (e ? rej(e) : res(d)));
    });
    const pixelScale = parsed.width / vpWidth;
    const cropHeight = Math.max(1, Math.min(parsed.height, Math.round(rows * pixelScale)));
    if (cropHeight >= parsed.height) return buffer;
    const cropped = new PNG({ width: parsed.width, height: cropHeight, bitDepth: 8, colorType: 6 });
    const bpr = parsed.width * 4;
    for (let y = 0; y < cropHeight; y++) cropped.data.set(parsed.data.slice(y * bpr, y * bpr + bpr), y * bpr);
    return new Promise<Buffer>((res, rej) => {
      const chunks: Buffer[] = [];
      cropped.pack().on("data", (c: Buffer) => chunks.push(c)).on("end", () => res(Buffer.concat(chunks))).on("error", rej);
    });
  }

  function compareRows(imgA: any, rowA: number, imgB: any, rowB: number, tolerance = 15): number {
    const bpr = imgA.width * 4;
    let match = 0;
    for (let i = 0; i < bpr; i += 4) {
      if (
        Math.abs(imgA.data[rowA * bpr + i] - imgB.data[rowB * bpr + i]) <= tolerance &&
        Math.abs(imgA.data[rowA * bpr + i + 1] - imgB.data[rowB * bpr + i + 1]) <= tolerance &&
        Math.abs(imgA.data[rowA * bpr + i + 2] - imgB.data[rowB * bpr + i + 2]) <= tolerance
      ) match++;
    }
    return match / (bpr / 4);
  }

  async function findVisualOverlap(imgA: any, imgB: any): Promise<{ rows: number; similarity: number }> {
    const maxSearch = Math.min(imgA.height, imgB.height, 300);
    let bestRows = 0, bestSim = 0;
    for (let overlap = 20; overlap <= maxSearch; overlap++) {
      let total = 0; const samples = 24;
      for (let s = 0; s < samples; s++) {
        const off = Math.min(overlap - 1, Math.round((s / Math.max(samples - 1, 1)) * (overlap - 1)));
        total += compareRows(imgA, imgA.height - overlap + off, imgB, off);
      }
      const avg = total / samples;
      if (avg > bestSim) { bestSim = avg; bestRows = overlap; }
    }
    return { rows: bestRows, similarity: bestSim };
  }

  async function removeOverlapFromStrip(buf: Buffer, removeRows: number): Promise<Buffer> {
    if (removeRows <= 0) return buf;
    const img = await new Promise<any>((res, rej) => {
      const p = new PNG(); p.parse(buf, (e: Error | null, d: any) => (e ? rej(e) : res(d)));
    });
    const newH = Math.max(1, img.height - removeRows);
    const cropped = new PNG({ width: img.width, height: newH, bitDepth: 8, colorType: 6 });
    const bpr = img.width * 4;
    for (let y = 0; y < newH; y++) cropped.data.set(img.data.slice((removeRows + y) * bpr, (removeRows + y) * bpr + bpr), y * bpr);
    return new Promise<Buffer>((res, rej) => {
      const chunks: Buffer[] = [];
      cropped.pack().on("data", (c: Buffer) => chunks.push(c)).on("end", () => res(Buffer.concat(chunks))).on("error", rej);
    });
  }

  // ── Step 1: Settle page height ──
  info("Settling page height...");
  let lastHeight = -1;
  for (let pass = 0; pass < 6; pass++) {
    const height: number = await page.evaluate(async () => {
      const getH = () => Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0);
      let h = getH();
      for (let y = 0; y <= h; y += 500) {
        window.scrollTo({ top: y, left: 0, behavior: "instant" });
        await new Promise<void>((r) => setTimeout(r, 150));
        h = getH();
      }
      window.scrollTo({ top: h, left: 0, behavior: "instant" });
      await new Promise<void>((r) => setTimeout(r, 800));
      const final = getH();
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      await new Promise<void>((r) => setTimeout(r, 200));
      return final;
    });
    if (height === lastHeight) { info(`Height settled at ${height}px`); break; }
    lastHeight = height;
  }
  const totalHeight = lastHeight;

  const { width: vw, height: vh } = await page.evaluate(() => ({
    width: window.innerWidth, height: window.innerHeight,
  }));
  info(`Viewport: ${vw}x${vh}px | Page height: ${totalHeight}px`);

  const headerH = await detectStickyHeaderHeight();
  info(`Sticky header: ${headerH}px`);
  await scrollToAndStabilize(0);

  // ── Step 2: Capture strips ──
  interface Strip { buffer: Buffer; rows: number; index: number; scrollTop: number }
  const strips: Strip[] = [];
  let scrollTop = 0;

  while (true) {
    const liveHeight: number = await page.evaluate(() =>
      Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0),
    );
    const effectiveHeight = Math.max(totalHeight, liveHeight);
    const actualScrollTop = await page.evaluate(() => window.scrollY);
    const maxScrollable: number = await page.evaluate(() =>
      Math.max(document.documentElement.scrollHeight - window.innerHeight, 0),
    );
    const isLast = actualScrollTop >= maxScrollable - 10;
    const top = Math.round(scrollTop);
    const bottom = isLast ? effectiveHeight : Math.min(top + vh, effectiveHeight);
    const rows = isLast ? Math.max(bottom - actualScrollTop, 1) : bottom - top;
    const index = strips.length;

    await sleep(SCROLL_SETTLE_MS);
    await page.evaluate(async (timeout: number) => {
      const imgs = Array.from(document.images) as HTMLImageElement[];
      await Promise.race([
        Promise.all(imgs.map((img) => new Promise<void>((res) => {
          if (img.complete) { res(); return; }
          img.addEventListener("load", () => res(), { once: true });
          img.addEventListener("error", () => res(), { once: true });
        }))),
        new Promise<void>((res) => setTimeout(res, timeout)),
      ]);
    }, IMAGE_LOAD_TIMEOUT_MS);
    await sleep(300);

    let restoreSticky: (() => Promise<void>) | null = null;
    let restoreHeader: (() => Promise<void>) | null = null;
    if (index >= 1) {
      restoreSticky = await hideStickyElements();
      const hdr = await hidePageHeader();
      restoreHeader = hdr.restore;
      if (hdr.headerHeight > 0) {
        const cur = await page.evaluate(() => window.scrollY);
        await page.evaluate((t: number) => window.scrollTo({ top: t, left: 0, behavior: "instant" }), Math.max(0, cur - hdr.headerHeight));
        await sleep(150);
      }
    }
    await sleep(100);

    const rawBuf = await page.screenshot({ fullPage: false });

    if (restoreHeader) await restoreHeader();
    if (restoreSticky) await restoreSticky();

    const buf = await cropStripBuffer(rawBuf, rows, vw);
    strips.push({ buffer: buf, rows, index, scrollTop: Math.round(actualScrollTop) });
    info(`  [strip ${index + 1}] scrollY=${Math.round(actualScrollTop)}px rows=${rows}px ${isLast ? "(FINAL)" : ""}`);

    if (isLast || bottom >= effectiveHeight || strips.length > 50) break;
    scrollTop = top + vh;
    await scrollToAndStabilize(scrollTop);
  }
  info(`Captured ${strips.length} strips`);

  // ── Step 3: Deduplicate overlaps and stitch ──
  info("Deduplicating overlaps and stitching...");
  const dedupedStrips: { buffer: Buffer; scrollTop: number; rows: number; index: number }[] = [];

  for (let i = 0; i < strips.length; i++) {
    let stripBuffer = strips[i].buffer;

    if (i > 0) {
      const prevImg = await new Promise<any>((res, rej) => {
        const p = new PNG(); p.parse(dedupedStrips[i - 1].buffer, (e: Error | null, d: any) => (e ? rej(e) : res(d)));
      });
      const currImg = await new Promise<any>((res, rej) => {
        const p = new PNG(); p.parse(stripBuffer, (e: Error | null, d: any) => (e ? rej(e) : res(d)));
      });
      const pixelScale = prevImg.width / vw;
      let overlapPx = Math.round(Math.max(0, dedupedStrips[i - 1].scrollTop + dedupedStrips[i - 1].rows - strips[i].scrollTop) * pixelScale);

      if (prevImg.width === currImg.width) {
        const vis = await findVisualOverlap(prevImg, currImg);
        if (vis.similarity >= 0.95 && vis.rows > overlapPx) {
          overlapPx = vis.rows;
          info(`  Strip ${i + 1}: visual overlap ${vis.rows}px sim=${vis.similarity.toFixed(3)}`);
        }
      }
      if (overlapPx > 0) {
        stripBuffer = await removeOverlapFromStrip(stripBuffer, overlapPx);
        info(`  Strip ${i + 1}: removed ${overlapPx}px overlap`);
      }
    }
    dedupedStrips.push({ buffer: stripBuffer, scrollTop: strips[i].scrollTop, rows: strips[i].rows, index: strips[i].index });
  }

  const parsed = await Promise.all(
    dedupedStrips.map(({ buffer, index }) =>
      new Promise<{ img: any; index: number }>((res, rej) => {
        const p = new PNG(); p.parse(buffer, (e: Error | null, d: any) => (e ? rej(e) : res({ img: d, index })));
      }),
    ),
  );

  const width = parsed[0]?.img.width ?? vw;
  const totalRows = parsed.reduce((sum, { img }) => sum + img.height, 0);
  info(`Stitching ${parsed.length} strips → ${width}x${totalRows}px`);

  const out = new PNG({ width, height: totalRows, bitDepth: 8, colorType: 6 });
  if (!out.data || out.data.length !== width * totalRows * 4) out.data = Buffer.alloc(width * totalRows * 4);
  const BPR = width * 4;
  let dstRow = 0;
  for (const { img } of parsed) {
    const srcBPR = img.width * 4;
    for (let y = 0; y < img.height; y++) {
      const src = (img.data as Uint8Array).slice(y * srcBPR, y * srcBPR + Math.min(BPR, srcBPR));
      out.data.set(src, (dstRow + y) * BPR);
    }
    dstRow += img.height;
  }

  const stitched = await new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    out.pack().on("data", (c: Buffer) => chunks.push(c)).on("end", () => resolve(Buffer.concat(chunks))).on("error", reject);
  });
  info(`Stitch complete: ${stitched.length} bytes`);
  return stitched;
}

async function disposeLTSession(session: LTSession | null): Promise<void> {
  if (!session) return;
  await session.page.close().catch(() => {});
  await session.context.close().catch(() => {});
  await session.browser.close().catch(() => {});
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
    await sleep(200);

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
// Traces can't be replayed on real devices — disable to avoid
// broken trace viewer links in the HTML report.
// NOTE: Do NOT use test.use() at all — even { trace: "off" } causes the
// Playwright test runner to inject config settings into our manually-created
// webkit.connect() context, causing i/o timeouts on LambdaTest real iOS.

test.describe(
  `Page Validation on LambdaTest (${LT_DEVICE_NAME} / iOS ${LT_PLATFORM_VERSION})`,
  () => {
    test.setTimeout(600_000);

    let appPage: AppPage;
    let page: Page;
    let session: LTSession | null = null;

    test.beforeEach(async () => {
      session = await createLTSession();
      page = session.page;
      appPage = new AppPage(page);

      // Simple navigation — matching the official LambdaTest iOS Playwright pattern.
      // CRITICAL: Do NOT call page.evaluate() in beforeEach — ANY evaluate in
      // beforeEach poisons the WebKit protocol and the first evaluate in the
      // test body then fails with "Target page, context or browser has been closed".
      info(`Navigating to: ${TARGET_URL}`);
      await page.goto(TARGET_URL, { timeout: 60000 });
      info(`Navigation complete — current URL: ${page.url()}`);

      // Wait for page to fully load — plain sleep, no protocol calls
      await sleep(8000);
      info(`Page ready — current URL: ${page.url()}`);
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
      info("Test 1: UI element attributes verification on LambdaTest iOS real device");

      await page.evaluate(() =>
        window.scrollTo({ top: 0, left: 0, behavior: "instant" }),
      );
      await sleep(500);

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
        await sleep(200);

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
        "Test 2: Visual image comparison on LambdaTest iOS real device — Figma design vs live page",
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
      await sleep(400);
      await page.addStyleTag({
        content: `
          * { animation: none !important; transition: none !important; }
          ::-webkit-scrollbar { display: none !important; width: 0 !important; }
          html { scrollbar-width: none !important; -ms-overflow-style: none !important; }
        `,
      });
      await sleep(800);

      info("Capturing live full page via scroll-and-stitch...");
      const liveBuffer = await captureFullPageByScrolling(page);
      info(`Live page stitched screenshot: ${liveBuffer.length} bytes`);

      // Step 2: Resize Figma PNG to match device DPR pixel width
      const figmaBuffer = fs.readFileSync(figmaBaselinePath);
      const RESIZE_HOST = "http://resize-figma.local";
      await page.route(`${RESIZE_HOST}/figma.png`, async (route) => {
        await route.fulfill({ contentType: "image/png", body: figmaBuffer });
      });
      await page.route(`${RESIZE_HOST}/actual.png`, async (route) => {
        await route.fulfill({ contentType: "image/png", body: liveBuffer });
      });
      await page.route(`${RESIZE_HOST}/`, async (route) => {
        await route.fulfill({ contentType: "text/html", body: "<html><body></body></html>" });
      });
      await page.goto(`${RESIZE_HOST}/`, { waitUntil: "load" });

      const resizedFigmaBase64 = await page.evaluate(
        async (host: string) => {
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
      info(`Figma resized: ${figmaBuffer.length} → ${resizedFigmaBuffer.length} bytes`);

      const snapshotDir = path.join(
        __dirname,
        "visual-validation-lt-ios.spec.ts-snapshots",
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
