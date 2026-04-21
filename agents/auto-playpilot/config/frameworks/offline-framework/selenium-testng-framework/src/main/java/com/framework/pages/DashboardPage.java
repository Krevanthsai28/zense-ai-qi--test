package com.framework.pages;

import com.framework.base.BasePage;
import org.openqa.selenium.By;

/**
 * Page Object for the Dashboard / Home page (post-login).
 * Replace locators with those from your actual application.
 */
public class DashboardPage extends BasePage {

    private final By welcomeMessage  = By.cssSelector(".welcome-msg, h2.dashboard-title");
    private final By logoutLink      = By.id("logoutLink");
    private final By userProfileIcon = By.id("userProfile");
    private final By notificationBell = By.id("notifications");

    public DashboardPage() {
        super();
    }

    @Override
    public boolean isPageLoaded() {
        boolean visible = waits.isElementVisible(welcomeMessage);
        log.info("DashboardPage loaded: {}", visible);
        return visible;
    }

    public String getWelcomeMessage() {
        return actions.getText(welcomeMessage);
    }

    public boolean isLogoutVisible() {
        return actions.isDisplayed(logoutLink);
    }

    public LoginPage clickLogout() {
        log.info("Clicking Logout");
        actions.click(logoutLink);
        return new LoginPage();
    }

    public void clickUserProfile() {
        actions.click(userProfileIcon);
    }

    public void clickNotifications() {
        actions.click(notificationBell);
    }
}
