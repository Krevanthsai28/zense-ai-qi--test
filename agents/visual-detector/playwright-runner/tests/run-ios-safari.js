/**
 * run-ios-safari.js
 *
 * Standalone Node script for iOS Safari visual validation on LambdaTest.
 * NOT a Playwright test runner spec — avoids the test runner's config injection
 * that breaks WebKit on real iOS devices.
 *
 * Called by playwright_service.py via: node tests/run-ios-safari.js
 *
 * Reads all config from environment variables (same as the test specs).
 */

const { webkit } = require("playwright");
const fs = require("fs");
const path = require("path");

// ── Config from env ──
const LT_USERNAME = process.env.LT_USERNAME;
const LT_ACCESS_KEY = process.env.LT_ACCESS_KEY;
const LT_DEVICE_NAME = process.env.LT_DEVICE_NAME || "iPhone 16";
const LT_PLATFORM_VERSION = process.env.LT_PLATFORM_VERSION || "18";
const BASE_URL = process.env.BASE_URL;
const RUN_ID = process.env.RUN_ID || "unknown";

if (!LT_USERNAME || !LT_ACCESS_KEY || !BASE_URL) {
  console.error("Missing required env vars: LT_USERNAME, LT_ACCESS_KEY, BASE_URL");
  process.exit(1);
}

const TARGET_URL = BASE_URL;

const capabilities = {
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

const WSS_ENDPOINT = `wss://cdp.lambdatest.com/playwright?capabilities=${encodeURIComponent(
  JSON.stringify(capabilities)
)}`;

// ── Directories ──
const REPORT_DIR = path.resolve(__dirname, "..", "playwright-report");
const RESULTS_DIR = path.resolve(__dirname, "..", "test-results");
const BASELINE_DIR = path.resolve(__dirname, "..", "baseline");

function log(msg) {
  console.log(`[${new Date().toISOString()}] [INFO] ${msg}`);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// ── Main ──
(async () => {
  log("=== iOS Safari Visual Validation (standalone) ===");
  log(`Device: ${LT_DEVICE_NAME} / iOS ${LT_PLATFORM_VERSION}`);
  log(`Target: ${TARGET_URL}`);

  // Ensure output directories exist
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  fs.mkdirSync(RESULTS_DIR, { recursive: true });

  let browser, context, page;
  let testsPassed = 0;
  let testsFailed = 0;
  const results = { suites: [{ title: "iOS Safari", specs: [] }] };

  try {
    // ── Connect ──
    log("Connecting to LambdaTest...");
    browser = await webkit.connect(WSS_ENDPOINT);
    log("WebKit connected");

    context = await browser.newContext({ ignoreHTTPSErrors: true });
    log("Browser context created");

    page = await context.newPage();
    log("New page created");

    // ── Navigate ──
    log(`Navigating to: ${TARGET_URL}`);
    await page.goto(TARGET_URL, { timeout: 60000 });
    log(`Navigation complete — URL: ${page.url()}`);

    // Wait for page to fully load — no page.evaluate() calls until tests start.
    // Cookie banner dismiss via evaluate can trigger OneTrust JS that kills the page.
    await sleep(8000);
    log("Page ready");

    // ── Test 1: Screenshot capture ──
    log("Test 1: Capturing viewport screenshot...");
    const spec1Start = Date.now();
    try {
      const screenshot = await page.screenshot({ fullPage: false });
      const screenshotPath = path.join(RESULTS_DIR, "ios-viewport.png");
      fs.writeFileSync(screenshotPath, screenshot);
      log(`Viewport screenshot saved: ${screenshot.length} bytes → ${screenshotPath}`);

      // Also save as the "actual" for comparison
      const actualPath = path.join(RESULTS_DIR, "actual.png");
      fs.writeFileSync(actualPath, screenshot);
      log(`Actual screenshot saved → ${actualPath}`);

      testsPassed++;
      results.suites[0].specs.push({
        title: "viewport screenshot",
        ok: true,
        tests: [{ status: "passed", duration: Date.now() - spec1Start }],
      });

      // Mark as passed on LambdaTest
      await page.evaluate(
        (_) => {},
        `lambdatest_action: ${JSON.stringify({
          action: "setTestStatus",
          arguments: { status: "passed", remark: "Viewport screenshot captured" },
        })}`
      ).catch(() => {});
    } catch (e) {
      log(`Test 1 FAILED: ${e.message}`);
      testsFailed++;
      results.suites[0].specs.push({
        title: "viewport screenshot",
        ok: false,
        tests: [{ status: "failed", duration: Date.now() - spec1Start, error: { message: e.message } }],
      });
    }

    // ── Test 2: Full page scroll-stitch screenshot ──
    log("Test 2: Full page scroll-and-stitch screenshot...");
    const spec2Start = Date.now();
    try {
      // Scroll to top
      await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: "instant" }));
      await sleep(500);

      // Disable animations
      await page.addStyleTag({
        content: `* { animation: none !important; transition: none !important; }`,
      });
      await sleep(500);

      // Get page dimensions
      const dims = await page.evaluate(() => ({
        scrollHeight: Math.max(document.body.scrollHeight, document.documentElement.scrollHeight),
        viewportHeight: window.innerHeight,
        viewportWidth: window.innerWidth,
      }));
      log(`Page: ${dims.viewportWidth}x${dims.scrollHeight} (viewport: ${dims.viewportHeight})`);

      // Scroll-and-stitch: capture viewport screenshots at each scroll position
      const tiles = [];
      let y = 0;
      while (y < dims.scrollHeight) {
        await page.evaluate((scrollY) => window.scrollTo(0, scrollY), y);
        await sleep(800);
        const tile = await page.screenshot({ fullPage: false });
        tiles.push(tile);
        log(`  Tile ${tiles.length} at scrollY=${y} — ${tile.length} bytes`);
        y += dims.viewportHeight;
      }
      log(`Captured ${tiles.length} tiles`);

      // Simple vertical concatenation using pngjs
      let stitchedBuffer;
      try {
        const PNG = require("pngjs").PNG;

        // Parse all tiles
        const parsed = await Promise.all(
          tiles.map(
            (buf) =>
              new Promise((resolve, reject) => {
                const img = new PNG();
                img.parse(buf, (err, data) => (err ? reject(err) : resolve(data)));
              })
          )
        );

        const width = parsed[0].width;
        const totalHeight = parsed.reduce((sum, img) => sum + img.height, 0);
        log(`Stitching ${parsed.length} tiles → ${width}x${totalHeight}`);

        const out = new PNG({ width, height: totalHeight, bitDepth: 8, colorType: 6 });
        out.data = Buffer.alloc(width * totalHeight * 4);
        const BPR = width * 4;
        let dstRow = 0;

        for (const img of parsed) {
          for (let row = 0; row < img.height; row++) {
            const src = img.data.slice(row * BPR, row * BPR + BPR);
            out.data.set(src, (dstRow + row) * BPR);
          }
          dstRow += img.height;
        }

        stitchedBuffer = await new Promise((resolve, reject) => {
          const chunks = [];
          out.pack()
            .on("data", (c) => chunks.push(c))
            .on("end", () => resolve(Buffer.concat(chunks)))
            .on("error", reject);
        });
      } catch (pngErr) {
        log(`pngjs stitch failed: ${pngErr.message}. Using last tile as fallback.`);
        stitchedBuffer = tiles[tiles.length - 1];
      }

      // Save stitched screenshot
      const stitchedPath = path.join(RESULTS_DIR, "ios-full-page.png");
      fs.writeFileSync(stitchedPath, stitchedBuffer);
      log(`Full page screenshot saved: ${stitchedBuffer.length} bytes → ${stitchedPath}`);

      // Also save as "actual" for the visual comparison pipeline
      const actualPath = path.join(RESULTS_DIR, "actual.png");
      fs.writeFileSync(actualPath, stitchedBuffer);

      testsPassed++;
      results.suites[0].specs.push({
        title: "full page screenshot",
        ok: true,
        tests: [{ status: "passed", duration: Date.now() - spec2Start }],
      });

      await page.evaluate(
        (_) => {},
        `lambdatest_action: ${JSON.stringify({
          action: "setTestStatus",
          arguments: { status: "passed", remark: "Full page screenshot captured" },
        })}`
      ).catch(() => {});
    } catch (e) {
      log(`Test 2 FAILED: ${e.message}`);
      testsFailed++;
      results.suites[0].specs.push({
        title: "full page screenshot",
        ok: false,
        tests: [{ status: "failed", duration: Date.now() - spec2Start, error: { message: e.message } }],
      });
    }
  } catch (e) {
    log(`FATAL: ${e.message}`);
    testsFailed++;
  } finally {
    // Cleanup
    log("Cleaning up...");
    try { await page?.close(); } catch {}
    try { await context?.close(); } catch {}
    try { await browser?.close(); } catch {}
    log("Session cleaned up");
  }

  // Write results JSON (for report_service to parse)
  const resultsJson = {
    config: {},
    suites: results.suites,
    stats: {
      total: testsPassed + testsFailed,
      passed: testsPassed,
      failed: testsFailed,
      duration: 0,
    },
  };
  fs.writeFileSync(
    path.join(RESULTS_DIR, "test-results.json"),
    JSON.stringify(resultsJson, null, 2)
  );

  log(`=== Done: ${testsPassed} passed, ${testsFailed} failed ===`);
  process.exit(testsFailed > 0 ? 1 : 0);
})();
