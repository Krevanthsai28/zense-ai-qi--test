package com.framework.base;

import com.framework.drivers.DriverManager;
import com.framework.utils.BrowserActions;
import com.framework.utils.WaitUtils;
import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;
import org.openqa.selenium.WebDriver;

/**
 * Base class for all Page Objects.
 *
 * <p>Provides ready-to-use references to:
 * <ul>
 *   <li>{@link WebDriver} — the current thread's driver</li>
 *   <li>{@link BrowserActions} — all browser interaction helpers</li>
 *   <li>{@link WaitUtils} — all wait strategies</li>
 * </ul>
 *
 * <p>Every concrete Page Object must implement {@link #isPageLoaded()}.
 */
public abstract class BasePage {

    protected WebDriver driver;
    protected BrowserActions actions;
    protected WaitUtils waits;
    protected static final Logger log = LogManager.getLogger(BasePage.class);

    protected BasePage() {
        this.driver  = DriverManager.getDriver();
        this.actions = new BrowserActions(driver);
        this.waits   = new WaitUtils(driver);
    }

    /**
     * Validates that the page is fully loaded.
     * Implement this in each concrete Page class.
     *
     * @return {@code true} if the page is loaded and ready for interaction
     */
    public abstract boolean isPageLoaded();
}
