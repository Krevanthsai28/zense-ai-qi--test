package com.automation.utils;

import java.time.Duration;
import java.util.function.Function;

import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;
import org.openqa.selenium.By;
import org.openqa.selenium.NoSuchElementException;
import org.openqa.selenium.WebDriver;
import org.openqa.selenium.WebElement;
import org.openqa.selenium.support.ui.FluentWait;
import org.openqa.selenium.support.ui.WebDriverWait;
import org.openqa.selenium.support.ui.ExpectedConditions;

import com.automation.config.ConfigReader;
import com.automation.drivers.DriverManager;

public class WaitUtil {

    private static final Logger logger = LogManager.getLogger(WaitUtil.class);

    public static WebElement fluentWait(By locator, int timeoutSeconds, int pollingMillis) {
        FluentWait<WebDriver> fluentWait = new FluentWait<>(DriverManager.getDriver())
                .withTimeout(Duration.ofSeconds(timeoutSeconds))
                .pollingEvery(Duration.ofMillis(pollingMillis))
                .ignoring(NoSuchElementException.class);

        return fluentWait.until(new Function<WebDriver, WebElement>() {
            @Override
            public WebElement apply(WebDriver driver) {
                return driver.findElement(locator);
            }
        });
    }

    public static WebElement fluentWait(By locator) {
        return fluentWait(locator, ConfigReader.getExplicitWait(), 500);
    }

    public static void waitForUrlContains(String urlFragment, int timeoutSeconds) {
        WebDriverWait wait = new WebDriverWait(DriverManager.getDriver(), Duration.ofSeconds(timeoutSeconds));
        wait.until(ExpectedConditions.urlContains(urlFragment));
    }

    public static void waitForTitleContains(String titleFragment, int timeoutSeconds) {
        WebDriverWait wait = new WebDriverWait(DriverManager.getDriver(), Duration.ofSeconds(timeoutSeconds));
        wait.until(ExpectedConditions.titleContains(titleFragment));
    }

    public static boolean waitForElementStaleness(WebElement element, int timeoutSeconds) {
        WebDriverWait wait = new WebDriverWait(DriverManager.getDriver(), Duration.ofSeconds(timeoutSeconds));
        return wait.until(ExpectedConditions.stalenessOf(element));
    }

    public static void waitForNumberOfWindows(int expectedWindows, int timeoutSeconds) {
        WebDriverWait wait = new WebDriverWait(DriverManager.getDriver(), Duration.ofSeconds(timeoutSeconds));
        wait.until(ExpectedConditions.numberOfWindowsToBe(expectedWindows));
    }
}
