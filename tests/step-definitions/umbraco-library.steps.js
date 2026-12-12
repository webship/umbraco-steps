'use strict';

// Library step definitions: the media library (folders and uploads), the members and their groups, and the lists of
// the settings and of the users, which a suite only reads. Every media item and member a scenario creates is removed
// after it (umbraco-helpers.js).

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { When, Then } = require('@cucumber/cucumber');
const h = require('./umbraco-helpers');
const { reveal, treeItem, treeButton, nameField } = require('./umbraco-content.steps');

/** The roots of the files a step may upload: the project's own, then this pack's fixtures. */
function fixture(name) {
  const roots = [process.cwd(), path.join(process.cwd(), 'tests', 'fixtures'), path.join(__dirname, '..', 'fixtures')];
  for (const r of roots) {
    const f = path.resolve(r, name);
    if (fs.existsSync(f) && fs.statSync(f).isFile()) return f;
  }
  return '';
}

/** Open a section's own tree root create dialog or a tree item's, and choose a type in it. */
async function createIn(page, parent, type, what) {
  if (!(await reveal(page, parent)) && !(await page.getByRole('button', { name: `Create item for ${parent}`, exact: true }).first().isVisible().catch(() => false))) {
    throw h.failure(page, `The ${what} tree has no item "${parent}".`, { hint: `Check its name in the tree of the ${what} section.` });
  }
  if (await treeItem(page, parent).isVisible().catch(() => false)) await treeButton(page, parent, `Create item for ${parent}`);
  else await page.getByRole('button', { name: `Create item for ${parent}`, exact: true }).first().click({ force: true });
  const dialog = h.modal(page);
  await dialog.waitFor({ state: 'attached', timeout: h.WAIT.element });
  const options = dialog.locator('uui-ref-node-document-type, uui-ref-node, uui-menu-item');
  await options.first().waitFor({ state: 'visible', timeout: h.WAIT.element }).catch(() => {});
  const named = await options.evaluateAll((els) => els.map((e) => e.getAttribute('name') || e.getAttribute('label') || ((e.shadowRoot && e.shadowRoot.textContent) || e.textContent || '').replace(/\s+/g, ' ').trim())).catch(() => []);
  const clean = (n) => String(n || '').replace(/(\.\.\.|…)$/, '').trim();
  const index = named.findIndex((n) => h.same(clean(n), type));
  if (index < 0) {
    await dialog.getByRole('button', { name: /^(Cancel|Close)$/ }).first().click().catch(() => {});
    throw h.failure(page, `"${parent}" does not allow a "${type}" under it; it allows "${named.map(clean).filter(Boolean).join(', ')}".`, { hint: 'The type of the parent lists the types it allows (Settings > its type > Structure).' });
  }
  await options.nth(index).click();
  await nameField(page).waitFor({ state: 'visible', timeout: h.WAIT.page });
  await h.settle(page);
}

/** Save the open media item or member, and wait until the back office has saved it (its address becomes /edit/). */
async function saveEntity(page, kind) {
  const button = page.locator(`[data-mark="workspace-action:Umb.WorkspaceAction.${kind}.Save"]`).first();
  await h.forgetNotes(page);
  await button.click();
  const saved = await h.until(async () => {
    if (/\/edit\//.test(page.url())) return 'saved';
    if ((await h.notes(page)).some((n) => n.color === 'danger')) return 'refused';
    return '';
  }, h.WAIT.request);
  await h.settle(page);
  if (saved !== 'saved') {
    const said = (await h.notes(page)).map((n) => n.text).join(' ');
    throw h.failure(page, `The back office did not save the ${kind === 'Member' ? 'member' : 'media item'}${said ? `: ${said}` : '.'}`, { hint: 'A name is needed, and every field marked with a star; read the form for an error.' });
  }
}

/**
 * Create a media item of a type ("Folder") under a parent of the media tree ("Media" for its root), name it, and save
 * it. It is removed after the scenario.
 *
 * Example #1: When I create a "Folder" media item under "Media" named "Webship test folder"
 * Example #2: When I create a "Folder" media item under "Design" named "Webship sub folder"
 * Example #3: When we create a "Folder" media item under "Media" named "Webship uploads"
 * Example #4: And I create a "Folder" media item under "Webship test folder" named "Webship nested"
 * Example #5: When I create a "Folder" media item under "People" named "Webship people"
 *
 * Fails with: "Media" does not allow a "Banner" under it; it allows "Article, Audio, File, Folder, Image, Vector Graphics (SVG), Video".
 * Hint: The type of the parent lists the types it allows (Settings > its type > Structure).
 */
When(/^(I |we )*create an? "([^"]*)" media item under "([^"]*)" named "([^"]*)"$/, async function (pronounCase, type, parent, name) {
  const page = this.page;
  await h.goOffice(page, this, '/section/media');
  await createIn(page, parent, type, 'media');
  await nameField(page).fill(name);
  this.cmsMedia.add(name);
  await saveEntity(page, 'Media');
});

/**
 * Upload a file as a new media item of a type ("Image", "File") under a parent of the media tree, name it, and save
 * it. The file is looked for in the project, then in tests/fixtures, then in this pack's fixtures (test-image.png,
 * test-file.txt). It is removed after the scenario.
 *
 * Example #1: When I upload "test-image.png" as an "Image" media item under "Webship test folder" named "Webship test image"
 * Example #2: When I upload "test-file.txt" as a "File" media item under "Webship test folder" named "Webship test file"
 * Example #3: When we upload "test-image.png" as an "Image" media item under "Media" named "Webship image"
 * Example #4: And I upload "test-image.png" as an "Image" media item under "Design" named "Webship design image"
 * Example #5: When I upload "tests/fixtures/test-image.png" as an "Image" media item under "Media" named "Webship logo"
 *
 * Fails with: No file "missing.png" to upload.
 * Hint: Put it in the project, or in tests/fixtures; the pack ships test-image.png and test-file.txt.
 */
When(/^(I |we )*upload "([^"]*)" as an? "([^"]*)" media item under "([^"]*)" named "([^"]*)"$/, async function (pronounCase, file, type, parent, name) {
  const page = this.page;
  const found = fixture(file);
  if (!found) throw h.friendly({ message: `No file "${file}" to upload.`, hint: 'Put it in the project, or in tests/fixtures; the pack ships test-image.png and test-file.txt.' });
  await h.goOffice(page, this, '/section/media');
  await createIn(page, parent, type, 'media');
  await nameField(page).fill(name);
  this.cmsMedia.add(name);
  const input = page.locator('input[type="file"]').first();
  if (!(await h.until(async () => (await input.count()) > 0, h.WAIT.element))) {
    throw h.failure(page, `The "${type}" media item has no upload field.`, { hint: 'Folders hold no file; upload to "Image" or "File".' });
  }
  await Promise.all([
    page.waitForResponse((r) => /\/temporary-file/.test(r.url()) && r.request().method() === 'POST', { timeout: h.WAIT.request }).catch(() => null),
    input.setInputFiles(found),
  ]);
  await saveEntity(page, 'Media');
});

/**
 * The media tree shows an item of this name (the collapsed folders are expanded until it shows), or, with "not",
 * shows none.
 *
 * Example #1: Then the media library should show "Webship test folder"
 * Example #2: Then the media library should show "Webship test image"
 * Example #3: And the media library should not show "Webship nothing"
 * Example #4: Then the media library should show "Design"
 * Example #5: And the media library should show "People"
 *
 * Fails with: The media library has no item "Webship nothing".
 * Hint: Check its name in the Media section; a trashed item goes to its Recycle Bin.
 */
Then(/^the media library should( not)? show "([^"]*)"$/, async function (not, name) {
  const page = this.page;
  await h.goOffice(page, this, '/section/media');
  const shown = await reveal(page, name);
  if (!not && !shown) throw h.failure(page, `The media library has no item "${name}".`, { hint: 'Check its name in the Media section; a trashed item goes to its Recycle Bin.' });
  if (not && shown) throw h.failure(page, `The media library shows the item "${name}".`, { hint: 'A trashed item goes to the Recycle Bin of the Media section.' });
});

/**
 * Create a member with a name and an email address (its username too), a password of its own (never shown), and a
 * member group, and save it. It is removed after the scenario.
 *
 * Example #1: When I create the member "Webship Test Member" with the email "webship-member@example.com" in the group "Subscribers"
 * Example #2: When we create the member "Another Member" with the email "another-member@example.com" in the group "Subscribers"
 * Example #3: And I create the member "Webship Reader" with the email "reader@example.org" in the group "Subscribers"
 * Example #4: When I create the member "Webship Visitor" with the email "visitor@example.com" in the group "Subscribers"
 * Example #5: When I create the member "Webship Friend" with the email "friend@example.com" in the group "Subscribers"
 *
 * Fails with: The member groups offer no "Gold".
 * Hint: The Members section lists the groups under Member Groups; the build of the site makes "Subscribers".
 */
When(/^(I |we )*create the member "([^"]*)" with the email "([^"]*)" in the group "([^"]*)"$/, async function (pronounCase, name, email, group) {
  const page = this.page;
  await h.goOffice(page, this, '/section/member-management/workspace/member-root');
  this.cmsMembers.add(email);
  await createIn(page, 'Members', 'Member', 'members');
  await nameField(page).fill(name);
  await page.locator('[data-mark="workspace:view-link:Umb.WorkspaceView.Member.Member"], [data-mark$="Member.Info"]').first().click().catch(async () => {
    await page.getByRole('tab', { name: 'Info', exact: true }).last().click();
  });
  const username = page.getByLabel('Username', { exact: true });
  await username.waitFor({ state: 'visible', timeout: h.WAIT.element });
  await username.fill(email);
  await page.getByLabel('Email', { exact: true }).fill(email);
  const password = `Wj.${crypto.randomBytes(9).toString('base64url')}9a`;
  this.cmsSecrets.push(password);
  await page.getByLabel('Enter your new password', { exact: true }).fill(password);
  await page.getByLabel('Confirm password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Choose', exact: true }).first().click();
  const dialog = h.modal(page);
  await dialog.waitFor({ state: 'attached', timeout: h.WAIT.element });
  const option = dialog.getByText(group, { exact: true }).first();
  if (!(await h.until(() => option.isVisible(), h.WAIT.element))) {
    await dialog.getByRole('button', { name: 'Close', exact: true }).click().catch(() => {});
    throw h.failure(page, `The member groups offer no "${group}".`, { hint: 'The Members section lists the groups under Member Groups; the build of the site makes "Subscribers".' });
  }
  await option.click();
  await dialog.getByRole('button', { name: 'Choose', exact: true }).click();
  await dialog.waitFor({ state: 'hidden', timeout: h.WAIT.element }).catch(() => {});
  await saveEntity(page, 'Member');
});

/**
 * The list of members shows a member with this email address, and, with "in the group", in this member group.
 *
 * Example #1: Then the members list should show "member@example.com"
 * Example #2: Then the members list should show "member@example.com" in the group "Subscribers"
 * Example #3: And the members list should show "webship-member@example.com" in the group "Subscribers"
 * Example #4: Then the members list should not show "nobody@example.com"
 * Example #5: And the members list should show "webship-member@example.com"
 *
 * Fails with: The members list shows "member@example.com", but not in the group "Gold": its row reads "Member member@example.com member@example.com Subscribers Member Member".
 * Hint: The list shows a member's groups in its "Member Groups" column.
 */
Then(/^the members list should( not)? show "([^"]*)"(?: in the group "([^"]*)")?$/, async function (not, email, group) {
  const page = this.page;
  if (not && group) throw h.friendly({ message: 'A "should not show" step of the members list names no group.', hint: 'Write "Then the members list should not show "nobody@example.com"".' });
  await h.goOffice(page, this, '/section/member-management/workspace/member-root');
  const rows = page.locator('uui-table-row');
  await rows.first().waitFor({ state: 'visible', timeout: h.WAIT.page }).catch(() => {});
  const read = async () => Promise.all((await rows.all()).map((r) => h.deepText(page, r)));
  const row = await h.until(async () => (await read()).find((t) => h.holds(t, email)), not ? 2000 : h.WAIT.element);
  if (not) {
    if (row) throw h.failure(page, `The members list shows "${email}".`, { hint: 'The member is there still; delete it in the Members section.' });
    return;
  }
  if (!row) throw h.failure(page, `The members list does not show "${email}".`, { hint: 'Check the email address in the Members section; the build of the site makes "member@example.com".' });
  if (group && !h.holds(row, group)) {
    throw h.failure(page, `The members list shows "${email}", but not in the group "${group}": its row reads "${row}".`, { hint: 'The list shows a member\'s groups in its "Member Groups" column.' });
  }
});

/**
 * A read-only list of the back office shows an item of this name: "document types", "media types", "member types",
 * "data types" and "templates" of the Settings section (their tree), "member groups", "users" and "user groups".
 *
 * Example #1: Then the document types should include "Blogpost"
 * Example #2: Then the member groups should include "Subscribers"
 * Example #3: And the users should include "Writer"
 * Example #4: Then the user groups should include "Editors"
 * Example #5: And the templates should include "Blogpost"
 *
 * Fails with: The document types do not include "Gallery".
 * Hint: Read the list in the back office; an account outside the Administrators group may not see it.
 */
Then(/^the (document types|media types|member types|data types|templates|member groups|users|user groups) should( not)? include "([^"]*)"$/, async function (list, not, name) {
  const page = this.page;
  const tree = { 'document types': 'Document Types', 'media types': 'Media Types', 'member types': 'Member Types', 'data types': 'Data Types', templates: 'Templates' }[list];
  let shown;
  if (tree) {
    await h.goOffice(page, this, '/section/settings');
    // Open only this list's branch of the settings tree.
    const expand = page.getByRole('button', { name: `Expand child items for ${tree}`, exact: true }).first();
    if (await h.until(() => expand.isVisible(), h.WAIT.element)) await expand.click();
    await h.settle(page);
    shown = await reveal(page, name);
  } else {
    const route = { 'member groups': '/section/member-management/workspace/member-group-root', users: '/section/user-management/workspace/user-root', 'user groups': '/section/user-management/workspace/user-group-root' }[list];
    await h.goOffice(page, this, route);
    shown = await h.until(() => page.getByText(name, { exact: true }).first().isVisible(), not ? 3000 : h.WAIT.page);
  }
  if (!not && !shown) throw h.failure(page, `The ${list} do not include "${name}".`, { hint: 'Read the list in the back office; an account outside the Administrators group may not see it.' });
  if (not && shown) throw h.failure(page, `The ${list} include "${name}".`, { hint: 'Read the list in the back office.' });
});
