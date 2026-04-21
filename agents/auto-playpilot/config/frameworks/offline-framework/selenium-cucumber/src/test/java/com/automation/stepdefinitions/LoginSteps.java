package com.automation.stepdefinitions;

import org.junit.Assert;

import com.automation.pages.LoginPage;

import io.cucumber.java.en.Given;
import io.cucumber.java.en.When;
import io.cucumber.java.en.Then;
import io.cucumber.java.en.And;

public class LoginSteps {

    private LoginPage loginPage;

    public LoginSteps() {
        loginPage = new LoginPage();
    }

    @Given("I am on the login page")
    public void iAmOnTheLoginPage() {
        loginPage.navigateToLoginPage(com.automation.config.ConfigReader.getBaseUrl());
    }

    @Given("I navigate to {string}")
    public void iNavigateTo(String url) {
        loginPage.navigateTo(url);
    }

    @When("I enter username {string}")
    public void iEnterUsername(String username) {
        loginPage.enterUsername(username);
    }

    @When("I enter password {string}")
    public void iEnterPassword(String password) {
        loginPage.enterPassword(password);
    }

    @When("I click the login button")
    public void iClickTheLoginButton() {
        loginPage.clickLogin();
    }

    @When("I login with username {string} and password {string}")
    public void iLoginWith(String username, String password) {
        loginPage.login(username, password);
    }

    @Then("I should see an error message")
    public void iShouldSeeAnErrorMessage() {
        Assert.assertTrue("Error message should be displayed", loginPage.isErrorMessageDisplayed());
    }

    @Then("I should see error message {string}")
    public void iShouldSeeErrorMessage(String expectedMessage) {
        Assert.assertEquals(expectedMessage, loginPage.getErrorMessage());
    }

    @Then("the login button should be enabled")
    public void theLoginButtonShouldBeEnabled() {
        Assert.assertTrue("Login button should be enabled", loginPage.isLoginButtonEnabled());
    }

    @When("I click forgot password link")
    public void iClickForgotPasswordLink() {
        loginPage.clickForgotPassword();
    }

    @When("I check remember me checkbox")
    public void iCheckRememberMeCheckbox() {
        loginPage.checkRememberMe();
    }
}
