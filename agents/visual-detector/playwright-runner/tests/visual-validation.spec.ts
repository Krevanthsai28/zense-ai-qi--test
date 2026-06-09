import { test, expect } from "./fixtures/cookie-acceptance.fixture";
import { ElementSnapshot, ValidationTextTarget } from '../src/pages/GenericPage';
import { FigmaGeneratedPage as AppPage } from '../src/pages/FigmaGeneratedPage';
import { initEnvConfig, getEnvConfig } from "../src/config/envConfig";
import { info } from "../src/config/logger";
import * as fs from "fs";
import * as path from "path";
import type { TestInfo, Page } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import { request as playwrightRequest } from "@playwright/test";

/**
 * Resolve the directory the backend points us at for axe + link-health JSON.
 * When MK_EXTRAS_DIR is unset (e.g. running tests locally without the agent
 * backend) we fall back to `test-results/mk-extras/` inside the workspace so
 * the data still lands somewhere inspectable.
 */
function getExtrasDir(testInfo: TestInfo): string {
  const dir =
    process.env.MK_EXTRAS_DIR ||
    path.join(testInfo.config.rootDir, "test-results", "mk-extras");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

initEnvConfig();

function normalizeText(value: string | undefined | null): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

interface AttributeComparison {
  element: string;
  field: string;
  expected: string | number | null;
  actual: string | number | null;
  status: "pass" | "fail";
}

function buildTargets(): ValidationTextTarget[] {
  return AppPage.loadValidationTextTargets();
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

test.describe("Page Validation", () => {
  let appPage: AppPage;

  test.beforeEach(async ({ page }) => {
    appPage = new AppPage(page);
    await appPage.navigate();
  });

  test("should verify all UI element attributes", async ({
    page,
  }, testInfo: TestInfo) => {
    info("Test 1: UI element attributes verification (no scrolling)");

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
        `  ✓ ${target.name}: tag=${actualElement.tag}, width=${actualElement.width.toFixed(0)}px, height=${actualElement.height.toFixed(0)}px`,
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
        `❌ ${presenceFailures.length} Figma element(s) NOT FOUND on live page:\n` +
          presenceFailures.map((f) => `     • ${f.element}`).join("\n"),
      );
    }
    if (contentFailures.length > 0) {
      info(
        `❌ ${contentFailures.length} element(s) found but content/dimension MISMATCH:\n` +
          contentFailures
            .map(
              (f) =>
                `     • ${f.element} [${f.field}] expected="${f.expected}" actual="${f.actual}"`,
            )
            .join("\n"),
      );
    }

    const foundCount = targets.length - presenceFailures.length;
    info(
      `UI element check: ${foundCount}/${targets.length} found, ` +
        `${presenceFailures.length} missing, ${contentFailures.length} content mismatches`,
    );

    expect(
      allFailures,
      `Figma vs live page — ${allFailures.length} failure(s):\n` +
        `  Missing from page: ${presenceFailures.length}\n` +
        `  Content/dimension wrong: ${contentFailures.length}\n` +
        `  Details: ${JSON.stringify(allFailures, null, 2)}`,
    ).toEqual([]);
  });

  test("should verify visual image comparison", async ({
    page,
  }, testInfo: TestInfo) => {
    info("Test 2: Visual image comparison — Figma design vs live page");

    const figmaBaselinePath = path.join(
      __dirname,
      "..",
      "baseline",
      "figma-page-baseline.png",
    );

    if (!fs.existsSync(figmaBaselinePath)) {
      info(
        `⚠️ Figma baseline not found at ${figmaBaselinePath} — skipping visual comparison`,
      );
      testInfo.annotations.push({
        type: "warning",
        description: `Figma baseline missing: ${figmaBaselinePath}`,
      });
      return;
    }

    const liveScrollHeight = Math.max(
      900,
      await page.evaluate(() => document.documentElement.scrollHeight),
    );
    info(`Live page full scroll height: ${liveScrollHeight}px`);

    // Step 1: Render Figma design in browser → capture as expected screenshot
    const envCfg = getEnvConfig();
    const viewerWidth = envCfg.viewportWidth;

    const viewerHtmlPath = testInfo.outputPath("figma-viewer.html");
    fs.writeFileSync(
      viewerHtmlPath,
      `<!DOCTYPE html>
<html>
<head><style>
  html, body {
    margin: 0; padding: 0; background: #fff;
    width: ${viewerWidth}px;
    overflow-x: hidden;
    scrollbar-width: none;
    -ms-overflow-style: none;
  }
  ::-webkit-scrollbar { display: none; width: 0; }
</style></head>
<body>
  <img src="${figmaBaselinePath}" style="width:${viewerWidth}px;max-width:none;display:block">
</body>
</html>`,
    );

    await page.goto(`file://${viewerHtmlPath}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);

    const figmaViewportPath = testInfo.outputPath("visual-expected-figma.png");
    await page.screenshot({ path: figmaViewportPath, fullPage: true });
    await testInfo.attach("visual-expected (Figma design)", {
      path: figmaViewportPath,
      contentType: "image/png",
    });
    info("✓ Captured Figma design full-page screenshot (Expected)");

    // Overwrite Playwright snapshot so toHaveScreenshot treats Figma as baseline
    const snapshotDir = path.join(
      __dirname,
      "visual-validation.spec.ts-snapshots",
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
      `figma-design-viewport-chromium-${platform}.png`,
    );
    fs.copyFileSync(figmaViewportPath, snapshotFile);
    info(`✓ Playwright snapshot updated with Figma design → ${snapshotFile}`);

    // Step 2: Navigate to live page and compare against Figma baseline
    await appPage.navigate();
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

    info("Comparing live full page against Figma design...");

    await expect(page).toHaveScreenshot("figma-design-viewport.png", {
      maxDiffPixelRatio: 0.15,
      fullPage: true,
      timeout: 30000,
      animations: "disabled",
    });
  });

  test("accessibility audit (axe-core)", async ({ page }, testInfo: TestInfo) => {
    info("Test 3: Accessibility audit via axe-core (DOM-based, deterministic)");

    await page.evaluate(() =>
      window.scrollTo({ top: 0, left: 0, behavior: "instant" }),
    );
    await page.waitForTimeout(400);

    // WCAG 2.1 / 2.2 — A + AA. Tag set covers what MK asked for: contrast, alt,
    // ARIA, screen-reader logic. Easy to widen later if MK targets AAA.
    const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
    const axe = new AxeBuilder({ page }).withTags(tags);

    let results;
    try {
      results = await axe.analyze();
    } catch (err) {
      info(`⚠️ axe analysis failed: ${(err as Error).message}`);
      // Surface a structured "failed-to-run" payload so the UI still has something to show
      const extrasDir = getExtrasDir(testInfo);
      fs.writeFileSync(
        path.join(extrasDir, "axe-results.json"),
        JSON.stringify({
          status: "error",
          error: (err as Error).message,
          tags,
        }, null, 2),
      );
      return;
    }

    const trimmedViolations = results.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      description: v.description,
      help: v.help,
      helpUrl: v.helpUrl,
      tags: v.tags,
      nodes: v.nodes.slice(0, 10).map((n) => ({
        target: n.target,
        html: typeof n.html === "string" ? n.html.slice(0, 500) : "",
        failureSummary: n.failureSummary,
      })),
      nodeCount: v.nodes.length,
    }));

    // Passed rules — capture the rule metadata + a sample of element selectors
    // so the UI can drill down into "what did axe actually check?" without
    // bloating the JSON with every passing node's full HTML.
    const trimmedPasses = results.passes.map((p) => ({
      id: p.id,
      description: p.description,
      help: p.help,
      helpUrl: p.helpUrl,
      tags: p.tags,
      nodeCount: p.nodes.length,
      sampleTargets: p.nodes.slice(0, 5).map((n) => n.target),
    }));

    const byImpact = trimmedViolations.reduce<Record<string, number>>((acc, v) => {
      const k = v.impact || "minor";
      acc[k] = (acc[k] || 0) + 1;
      return acc;
    }, {});

    const payload = {
      status: "ok" as const,
      url: results.url,
      timestamp: results.timestamp,
      tags,
      totals: {
        violations: trimmedViolations.length,
        passes: results.passes.length,
        incomplete: results.incomplete.length,
        inapplicable: results.inapplicable.length,
        byImpact,
      },
      violations: trimmedViolations,
      passes: trimmedPasses,
      // Incomplete = axe ran the rule but couldn't decide deterministically
      // (e.g., color-contrast over a background-image, partial transparency,
      // canvas-rendered text). Particularly important on fashion sites where
      // a lot of hero CTAs overlay imagery — the user expects to see contrast
      // here, so we surface the same metadata as passes.
      incomplete: results.incomplete.map((v) => ({
        id: v.id,
        impact: v.impact,
        description: v.description,
        help: v.help,
        helpUrl: v.helpUrl,
        tags: v.tags,
        nodeCount: v.nodes.length,
        sampleTargets: v.nodes.slice(0, 5).map((n) => n.target),
      })),
    };

    const extrasDir = getExtrasDir(testInfo);
    fs.writeFileSync(
      path.join(extrasDir, "axe-results.json"),
      JSON.stringify(payload, null, 2),
    );

    await testInfo.attach("axe-results", {
      body: JSON.stringify(payload, null, 2),
      contentType: "application/json",
    });

    info(
      `Axe: ${trimmedViolations.length} violations ` +
        `(critical=${byImpact.critical || 0}, serious=${byImpact.serious || 0}, ` +
        `moderate=${byImpact.moderate || 0}, minor=${byImpact.minor || 0}), ` +
        `${results.passes.length} passes`,
    );
  });

  test("broken-link health check", async ({ page }, testInfo: TestInfo) => {
    info("Test 4: Broken-link health check (HTTP 200 audit on page links)");

    await page.evaluate(() =>
      window.scrollTo({ top: 0, left: 0, behavior: "instant" }),
    );
    await page.waitForTimeout(400);

    const pageUrl = page.url();
    let pageOrigin = "";
    try {
      pageOrigin = new URL(pageUrl).origin;
    } catch {
      pageOrigin = "";
    }

    const includeExternal = process.env.MK_LINK_CHECK_EXTERNAL === "true";

    // Pull unique, http(s)-only hrefs from the rendered DOM
    const hrefs: string[] = await page.$$eval("a[href]", (els) => {
      const seen = new Set<string>();
      for (const el of els) {
        const a = el as HTMLAnchorElement;
        const href = a.href;
        if (!href) continue;
        if (
          href.startsWith("javascript:") ||
          href.startsWith("mailto:") ||
          href.startsWith("tel:") ||
          href === "#" ||
          href.endsWith("#")
        ) continue;
        if (!href.startsWith("http")) continue;
        seen.add(href);
      }
      return Array.from(seen);
    });

    const targets = includeExternal
      ? hrefs
      : hrefs.filter((h) => {
          try {
            return new URL(h).origin === pageOrigin;
          } catch {
            return false;
          }
        });

    info(
      `Link check: probing ${targets.length} links ` +
        `(of ${hrefs.length} total, includeExternal=${includeExternal})`,
    );

    // Use a fresh APIRequestContext so we don't inherit any auth state that
    // would mask real 401/403s on external links.
    const apiContext = await playwrightRequest.newContext({
      ignoreHTTPSErrors: true,
      extraHTTPHeaders: { "User-Agent": "ZensaAI-VisualXI-LinkChecker/1.0" },
    });

    interface LinkResult {
      url: string;
      status: number;
      ok: boolean;
      method: "HEAD" | "GET";
      error?: string;
    }

    const checkLink = async (url: string): Promise<LinkResult> => {
      try {
        let res = await apiContext.head(url, {
          timeout: 15000,
          maxRedirects: 5,
        });
        // Some servers don't implement HEAD; fall back to GET so we don't
        // report a 405/501 as if the link were broken.
        if (res.status() === 405 || res.status() === 501) {
          res = await apiContext.get(url, {
            timeout: 15000,
            maxRedirects: 5,
          });
          return {
            url,
            status: res.status(),
            ok: res.ok(),
            method: "GET",
          };
        }
        return { url, status: res.status(), ok: res.ok(), method: "HEAD" };
      } catch (e) {
        return {
          url,
          status: 0,
          ok: false,
          method: "HEAD",
          error: String((e as Error).message || e).slice(0, 200),
        };
      }
    };

    const concurrency = 10;
    const results: LinkResult[] = [];
    for (let i = 0; i < targets.length; i += concurrency) {
      const batch = targets.slice(i, i + concurrency);
      const batchResults = await Promise.all(batch.map(checkLink));
      results.push(...batchResults);
    }

    await apiContext.dispose();

    const byStatus = results.reduce<Record<string, number>>((acc, r) => {
      const key = String(r.status);
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});

    const broken = results.filter((r) => !r.ok);
    const totals = {
      total: results.length,
      ok: results.filter((r) => r.ok).length,
      broken: broken.length,
      byStatus,
    };

    const payload = {
      status: "ok" as const,
      pageUrl,
      pageOrigin,
      includeExternal,
      totals,
      totalDiscovered: hrefs.length,
      links: results,
    };

    const extrasDir = getExtrasDir(testInfo);
    fs.writeFileSync(
      path.join(extrasDir, "link-health.json"),
      JSON.stringify(payload, null, 2),
    );

    await testInfo.attach("link-health", {
      body: JSON.stringify(payload, null, 2),
      contentType: "application/json",
    });

    info(
      `Link health: ${totals.ok}/${totals.total} OK, ${totals.broken} broken ` +
        `(by status: ${JSON.stringify(byStatus)})`,
    );
  });
});
