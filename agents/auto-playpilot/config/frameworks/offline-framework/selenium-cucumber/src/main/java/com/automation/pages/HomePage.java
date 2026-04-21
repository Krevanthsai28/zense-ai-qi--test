package com.automation.pages;

import java.util.List;

import org.openqa.selenium.By;
import org.openqa.selenium.WebElement;
import org.openqa.selenium.support.FindBy;

/**
 * HomePage - Page Object for the Home/Dashboard page.
 * Demonstrates usage of BasePage reusable actions with POM pattern.
 */
public class HomePage extends BasePage {

    // ========================
    // WEB ELEMENTS
    // ========================

    @FindBy(css = ".welcome-message")
    private WebElement welcomeMessage;

    @FindBy(id = "searchBox")
    private WebElement searchBox;

    @FindBy(id = "searchButton")
    private WebElement searchButton;

    @FindBy(id = "logoutButton")
    private WebElement logoutButton;

    @FindBy(css = ".nav-menu")
    private WebElement navigationMenu;

    @FindBy(css = ".nav-menu a")
    private List<WebElement> navLinks;

    @FindBy(id = "profileDropdown")
    private WebElement profileDropdown;

    @FindBy(css = ".notification-badge")
    private WebElement notificationBadge;

    // ========================
    // PAGE ACTIONS
    // ========================

    public String getWelcomeMessage() {
        return getText(welcomeMessage);
    }

    public boolean isWelcomeMessageDisplayed() {
        return isElementDisplayed(welcomeMessage);
    }

    public HomePage searchFor(String query) {
        type(searchBox, query);
        click(searchButton);
        logger.info("Searched for: {}", query);
        return this;
    }

    public void clickLogout() {
        click(logoutButton);
        logger.info("Clicked logout");
    }

    public void clickNavLink(String linkText) {
        click(By.linkText(linkText));
        logger.info("Clicked nav link: {}", linkText);
    }

    public int getNavLinkCount() {
        return navLinks.size();
    }

    public void hoverOnProfile() {
        hoverOver(profileDropdown);
        logger.info("Hovered on profile dropdown");
    }

    public String getNotificationCount() {
        return getText(notificationBadge);
    }

    public boolean isUserLoggedIn() {
        return isElementDisplayed(welcomeMessage);
    }

    public String getPageTitleText() {
        return getPageTitle();
    }
}
