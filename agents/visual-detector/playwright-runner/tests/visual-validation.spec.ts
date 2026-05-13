import { test, expect } from "./fixtures/cookie-acceptance.fixture";
import { ElementSnapshot, ValidationTextTarget } from '../src/pages/GenericPage';
import { FigmaGeneratedPage as AppPage } from '../src/pages/FigmaGeneratedPage';
import { initEnvConfig, getEnvConfig } from "../src/config/envConfig";
import { info } from "../src/config/logger";
import * as fs from "fs";
import * as path from "path";
import type { TestInfo, Page } from "@playwright/test";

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
});
