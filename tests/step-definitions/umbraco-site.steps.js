'use strict';

// Front-end step definitions: the pages the site renders on the server: its main navigation, a page that is not
// there, and a form that posts back to its page (the contact form of the starter kit) with the errors the server
// writes under its fields.

const { When, Then } = require('@cucumber/cucumber');
const h = require('./umbraco-helpers');

/** The main navigation of the page: the site header's own, else the first one. */
function navigation(page) {
  return page.locator('header nav, [role="banner"] nav, nav').first();
}

/**
 * The main navigation of the page offers a link of this text, or, with "not", does not.
 *
 * Example #1: Then the main navigation should offer "Blog"
 * Example #2: Then the main navigation should offer "Contact"
 * Example #3: And the main navigation should offer "About Us"
 * Example #4: Then the main navigation should not offer "Webship test post"
 * Example #5: And the main navigation should offer "Products"
 *
 * Fails with: The main navigation does not offer "Careers"; it offers "Home, Products, People, About Us, Blog, Contact".
 * Hint: The navigation lists the published pages under the home page that are not hidden from it.
 */
Then(/^the main navigation should( not)? offer "([^"]*)"$/, async function (not, words) {
  const page = this.page;
  const nav = navigation(page);
  await nav.waitFor({ state: 'visible', timeout: h.WAIT.element }).catch(() => {});
  const links = (await nav.getByRole('link').allTextContents().catch(() => [])).map((t) => t.trim()).filter(Boolean);
  const has = links.some((t) => h.same(t, words));
  if (!not && !has) throw h.failure(page, `The main navigation does not offer "${words}"; it offers "${links.join(', ')}".`, { hint: 'The navigation lists the published pages under the home page that are not hidden from it.' });
  if (not && has) throw h.failure(page, `The main navigation offers "${words}".`, { hint: 'The page is published and not hidden from the navigation.' });
});

/**
 * Follow a link of the main navigation, and wait until its page has settled.
 *
 * Example #1: When I open "Blog" from the main navigation
 * Example #2: When I open "Contact" from the main navigation
 * Example #3: When we open "About Us" from the main navigation
 * Example #4: And I open "Products" from the main navigation
 * Example #5: When I open "People" from the main navigation
 *
 * Fails with: The main navigation offers no "Careers"; it offers "Home, Products, People, About Us, Blog, Contact".
 * Hint: The navigation lists the published pages under the home page that are not hidden from it.
 */
When(/^(I |we )*open "([^"]*)" from the main navigation$/, async function (pronounCase, words) {
  const page = this.page;
  const nav = navigation(page);
  await nav.waitFor({ state: 'visible', timeout: h.WAIT.element }).catch(() => {});
  const link = nav.getByRole('link', { name: words, exact: true }).first();
  if (!(await link.isVisible().catch(() => false))) {
    const links = (await nav.getByRole('link').allTextContents().catch(() => [])).map((t) => t.trim()).filter(Boolean);
    throw h.failure(page, `The main navigation offers no "${words}"; it offers "${links.join(', ')}".`, { hint: 'The navigation lists the published pages under the home page that are not hidden from it.' });
  }
  await Promise.all([page.waitForEvent('framenavigated', { predicate: (f) => f === page.mainFrame(), timeout: h.WAIT.page }).catch(() => {}), link.click()]);
  await h.settle(page);
});

/**
 * A path of the site answers 404 (the site has no page there), and the browser shows its page.
 *
 * Example #1: Then the path "/no-such-page/" should show the page not found page
 * Example #2: Then the path "/blog/webship-test-post/" should show the page not found page
 * Example #3: And the path "/careers/" should show the page not found page
 * Example #4: Then the path "/products/nothing/" should show the page not found page
 * Example #5: And the path "/people/nobody/" should show the page not found page
 *
 * Fails with: The path "/blog/" answered 200, not 404.
 * Hint: The site has a published page there; unpublish it first, or check the path.
 */
Then(/^the path "([^"]*)" should show the page not found page$/, async function (path) {
  const response = await h.go(this.page, h.url(this, path));
  const status = response ? response.status() : 0;
  if (status !== 404) throw h.failure(this.page, `The path "${path}" answered ${status}, not 404.`, { hint: 'The site has a published page there; unpublish it first, or check the path.' });
});

/**
 * A path of the site answers 200 and its page shows this text.
 *
 * Example #1: Then the path "/blog/webship-test-post/" should show "A post written by a test"
 * Example #2: Then the path "/blog/" should show "Behind The Scenes"
 * Example #3: And the path "/contact/" should show "Send Us A Message"
 * Example #4: Then the path "/about-us/" should show "About Us"
 * Example #5: And the path "/" should show "Products"
 *
 * Fails with: The path "/blog/webship-test-post/" answered 404, not 200.
 * Hint: A page shows once it is published ("When I save and publish the item").
 */
Then(/^the path "([^"]*)" should show "([^"]*)"$/, async function (path, expected) {
  const response = await h.go(this.page, h.url(this, path));
  const status = response ? response.status() : 0;
  if (status !== 200) throw h.failure(this.page, `The path "${path}" answered ${status}, not 200.`, { hint: 'A page shows once it is published ("When I save and publish the item").' });
  const t = await this.page.locator('body').innerText().catch(() => '');
  if (!h.holds(t, expected)) throw h.failure(this.page, `The page of "${path}" does not show "${expected}".`, { hint: 'The page shows the published values; publish the item again after a change.' });
});

/** The form of the page that holds a field of this placeholder or name. */
function formWith(page, field) {
  return page.locator('main form').filter({ has: page.locator(`[placeholder="${field}"], [name="${field}"]`) }).first();
}

/**
 * Fill in the fields of the page's form by their placeholders (or names), and send it with its submit button. A field
 * left out of the table stays as it is.
 *
 * Example #1: When I send the form with:
 *   | Name    | A visitor           |
 *   | Email   | visitor@example.com |
 *   | Message | Hello from a test.  |
 * Example #2: When we send the form with:
 *   | Email | not-an-address |
 * Example #3: And I send the form with:
 *   | Name | A visitor |
 * Example #4: When I send the form with:
 *   | Message | Hello. |
 * Example #5: When send the form with:
 *   | Name  | Someone          |
 *   | Email | some@example.org |
 *
 * Fails with: The page has no form with the field "Phone".
 * Hint: The fields are named by their placeholders ("Name", "Email", "Message").
 */
When(/^(I |we )*send the form with:$/, async function (pronounCase, table) {
  const page = this.page;
  const rows = table.raw();
  const form = formWith(page, rows[0][0]);
  if (!(await form.isVisible().catch(() => false))) throw h.failure(page, `The page has no form with the field "${rows[0][0]}".`, { hint: 'The fields are named by their placeholders ("Name", "Email", "Message").' });
  for (const [field, value] of rows) {
    const input = form.locator(`[placeholder="${field}"], [name="${field}"]`).first();
    if (!(await input.isVisible().catch(() => false))) throw h.failure(page, `The page has no form with the field "${field}".`, { hint: 'The fields are named by their placeholders ("Name", "Email", "Message").' });
    await input.fill(value);
  }
  await Promise.all([
    page.waitForEvent('framenavigated', { predicate: (f) => f === page.mainFrame(), timeout: h.WAIT.page }).catch(() => {}),
    form.locator('[type="submit"]').first().click(),
  ]);
  await h.settle(page);
});

/**
 * Send the page's form that holds a field of this placeholder (or name) with nothing filled in.
 *
 * Example #1: When I send the form of the field "Email" empty
 * Example #2: When we send the form of the field "Name" empty
 * Example #3: And I send the form of the field "Message" empty
 * Example #4: When I send the form of the field "Email" empty
 * Example #5: When send the form of the field "Name" empty
 *
 * Fails with: The page has no form with the field "Phone".
 * Hint: The fields are named by their placeholders ("Name", "Email", "Message").
 */
When(/^(I |we )*send the form of the field "([^"]*)" empty$/, async function (pronounCase, field) {
  const page = this.page;
  const form = formWith(page, field);
  if (!(await form.isVisible().catch(() => false))) throw h.failure(page, `The page has no form with the field "${field}".`, { hint: 'The fields are named by their placeholders ("Name", "Email", "Message").' });
  await Promise.all([
    page.waitForEvent('framenavigated', { predicate: (f) => f === page.mainFrame(), timeout: h.WAIT.page }).catch(() => {}),
    form.locator('[type="submit"]').first().click(),
  ]);
  await h.settle(page);
});

/**
 * A field of the page's form shows this error under it (the message the server wrote for it), or, with "no error",
 * shows none.
 *
 * Example #1: Then the field "Email" should show the error "The Email field is required."
 * Example #2: Then the field "Email" should show the error "The Email field is not a valid e-mail address."
 * Example #3: And the field "Name" should show the error "The Name field is required."
 * Example #4: Then the field "Name" should show no error
 * Example #5: And the field "Message" should show the error "The Message field is required."
 *
 * Fails with: The field "Name" shows the error "The Name field is required.".
 * Hint: The server checks the form when it is sent; fill in the field first.
 */
Then(/^the field "([^"]*)" should show (?:the error "([^"]*)"|no error)$/, async function (field, expected) {
  const page = this.page;
  const input = page.locator(`main [placeholder="${field}"], main [name="${field}"]`).first();
  if (!(await input.isVisible().catch(() => false))) throw h.failure(page, `The page has no field "${field}".`, { hint: 'The fields are named by their placeholders ("Name", "Email", "Message").' });
  const name = await input.getAttribute('name');
  const said = ((await page.locator(`main [data-valmsg-for="${name}"]`).first().innerText().catch(() => '')) || '').trim();
  if (expected === undefined) {
    if (said) throw h.failure(page, `The field "${field}" shows the error "${said}".`, { hint: 'The server checks the form when it is sent; fill in the field first.' });
    return;
  }
  if (!h.holds(said, expected)) throw h.failure(page, `The field "${field}" does not show the error "${expected}"; ${said ? `it shows "${said}"` : 'it shows none'}.`, { hint: 'The server checks the form when it is sent; read the messages under its fields.' });
});
