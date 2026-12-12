'use strict';

// Session step definitions: logging in to the back office with the users registry, the login form and its refusals,
// logging out, who the session is, and what the account may open (its sections, a page it may not see).
//
// The other step files: umbraco-content.steps.js (the content tree, creating, saving, publishing, previewing,
// unpublishing, rolling back, scheduling and trashing documents), umbraco-library.steps.js (the media library, the
// members, and the read-only lists of the settings and the users) and umbraco-site.steps.js (the front end).

const { Given, When, Then } = require('@cucumber/cucumber');
const h = require('./umbraco-helpers');

/** The sections of the back office the account has: the labels of the tabs in its header. */
async function sectionNames(page) {
  const tabs = page.locator('umb-backoffice-header-sections uui-tab');
  await tabs.first().waitFor({ state: 'visible', timeout: h.WAIT.page }).catch(() => {});
  return (await tabs.evaluateAll((els) => els.map((e) => e.getAttribute('label') || '')).catch(() => [])).filter(Boolean);
}

/**
 * Log in to the back office with an account of the users registry in cucumber.js (`worldParameters.users`), by its
 * handle, and make sure the session is that account's. The first time in a run the account goes through the login
 * form; after that its session is put back.
 *
 * Example #1: Given I am a logged in user with the "administrator" user
 * Example #2: Given I am a logged in user with the "editor" user
 * Example #3: Given we are a logged in user with the "writer" user
 * Example #4: And I am a logged in user with the "editor" user
 * Example #5: When I am a logged in user with the "administrator" user
 *
 * Fails with: The "editor" user could not log in to the back office: Oops! We couldn't log you in. Please check your credentials and try again.
 * Hint: Check its email and password in worldParameters.users; the build of the site makes the account "editor@example.com".
 */
Given(/^(I am|we are) a logged in user with the "([^"]*)" user$/, async function (pronounCase, handle) {
  await h.signInAs(this, handle);
});

/**
 * Log in through the back office's login form with the email address and the password of an account of the users
 * registry, and assert nothing: the step to use when the scenario is about the login itself.
 *
 * Example #1: When I log in with the "editor" user
 * Example #2: When I log in with the "writer" user
 * Example #3: When we log in with the "administrator" user
 * Example #4: And I log in with the "editor" user
 * Example #5: When log in with the "writer" user
 *
 */
When(/^(I |we )*log in with the "([^"]*)" user$/, async function (pronounCase, handle) {
  const user = h.resolveUser(this, handle);
  await h.dropSession(this);
  await h.submitLogin(this.page, this, user.email, user.password);
});

/**
 * Fill in the back office's login form with an email address and a password as typed in the step, and send it. It
 * asserts nothing. Five refused logins in a row lock a real account: the refusals of a suite use an address the site
 * does not have.
 *
 * Example #1: When I log in to the back office as "nobody@example.com" with the password "not-the-right-one"
 * Example #2: When I log in to the back office as "nobody@example.org" with the password "whatever1"
 * Example #3: When we log in to the back office as "someone@example.com" with the password "wrong-password"
 * Example #4: And I log in to the back office as "nobody@example.com" with the password "x1234567"
 * Example #5: When log in to the back office as "nobody@example.com" with the password "nope12345"
 *
 */
When(/^(I |we )*log in to the back office as "([^"]*)" with the password "([^"]*)"$/, async function (pronounCase, email, password) {
  if (!this.cmsSecrets.includes(password)) this.cmsSecrets.push(password);
  await h.dropSession(this);
  await h.submitLogin(this.page, this, email, password);
});

/**
 * Forget the browser's session on the site: a visitor.
 *
 * Example #1: Given I am not logged in
 * Example #2: Given we are not logged in
 * Example #3: And I am not logged in
 * Example #4: When I am not logged in
 * Example #5: Given I am not logged in
 *
 */
Given(/^(I am|we are) not logged in$/, async function (pronounCase) {
  await h.dropSession(this);
});

/**
 * The login form refused the login, and says so with this message.
 *
 * Example #1: Then the back office should refuse the login with "Oops! We couldn't log you in."
 * Example #2: Then the back office should refuse the login with "Please check your credentials and try again."
 * Example #3: And the back office should refuse the login with "Oops! We couldn't log you in. Please check your credentials and try again."
 * Example #4: Then the back office should refuse the login with "check your credentials"
 * Example #5: Then the back office should refuse the login with "Oops!"
 *
 * Fails with: The back office did not refuse the login with "Your account is locked."; it says "Oops! We couldn't log you in. Please check your credentials and try again."
 * Hint: The message is the login form's own; open /umbraco/login and send a wrong password to read it.
 */
Then(/^the back office should refuse the login with "([^"]*)"$/, async function (expected) {
  const said = await h.until(() => h.loginError(this.page), h.WAIT.element);
  if (!h.holds(said, expected)) {
    throw h.failure(this.page, `The back office did not refuse the login with "${expected}"; ${said ? `it says "${said}"` : 'it shows no refusal'}.`, { hint: 'The message is the login form\'s own; open /umbraco/login and send a wrong password to read it.' });
  }
});

/**
 * The page shows the back office's login form.
 *
 * Example #1: Then I should see the back office login form
 * Example #2: Then we should see the back office login form
 * Example #3: And I should see the back office login form
 * Example #4: Then I should not see the back office login form
 * Example #5: And we should not see the back office login form
 *
 * Fails with: The page shows the back office login form.
 * Hint: The browser is a visitor's: log in first ("Given I am a logged in user with the "editor" user").
 */
Then(/^(I |we )*should( not)? see the back office login form$/, async function (pronounCase, not) {
  const form = h.loginForm(this.page);
  const shown = await h.until(async () => {
    const v = await form.email.isVisible().catch(() => false);
    return not ? (v ? '' : 'gone') : (v ? 'shown' : '');
  }, h.WAIT.page);
  if (not && !shown) throw h.failure(this.page, 'The page shows the back office login form.', { hint: 'The browser is a visitor\'s: log in first ("Given I am a logged in user with the "editor" user").' });
  if (!not && !shown) throw h.failure(this.page, 'The page shows no back office login form.', { hint: 'Log out first ("Given I am not logged in"), then open /umbraco.' });
});

/**
 * The back office knows the browser's session as this account of the users registry (its own API says so), or, with
 * "not", as no account at all.
 *
 * Example #1: Then I should be logged in to the back office as "editor"
 * Example #2: Then I should not be logged in to the back office
 * Example #3: Then we should be logged in to the back office as "administrator"
 * Example #4: And I should not be logged in to the back office
 * Example #5: Then I should be logged in to the back office as "writer"
 *
 * Fails with: The back office does not know the session as "administrator@example.com"; it is "editor@example.com"'s.
 * Hint: The login may have been refused: read the message on the login page.
 */
Then(/^(I |we )*should( not)? be logged in to the back office(?: as "([^"]*)")?$/, async function (pronounCase, not, handle) {
  if (not && handle) throw h.friendly({ message: 'A "should not be logged in" step names no account.', hint: 'Write "Then I should not be logged in to the back office".' });
  if (!not && !handle) throw h.friendly({ message: 'A "should be logged in" step names the account.', hint: 'Write "Then I should be logged in to the back office as "editor"".' });
  if (not) {
    const gone = await h.until(async () => ((await h.currentUser(this)) ? '' : 'none'), h.WAIT.element);
    if (gone !== 'none') throw h.failure(this.page, `The back office knows the session as "${await h.currentUser(this)}"; it should have none.`, { hint: 'Log out first ("When I log out of the back office").' });
    return;
  }
  const user = h.resolveUser(this, handle);
  const who = await h.until(async () => {
    const w = await h.currentUser(this);
    return h.same(w, user.email) ? w : '';
  }, h.WAIT.element) || (await h.currentUser(this));
  if (!h.same(who, user.email)) {
    throw h.failure(this.page, `The back office does not know the session as "${user.email}"; it ${who ? `is "${who}"'s` : 'has no session'}.`, { hint: 'The login may have been refused: read the message on the login page.' });
  }
});

/**
 * Log out of the back office through the profile of the account (the button with its initials) and its "Logout".
 *
 * Example #1: When I log out of the back office
 * Example #2: When we log out of the back office
 * Example #3: And I log out of the back office
 * Example #4: Then I log out of the back office
 * Example #5: When log out of the back office
 *
 * Fails with: The back office has no profile button: no account is logged in.
 * Hint: Log in first ("Given I am a logged in user with the "editor" user").
 */
When(/^(I |we )*log out of the back office$/, async function (pronounCase) {
  if (!/\/umbraco\/section\//.test(this.page.url())) await h.goOffice(this.page, this, '/section/content').catch(() => {});
  const profile = this.page.getByRole('button', { name: /^User profile for / });
  if (!(await profile.isVisible().catch(() => false))) {
    throw h.failure(this.page, 'The back office has no profile button: no account is logged in.', { hint: 'Log in first ("Given I am a logged in user with the "editor" user").' });
  }
  await profile.click();
  const out = h.modal(this.page).getByRole('button', { name: 'Logout', exact: true });
  await out.waitFor({ state: 'visible', timeout: h.WAIT.element });
  await Promise.all([
    this.page.waitForURL(/\/umbraco\/(logout|login)/, { timeout: h.WAIT.page }).catch(() => {}),
    out.click(),
  ]);
  await h.settle(this.page);
  this.cmsSignedIn = '';
});

/**
 * The back office offers this section to the account (its tab in the header), or, with "not", does not.
 *
 * Example #1: Then the back office should offer the section "Settings"
 * Example #2: Then the back office should not offer the section "Settings"
 * Example #3: And the back office should offer the section "Media"
 * Example #4: Then the back office should offer the section "Members"
 * Example #5: And the back office should not offer the section "Users"
 *
 * Fails with: The back office does not offer the section "Settings"; it offers "Content, Library".
 * Hint: The sections come from the user groups of the account; log in with another one.
 */
Then(/^the back office should( not)? offer the section "([^"]*)"$/, async function (not, name) {
  if (!/\/umbraco\/section\//.test(this.page.url())) await h.goOffice(this.page, this, '/section/content');
  const names = await sectionNames(this.page);
  const has = names.some((t) => h.same(t, name));
  if (!not && !has) throw h.failure(this.page, `The back office does not offer the section "${name}"; it offers "${names.join(', ')}".`, { hint: 'The sections come from the user groups of the account; log in with another one.' });
  if (not && has) throw h.failure(this.page, `The back office offers the section "${name}".`, { hint: 'The sections come from the user groups of the account; log in with another one.' });
});

/**
 * Open a section of the back office by its tab in the header.
 *
 * Example #1: When I open the "Media" section
 * Example #2: When I open the "Members" section
 * Example #3: When we open the "Settings" section
 * Example #4: And I open the "Users" section
 * Example #5: When I open the "Content" section
 *
 * Fails with: The back office offers no section "Settings"; it offers "Content, Library".
 * Hint: The sections come from the user groups of the account; log in with another one.
 */
When(/^(I |we )*open the "([^"]*)" section$/, async function (pronounCase, name) {
  if (!/\/umbraco\/section\//.test(this.page.url())) await h.goOffice(this.page, this, '/section/content');
  const names = await sectionNames(this.page);
  const label = names.find((t) => h.same(t, name));
  if (!label) {
    throw h.failure(this.page, `The back office offers no section "${name}"; it offers "${names.join(', ')}".`, { hint: 'The sections come from the user groups of the account; log in with another one.' });
  }
  await this.page.locator(`umb-backoffice-header-sections uui-tab[label="${label}"]`).click();
  await this.page.waitForURL(/\/umbraco\/section\//, { timeout: h.WAIT.page }).catch(() => {});
  await h.settle(this.page);
});

/**
 * Open a page of the back office by its route under /umbraco ("/section/settings"), and wait until it has settled.
 *
 * Example #1: When I go to the back office page "/section/settings"
 * Example #2: When I go to the back office page "/section/media"
 * Example #3: When we go to the back office page "/section/member-management"
 * Example #4: And I go to the back office page "/section/user-management"
 * Example #5: When I go to the back office page "/section/content"
 *
 */
When(/^(I |we )*go to the back office page "([^"]*)"$/, async function (pronounCase, route) {
  await h.goOffice(this.page, this, route);
});

/**
 * The back office refuses the page to the account: it shows its "Not found" page in place of the section.
 *
 * Example #1: Then the back office should deny the page
 * Example #2: And the back office should deny the page
 * Example #3: Then the back office should deny the page
 * Example #4: Then the back office should deny the page
 * Example #5: And the back office should deny the page
 *
 * Fails with: The back office did not deny the page; it shows the section.
 * Hint: The account may open it: its user groups allow the section.
 */
Then(/^the back office should deny the page$/, async function () {
  const denied = await h.until(async () => h.holds(await h.deepText(this.page), 'The requested route could not be found'), h.WAIT.page);
  if (!denied) throw h.failure(this.page, 'The back office did not deny the page; it shows the section.', { hint: 'The account may open it: its user groups allow the section.' });
});
