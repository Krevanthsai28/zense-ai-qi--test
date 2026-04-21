import { test, expect } from "../../src/fixtures/test.fixture";
import { AllureHelper } from "../../src/utils/allure-helper";
import { config } from "../../src/config/env.config";

test.describe("Login Tests @smoke", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("Valid login with correct credentials @smoke", async ({ loginPage, actions }) => {
    AllureHelper.epic("Authentication");
    AllureHelper.feature("Login");
    AllureHelper.story("Valid Login");
    AllureHelper.severity("critical");

    await AllureHelper.step("Navigate to login page", async () => {
      await loginPage.navigateTo("/login");
    });

    await AllureHelper.step("Verify login page is loaded", async () => {
      const loaded = await loginPage.isLoaded();
      expect(loaded).toBeTruthy();
    });

    await AllureHelper.step("Enter valid credentials and submit", async () => {
      await loginPage.login(config.username, config.password);
    });

    await AllureHelper.step("Verify successful login", async () => {
      // Replace with your actual post-login assertion
      // await actions.expectUrl(/dashboard/);
    });
  });

  test("Invalid login shows error message @smoke", async ({ loginPage, actions }) => {
    AllureHelper.epic("Authentication");
    AllureHelper.feature("Login");
    AllureHelper.story("Invalid Login");
    AllureHelper.severity("critical");

    await AllureHelper.step("Navigate to login page", async () => {
      await loginPage.navigateTo("/login");
    });

    await AllureHelper.step("Enter invalid credentials", async () => {
      await loginPage.login("invalid@example.com", "WrongPass!99");
    });

    await AllureHelper.step("Verify error message is displayed", async () => {
      const hasError = await loginPage.isErrorDisplayed();
      expect(hasError).toBeTruthy();
    });
  });

  test("Blank username shows validation error @regression", async ({ loginPage }) => {
    AllureHelper.epic("Authentication");
    AllureHelper.feature("Login");
    AllureHelper.story("Input Validation");
    AllureHelper.severity("normal");

    await loginPage.navigateTo("/login");
    await loginPage.login("", "SomePassword123");

    const hasError = await loginPage.isErrorDisplayed();
    expect(hasError).toBeTruthy();
  });

  test("Blank password shows validation error @regression", async ({ loginPage }) => {
    AllureHelper.epic("Authentication");
    AllureHelper.feature("Login");
    AllureHelper.story("Input Validation");
    AllureHelper.severity("normal");

    await loginPage.navigateTo("/login");
    await loginPage.login("user@example.com", "");

    const hasError = await loginPage.isErrorDisplayed();
    expect(hasError).toBeTruthy();
  });

  test("Page title is correct @smoke", async ({ actions }) => {
    AllureHelper.epic("Authentication");
    AllureHelper.feature("Login");
    AllureHelper.severity("minor");

    const title = await actions.getTitle();
    expect(title).toBeTruthy();
  });
});
