@library
Feature: Media, members and the lists of the back office
  As an administrator of the site
  I want to keep its media and its members, and read its types and accounts
  So that pages have their images, and the site its readers

  Scenario: The media library holds the starter images
    Given I am a logged in user with the "editor" user
    Then the media library should show "Design"
    And the media library should show "People"

  Scenario: An image is uploaded into a new folder
    Given I am a logged in user with the "editor" user
    When I create a "Folder" media item under "Media" named "Webship test folder"
    And I upload "test-image.png" as an "Image" media item under "Webship test folder" named "Webship test image"
    Then the media library should show "Webship test folder"
    And the media library should show "Webship test image"

  Scenario: The members list shows the member of the site
    Given I am a logged in user with the "administrator" user
    Then the members list should show "member@example.com" in the group "Subscribers"
    And the member groups should include "Subscribers"

  Scenario: An administrator adds a member to a group
    Given I am a logged in user with the "administrator" user
    When I create the member "Webship Test Member" with the email "webship-member@example.com" in the group "Subscribers"
    Then the members list should show "webship-member@example.com" in the group "Subscribers"

  Scenario: The types and the accounts of the site are listed
    Given I am a logged in user with the "administrator" user
    Then the document types should include "Blogpost"
    And the media types should include "Image"
    And the users should include "Writer"
    And the user groups should include "Editors"
