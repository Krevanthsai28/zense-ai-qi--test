package com.framework.pages;

import com.framework.base.BasePage;
import org.openqa.selenium.By;

/**
 * Page Object for the Login page.
 *
 * <p>Replace the locators below with those from your actual application.
 * The base URL is read from {@code config.properties} → the browser opens
 * it automatically in {@code BaseTest.setUp()}.
 */
public class LoginPage extends BasePage {

    // ------------------------------------------------------------------ //
    //  Locators — update these for your application                       //
    // ------------------------------------------------------------------ //

    private final By usernameField  = By.id("username");
    private final By passwordField  = By.id("password");
    private final By loginButton    = By.id("loginBtn");
    private final By errorMessage   = By.cssSelector(".error-message, .alert-danger");
    private final By pageHeading    = By.tagName("h1");
    private final By rememberMe     = By.id("rememberMe");
    private final By forgotPassword = By.linkText("Forgot Password?");

    // ------------------------------------------------------------------ //
    //  Constructor                                                         //
    // ------------------------------------------------------------------ //

    public LoginPage() {
        super();
    }

    // ------------------------------------------------------------------ //
    //  Page validation                                                     //
    // ------------------------------------------------------------------ //

    @Override
    public boolean isPageLoaded() {
        boolean visible = waits.isElementVisible(loginButton);
        log.info("LoginPage loaded: {}", visible);
        return visible;
    }

    // ------------------------------------------------------------------ //
    //  Individual field interactions                                       //
    // ------------------------------------------------------------------ //

    public LoginPage enterUsername(String username) {
        log.info("Enter username: {}", username);
        actions.clearAndType(usernameField, username);
        return this;
    }

    public LoginPage enterPassword(String password) {
        log.info("Entering password");
        actions.clearAndType(passwordField, password);
        return this;
    }

    public LoginPage clickLoginButton() {
        log.info("Click Login button");
        actions.click(loginButton);
        return this;
    }

    public LoginPage checkRememberMe() {
        actions.checkCheckbox(rememberMe);
        return this;
    }

    public void clickForgotPassword() {
        actions.click(forgotPassword);
    }

    // ------------------------------------------------------------------ //
    //  Compound actions                                                    //
    // ------------------------------------------------------------------ //

    /** Convenience: fill credentials and click login in one call. */
    public void login(String username, String password) {
        enterUsername(username)
            .enterPassword(password)
            .clickLoginButton();
    }

    // ------------------------------------------------------------------ //
    //  Assertions / state queries                                          //
    // ------------------------------------------------------------------ //

    public boolean isErrorDisplayed() {
        return actions.isDisplayed(errorMessage);
    }

    public String getErrorMessage() {
        return actions.getText(errorMessage);
    }

    public String getPageHeading() {
        return actions.getText(pageHeading);
    }

    public String getUsernameFieldValue() {
        return actions.getAttribute(usernameField, "value");
    }
}
