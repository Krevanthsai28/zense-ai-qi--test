package com.framework.base;

import com.framework.config.ConfigReader;
import com.framework.drivers.DriverManager;
import com.framework.listeners.TestListener;
import com.framework.reports.ExtentReportManager;
import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;
import org.openqa.selenium.WebDriver;
import org.testng.annotations.AfterMethod;
import org.testng.annotations.AfterSuite;
import org.testng.annotations.BeforeMethod;
import org.testng.annotations.BeforeSuite;
import org.testng.annotations.Listeners;

/**
 * Base test class — every test class must extend this.
 *
 * <p>Lifecycle:
 * <ul>
 *   <li>{@code @BeforeSuite}  — Initialise Extent Reports</li>
 *   <li>{@code @BeforeMethod} — Launch browser, navigate to base URL</li>
 *   <li>{@code @AfterMethod}  — Quit browser</li>
 *   <li>{@code @AfterSuite}   — Flush Extent Reports</li>
 * </ul>
 *
 * <p>The {@link TestListener} handles per-test reporting (pass/fail/screenshot).
 */
@Listeners(TestListener.class)
public class BaseTest {

    protected static final Logger log = LogManager.getLogger(BaseTest.class);

    /** WebDriver instance — available to every test method. */
    protected WebDriver driver;

    // ------------------------------------------------------------------ //
    //  Suite lifecycle                                                     //
    // ------------------------------------------------------------------ //

    @BeforeSuite(alwaysRun = true)
    public void initSuite() {
        ExtentReportManager.initReports();
        log.info("========== Test Suite Started ==========");
    }

    @AfterSuite(alwaysRun = true)
    public void tearDownSuite() {
        ExtentReportManager.flushReports();
        log.info("========== Test Suite Completed ==========");
    }

    // ------------------------------------------------------------------ //
    //  Method lifecycle                                                    //
    // ------------------------------------------------------------------ //

    @BeforeMethod(alwaysRun = true)
    public void setUp() {
        DriverManager.initDriver(ConfigReader.getBrowser(), ConfigReader.isHeadless());
        driver = DriverManager.getDriver();
        driver.get(ConfigReader.getBaseUrl());
        log.info("Browser launched | URL: {}", ConfigReader.getBaseUrl());
    }

    @AfterMethod(alwaysRun = true)
    public void tearDown() {
        DriverManager.quitDriver();
        log.info("Browser closed");
    }
}
