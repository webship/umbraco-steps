@must-fail
Feature: Assertions that must fail
  Each scenario asserts something that is not true on the test site, at its last step: a step that cannot fail proves
  nothing. tests/check-must-fail.js runs them and checks each fails with the message its description announces, and a
  hint. They only read the site.

  Scenario: An account that is not the one logged in
    Fails with: The back office does not know the session as "administrator@example.com"; it is "editor@example.com"'s.
    Given I am a logged in user with the "editor" user
    Then I should be logged in to the back office as "administrator"

  Scenario: A visitor is not logged in
    Fails with: The back office does not know the session as "editor@example.com"; it has no session.
    Given I am not logged in
    Then I should be logged in to the back office as "editor"

  @js-off
  Scenario: A refusal the login form does not give
    Fails with: The back office did not refuse the login with "Your account is locked."; it says "Oops! We couldn't log you in. Please check your credentials and try again."
    Given I am not logged in
    When I log in to the back office as "nobody@example.com" with the password "not-the-right-one"
    Then the back office should refuse the login with "Your account is locked."

  Scenario: A section the writer does not have
    Fails with: The back office does not offer the section "Settings"; it offers "Content, Library".
    Given I am a logged in user with the "writer" user
    Then the back office should offer the section "Settings"

  Scenario: A section the administrator has
    Fails with: The back office offers the section "Members".
    Given I am a logged in user with the "administrator" user
    Then the back office should not offer the section "Members"

  Scenario: A page the account may open
    Fails with: The back office did not deny the page; it shows the section.
    Given I am a logged in user with the "writer" user
    When I go to the back office page "/section/content"
    Then the back office should deny the page

  Scenario: An item the content tree does not have
    Fails with: The content tree has no item "Careers".
    Given I am a logged in user with the "editor" user
    Then the content tree should show "Careers"

  Scenario: A status the item does not have
    Fails with: The status of the item is "Published", not "Unpublished".
    Given I am a logged in user with the "editor" user
    When I open "Blog" in the content tree
    Then the status of the item should be "Unpublished"

  Scenario: An action the writer may not take
    Fails with: The "Save and publish" action of the document is turned off for this account.
    Given I am a logged in user with the "writer" user
    When I open "Blog" in the content tree
    Then I should be able to "Save and publish" the item

  Scenario: An action the editor may take
    Fails with: The "Save and publish" action of the document is on for this account.
    Given I am a logged in user with the "editor" user
    When I open "Blog" in the content tree
    Then I should not be able to "Save and publish" the item

  Scenario: A type the parent does not allow
    Fails with: The item "Blog" does not allow a "Product" under it; it allows "Blogpost".
    Given I am a logged in user with the "editor" user
    When I create a "Product" item under "Blog" named "Webship wrong type"

  Scenario: A notification the back office did not show
    Fails with: The back office did not notify "Document published"; it notified nothing.
    Given I am a logged in user with the "editor" user
    When I open "Blog" in the content tree
    Then the back office should notify "Document published"

  Scenario: An item the media library does not have
    Fails with: The media library has no item "Webship nothing".
    Given I am a logged in user with the "editor" user
    Then the media library should show "Webship nothing"

  Scenario: A group the member is not in
    Fails with: The members list shows "member@example.com", but not in the group "Gold"
    Given I am a logged in user with the "administrator" user
    Then the members list should show "member@example.com" in the group "Gold"

  Scenario: A document type the site does not have
    Fails with: The document types do not include "Gallery".
    Given I am a logged in user with the "administrator" user
    Then the document types should include "Gallery"

  Scenario: A page that is there
    Fails with: The path "/" answered 200, not 404.
    Given I am not logged in
    Then the path "/" should show the page not found page

  Scenario: A link the main navigation does not have
    Fails with: The main navigation does not offer "Careers"; it offers "Home, Products, People, About Us, Blog, Contact".
    Given I am not logged in
    When I go to the homepage
    Then the main navigation should offer "Careers"

  Scenario: An error a field does not show
    Fails with: The field "Name" does not show the error "The Name field is required."; it shows none.
    Given I am not logged in
    When I go to "/contact/"
    Then the field "Name" should show the error "The Name field is required."

  Scenario: An account the registry does not have
    Fails with: The users registry has no account "nobody".
    Given I am a logged in user with the "nobody" user
