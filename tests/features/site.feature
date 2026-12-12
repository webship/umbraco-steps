@site
Feature: The pages of the site
  As a visitor of the site
  I want to find its pages and write to it
  So that I can read it and reach its people

  Scenario: The main navigation leads to the blog
    Given I am not logged in
    When I go to the homepage
    Then the main navigation should offer "Blog"
    And the main navigation should offer "Contact"
    When I open "Blog" from the main navigation
    Then I should be on "/blog/"
    And I should see "My Blog Post"

  Scenario: A page that is not there
    Given I am not logged in
    Then the path "/no-such-page/" should show the page not found page

  Scenario: The contact form asks for its fields
    Given I am not logged in
    When I go to "/contact/"
    And I send the form of the field "Email" empty
    Then the field "Name" should show the error "The Name field is required."
    And the field "Email" should show the error "The Email field is required."
    And the field "Message" should show the error "The Message field is required."

  Scenario: The contact form refuses an address that is not one
    Given I am not logged in
    When I go to "/contact/"
    And I send the form with:
      | Name    | A visitor of a test |
      | Email   | not-an-address      |
      | Message | Hello from a test.  |
    Then the field "Email" should show the error "The Email field is not a valid e-mail address."
    And the field "Name" should show no error

  Scenario: The contact form takes a message
    Given I am not logged in
    When I go to "/contact/"
    And I send the form with:
      | Name    | A visitor of a test |
      | Email   | visitor@example.com |
      | Message | Hello from a test.  |
    Then I should see "Message submitted"
