'use strict';

// Content step definitions: the content tree of the back office, and the documents in it: creating one under a
// parent, filling in its properties, saving, publishing, previewing, unpublishing, scheduling, rolling it back to an
// earlier version, reading its info and history, and moving it to the recycle bin. Every document a scenario creates
// is removed after it (umbraco-helpers.js), from the tree and from the recycle bin.

const { When, Then } = require('@cucumber/cucumber');
const h = require('./umbraco-helpers');

const escape = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The tree item (a menu item) of a name in the section's tree. */
function treeItem(page, name) {
  return page.locator(`uui-menu-item[label="${String(name).replace(/"/g, '\\"')}"]`).first();
}

/** The card of a name in the collection view of the open item (a parent that lists its children as a collection). */
function cardItem(page, name) {
  return page.locator('uui-card-content-node, uui-card-media, uui-card').filter({ has: page.getByText(name, { exact: true }) }).first();
}

/** The tree item's link, or the collection card's, of a name: whichever the page shows. */
async function itemLink(page, name) {
  if (await treeItem(page, name).isVisible().catch(() => false)) return treeItem(page, name).getByRole('link', { name, exact: true }).first();
  return cardItem(page, name).getByRole('link').first();
}

/**
 * Show a name in the tree of the open section: the collapsed items are expanded, the shallow ones first, until its
 * item is there. Returns whether it is.
 */
async function reveal(page, name) {
  const link = () => treeItem(page, name);
  const tried = new Set();
  for (let round = 0; round < 40; round += 1) {
    if (await link().isVisible().catch(() => false)) return true;
    // A parent that lists its children as a collection opens them in its own view, not in the tree.
    if (await cardItem(page, name).isVisible().catch(() => false)) return true;
    const expanders = page.getByRole('button', { name: /^Expand child items for / });
    const labels = (await expanders.evaluateAll((els) => els.filter((e) => e.getClientRects().length).map((e) => e.getAttribute('aria-label') || e.getAttribute('label') || e.textContent.trim())).catch(() => []))
      .filter((l) => l && !tried.has(l) && !/Recycle Bin/i.test(l));
    if (!labels.length) {
      // The last expanded parent may still be loading its collection.
      return h.until(async () => (await link().isVisible().catch(() => false)) || cardItem(page, name).isVisible().catch(() => false), 3000);
    }
    tried.add(labels[0]);
    await page.getByRole('button', { name: labels[0], exact: true }).first().click().catch(() => {});
    await h.until(async () => !(await h.loading(page)), h.WAIT.element);
  }
  return (await link().isVisible().catch(() => false)) || cardItem(page, name).isVisible().catch(() => false);
}

/** Open the content section, unless the page is in it already. */
async function inContent(page, world) {
  if (!/\/umbraco\/section\/content/.test(page.url())) await h.goOffice(page, world, '/section/content');
}

/** Hover a tree item and click one of its own buttons ("Create item for X", "View actions for 'X'"). */
async function treeButton(page, name, label) {
  const item = treeItem(page, name);
  await item.locator('#menu-item').first().hover().catch(() => {});
  await page.getByRole('button', { name: label, exact: true }).first().click({ force: true, timeout: h.WAIT.element });
}

/** The name field of the open item's workspace. */
function nameField(page) {
  return page.getByRole('textbox', { name: 'Enter a name...', exact: true }).first();
}

/** The text field of a property of the open item, by its label ("Page Title"). */
function property(page, label) {
  return page.getByRole('textbox', { name: `Field for ${label}`, exact: true }).first();
}

/** Whether the open item is a document workspace; the step's failure when not. */
async function needDocument(page) {
  if (!(await page.locator('[data-mark^="workspace-action:Umb.WorkspaceAction.Document."]').first().isVisible().catch(() => false))) {
    throw h.failure(page, 'No document is open in the back office.', { hint: 'Create one first ("When I create a "Blogpost" item under "Blog" named "..."") or open one ("When I open "Blog" in the content tree").' });
  }
}

/** Click a workspace action of the open document and wait for the back office's answer (its notification or state). */
async function workspaceAction(page, label) {
  await needDocument(page);
  const button = h.action(page, label);
  if (await button.evaluate((e) => e.hasAttribute('disabled')).catch(() => false)) {
    throw h.failure(page, `The "${label}" action of the document is turned off for this account.`, { hint: 'The account\'s user groups do not allow it; log in with another one.' });
  }
  await h.forgetNotes(page);
  await button.click();
  await h.until(async () => {
    if ((await h.notes(page)).length) return true;
    const state = await button.getAttribute('state').catch(() => '');
    if (state === 'success' || state === 'failed') return true;
    return page.locator('umb-form-validation-message').filter({ hasText: /\S/ }).first().isVisible().catch(() => false);
  }, h.WAIT.request);
  await h.settle(page);
}

/** Open the Info view of the open document, and wait for its general items. */
async function openInfo(page) {
  await needDocument(page);
  const link = page.locator('[data-mark="workspace:view-link:Umb.WorkspaceView.Document.Info"]');
  if (!/\/view\/info/.test(page.url())) await link.click();
  await page.locator('.general-item').first().waitFor({ state: 'visible', timeout: h.WAIT.page });
  await h.settle(page);
}

/** Back to the Content view of the open document. */
async function openContentView(page) {
  if (/\/view\/info/.test(page.url())) {
    await page.locator('[data-mark="workspace:view-link:Umb.WorkspaceView.Document.Edit"]').click();
    await h.settle(page);
  }
}

/** One of the options under "View more options" of Save and publish ("Unpublish", "Schedule publish"). */
async function moreOption(page, label) {
  await needDocument(page);
  await openContentView(page);
  await page.getByRole('button', { name: 'View more options', exact: true }).click();
  const option = page.getByRole('button', { name: label, exact: true });
  if (!(await option.first().isVisible().catch(() => false)) && !(await h.until(() => option.first().isVisible(), h.WAIT.element))) {
    throw h.failure(page, `The publishing options of the document offer no "${label}".`, { hint: 'An unpublished document offers no "Unpublish"; an account without the right to publish offers none.' });
  }
  await option.first().click();
  await h.modal(page).waitFor({ state: 'attached', timeout: h.WAIT.element });
}

/**
 * Create a document of a type under a parent of the content tree, through the parent's "Create item for" button and
 * the dialog of the types it allows, and give it a name. It saves nothing: the next steps fill in its properties and
 * save it. The document is removed after the scenario.
 *
 * Example #1: When I create a "Blogpost" item under "Blog" named "Webship test post"
 * Example #2: When I create a "Content Page" item under "Home" named "Webship test page"
 * Example #3: When we create a "Blogpost" item under "Blog" named "Webship draft"
 * Example #4: And I create a "Blogpost" item under "Blog" named "Webship scheduled post"
 * Example #5: When I create a "Person" item under "People" named "Webship test person"
 *
 * Fails with: The item "Blog" does not allow a "Product" under it; it allows "Blogpost".
 * Hint: The document type of the parent lists the types it allows (Settings > Document Types > Structure).
 */
When(/^(I |we )*create an? "([^"]*)" item under "([^"]*)" named "([^"]*)"$/, async function (pronounCase, type, parent, name) {
  const page = this.page;
  await inContent(page, this);
  if (!(await reveal(page, parent))) {
    throw h.failure(page, `The content tree has no item "${parent}".`, { hint: 'Check its name in the Content section; the tree shows the names of the documents.' });
  }
  await treeButton(page, parent, `Create item for ${parent}`);
  const dialog = h.modal(page);
  await dialog.waitFor({ state: 'attached', timeout: h.WAIT.element });
  const options = dialog.locator('uui-ref-node-document-type, uui-ref-node');
  await options.first().waitFor({ state: 'visible', timeout: h.WAIT.element }).catch(() => {});
  const named = await options.evaluateAll((els) => els.map((e) => e.getAttribute('name') || ((e.shadowRoot && e.shadowRoot.textContent) || e.textContent || '').replace(/\s+/g, ' ').trim())).catch(() => []);
  const index = named.findIndex((n) => h.same(String(n).replace(/(\.\.\.|…)$/, ''), type));
  if (index < 0) {
    await dialog.getByRole('button', { name: /^(Cancel|Close)$/ }).first().click().catch(() => {});
    throw h.failure(page, `The item "${parent}" does not allow a "${type}" under it; it allows "${named.map((n) => String(n).replace(/(\.\.\.|…)$/, '')).join(', ')}".`, { hint: 'The document type of the parent lists the types it allows (Settings > Document Types > Structure).' });
  }
  await options.nth(index).click();
  await page.waitForURL(/\/workspace\/document\/create\//, { timeout: h.WAIT.page });
  await nameField(page).waitFor({ state: 'visible', timeout: h.WAIT.page });
  await h.settle(page);
  await nameField(page).fill(name);
  this.cmsDocuments.add(name);
});

/**
 * Open a document of the content tree by its name (the collapsed items are expanded until it shows).
 *
 * Example #1: When I open "Blog" in the content tree
 * Example #2: When I open "About Us" in the content tree
 * Example #3: When we open "Home" in the content tree
 * Example #4: And I open "My Blog Post" in the content tree
 * Example #5: When I open "Contact" in the content tree
 *
 * Fails with: The content tree has no item "Careers".
 * Hint: Check its name in the Content section; the tree shows the names of the documents.
 */
When(/^(I |we )*open "([^"]*)" in the content tree$/, async function (pronounCase, name) {
  const page = this.page;
  await inContent(page, this);
  if (!(await reveal(page, name))) throw h.failure(page, `The content tree has no item "${name}".`, { hint: 'Check its name in the Content section; the tree shows the names of the documents.' });
  await (await itemLink(page, name)).click();
  await h.until(async () => h.same(await nameField(page).inputValue().catch(() => ''), name), h.WAIT.page);
  await h.settle(page);
});

/**
 * The content tree shows a document of this name (the collapsed items are expanded until it shows), or, with "not",
 * shows none.
 *
 * Example #1: Then the content tree should show "Blog"
 * Example #2: Then the content tree should not show "Webship test post"
 * Example #3: And the content tree should show "About Us"
 * Example #4: Then the content tree should show "My Blog Post"
 * Example #5: And the content tree should not show "Careers"
 *
 * Fails with: The content tree has no item "Careers".
 * Hint: Check its name in the Content section; the tree shows the names of the documents.
 */
Then(/^the content tree should( not)? show "([^"]*)"$/, async function (not, name) {
  const page = this.page;
  await h.goOffice(page, this, '/section/content');
  const shown = await reveal(page, name);
  if (!not && !shown) throw h.failure(page, `The content tree has no item "${name}".`, { hint: 'Check its name in the Content section; the tree shows the names of the documents.' });
  if (not && shown) throw h.failure(page, `The content tree shows the item "${name}".`, { hint: 'It may be in the tree still; a trashed document goes to the Recycle Bin.' });
});

/**
 * Fill in a text property of the open document, by its label.
 *
 * Example #1: When I set the property "Page Title" to "A post written by a test"
 * Example #2: When I set the property "Excerpt" to "The first lines of the post."
 * Example #3: When we set the property "Description" to "A description for the search engines."
 * Example #4: And I set the property "Page Title" to "Another title"
 * Example #5: When I set the property "Excerpt" to "Changed lines."
 *
 * Fails with: The open item has no text property "Subtitle".
 * Hint: The label is the property's name as the editor shows it ("Page Title").
 */
When(/^(I |we )*set the property "([^"]*)" to "([^"]*)"$/, async function (pronounCase, label, value) {
  const page = this.page;
  await openContentView(page);
  const field = property(page, label);
  if (!(await h.until(() => field.isVisible(), h.WAIT.element))) {
    throw h.failure(page, `The open item has no text property "${label}".`, { hint: 'The label is the property\'s name as the editor shows it ("Page Title").' });
  }
  await field.fill(value);
});

/**
 * A text property of the open document holds this value.
 *
 * Example #1: Then the property "Excerpt" should hold "The first lines of the post."
 * Example #2: Then the property "Page Title" should hold "A post written by a test"
 * Example #3: And the property "Description" should hold ""
 * Example #4: Then the property "Excerpt" should hold "Changed lines."
 * Example #5: And the property "Page Title" should hold "Another title"
 *
 * Fails with: The property "Excerpt" holds "Changed lines.", not "The first lines of the post.".
 * Hint: A rollback changes the draft: read the property after it, on the Content view.
 */
Then(/^the property "([^"]*)" should hold "([^"]*)"$/, async function (label, expected) {
  const page = this.page;
  await openContentView(page);
  const field = property(page, label);
  if (!(await h.until(() => field.isVisible(), h.WAIT.element))) {
    throw h.failure(page, `The open item has no text property "${label}".`, { hint: 'The label is the property\'s name as the editor shows it ("Page Title").' });
  }
  const value = await h.until(async () => {
    const v = await field.inputValue().catch(() => '');
    return v === expected ? { v } : '';
  }, h.WAIT.element) || { v: await field.inputValue().catch(() => '') };
  if (value.v !== expected) throw h.failure(page, `The property "${label}" holds "${value.v}", not "${expected}".`, { hint: 'A rollback changes the draft: read the property after it, on the Content view.' });
});

/**
 * A property of the open document shows a validation error under it, after a save or a publish.
 *
 * Example #1: Then the property "Page Title" should show the error "Value cannot be empty"
 * Example #2: Then the property "Excerpt" should show the error "Value cannot be empty"
 * Example #3: And the property "Page Title" should show the error "cannot be empty"
 * Example #4: Then the property "Excerpt" should show the error "Value cannot be empty"
 * Example #5: And the property "Page Title" should show the error "Value cannot be empty"
 *
 * Fails with: The property "Description" shows no error "Value cannot be empty".
 * Hint: Only a mandatory property, or one with a pattern, shows an error; send the item first ("When I save and publish the item").
 */
Then(/^the property "([^"]*)" should show the error "([^"]*)"$/, async function (label, expected) {
  const page = this.page;
  const layout = page.locator('umb-property-layout').filter({ has: property(page, label) }).first();
  const said = await h.until(async () => {
    const t = await h.deepText(page, layout.locator('umb-form-validation-message').first());
    return h.holds(t, expected) ? t : '';
  }, h.WAIT.element);
  if (!said) throw h.failure(page, `The property "${label}" shows no error "${expected}".`, { hint: 'Only a mandatory property, or one with a pattern, shows an error; send the item first ("When I save and publish the item").' });
});

/**
 * Save the open document as a draft with its "Save" action, and wait until the back office has saved it.
 *
 * Example #1: When I save the item
 * Example #2: When we save the item
 * Example #3: And I save the item
 * Example #4: Then I save the item
 * Example #5: When save the item
 *
 * Fails with: The back office did not save the item.
 * Hint: A name is needed; read the fields of the form for an error.
 */
When(/^(I |we )*save the item$/, async function (pronounCase) {
  const page = this.page;
  await workspaceAction(page, 'Save');
  const saved = await h.until(async () => /\/workspace\/document\/edit\//.test(page.url()) && (await h.action(page, 'Save').getAttribute('state').catch(() => '')) !== 'waiting', h.WAIT.request);
  if (!saved) throw h.failure(page, 'The back office did not save the item.', { hint: 'A name is needed; read the fields of the form for an error.' });
});

/**
 * Save and publish the open document with its "Save and publish" action, and wait for the back office's answer (its
 * notification, or the errors of the form). It asserts nothing: the next step reads the answer.
 *
 * Example #1: When I save and publish the item
 * Example #2: When we save and publish the item
 * Example #3: And I save and publish the item
 * Example #4: Then I save and publish the item
 * Example #5: When save and publish the item
 *
 * Fails with: The "Save and publish" action of the document is turned off for this account.
 * Hint: The account's user groups do not allow it; log in with another one.
 */
When(/^(I |we )*save and publish the item$/, async function (pronounCase) {
  await workspaceAction(this.page, 'Save and publish');
});

/**
 * An action of the open document is turned off for the account ("Save and publish" for one that may not publish), or,
 * without "not", is on.
 *
 * Example #1: Then I should not be able to "Save and publish" the item
 * Example #2: Then I should be able to "Save" the item
 * Example #3: And we should not be able to "Save and publish" the item
 * Example #4: Then I should be able to "Save and preview" the item
 * Example #5: And I should be able to "Save and publish" the item
 *
 * Fails with: The "Save and publish" action of the document is on for this account.
 * Hint: The account's user groups allow it; log in with another one.
 */
Then(/^(I |we )*should( not)? be able to "([^"]*)" the item$/, async function (pronounCase, not, label) {
  const page = this.page;
  await needDocument(page);
  const button = h.action(page, label);
  if (!(await button.isVisible().catch(() => false))) throw h.failure(page, `The document has no "${label}" action.`, { hint: 'Its actions are "Save and preview", "Save" and "Save and publish".' });
  const off = await button.evaluate((e) => e.hasAttribute('disabled')).catch(() => false);
  if (not && !off) throw h.failure(page, `The "${label}" action of the document is on for this account.`, { hint: 'The account\'s user groups allow it; log in with another one.' });
  if (!not && off) throw h.failure(page, `The "${label}" action of the document is turned off for this account.`, { hint: 'The account\'s user groups do not allow it; log in with another one.' });
});

/**
 * The back office showed this notification (one of its toasts) since the page loaded; "an error" for its danger toasts.
 *
 * Example #1: Then the back office should notify "Document published"
 * Example #2: Then the back office should notify "Document unpublished"
 * Example #3: And the back office should notify "Document has been rolled back"
 * Example #4: Then the back office should notify an error "Document could not be published, but we saved it for you"
 * Example #5: And the back office should notify "A schedule for publishing has been updated"
 *
 * Fails with: The back office did not notify "Document published"; it notified "Document could not be published, but we saved it for you".
 * Hint: The notification shows after the action that makes it; a mandatory property left empty stops a publish.
 */
Then(/^the back office should notify( an error)? "([^"]*)"$/, async function (error, expected) {
  const page = this.page;
  const found = await h.until(async () => (await h.notes(page)).find((n) => h.holds(n.text, expected) && (!error || n.color === 'danger')), h.WAIT.request);
  if (!found) {
    const said = (await h.notes(page)).map((n) => n.text);
    throw h.failure(page, `The back office did not notify ${error ? 'an error ' : ''}"${expected}"; ${said.length ? `it notified "${said.join('", "')}"` : 'it notified nothing'}.`, { hint: 'The notification shows after the action that makes it; a mandatory property left empty stops a publish.' });
  }
});

/**
 * Save the open document and preview it with its "Save and preview" action: the preview opens in a new tab, which the
 * next step reads.
 *
 * Example #1: When I save and preview the item
 * Example #2: When we save and preview the item
 * Example #3: And I save and preview the item
 * Example #4: Then I save and preview the item
 * Example #5: When save and preview the item
 *
 * Fails with: The preview did not open.
 * Hint: The browser may block the new tab; a name is needed to save the item.
 */
When(/^(I |we )*save and preview the item$/, async function (pronounCase) {
  const page = this.page;
  await needDocument(page);
  const [preview] = await Promise.all([
    page.context().waitForEvent('page', { timeout: h.WAIT.page }).catch(() => null),
    h.action(page, 'Save and preview').click(),
  ]);
  if (!preview) throw h.failure(page, 'The preview did not open.', { hint: 'The browser may block the new tab; a name is needed to save the item.' });
  await preview.waitForLoadState('load', { timeout: h.WAIT.page }).catch(() => {});
  this.cmsPreview = preview;
  await h.settle(page);
});

/**
 * The preview of the document (opened by "When I save and preview the item") shows this text in its page; the preview
 * tab is closed after.
 *
 * Example #1: Then the preview should show "A post written by a test"
 * Example #2: Then the preview should show "The first lines of the post."
 * Example #3: And the preview should show "Preview Mode"
 * Example #4: Then the preview should show "Behind The Scenes"
 * Example #5: And the preview should show "A title"
 *
 * Fails with: The preview does not show "A title".
 * Hint: The preview shows the saved draft; save the item with its new values first.
 */
Then(/^the preview should show "([^"]*)"$/, async function (expected) {
  const preview = this.cmsPreview;
  if (!preview) throw h.friendly({ message: 'No preview is open.', hint: 'Open one first ("When I save and preview the item").' });
  const shown = await h.until(async () => {
    const frame = preview.frames().find((f) => f !== preview.mainFrame()) || preview.mainFrame();
    const t = await frame.locator('body').innerText().catch(() => '');
    const bar = await h.deepText(preview);
    return h.holds(`${t} ${bar}`, expected);
  }, h.WAIT.page);
  if (!shown) throw h.failure(preview, `The preview does not show "${expected}".`, { hint: 'The preview shows the saved draft; save the item with its new values first.' });
  await preview.close().catch(() => {});
  this.cmsPreview = null;
});

/**
 * Unpublish the open document (its publishing options, "Unpublish", and the dialog's "Unpublish").
 *
 * Example #1: When I unpublish the item
 * Example #2: When we unpublish the item
 * Example #3: And I unpublish the item
 * Example #4: Then I unpublish the item
 * Example #5: When unpublish the item
 *
 * Fails with: The publishing options of the document offer no "Unpublish".
 * Hint: An unpublished document offers no "Unpublish"; an account without the right to publish offers none.
 */
When(/^(I |we )*unpublish the item$/, async function (pronounCase) {
  const page = this.page;
  await moreOption(page, 'Unpublish');
  await h.forgetNotes(page);
  await h.clickAndAwait(page, h.modal(page).getByRole('button', { name: 'Unpublish', exact: true }), (m, u) => m === 'PUT' && /\/unpublish$/.test(u));
});

/**
 * Schedule the open document to be published a number of days from now (its publishing options, "Schedule publish",
 * the date in "Publish at", and the dialog's "Schedule publish").
 *
 * Example #1: When I schedule the item to be published in 30 days
 * Example #2: When I schedule the item to be published in 1 day
 * Example #3: When we schedule the item to be published in 7 days
 * Example #4: And I schedule the item to be published in 14 days
 * Example #5: When I schedule the item to be published in 365 days
 *
 * Fails with: The publishing options of the document offer no "Schedule publish".
 * Hint: An unpublished document offers no "Unpublish"; an account without the right to publish offers none.
 */
When(/^(I |we )*schedule the item to be published in (\d+) days?$/, async function (pronounCase, days) {
  const page = this.page;
  await moreOption(page, 'Schedule publish');
  const at = new Date(Date.now() + Number(days) * 86400000);
  const local = new Date(at.getTime() - at.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  await h.modal(page).getByRole('textbox', { name: 'Publish at', exact: true }).fill(local);
  await h.forgetNotes(page);
  await h.clickAndAwait(page, h.modal(page).getByRole('button', { name: 'Schedule publish', exact: true }), (m, u) => m === 'PUT' && /\/document\/[0-9a-f-]+$/.test(u));
  await h.until(async () => (await h.notes(page)).length, h.WAIT.element);
});

/**
 * Open the Info view of the open document (its links, history and general details).
 *
 * Example #1: When I open the info of the item
 * Example #2: When we open the info of the item
 * Example #3: And I open the info of the item
 * Example #4: Then I open the info of the item
 * Example #5: When open the info of the item
 *
 * Fails with: No document is open in the back office.
 * Hint: Create one first ("When I create a "Blogpost" item under "Blog" named "..."") or open one ("When I open "Blog" in the content tree").
 */
When(/^(I |we )*open the info of the item$/, async function (pronounCase) {
  await openInfo(this.page);
});

/**
 * The status of the open document on its Info view ("Published", "Unpublished", "Published (pending changes)", ...).
 *
 * Example #1: Then the status of the item should be "Published"
 * Example #2: Then the status of the item should be "Unpublished"
 * Example #3: And the status of the item should be "Published (pending changes)"
 * Example #4: Then the status of the item should be "Published (pending changes)"
 * Example #5: And the status of the item should be "Published"
 *
 * Fails with: The status of the item is "Unpublished", not "Published".
 * Hint: A save keeps the item as it was (unpublished, or published with pending changes); "Save and publish" publishes it.
 */
Then(/^the status of the item should be "([^"]*)"$/, async function (expected) {
  const page = this.page;
  await openInfo(page);
  const status = await h.until(async () => {
    const t = await h.deepText(page, page.locator('.general-item').first());
    return h.same(t, expected) ? t : '';
  }, h.WAIT.element) || (await h.deepText(page, page.locator('.general-item').first()));
  if (!h.same(status, expected)) throw h.failure(page, `The status of the item is "${status}", not "${expected}".`, { hint: 'A save keeps the item as it was (unpublished, or published with pending changes); "Save and publish" publishes it.' });
});

/**
 * The general details of the open document on its Info view show this text ("Publish at", "Blogpost", ...).
 *
 * Example #1: Then the info of the item should show "Publish at"
 * Example #2: Then the info of the item should show "Blogpost"
 * Example #3: And the info of the item should show "Last published"
 * Example #4: Then the info of the item should not show "Publish at"
 * Example #5: And the info of the item should show "Created"
 *
 * Fails with: The info of the item does not show "Publish at".
 * Hint: A schedule shows as "Publish at" once it is saved ("When I schedule the item to be published in 30 days").
 */
Then(/^the info of the item should( not)? show "([^"]*)"$/, async function (not, expected) {
  const page = this.page;
  await openInfo(page);
  const read = async () => (await Promise.all((await page.locator('.general-item').all()).map((l) => h.deepText(page, l)))).join(' | ');
  const shown = await h.until(async () => (h.holds(await read(), expected) ? !not : not), h.WAIT.element);
  if (!shown && !not) throw h.failure(page, `The info of the item does not show "${expected}".`, { hint: 'A schedule shows as "Publish at" once it is saved ("When I schedule the item to be published in 30 days").' });
  if (!shown && not) throw h.failure(page, `The info of the item shows "${expected}".`, { hint: 'Read the Info view of the item in a browser.' });
});

/**
 * The history of the open document on its Info view holds an entry with this text ("Content saved and Published").
 *
 * Example #1: Then the history of the item should show "Content saved and Published"
 * Example #2: Then the history of the item should show "Content saved"
 * Example #3: And the history of the item should show "Content rolled back"
 * Example #4: Then the history of the item should show "Content unpublished"
 * Example #5: And the history of the item should show "Publish"
 *
 * Fails with: The history of the item holds no "Content unpublished"; it holds "Save Content saved".
 * Hint: Each save, publish, unpublish and rollback adds an entry, newest first.
 */
Then(/^the history of the item should show "([^"]*)"$/, async function (expected) {
  const page = this.page;
  await openInfo(page);
  const entries = async () => Promise.all((await page.locator('umb-history-item').all()).map((l) => h.deepText(page, l)));
  const found = await h.until(async () => (await entries()).some((t) => h.holds(t, expected)), h.WAIT.element);
  if (!found) {
    const all = (await entries()).map((t) => t.replace(/^\S+\s+(\S+\s+)?\w+ \d+, \d{4} at [\d:]+ [AP]M\s*/, ''));
    throw h.failure(page, `The history of the item holds no "${expected}"; it holds "${all.slice(0, 5).join('", "')}".`, { hint: 'Each save, publish, unpublish and rollback adds an entry, newest first.' });
  }
});

/**
 * Roll the open document back to its published version (Info view, "Rollback", the version marked "Current published
 * version", and the dialog's "Rollback"): its draft takes the published values again.
 *
 * Example #1: When I roll the item back to its published version
 * Example #2: When we roll the item back to its published version
 * Example #3: And I roll the item back to its published version
 * Example #4: Then I roll the item back to its published version
 * Example #5: When roll the item back to its published version
 *
 * Fails with: The rollback lists no published version of the item.
 * Hint: Publish it first ("When I save and publish the item").
 */
When(/^(I |we )*roll the item back to its published version$/, async function (pronounCase) {
  const page = this.page;
  await openInfo(page);
  await page.getByRole('button', { name: 'Rollback', exact: true }).first().click();
  const dialog = h.modal(page);
  await dialog.locator('.rollback-item').first().waitFor({ state: 'visible', timeout: h.WAIT.element }).catch(() => {});
  const version = dialog.locator('.rollback-item').filter({ hasText: 'Current published version' }).first();
  if (!(await version.isVisible().catch(() => false))) {
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click().catch(() => {});
    throw h.failure(page, 'The rollback lists no published version of the item.', { hint: 'Publish it first ("When I save and publish the item").' });
  }
  await version.click();
  await h.forgetNotes(page);
  await h.clickAndAwait(page, dialog.getByRole('button', { name: 'Rollback', exact: true }), (m, u) => m === 'POST' && /\/rollback/.test(u));
  await h.until(async () => (await h.notes(page)).length, h.WAIT.element);
});

/**
 * Move the open document to the recycle bin (its tree item's actions, "Trash…", and the dialog's "Trash").
 *
 * Example #1: When I move the item to the recycle bin
 * Example #2: When we move the item to the recycle bin
 * Example #3: And I move the item to the recycle bin
 * Example #4: Then I move the item to the recycle bin
 * Example #5: When move the item to the recycle bin
 *
 * Fails with: The actions of "Webship test post" offer no "Trash…".
 * Hint: An account that may not delete has no "Trash…"; log in with another one.
 */
When(/^(I |we )*move the item to the recycle bin$/, async function (pronounCase) {
  const page = this.page;
  await needDocument(page);
  const name = await nameField(page).inputValue();
  if (!(await reveal(page, name))) throw h.failure(page, `The content tree has no item "${name}".`, { hint: 'Save the item first ("When I save the item"); a new item is in the tree once it is saved.' });
  if (await treeItem(page, name).isVisible().catch(() => false)) {
    await treeButton(page, name, `View actions for '${name}'`);
  } else {
    const card = cardItem(page, name);
    await card.hover().catch(() => {});
    await card.getByRole('button', { name: 'View actions', exact: true }).first().click({ force: true, timeout: h.WAIT.element });
  }
  const trash = page.getByRole('button', { name: /^Trash(…|\.\.\.)?$/ }).first();
  if (!(await h.until(() => trash.isVisible(), h.WAIT.element))) {
    await page.keyboard.press('Escape').catch(() => {});
    throw h.failure(page, `The actions of "${name}" offer no "Trash…".`, { hint: 'An account that may not delete has no "Trash…"; log in with another one.' });
  }
  await trash.click();
  await h.clickAndAwait(page, h.modal(page).getByRole('button', { name: 'Trash', exact: true }), (m, u) => m === 'PUT' && /move-to-recycle-bin$/.test(u));
});

/**
 * The recycle bin of the content section holds a document of this name, or, with "not", holds none.
 *
 * Example #1: Then the recycle bin should hold "Webship test post"
 * Example #2: Then the recycle bin should not hold "Blog"
 * Example #3: And the recycle bin should hold "Webship draft"
 * Example #4: Then the recycle bin should not hold "Home"
 * Example #5: And the recycle bin should hold "Webship test page"
 *
 * Fails with: The recycle bin does not hold "Blog".
 * Hint: A document goes there with "When I move the item to the recycle bin".
 */
Then(/^the recycle bin should( not)? hold "([^"]*)"$/, async function (not, name) {
  const page = this.page;
  await h.goOffice(page, this, '/section/content/workspace/document-recycle-bin-root');
  const has = async () => page.getByText(name, { exact: true }).first().isVisible().catch(() => false);
  const ok = await h.until(async () => ((await has()) ? !not : not), not ? 2000 : h.WAIT.page);
  if (!ok && !not) throw h.failure(page, `The recycle bin does not hold "${name}".`, { hint: 'A document goes there with "When I move the item to the recycle bin".' });
  if (!ok && not) throw h.failure(page, `The recycle bin holds "${name}".`, { hint: 'Empty it, or restore the document.' });
});

module.exports = { reveal, treeItem, cardItem, itemLink, treeButton, nameField, property, escape };
