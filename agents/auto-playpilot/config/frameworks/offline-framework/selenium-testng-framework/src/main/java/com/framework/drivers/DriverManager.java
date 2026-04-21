package com.framework.drivers;

import com.framework.config.ConfigReader;
import io.github.bonigarcia.wdm.WebDriverManager;
import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;
import org.openqa.selenium.WebDriver;
import org.openqa.selenium.chrome.ChromeDriver;
import org.openqa.selenium.chrome.ChromeOptions;
import org.openqa.selenium.edge.EdgeDriver;
import org.openqa.selenium.edge.EdgeOptions;
import org.openqa.selenium.firefox.FirefoxDriver;
import org.openqa.selenium.firefox.FirefoxOptions;

import java.time.Duration;

/**
 * Thread-safe WebDriver manager using {@link ThreadLocal}.
 *
 * <p>Supports Chrome, Firefox, and Edge. Automatically downloads the
 * correct driver binary via WebDriverManager.
 *
 * <p>Usage:
 * <pre>
 *   DriverManager.initDriver("chrome", false);
 *   WebDriver driver = DriverManager.getDriver();
 *   // ... run tests ...
 *   DriverManager.quitDriver();
 * </pre>
 */
public class DriverManager {

    private static final Logger log = LogManager.getLogger(DriverManager.class);
    private static final ThreadLocal<WebDriver> driverThreadLocal = new ThreadLocal<>();

    private DriverManager() {}

    // ------------------------------------------------------------------ //
    //  Public API                                                          //
    // ------------------------------------------------------------------ //

    /** Returns the WebDriver bound to the current thread. */
    public static WebDriver getDriver() {
        return driverThreadLocal.get();
    }

    /**
     * Initialises a new WebDriver for the current thread.
     *
     * @param browser  "chrome" | "firefox" | "edge" (case-insensitive)
     * @param headless whether to run in headless mode
     */
    public static void initDriver(String browser, boolean headless) {
        if (driverThreadLocal.get() != null) {
            log.warn("Driver already exists for this thread — quitting before re-init");
            quitDriver();
        }

        WebDriver driver = createDriver(browser, headless);
        applyTimeouts(driver);
        driver.manage().window().maximize();
        driverThreadLocal.set(driver);
        log.info("WebDriver initialised | Browser: {} | Headless: {}", browser, headless);
    }

    /** Quits the driver and removes it from the ThreadLocal. */
    public static void quitDriver() {
        WebDriver driver = driverThreadLocal.get();
        if (driver != null) {
            try {
                driver.quit();
                log.info("WebDriver quit successfully");
            } catch (Exception e) {
                log.warn("Exception while quitting driver: {}", e.getMessage());
            } finally {
                driverThreadLocal.remove();
            }
        }
    }

    // ------------------------------------------------------------------ //
    //  Private helpers                                                     //
    // ------------------------------------------------------------------ //

    private static WebDriver createDriver(String browser, boolean headless) {
        switch (browser.toLowerCase().trim()) {

            case "firefox": {
                WebDriverManager.firefoxdriver().setup();
                FirefoxOptions options = new FirefoxOptions();
                if (headless) options.addArguments("--headless");
                return new FirefoxDriver(options);
            }

            case "edge": {
                WebDriverManager.edgedriver().setup();
                EdgeOptions options = new EdgeOptions();
                if (headless) options.addArguments("--headless");
                return new EdgeDriver(options);
            }

            case "chrome":
            default: {
                WebDriverManager.chromedriver().setup();
                ChromeOptions options = new ChromeOptions();
                if (headless) options.addArguments("--headless=new");
                options.addArguments(
                    "--no-sandbox",
                    "--disable-dev-shm-usage",
                    "--disable-extensions",
                    "--disable-gpu",
                    "--window-size=1920,1080"
                );
                return new ChromeDriver(options);
            }
        }
    }

    private static void applyTimeouts(WebDriver driver) {
        int implicit    = ConfigReader.getImplicitWait();
        int pageTimeout = ConfigReader.getPageLoadTimeout();
        driver.manage().timeouts().implicitlyWait(Duration.ofSeconds(implicit));
        driver.manage().timeouts().pageLoadTimeout(Duration.ofSeconds(pageTimeout));
    }
}
