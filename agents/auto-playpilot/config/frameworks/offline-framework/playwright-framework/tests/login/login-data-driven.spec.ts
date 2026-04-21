import { test, expect } from "../../src/fixtures/test.fixture";
import { AllureHelper } from "../../src/utils/allure-helper";
import { loginTestData } from "../../test-data/login.data";

test.describe("Data-Driven Login Tests @regression @data-driven", () => {
  for (const data of loginTestData) {
    test(`Login — ${data.description} @regression @data-driven`, async ({ loginPage }) => {
      AllureHelper.epic("Authentication");
      AllureHelper.feature("Login");
      AllureHelper.story("Data-Driven");
      AllureHelper.severity("normal");
      AllureHelper.parameter("username", data.username);
      AllureHelper.parameter("expectedResult", data.expectedResult);

      await loginPage.navigateTo("/login");
      await loginPage.login(data.username, data.password);

      if (data.expectedResult === "pass") {
        // For a passing test — assert dashboard loaded or no error
        const hasError = await loginPage.isErrorDisplayed();
        expect(hasError).toBeFalsy();
      } else {
        const hasError = await loginPage.isErrorDisplayed();
        expect(hasError).toBeTruthy();
      }
    });
  }
});
