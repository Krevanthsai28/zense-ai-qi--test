package com.automation.stepdefinitions;

import org.junit.Assert;

import com.automation.pages.HomePage;

import io.cucumber.java.en.Given;
import io.cucumber.java.en.When;
import io.cucumber.java.en.Then;

public class HomeSteps {

    private HomePage homePage;

    public HomeSteps() {
        homePage = new HomePage();
    }

    @Then("I should be on the home page")
    public void iShouldBeOnTheHomePage() {
        Assert.assertTrue("User should be on home page", homePage.isUserLoggedIn());
    }

    @Then("I should see welcome message")
    public void iShouldSeeWelcomeMessage() {
        Assert.assertTrue("Welcome message should be displayed", homePage.isWelcomeMessageDisplayed());
    }

    @Then("the welcome message should contain {string}")
    public void theWelcomeMessageShouldContain(String expectedText) {
        String actualMessage = homePage.getWelcomeMessage();
        Assert.assertTrue("Welcome message should contain: " + expectedText,
                actualMessage.contains(expectedText));
    }

    @When("I search for {string}")
    public void iSearchFor(String query) {
        homePage.searchFor(query);
    }

    @When("I click logout")
    public void iClickLogout() {
        homePage.clickLogout();
    }

    @When("I click on navigation link {string}")
    public void iClickOnNavLink(String linkText) {
        homePage.clickNavLink(linkText);
    }

    @When("I hover on profile dropdown")
    public void iHoverOnProfileDropdown() {
        homePage.hoverOnProfile();
    }

    @Then("the page title should be {string}")
    public void thePageTitleShouldBe(String expectedTitle) {
        Assert.assertEquals(expectedTitle, homePage.getPageTitleText());
    }

    @Then("the page title should contain {string}")
    public void thePageTitleShouldContain(String expectedText) {
        Assert.assertTrue("Page title should contain: " + expectedText,
                homePage.getPageTitleText().contains(expectedText));
    }

    @Then("the current URL should contain {string}")
    public void theCurrentUrlShouldContain(String expectedUrl) {
        Assert.assertTrue("URL should contain: " + expectedUrl,
                homePage.getCurrentUrl().contains(expectedUrl));
    }
}
