package com.framework.utils;

import com.framework.config.ConfigReader;
import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;
import org.openqa.selenium.*;
import org.openqa.selenium.support.ui.ExpectedCondition;
import org.openqa.selenium.support.ui.ExpectedConditions;
import org.openqa.selenium.support.ui.FluentWait;
import org.openqa.selenium.support.ui.WebDriverWait;

import java.time.Duration;
import java.util.List;

/**
 * Comprehensive wait utility covering explicit waits, fluent waits,
 * and common condition helpers.
 *
 * <p>All timeout values default to {@code explicit.wait} from config.properties
 * but every method also has an overload accepting a custom seconds value.
 */
public class WaitUtils {

    private static final Logger log = LogManager.getLogger(WaitUtils.class);

    private final WebDriver driver;
    private final int defaultTimeout;

    public WaitUtils(WebDriver driver) {
        this.driver         = driver;
        this.defaultTimeout = ConfigReader.getExplicitWait();
    }

    // ------------------------------------------------------------------ //
    //  Internal helpers                                                    //
    // ------------------------------------------------------------------ //

    private WebDriverWait wait() {
        return new WebDriverWait(driver, Duration.ofSeconds(defaultTimeout));
    }

    private WebDriverWait wait(int seconds) {
        return new WebDriverWait(driver, Duration.ofSeconds(seconds));
    }

    // ------------------------------------------------------------------ //
    //  Visibility / Presence                                               //
    // ------------------------------------------------------------------ //

    public WebElement waitForVisible(By locator) {
        log.debug("Wait visible: {}", locator);
        return wait().until(ExpectedConditions.visibilityOfElementLocated(locator));
    }

    public WebElement waitForVisible(By locator, int timeoutSeconds) {
        return wait(timeoutSeconds).until(ExpectedConditions.visibilityOfElementLocated(locator));
    }

    public WebElement waitForPresent(By locator) {
        log.debug("Wait present in DOM: {}", locator);
        return wait().until(ExpectedConditions.presenceOfElementLocated(locator));
    }

    public WebElement waitForPresent(By locator, int timeoutSeconds) {
        return wait(timeoutSeconds).until(ExpectedConditions.presenceOfElementLocated(locator));
    }

    public List<WebElement> waitForAllVisible(By locator) {
        return wait().until(ExpectedConditions.visibilityOfAllElementsLocatedBy(locator));
    }

    // ------------------------------------------------------------------ //
    //  Clickability                                                        //
    // ------------------------------------------------------------------ //

    public WebElement waitForClickable(By locator) {
        log.debug("Wait clickable: {}", locator);
        return wait().until(ExpectedConditions.elementToBeClickable(locator));
    }

    public WebElement waitForClickable(By locator, int timeoutSeconds) {
        return wait(timeoutSeconds).until(ExpectedConditions.elementToBeClickable(locator));
    }

    public WebElement waitForClickable(WebElement element) {
        return wait().until(ExpectedConditions.elementToBeClickable(element));
    }

    // ------------------------------------------------------------------ //
    //  Invisibility                                                        //
    // ------------------------------------------------------------------ //

    public boolean waitForInvisible(By locator) {
        log.debug("Wait invisible: {}", locator);
        return wait().until(ExpectedConditions.invisibilityOfElementLocated(locator));
    }

    public boolean waitForInvisible(By locator, int timeoutSeconds) {
        return wait(timeoutSeconds).until(ExpectedConditions.invisibilityOfElementLocated(locator));
    }

    // ------------------------------------------------------------------ //
    //  Text / Attribute conditions                                         //
    // ------------------------------------------------------------------ //

    public boolean waitForTextPresent(By locator, String text) {
        log.debug("Wait for text '{}' in: {}", text, locator);
        return wait().until(ExpectedConditions.textToBePresentInElementLocated(locator, text));
    }

    public boolean waitForTextPresent(By locator, String text, int timeoutSeconds) {
        return wait(timeoutSeconds).until(ExpectedConditions.textToBePresentInElementLocated(locator, text));
    }

    public boolean waitForAttributeContains(By locator, String attribute, String value) {
        return wait().until(ExpectedConditions.attributeContains(locator, attribute, value));
    }

    // ------------------------------------------------------------------ //
    //  URL / Title conditions                                              //
    // ------------------------------------------------------------------ //

    public boolean waitForUrlContains(String urlFragment) {
        return wait().until(ExpectedConditions.urlContains(urlFragment));
    }

    public boolean waitForUrlToBe(String url) {
        return wait().until(ExpectedConditions.urlToBe(url));
    }

    public boolean waitForTitleContains(String title) {
        return wait().until(ExpectedConditions.titleContains(title));
    }

    public boolean waitForTitleToBe(String title) {
        return wait().until(ExpectedConditions.titleIs(title));
    }

    // ------------------------------------------------------------------ //
    //  Alert                                                               //
    // ------------------------------------------------------------------ //

    public Alert waitForAlert() {
        return wait().until(ExpectedConditions.alertIsPresent());
    }

    // ------------------------------------------------------------------ //
    //  Fluent wait                                                         //
    // ------------------------------------------------------------------ //

    /**
     * Fluent wait with custom polling interval — ideal for async / animated elements.
     */
    public WebElement fluentWaitForVisible(By locator, int timeoutSeconds, int pollingMs) {
        FluentWait<WebDriver> fw = new FluentWait<>(driver)
            .withTimeout(Duration.ofSeconds(timeoutSeconds))
            .pollingEvery(Duration.ofMillis(pollingMs))
            .ignoring(NoSuchElementException.class)
            .ignoring(StaleElementReferenceException.class);
        return fw.until(ExpectedConditions.visibilityOfElementLocated(locator));
    }

    public WebElement fluentWaitForClickable(By locator, int timeoutSeconds, int pollingMs) {
        FluentWait<WebDriver> fw = new FluentWait<>(driver)
            .withTimeout(Duration.ofSeconds(timeoutSeconds))
            .pollingEvery(Duration.ofMillis(pollingMs))
            .ignoring(NoSuchElementException.class)
            .ignoring(StaleElementReferenceException.class);
        return fw.until(ExpectedConditions.elementToBeClickable(locator));
    }

    // ------------------------------------------------------------------ //
    //  Generic condition                                                   //
    // ------------------------------------------------------------------ //

    public <T> T waitFor(ExpectedCondition<T> condition) {
        return wait().until(condition);
    }

    public <T> T waitFor(ExpectedCondition<T> condition, int timeoutSeconds) {
        return wait(timeoutSeconds).until(condition);
    }

    // ------------------------------------------------------------------ //
    //  Page load                                                           //
    // ------------------------------------------------------------------ //

    /**
     * Waits until {@code document.readyState === 'complete'}.
     */
    public void waitForPageLoad() {
        wait().until(d ->
            "complete".equals(((JavascriptExecutor) d).executeScript("return document.readyState"))
        );
        log.debug("Page fully loaded");
    }

    // ------------------------------------------------------------------ //
    //  Soft helpers (no exception on failure)                              //
    // ------------------------------------------------------------------ //

    public boolean isElementPresent(By locator) {
        try {
            driver.findElement(locator);
            return true;
        } catch (NoSuchElementException e) {
            return false;
        }
    }

    public boolean isElementVisible(By locator) {
        try {
            return driver.findElement(locator).isDisplayed();
        } catch (NoSuchElementException | StaleElementReferenceException e) {
            return false;
        }
    }

    // ------------------------------------------------------------------ //
    //  Hard wait (use sparingly)                                           //
    // ------------------------------------------------------------------ //

    /**
     * Unconditional sleep. Use ONLY when no explicit wait condition fits.
     */
    public void hardWait(long milliseconds) {
        try {
            log.warn("Using hard wait for {} ms — prefer explicit waits", milliseconds);
            Thread.sleep(milliseconds);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            log.error("Thread interrupted during hard wait", e);
        }
    }
}
