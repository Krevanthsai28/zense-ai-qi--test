package com.automation.stepdefinitions;

import org.junit.Assert;

import com.automation.drivers.DriverManager;
import com.automation.pages.BasePage;

import io.cucumber.java.en.Given;
import io.cucumber.java.en.When;
import io.cucumber.java.en.Then;

/**
 * CommonSteps - Generic reusable step definitions for common browser actions.
 */
public class CommonSteps {

    private BasePage basePage;

    public CommonSteps() {
        basePage = new BasePage();
    }

    // ========================
    // NAVIGATION
    // ========================

    @Given("I open the browser and navigate to {string}")
    public void iOpenBrowserAndNavigateTo(String url) {
        basePage.navigateTo(url);
    }

    @When("I navigate back")
    public void iNavigateBack() {
        basePage.navigateBack();
    }

    @When("I navigate forward")
    public void iNavigateForward() {
        basePage.navigateForward();
    }

    @When("I refresh the page")
    public void iRefreshThePage() {
        basePage.refreshPage();
    }

    // ========================
    // PAGE VALIDATIONS
    // ========================

    @Then("the page title should equal {string}")
    public void thePageTitleShouldEqual(String title) {
        Assert.assertEquals(title, basePage.getPageTitle());
    }

    @Then("the URL should contain {string}")
    public void theUrlShouldContain(String urlFragment) {
        Assert.assertTrue("URL should contain: " + urlFragment,
                basePage.getCurrentUrl().contains(urlFragment));
    }

    @Then("the URL should be {string}")
    public void theUrlShouldBe(String expectedUrl) {
        Assert.assertEquals(expectedUrl, basePage.getCurrentUrl());
    }

    // ========================
    // ALERT ACTIONS
    // ========================

    @When("I accept the alert")
    public void iAcceptTheAlert() {
        basePage.acceptAlert();
    }

    @When("I dismiss the alert")
    public void iDismissTheAlert() {
        basePage.dismissAlert();
    }

    @Then("the alert text should be {string}")
    public void theAlertTextShouldBe(String expectedText) {
        Assert.assertEquals(expectedText, basePage.getAlertText());
    }

    @When("I type {string} in the alert and accept")
    public void iTypeInTheAlertAndAccept(String text) {
        basePage.typeInAlert(text);
    }

    // ========================
    // FRAME ACTIONS
    // ========================

    @When("I switch to frame {int}")
    public void iSwitchToFrame(int index) {
        basePage.switchToFrame(index);
    }

    @When("I switch to frame {string}")
    public void iSwitchToFrame(String nameOrId) {
        basePage.switchToFrame(nameOrId);
    }

    @When("I switch to default content")
    public void iSwitchToDefaultContent() {
        basePage.switchToDefaultContent();
    }

    // ========================
    // WINDOW ACTIONS
    // ========================

    @When("I switch to the new window")
    public void iSwitchToTheNewWindow() {
        basePage.switchToNewWindow();
    }

    @When("I switch to window with title {string}")
    public void iSwitchToWindowWithTitle(String title) {
        basePage.switchToWindowByTitle(title);
    }

    @When("I close the current window")
    public void iCloseTheCurrentWindow() {
        basePage.closeCurrentWindow();
    }

    @When("I open a new tab")
    public void iOpenANewTab() {
        basePage.openNewTab();
    }

    @Then("the number of open windows should be {int}")
    public void theNumberOfOpenWindowsShouldBe(int count) {
        Assert.assertEquals(count, basePage.getWindowCount());
    }

    // ========================
    // SCROLL ACTIONS
    // ========================

    @When("I scroll to the top of the page")
    public void iScrollToTheTop() {
        basePage.scrollToTop();
    }

    @When("I scroll to the bottom of the page")
    public void iScrollToTheBottom() {
        basePage.scrollToBottom();
    }

    // ========================
    // COOKIE ACTIONS
    // ========================

    @When("I delete all cookies")
    public void iDeleteAllCookies() {
        basePage.deleteAllCookies();
    }

    // ========================
    // WAIT ACTIONS
    // ========================

    @When("I wait for {int} seconds")
    public void iWaitForSeconds(int seconds) {
        basePage.waitForSeconds(seconds);
    }

    @When("I wait for the page to load")
    public void iWaitForPageToLoad() {
        basePage.waitForPageLoad();
    }
}
