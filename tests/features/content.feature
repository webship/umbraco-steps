@content
Feature: Writing and publishing content
  As an editor of the site
  I want to create pages in the content tree, publish them, and take them back
  So that the site shows what it should, when it should

  Scenario: The content tree shows the pages of the site
    Given I am a logged in user with the "editor" user
    Then the content tree should show "Blog"
    And the content tree should show "My Blog Post"
    When I open "Blog" in the content tree
    Then the status of the item should be "Published"

  Scenario: An editor writes a blog post and publishes it
    Given I am a logged in user with the "editor" user
    When I create a "Blogpost" item under "Blog" named "Webship test post"
    And I set the property "Page Title" to "A post written by a test"
    And I set the property "Excerpt" to "The first lines of the post."
    And I save and publish the item
    Then the back office should notify "Document published"
    And the status of the item should be "Published"
    And the history of the item should show "Content saved and Published"
    And the path "/blog/webship-test-post/" should show "A post written by a test"

  Scenario: A post without its mandatory properties is saved, not published
    Given I am a logged in user with the "editor" user
    When I create a "Blogpost" item under "Blog" named "Webship incomplete post"
    And I save and publish the item
    Then the back office should notify an error "Document could not be published, but we saved it for you"
    And the property "Page Title" should show the error "Value cannot be empty"
    And the property "Excerpt" should show the error "Value cannot be empty"
    And the status of the item should be "Unpublished"

  Scenario: A writer saves a draft and may not publish it
    Given I am a logged in user with the "writer" user
    When I create a "Blogpost" item under "Blog" named "Webship writer draft"
    And I set the property "Page Title" to "A draft of a writer"
    And I set the property "Excerpt" to "Waiting for an editor."
    Then I should not be able to "Save and publish" the item
    When I save the item
    Then the status of the item should be "Unpublished"
    And the path "/blog/webship-writer-draft/" should show the page not found page

  Scenario: An unpublished post leaves the site
    Given I am a logged in user with the "editor" user
    When I create a "Blogpost" item under "Blog" named "Webship short post"
    And I set the property "Page Title" to "A post for a short while"
    And I set the property "Excerpt" to "Here, then gone."
    And I save and publish the item
    Then the back office should notify "Document published"
    When I unpublish the item
    Then the back office should notify "Document unpublished"
    And the path "/blog/webship-short-post/" should show the page not found page

  Scenario: A change is rolled back to the published version
    Given I am a logged in user with the "editor" user
    When I create a "Blogpost" item under "Blog" named "Webship rollback post"
    And I set the property "Page Title" to "A post to roll back"
    And I set the property "Excerpt" to "The published lines."
    And I save and publish the item
    Then the back office should notify "Document published"
    When I set the property "Excerpt" to "A change to take back."
    And I save the item
    Then the status of the item should be "Published (pending changes)"
    When I roll the item back to its published version
    Then the back office should notify "Document has been rolled back"
    And the property "Excerpt" should hold "The published lines."
    And the history of the item should show "Content rolled back"

  Scenario: A post is scheduled to be published later
    Given I am a logged in user with the "editor" user
    When I create a "Blogpost" item under "Blog" named "Webship scheduled post"
    And I set the property "Page Title" to "A post for next month"
    And I set the property "Excerpt" to "Not yet."
    And I save the item
    And I schedule the item to be published in 30 days
    Then the back office should notify "A schedule for publishing has been updated"
    And the info of the item should show "Publish at"
    And the status of the item should be "Unpublished"

  Scenario: The preview shows the saved draft
    Given I am a logged in user with the "editor" user
    When I create a "Blogpost" item under "Blog" named "Webship preview post"
    And I set the property "Page Title" to "A post seen in the preview"
    And I set the property "Excerpt" to "Only in the preview."
    And I save and preview the item
    Then the preview should show "A post seen in the preview"
    And the status of the item should be "Unpublished"

  Scenario: A post goes to the recycle bin
    Given I am a logged in user with the "editor" user
    When I create a "Blogpost" item under "Blog" named "Webship trashed post"
    And I set the property "Page Title" to "A post for the bin"
    And I set the property "Excerpt" to "Soon gone."
    And I save the item
    And I move the item to the recycle bin
    Then the recycle bin should hold "Webship trashed post"
    And the content tree should not show "Webship trashed post"
