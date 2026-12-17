<p align="center"><img src="https://raw.githubusercontent.com/webship/umbraco-steps/2.0.x/assets/logo.svg" alt="Umbraco logo" width="160"></p>

# umbraco-steps

[![Test](https://github.com/webship/umbraco-steps/actions/workflows/test.yml/badge.svg)](https://github.com/webship/umbraco-steps/actions/workflows/test.yml)

<!-- links:start -->
**Links:** [npm](https://www.npmjs.com/package/@webship-js/umbraco-steps) · [GitHub](https://github.com/webship/umbraco-steps) · [Issues](https://github.com/webship/umbraco-steps/issues) · [Changelog](https://github.com/webship/umbraco-steps/blob/2.0.x/CHANGELOG.md) · [Webship-js](https://webship.co/docs/webship-js/2.0.x)
<!-- links:end -->

Cucumber step definitions for testing Umbraco CMS, the open-source .NET content management system (MIT), with
[webship-js](https://webship.co/docs/webship-js/2.0.x), a BDD browser automation harness built on Playwright and
Cucumber-js. The pack covers what people do in the back office and on the site:

- **logging in and out**: an account of the users registry by its handle, the login form, a refused login, who the
  session is, logging out, the sections an account has, and a page its user groups deny;
- **content**: the content tree (and a parent that lists its children as a collection), creating a document of a type
  under a parent, its text properties, saving, publishing, the errors of a mandatory property, the actions a writer
  may not take, unpublishing, the preview, scheduling a publish, the status, info and history of a document, rolling it
  back to its published version, and the recycle bin;
- **media and members**: a folder of the media library, an image uploaded into it, the members list and its groups,
  creating a member in a group;
- **the lists an administrator reads**: document types, media types, member types, data types, templates, member
  groups, users and user groups (a suite only reads them);
- **the site**: its main navigation, a page that is not there, a page after a publish, and a form that posts back to
  its page with the errors its server writes (the starter kit's contact form).

The back office is a single-page application of web components (their parts live in shadow roots). It talks to its
Management API, shows loaders while it waits, marks a workspace action that has finished with a state, and shows its
notifications for a few seconds only, so the pack notes each one as it shows. Every step waits for the page's load, for
the requests to come back, for the loaders to go and for those signals. No step waits on the clock.

What a scenario makes is removed at its end, even when it fails, through the back office's own Management API by the
manager account: the documents it created (from the tree and from the recycle bin), the media it created and the
members it created.

No step phrase names the platform: a scenario reads `When I save and publish the item` and
`Then the back office should notify "Document published"`.

The pack tests the open-source release only: no paid add-on, no cloud service, no account of the vendor.

CI builds a real site with [DDEV](https://ddev.com) on the runner (the official templates 19.0.0 with the official
starter kit, installed unattended on SQLite and run in the Production environment, the accounts and the member of the
suite), runs the whole suite against it twice on every push and pull request, checks after each run that the site
holds what it held before, then runs the assertions that must fail. See [The test site](#the-test-site) and [`.github/workflows/test.yml`](.github/workflows/test.yml).

## Logging in first

Most scenarios start by logging in, so these are the steps to know first:

| Step | What it does |
| --- | --- |
| `Given I am a logged in user with the "editor" user` | Logs in to the back office as an account of the users registry, by its handle. The first time in a run through the form, then its session is put back |
| `When I log in with the "editor" user` | Fills and sends the login form, and asserts nothing: for scenarios about the login itself |
| `When I log in to the back office as "nobody@example.com" with the password "wrong"` | The login form with an email address and a password as typed |
| `Given I am not logged in` | The browser forgets its session: a visitor |
| `Then I should be logged in to the back office as "editor"` / `should not be logged in to the back office` | The back office's own API knows the session as that account, or none |
| `When I log out of the back office` | The profile button and its "Logout" |
| `Then the back office should refuse the login with "Oops! We couldn't log you in."` | The login form refused what it was sent |
| `Then I should see the back office login form` / `should not see` | The login form |
| `Then the back office should offer the section "Settings"` / `should not offer` | The sections of the account |
| `When I open the "Media" section` / `When I go to the back office page "/section/settings"` | A section, by its tab or its route |
| `Then the back office should deny the page` | The back office's "Not found" in place of a section the account may not open |

```gherkin
Scenario: An editor logs in and out
  Given I am not logged in
  When I log in with the "editor" user
  Then I should be logged in to the back office as "editor"
  When I log out of the back office
  Then I should not be logged in to the back office
```

## From nothing to a green run

What the machine needs: Docker, [DDEV](https://ddev.com), git, python3, and Node.js 24 or later with npm. The site runs
in DDEV's web container (capped at 1.5 GB), with the .NET SDK copied from its official image: no .NET on the machine.

**1. The site.** Either way makes the same site: the official templates 19.0.0 with the official starter kit, the
accounts `administrator@example.com`, `editor@example.com` and `writer@example.com` (password `dD.123123ddd`), and the
member `member@example.com` in the group "Subscribers" (see [The test site](#the-test-site)).

The pack's own build script (the one CI runs) makes it in a DDEV project:

```bash
git clone https://github.com/webship/umbraco-steps.git
SITE_DIR="$PWD/umbraco-site" umbraco-steps/.github/scripts/build-ddev-site.sh
```

The site answers at `https://umbracosteps.ddev.site`, its back office at `https://umbracosteps.ddev.site/umbraco`.

In the [Webship Workspace](https://github.com/webship/workspace) (container-based, DDEV by default), its plugin for
this platform builds the same site in a sites folder and wires this pack into the testing setup of the site. Its
accounts are the same three, with the workspace's shared password:

```bash
bash core/scripts/plugins.sh --require @webship.co/workspace-umbraco --with-needs
bash core/scripts/plugins.sh --activate umbraco --with-needs
bash core/scripts/plugins.sh --install umbraco
bash dev/cmd-umbraco-project.sh umbracosite --install --add-users
bash dev/cmd-tools-testing.sh umbracosite --run
```

That site answers at `https://umbracosite.ddev.site`.

**2. A test project.**

```bash
mkdir site-tests && cd site-tests
npm init -y
npm install --save-dev webship-js @webship-js/umbraco-steps
npx init-webship-js
```

**3. `cucumber.js`.** Add the pack's step definitions after webship-js's own, and give the world its parameters:

```javascript
requireModule: ['tsx/cjs'],
require: [
  'node_modules/webship-js/tests/step-definitions/**/*.js',
  'node_modules/@webship-js/umbraco-steps/tests/step-definitions/**/*.js',
],
tags: process.env.CUCUMBER_TAGS || 'not @wip and not @must-fail',
worldParameters: {
  launchUrl: process.env.LAUNCH_URL || 'https://umbracosteps.ddev.site',
  // The account that removes what a scenario made, through the Management API: an account of the Administrators group.
  manager: 'administrator',
  users: {
    administrator: { email: 'administrator@example.com', password: process.env.CMS_ADMINISTRATOR_PASSWORD || 'dD.123123ddd' },
    editor: { email: 'editor@example.com', password: process.env.CMS_EDITOR_PASSWORD || 'dD.123123ddd' },
    writer: { email: 'writer@example.com', password: process.env.CMS_WRITER_PASSWORD || 'dD.123123ddd' },
  },
  // … webship-js's own parameters (minWaitTime, screenshot …)
},
```

This repository's own [`cucumber.js`](cucumber.js) is a whole example.

**4. A feature.** Copy one of the pack's features (they ship in
`node_modules/@webship-js/umbraco-steps/tests/features/`) into `tests/features/`, or write one:

```gherkin
Feature: The blog
  Scenario: An editor publishes a post
    Given I am a logged in user with the "editor" user
    When I create a "Blogpost" item under "Blog" named "Test post"
    And I set the property "Page Title" to "A post written by a test"
    And I set the property "Excerpt" to "The first lines of the post."
    And I save and publish the item
    Then the back office should notify "Document published"
    And the path "/blog/test-post/" should show "A post written by a test"
```

**5. Run.** Set `LAUNCH_URL` to the site's address (the default is the build script's), and run:

```bash
LAUNCH_URL=https://umbracosteps.ddev.site npx cucumber-js
LAUNCH_URL=https://umbracosite.ddev.site npx cucumber-js       # the Workspace's site
npx cucumber-js tests/features/content.feature                 # one feature
CUCUMBER_TAGS=@library npx cucumber-js                         # one tag
```

## Install

```bash
npm install --save-dev webship-js @webship-js/umbraco-steps
```

Then add its steps to `cucumber.js`, after those of webship-js, as in [From nothing to a green run](#from-nothing-to-a-green-run).

In the [Webship Workspace](https://webship.co/docs/webship-workspace/1.0.x) (container-based, DDEV by default), the [`@webship.co/workspace-umbraco`](https://github.com/webship/workspace-umbraco) plugin builds a site and wires this pack into its tests: see [its Install section](https://github.com/webship/workspace-umbraco#install).

## Steps

Each step's JSDoc in [`tests/step-definitions/`](tests/step-definitions) gives five ways to write it and what it says
when it fails.

### Content

| Step | What it does |
| --- | --- |
| `When I create a "Blogpost" item under "Blog" named "Test post"` | The parent's "Create item for" button, the type in its dialog, and the name; removed at the end |
| `When I open "Blog" in the content tree` | A document of the tree, or of a parent's collection |
| `Then the content tree should show "Blog"` / `should not show` | The tree, expanded until it shows, or a parent's collection |
| `When I set the property "Page Title" to "…"` / `Then the property "Excerpt" should hold "…"` | A text property of the document |
| `When I save the item` / `When I save and publish the item` | The workspace actions |
| `Then the back office should notify "Document published"` / `notify an error "…"` | A notification (toast) shown since the page loaded |
| `Then the property "Page Title" should show the error "Value cannot be empty"` | A property's validation error |
| `Then I should not be able to "Save and publish" the item` / `should be able to` | An action the account's groups turn off |
| `When I unpublish the item` | "View more options", "Unpublish" |
| `When I schedule the item to be published in 30 days` | "Schedule publish", "Publish at" |
| `When I save and preview the item` / `Then the preview should show "…"` | The preview tab |
| `When I open the info of the item` | The Info view |
| `Then the status of the item should be "Published"` | "Published", "Unpublished", "Published (pending changes)" |
| `Then the info of the item should show "Publish at"` / `the history of the item should show "Content saved and Published"` | The Info view's details and history |
| `When I roll the item back to its published version` | "Rollback", the version marked "Current published version" |
| `When I move the item to the recycle bin` / `Then the recycle bin should hold "…"` | "Trash…", and the Recycle Bin |

### Media, members and the lists

| Step | What it does |
| --- | --- |
| `When I create a "Folder" media item under "Media" named "Test folder"` | A media item of a type, saved; removed at the end |
| `When I upload "test-image.png" as an "Image" media item under "Test folder" named "Test image"` | An upload (the pack ships `test-image.png` and `test-file.txt`); removed at the end |
| `Then the media library should show "Design"` / `should not show` | The media tree |
| `When I create the member "Test Member" with the email "test-member@example.com" in the group "Subscribers"` | A member with a password of its own (never shown); removed at the end |
| `Then the members list should show "member@example.com" in the group "Subscribers"` / `should not show` | The members list |
| `Then the document types should include "Blogpost"` | Also media types, member types, data types, templates, member groups, users, user groups |

### The site

| Step | What it does |
| --- | --- |
| `Then the main navigation should offer "Blog"` / `When I open "Blog" from the main navigation` | The header's navigation |
| `Then the path "/no-such-page/" should show the page not found page` | The 404 status |
| `Then the path "/blog/test-post/" should show "…"` | The 200 status and a text of the page |
| `When I send the form with:` (a table) / `When I send the form of the field "Email" empty` | A form of the page, its fields by placeholder |
| `Then the field "Email" should show the error "The Email field is required."` / `should show no error` | The message the server wrote under a field |

## Rules of a suite

- **Accounts are configuration.** The build makes them; a scenario never creates or deletes one.
- **What a scenario makes, it removes**, at its end and even when it fails. Members are site records, not accounts of
  the registry: a scenario may create one, and it is removed at its end.
- **A refused login uses an address the site does not have**: five refusals in a row lock a real account.
- **The manager is an administrator**: the clean-up uses the Management API with its account, never a step.

## What the site does that a suite meets

- A refused login answers 401, and the back office asks for the current user before it shows the form (401 too): the
  browser logs "Failed to load resource" for them, so such scenarios carry `@js-off`.
- Save leaves no notification: the step waits for the action's `state="success"` and the item's own address.
- A document saved and never published is "Unpublished", not "Draft".
- The Blog of the starter kit lists its posts as a collection: they show in its "Child items" view, not in the tree.
- The tree's own buttons ("Create item for …", "View actions for …") show only while the item is hovered.
- A form left with changes asks the browser before it leaves the page; the pack answers "leave".
- The preview sets a cookie: in the same browser, the site shows the draft at its address until the preview ends.
- The templates of 19.0.0 name the starter kit 18.0.0, which cannot go with 19: the build pins the starter kit to the
  site's release.

## Users and roles

The accounts this suite signs in as, each with a real role of Umbraco (the build makes them with its own tools).

| User | Role in Umbraco | What they can do |
| --- | --- | --- |
| `administrator` | Administrators | Everything |
| `editor` | Editors | Creates, updates and publishes content |
| `writer` | Writers | Creates and updates content, cannot publish |

Roles as Umbraco documents them: https://docs.umbraco.com/umbraco-cms/fundamentals/data/users/

## Test users

| Handle | User group | Used for |
| --- | --- | --- |
| `administrator` | Administrators | the lists, the members, and the clean-up through the Management API |
| `editor` | Editors (creates, updates and publishes content) | content, media |
| `writer` | Writers (creates and updates content, may not publish it) | a draft, and what a writer may not do |

## The test site

[`.github/scripts/build-ddev-site.sh`](.github/scripts/build-ddev-site.sh) makes it in a DDEV project (`generic`, the
web container capped at 1.5 GB, no database container):

1. the .NET SDK image (MIT) copied into the web image; `dotnet new umbraco` from the official templates
   `Umbraco.Templates` 19.0.0 with the starter kit `Umbraco.TheStarterKit` of the same release, on SQLite;
2. `dotnet publish`, run in the Production environment as a daemon of the web container, behind the project's router;
3. the unattended install (the administrator account), from a file of the project read once and removed;
4. through the Management API, by the site script ([`site/umbraco-site.py`](site/umbraco-site.py)): the accounts
   `editor` and `writer` in their user groups, the member group "Subscribers" and the member `member@example.com`.

The site script reads the password on stdin, never on a command line. `COUNTS_ONLY=1` prints what the site holds
(documents, the recycle bins, media, document types, members, member groups, users, user groups);
`ACCOUNTS_ONLY=1` puts the accounts back.

The pack is proven on the 19.x line, whose back office keeps its session in a cookie. The long-term-support line
(17.x) signs in to its Management API with tokens instead, and its starter kit's pages are not published by the
install: the pack does not cover it yet.

## Learned from the platform's own tests

The platform's own Playwright acceptance suite (`tests/Umbraco.Tests.AcceptanceTest` of umbraco/Umbraco-CMS, MIT) gave
these scenarios and their waits: a save is finished when its action shows `state="success"`, the tree's buttons show on
hover, rollback to an earlier version from the Info view, scheduled publishing, a mandatory property's error, and the
members' form (username, email, password, group). The pack's code is its own.

## The assertions that must fail

[`tests/must-fail/assertions.feature`](tests/must-fail/assertions.feature) asserts what the site is not (an account
that is not the one logged in, a section a writer does not have, an action a writer may not take, a type a parent does
not allow, a page that is there …). `npm run test:must-fail` runs them and checks that each one fails with its message
and a hint, so a step that would pass anywhere is caught.

## Logo

The logo is the Umbraco mark from [Simple Icons](https://simpleicons.org) 16.37.0 (CC0-1.0), in the brand colour
`#3544B1` Simple Icons gives. Umbraco and its logo are trademarks of Umbraco A/S; the logo is shown only to name the
software the pack tests, and is not covered by the pack's licence.

## Sponsor

Webship-js, its step packs, Webship Workspace and its plugins are free and open source. If they help your team, please [sponsor Webship](https://webship.co/sponsor). Sponsorship keeps them working with every new release of the platforms they test.

## License

MIT, see [LICENSE](LICENSE).
