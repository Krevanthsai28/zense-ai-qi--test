import { test, expect } from "../../src/fixtures/test.fixture";
import { AllureHelper } from "../../src/utils/allure-helper";

test.describe("Browser Actions Demo Tests @regression", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("Navigation actions @regression", async ({ actions }) => {
    AllureHelper.epic("Framework");
    AllureHelper.feature("Navigation");
    AllureHelper.severity("normal");

    await AllureHelper.step("Get current URL", async () => {
      const url = await actions.getCurrentUrl();
      expect(url).toBeTruthy();
    });

    await AllureHelper.step("Get page title", async () => {
      const title = await actions.getTitle();
      expect(title).toBeTruthy();
    });

    await AllureHelper.step("Reload page", async () => {
      await actions.reload();
    });
  });

  test("Scrolling actions @regression", async ({ actions }) => {
    AllureHelper.epic("Framework");
    AllureHelper.feature("Scrolling");
    AllureHelper.severity("minor");

    await AllureHelper.step("Scroll to bottom", async () => {
      await actions.scrollToBottom();
    });

    await AllureHelper.step("Scroll to top", async () => {
      await actions.scrollToTop();
    });

    await AllureHelper.step("Scroll by offset", async () => {
      await actions.scrollBy(0, 500);
    });
  });

  test("Screenshot capture @regression", async ({ actions }) => {
    AllureHelper.epic("Framework");
    AllureHelper.feature("Screenshots");
    AllureHelper.severity("minor");

    await AllureHelper.step("Capture full-page screenshot", async () => {
      const buffer = await actions.takeScreenshot("demo-screenshot");
      expect(buffer).toBeTruthy();
    });
  });

  test("Wait helpers @regression", async ({ actions, page }) => {
    AllureHelper.epic("Framework");
    AllureHelper.feature("Waits");
    AllureHelper.severity("normal");

    await AllureHelper.step("Wait for page load state", async () => {
      await actions.waitForLoadState("domcontentloaded");
    });

    await AllureHelper.step("Wait for body visible", async () => {
      await actions.waitForVisible("body");
    });
  });

  test("Evaluate JavaScript @regression", async ({ actions }) => {
    AllureHelper.epic("Framework");
    AllureHelper.feature("JavaScript");
    AllureHelper.severity("minor");

    await AllureHelper.step("Get document title via JS", async () => {
      const title = await actions.evaluate<string>("document.title");
      expect(title).toBeDefined();
    });

    await AllureHelper.step("Get window inner width", async () => {
      const width = await actions.evaluate<number>("window.innerWidth");
      expect(width).toBeGreaterThan(0);
    });
  });
});
