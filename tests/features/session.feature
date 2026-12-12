@session
Feature: Logging in and out of the back office
  As an editor or a writer of the site
  I want to log in to the back office and out again
  So that the site knows whose work it is, and what each account may do

  Scenario: An editor logs in through the form and out again
    Given I am not logged in
    When I log in with the "editor" user
    Then I should be logged in to the back office as "editor"
    When I log out of the back office
    Then I should not be logged in to the back office

  # The refused login answers 401, which the browser logs as an error of the page.
  @js-off
  Scenario: An unknown account is refused by the login form
    Given I am not logged in
    When I log in to the back office as "nobody@example.com" with the password "not-the-right-one"
    Then the back office should refuse the login with "Oops! We couldn't log you in. Please check your credentials and try again."
    And I should not be logged in to the back office

  # The back office asks for the current user before it shows the form, and gets a 401.
  @js-off
  Scenario: A visitor who opens the back office is asked to log in
    Given I am not logged in
    When I go to the back office page "/section/content"
    Then I should see the back office login form

  Scenario: Each account of the registry logs in
    Given I am a logged in user with the "administrator" user
    Then I should be logged in to the back office as "administrator"
    Given I am a logged in user with the "editor" user
    Then I should be logged in to the back office as "editor"
    Given I am a logged in user with the "writer" user
    Then I should be logged in to the back office as "writer"

  Scenario: The administrator has every section
    Given I am a logged in user with the "administrator" user
    Then the back office should offer the section "Settings"
    And the back office should offer the section "Users"
    And the back office should offer the section "Members"

  Scenario: A writer has the content, and not the settings
    Given I am a logged in user with the "writer" user
    Then the back office should offer the section "Content"
    And the back office should not offer the section "Settings"
    And the back office should not offer the section "Media"
    When I go to the back office page "/section/settings"
    Then the back office should deny the page
