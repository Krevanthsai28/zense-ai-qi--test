@smoke @login
Feature: Login Functionality
  As a user
  I want to be able to login to the application
  So that I can access the protected features

  Background:
    Given I am on the login page

  @smoke @positive
  Scenario: Successful login with valid credentials
    When I enter username "admin"
    And I enter password "admin123"
    And I click the login button
    Then I should be on the home page
    And I should see welcome message

  @smoke @negative
  Scenario: Login with invalid credentials
    When I login with username "invalid" and password "invalid123"
    Then I should see an error message

  @regression @negative
  Scenario Outline: Login with invalid credential combinations
    When I enter username "<username>"
    And I enter password "<password>"
    And I click the login button
    Then I should see error message "<errorMessage>"

    Examples:
      | username | password   | errorMessage              |
      | admin    | wrong      | Invalid password          |
      | unknown  | admin123   | User not found            |
      |          | admin123   | Username is required      |
      | admin    |            | Password is required      |

  @regression
  Scenario: Login with remember me checked
    When I enter username "admin"
    And I enter password "admin123"
    And I check remember me checkbox
    And I click the login button
    Then I should be on the home page

  @regression
  Scenario: Navigate to forgot password page
    When I click forgot password link
    Then the URL should contain "forgot-password"
