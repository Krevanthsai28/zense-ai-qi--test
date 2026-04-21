@regression @home
Feature: Home Page Functionality
  As a logged in user
  I want to interact with the home page
  So that I can use the application features

  Background:
    Given I am on the login page
    When I login with username "admin" and password "admin123"
    Then I should be on the home page

  @smoke
  Scenario: Verify home page elements
    Then I should see welcome message
    And the welcome message should contain "Welcome"

  @regression
  Scenario: Search functionality
    When I search for "test query"
    Then the URL should contain "search"

  @regression
  Scenario: Logout from application
    When I click logout
    Then the URL should contain "login"

  @regression
  Scenario: Navigate through menu links
    When I click on navigation link "Settings"
    Then the URL should contain "settings"

  @regression
  Scenario: Verify page title
    Then the page title should contain "Home"
