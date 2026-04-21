package com.automation.hooks;

import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;
import org.openqa.selenium.OutputType;
import org.openqa.selenium.TakesScreenshot;
import org.openqa.selenium.WebDriver;

import com.automation.config.ConfigReader;
import com.automation.drivers.DriverManager;

import io.cucumber.java.After;
import io.cucumber.java.AfterStep;
import io.cucumber.java.Before;
import io.cucumber.java.BeforeAll;
import io.cucumber.java.AfterAll;
import io.cucumber.java.Scenario;

public class Hooks {

    private static final Logger logger = LogManager.getLogger(Hooks.class);

    @BeforeAll
    public static void beforeAll() {
        logger.info("========================================");
        logger.info("Starting Test Suite Execution");
        logger.info("Environment: {}", ConfigReader.get("environment", "qa"));
        logger.info("Browser: {}", ConfigReader.getBrowser());
        logger.info("Base URL: {}", ConfigReader.getBaseUrl());
        logger.info("========================================");
    }

    @Before
    public void setUp(Scenario scenario) {
        logger.info("----------------------------------------");
        logger.info("Starting Scenario: {}", scenario.getName());
        logger.info("Tags: {}", scenario.getSourceTagNames());
        logger.info("----------------------------------------");

        DriverManager.initDriver();
    }

    @AfterStep
    public void afterStep(Scenario scenario) {
        if (scenario.isFailed() && ConfigReader.getBoolean("screenshot.on.failure", true)) {
            captureScreenshot(scenario);
        }
    }

    @After
    public void tearDown(Scenario scenario) {
        if (scenario.isFailed()) {
            logger.error("Scenario FAILED: {}", scenario.getName());
            captureScreenshot(scenario);
        } else {
            logger.info("Scenario PASSED: {}", scenario.getName());
            if (ConfigReader.getBoolean("screenshot.on.pass", false)) {
                captureScreenshot(scenario);
            }
        }

        DriverManager.quitDriver();
        logger.info("Browser closed for scenario: {}", scenario.getName());
    }

    @AfterAll
    public static void afterAll() {
        logger.info("========================================");
        logger.info("Test Suite Execution Completed");
        logger.info("========================================");
    }

    private void captureScreenshot(Scenario scenario) {
        try {
            WebDriver driver = DriverManager.getDriver();
            byte[] screenshot = ((TakesScreenshot) driver).getScreenshotAs(OutputType.BYTES);
            scenario.attach(screenshot, "image/png", scenario.getName());
            logger.info("Screenshot captured for scenario: {}", scenario.getName());
        } catch (Exception e) {
            logger.error("Failed to capture screenshot for scenario: {}", scenario.getName(), e);
        }
    }
}
