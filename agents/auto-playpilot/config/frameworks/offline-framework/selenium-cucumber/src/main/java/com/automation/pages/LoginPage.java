package com.automation.pages;

import org.openqa.selenium.WebElement;
import org.openqa.selenium.support.FindBy;

/**
 * LoginPage - Page Object for the Login page.
 * Demonstrates usage of BasePage reusable actions with POM pattern.
 */
public class LoginPage extends BasePage {

    // ========================
    // WEB ELEMENTS
    // ========================

    @FindBy(id = "username")
    private WebElement usernameField;

    @FindBy(id = "password")
    private WebElement passwordField;

    @FindBy(id = "loginButton")
    private WebElement loginButton;

    @FindBy(css = ".error-message")
    private WebElement errorMessage;

    @FindBy(linkText = "Forgot Password?")
    private WebElement forgotPasswordLink;

    @FindBy(id = "rememberMe")
    private WebElement rememberMeCheckbox;

    // ========================
    // PAGE ACTIONS
    // ========================

    public LoginPage navigateToLoginPage(String url) {
        navigateTo(url);
        logger.info("Navigated to login page");
        return this;
    }

    public LoginPage enterUsername(String username) {
        type(usernameField, username);
        logger.info("Entered username: {}", username);
        return this;
    }

    public LoginPage enterPassword(String password) {
        type(passwordField, password);
        logger.info("Entered password");
        return this;
    }

    public void clickLogin() {
        click(loginButton);
        logger.info("Clicked login button");
    }

    public void login(String username, String password) {
        enterUsername(username);
        enterPassword(password);
        clickLogin();
        logger.info("Performed login action");
    }

    public String getErrorMessage() {
        return getText(errorMessage);
    }

    public boolean isErrorMessageDisplayed() {
        return isElementDisplayed(errorMessage);
    }

    public void clickForgotPassword() {
        click(forgotPasswordLink);
    }

    public void checkRememberMe() {
        checkCheckbox(rememberMeCheckbox);
    }

    public void uncheckRememberMe() {
        uncheckCheckbox(rememberMeCheckbox);
    }

    public boolean isLoginButtonEnabled() {
        return isElementEnabled(loginButton);
    }
}
