package com.tests;

import com.framework.base.BaseTest;
import com.framework.config.ConfigReader;
import com.framework.pages.DashboardPage;
import com.framework.pages.LoginPage;
import com.framework.reports.ExtentReportManager;
import com.framework.utils.ExcelDataReader;
import org.testng.Assert;
import org.testng.annotations.DataProvider;
import org.testng.annotations.Test;

import java.util.Map;

/**
 * Login test suite demonstrating:
 * <ul>
 *   <li>Basic POM usage</li>
 *   <li>Config-driven credentials</li>
 *   <li>Data-driven testing via Excel {@code @DataProvider}</li>
 *   <li>Extent Report logging</li>
 * </ul>
 *
 * <b>Before running:</b> update {@code base.url} in {@code config.properties}
 * and place {@code LoginTestData.xlsx} in {@code src/test/resources/testdata/}.
 */
public class LoginTest extends BaseTest {

    // ------------------------------------------------------------------ //
    //  Test methods                                                        //
    // ------------------------------------------------------------------ //

    @Test(description = "Verify successful login with valid credentials", groups = {"smoke", "regression"})
    public void testValidLogin() {
        ExtentReportManager.logInfo("Navigated to: " + driver.getCurrentUrl());

        LoginPage loginPage = new LoginPage();
        Assert.assertTrue(loginPage.isPageLoaded(), "Login page should be visible");

        loginPage.login(ConfigReader.getUsername(), ConfigReader.getPassword());

        // Replace with your actual post-login assertion
        // DashboardPage dashboard = new DashboardPage();
        // Assert.assertTrue(dashboard.isPageLoaded(), "Dashboard should load after valid login");

        ExtentReportManager.logPass("Valid login completed successfully");
        log.info("testValidLogin PASSED");
    }

    @Test(description = "Verify error message shown for invalid credentials", groups = {"smoke", "regression"})
    public void testInvalidLogin() {
        LoginPage loginPage = new LoginPage();
        Assert.assertTrue(loginPage.isPageLoaded(), "Login page should be visible");

        loginPage.login("invalid_user@example.com", "WrongPass!99");

        Assert.assertTrue(loginPage.isErrorDisplayed(), "Error message should be shown for invalid credentials");
        log.info("Error message: '{}'", loginPage.getErrorMessage());

        ExtentReportManager.logPass("Error message correctly displayed for invalid credentials");
    }

    @Test(description = "Verify blank username shows validation error", groups = {"regression"})
    public void testBlankUsernameValidation() {
        LoginPage loginPage = new LoginPage();
        loginPage.login("", "SomePassword1");

        Assert.assertTrue(loginPage.isErrorDisplayed(), "Error should appear for blank username");
        ExtentReportManager.logPass("Blank username validation works as expected");
    }

    @Test(description = "Verify blank password shows validation error", groups = {"regression"})
    public void testBlankPasswordValidation() {
        LoginPage loginPage = new LoginPage();
        loginPage.login("user@example.com", "");

        Assert.assertTrue(loginPage.isErrorDisplayed(), "Error should appear for blank password");
        ExtentReportManager.logPass("Blank password validation works as expected");
    }

    @Test(description = "Verify page title is correct", groups = {"smoke"})
    public void testPageTitle() {
        String title = driver.getTitle();
        log.info("Page title: '{}'", title);
        Assert.assertFalse(title.isEmpty(), "Page title should not be empty");
        ExtentReportManager.logPass("Page title verified: " + title);
    }

    // ------------------------------------------------------------------ //
    //  Data-driven test using Excel                                        //
    // ------------------------------------------------------------------ //

    @Test(
        description    = "Data-driven login test using Excel test data",
        dataProvider   = "loginDataProvider",
        groups         = {"regression", "data-driven"}
    )
    @SuppressWarnings("unchecked")
    public void testLoginWithExcelData(Map<String, String> testData) {
        String username       = testData.get("username");
        String password       = testData.get("password");
        String expectedResult = testData.getOrDefault("expected_result", "fail");

        log.info("Testing login | username: {} | expected: {}", username, expectedResult);
        ExtentReportManager.logInfo("Row data — username: " + username + " | expected: " + expectedResult);

        LoginPage loginPage = new LoginPage();
        loginPage.login(username, password);

        if ("pass".equalsIgnoreCase(expectedResult)) {
            // For a passing scenario you would assert the dashboard loaded:
            // Assert.assertTrue(new DashboardPage().isPageLoaded(), "Expected successful login");
            Assert.assertFalse(loginPage.isErrorDisplayed(), "No error expected for valid credentials");
            ExtentReportManager.logPass("Login succeeded as expected for: " + username);
        } else {
            Assert.assertTrue(loginPage.isErrorDisplayed(), "Error expected for invalid credentials");
            ExtentReportManager.logPass("Login correctly failed for: " + username);
        }
    }

    // ------------------------------------------------------------------ //
    //  DataProvider                                                        //
    // ------------------------------------------------------------------ //

    /**
     * Reads login scenarios from {@code src/test/resources/testdata/LoginTestData.xlsx}.
     * Sheet name: {@code LoginData}
     * Required columns: {@code username}, {@code password}, {@code expected_result}
     */
    @DataProvider(name = "loginDataProvider", parallel = false)
    public Object[][] getLoginTestData() {
        String excelPath = ConfigReader.getTestDataPath() + "LoginTestData.xlsx";
        ExcelDataReader reader = new ExcelDataReader(excelPath);
        Object[][] data = reader.getDataForProvider("LoginData");
        reader.closeWorkbook();
        return data;
    }
}
