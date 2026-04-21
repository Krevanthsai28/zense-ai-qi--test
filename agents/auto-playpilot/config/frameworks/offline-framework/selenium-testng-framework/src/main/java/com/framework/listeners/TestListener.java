package com.framework.listeners;

import com.framework.drivers.DriverManager;
import com.framework.reports.ExtentReportManager;
import com.framework.utils.ScreenshotUtils;
import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;
import org.openqa.selenium.WebDriver;
import org.testng.ITestContext;
import org.testng.ITestListener;
import org.testng.ITestResult;

/**
 * TestNG listener that hooks into the test lifecycle to:
 * <ul>
 *   <li>Create Extent Reports entries per test</li>
 *   <li>Capture inline screenshots on failure</li>
 *   <li>Log pass / fail / skip statuses</li>
 *   <li>Log suite summary on finish</li>
 * </ul>
 *
 * <p>Register via {@code @Listeners(TestListener.class)} on {@link com.framework.base.BaseTest}
 * or in {@code testng.xml}.
 */
public class TestListener implements ITestListener {

    private static final Logger log = LogManager.getLogger(TestListener.class);

    // ------------------------------------------------------------------ //
    //  Suite hooks                                                         //
    // ------------------------------------------------------------------ //

    @Override
    public void onStart(ITestContext context) {
        log.info("====== Suite Started: '{}' ======", context.getName());
    }

    @Override
    public void onFinish(ITestContext context) {
        log.info("====== Suite Finished: '{}' | Passed: {} | Failed: {} | Skipped: {} ======",
            context.getName(),
            context.getPassedTests().size(),
            context.getFailedTests().size(),
            context.getSkippedTests().size());
        ExtentReportManager.flushReports();
    }

    // ------------------------------------------------------------------ //
    //  Per-test hooks                                                      //
    // ------------------------------------------------------------------ //

    @Override
    public void onTestStart(ITestResult result) {
        String name = fullName(result);
        log.info("--> Test started: {}", name);
        ExtentReportManager.createTest(name, result.getMethod().getDescription());
        ExtentReportManager.logInfo("Test started");
    }

    @Override
    public void onTestSuccess(ITestResult result) {
        String name = fullName(result);
        log.info("<-- Test PASSED: {}", name);
        ExtentReportManager.logPass("Test PASSED");
    }

    @Override
    public void onTestFailure(ITestResult result) {
        String name = fullName(result);
        Throwable cause = result.getThrowable();
        log.error("<-- Test FAILED: {} | {}", name, cause != null ? cause.getMessage() : "No error details");

        WebDriver driver = DriverManager.getDriver();
        if (driver != null) {
            ScreenshotUtils.captureScreenshot(driver, name);
            ExtentReportManager.logFailWithScreenshot(
                "Test FAILED — " + (cause != null ? cause.getMessage() : "unknown error"), driver);
        } else {
            ExtentReportManager.logFail(
                "Test FAILED — " + (cause != null ? cause.getMessage() : "unknown error"));
        }
    }

    @Override
    public void onTestSkipped(ITestResult result) {
        String name = fullName(result);
        Throwable cause = result.getThrowable();
        log.warn("<-- Test SKIPPED: {}", name);
        ExtentReportManager.logSkip(
            "Test SKIPPED" + (cause != null ? " — " + cause.getMessage() : ""));
    }

    @Override
    public void onTestFailedButWithinSuccessPercentage(ITestResult result) {
        log.warn("Test failed within success percentage: {}", fullName(result));
        ExtentReportManager.logWarning("Test failed within acceptable success percentage");
    }

    // ------------------------------------------------------------------ //
    //  Private helpers                                                     //
    // ------------------------------------------------------------------ //

    private String fullName(ITestResult result) {
        return result.getTestClass().getRealClass().getSimpleName()
            + "." + result.getMethod().getMethodName();
    }
}
