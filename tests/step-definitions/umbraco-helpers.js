'use strict';

// Shared helpers for the step files of this pack.
//
// Not a step file: it registers no step definitions, only two hooks. Before a scenario it sets up what the steps note;
// after it, it removes what the scenario made on the site: the documents it created (from the content tree and from the
// recycle bin), the media it created, and the members it created. It holds what the steps share, and what a project
// can require for steps of its own: the settings (worldParameters), the users registry, logging in to the back office
// with a session kept per account, the waits on the back office's own signals, its Management API (for the clean-up
// and for reading only), and the masking of every secret.
//
// The site has two faces. The front end renders its pages on the server. The back office is a single-page
// application of web components (their parts live in shadow roots): it talks to the Management API with fetch
// requests, shows loaders while it waits, marks a workspace action that has finished with state="success", and shows
// its notifications (toasts) for a few seconds. A step waits for the page's load, for the requests to come back
// (webship-js's settle), for the loaders to go and for those signals, never on the clock.

const { Before, After } = require('@cucumber/cucumber');
const webship = require('webship-js/tests/step-definitions/webship');

// The scenario that runs now: a failure's whole text is masked.
let current = null;

// The budgets of the waits (milliseconds): each is a ceiling, not a pause.
// The step timeout is webship-js's (45 s): a step's waits stay well within it.
const WAIT = { element: 10000, request: 20000, page: 30000 };

// The sessions of the accounts, by handle, for the run: an account goes through the login form once, and its
// session's cookies are put back after that.
const sessions = new Map();

// The Management API's own request client, logged in as the manager, for the run (its cookies are its own: the
// browser's session is never touched by the clean-up).
let apiClient = null;

/** webship-js's failure, its whole message masked. */
function failure(page, message, options) {
  const e = webship.failure(page, message, options);
  if (current && e && e.message) e.message = hide(current, e.message);
  if (current && e && e.stack) e.stack = hide(current, e.stack);
  return e;
}

/** webship-js's friendly error (a mistake in the feature or the configuration), its whole message masked. */
function friendly(options) {
  const e = webship.friendly(options);
  if (current && e && e.message) e.message = hide(current, e.message);
  if (current && e && e.stack) e.stack = hide(current, e.stack);
  return e;
}

/** Every secret taken out of a text: the passwords of the registry. */
function hide(world, text) {
  let out = String(text === undefined || text === null ? '' : text);
  for (const s of (world && world.cmsSecrets) || []) if (s && s.length >= 6) out = out.split(s).join('…');
  return out;
}

/** The site's address, the launch URL of cucumber.js, without a trailing slash. */
function base(world) {
  const address = (world.parameters && world.parameters.launchUrl) || '';
  if (!address) throw friendly({ message: 'No launch URL is set, so the site has no address.', hint: 'Set worldParameters.launchUrl in cucumber.js, or LAUNCH_URL in the environment.' });
  return String(address).replace(/\/+$/, '');
}

/** An address of the site: a path (with a leading slash) on the launch URL. */
function url(world, path) {
  return `${base(world)}${path && path.startsWith('/') ? path : `/${path || ''}`}`;
}

/** The address of a back office route ("/section/content") under /umbraco. */
function office(world, route) {
  const r = String(route || '/section/content').replace(/^\/?(umbraco\/?)?/, '');
  return url(world, `/umbraco/${r}`);
}

/**
 * The settings of the pack in worldParameters: `manager`, the handle of the users registry whose account removes what
 * a scenario made ("administrator" by default; an account of the Administrators group).
 */
function settings(world) {
  const p = world.parameters || {};
  return { manager: p.manager || 'administrator' };
}

/**
 * An account of the users registry (worldParameters.users) by its handle; its password is noted as a secret. An
 * account has `email` (it logs in to the back office with it) and `password`.
 */
function resolveUser(world, handle) {
  const users = (world.parameters && world.parameters.users) || {};
  const user = users[handle];
  if (!user) {
    throw friendly({ message: `The users registry has no account "${handle}".`, hint: `Add it to worldParameters.users in cucumber.js; it has ${Object.keys(users).map((u) => `"${u}"`).join(', ') || 'none'}.` });
  }
  if (!user.email || !user.password) throw friendly({ message: `The account "${handle}" of the users registry has no email or password.`, hint: 'Give it both in worldParameters.users.' });
  if (!world.cmsSecrets.includes(user.password)) world.cmsSecrets.push(user.password);
  return user;
}

/** Wait until fn() gives a truthy value (polled every 100 ms within the budget); returns the last value. */
async function until(fn, budget = WAIT.element) {
  const end = Date.now() + budget;
  let value;
  for (;;) {
    try { value = await fn(); } catch (e) { value = undefined; }
    if (value || Date.now() > end) return value;
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** Whether a text holds another, letter case and white space ignored. */
function holds(haystack, needle) {
  const fold = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  return fold(haystack).includes(fold(needle));
}

/** Whether two texts are the same, letter case and white space ignored. */
function same(a, b) {
  const fold = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  return fold(a) === fold(b);
}

/**
 * The text of an element and of every shadow root under it (the back office's parts render there), its whitespace
 * folded. Without a locator, the page's body.
 */
async function deepText(page, locator) {
  const read = (root) => {
    const out = [];
    const skip = new Set(['STYLE', 'SCRIPT', 'NOSCRIPT', 'TEMPLATE']);
    const walk = (n) => {
      if (n.nodeType === 3) { if (n.textContent.trim() && !skip.has((n.parentNode || {}).tagName)) out.push(n.textContent.trim()); return; }
      if (skip.has(n.tagName)) return;
      if (n.shadowRoot) walk(n.shadowRoot);
      for (const c of n.childNodes) walk(c);
    };
    walk(root || document.body);
    return out.join(' ').replace(/\s+/g, ' ').trim();
  };
  if (locator) return locator.evaluate(read).catch(() => '');
  return page.evaluate(read).catch(() => '');
}

/** Whether the back office shows a loader anywhere, shadow roots included. */
async function loading(page) {
  return page.evaluate(() => {
    const busy = (root) => {
      for (const n of root.querySelectorAll('*')) {
        if ((n.tagName === 'UUI-LOADER' || n.tagName === 'UUI-LOADER-BAR' || n.tagName === 'UUI-LOADER-CIRCLE') && n.getClientRects().length) return true;
        if (n.shadowRoot && busy(n.shadowRoot)) return true;
      }
      return false;
    };
    return busy(document);
  }).catch(() => false);
}

/**
 * Wait until the page has loaded, its requests have come back (webship-js's settle), and the back office shows no
 * loader.
 */
async function settle(page, budget = WAIT.page) {
  await page.waitForLoadState('load', { timeout: budget }).catch(() => {});
  await webship.smartSettle(page, Math.min(budget, 5000)).catch(() => {});
  const quiet = await until(async () => !(await loading(page)), budget);
  if (!quiet) throw failure(page, 'A part of the page kept loading.', { hint: 'Open the page in a browser and look at what keeps loading.' });
}

/** Open an address of the site and wait until its page has settled; returns the response. */
async function go(page, address) {
  let response = null;
  for (let i = 0; ; i += 1) {
    try {
      response = await page.goto(address, { waitUntil: 'domcontentloaded', timeout: WAIT.page });
      break;
    } catch (e) {
      // A redirect of the site's own (after a login or a logout) cuts the first navigation short.
      if (i >= 2 || !/ERR_ABORTED|interrupted|ERR_NETWORK_CHANGED/i.test(e.message)) throw e;
    }
  }
  await settle(page);
  return response;
}

/**
 * Click something and wait for the response of the request it sends (a request whose method and address match), then
 * for the page to settle. Returns the response, or null when no such request went out within the budget.
 */
async function clickAndAwait(page, locator, match, budget = WAIT.request) {
  const [response] = await Promise.all([
    page.waitForResponse((r) => match(r.request().method(), r.url()), { timeout: budget }).catch(() => null),
    locator.click(),
  ]);
  await settle(page);
  return response;
}

/** The hostname of the site, for its cookies. */
function host(world) {
  return new URL(base(world)).hostname;
}

/** The cookies of the site in the browser. */
async function siteCookies(world) {
  const h = host(world);
  return (await world.page.context().cookies()).filter((c) => h.endsWith(c.domain.replace(/^\./, '')));
}

/** Forget the browser's session on the site: a visitor. */
async function dropSession(world) {
  const context = world.page.context();
  await context.clearCookies({ domain: host(world) }).catch(async () => {
    const keep = (await context.cookies()).filter((c) => !host(world).endsWith(c.domain.replace(/^\./, '')));
    await context.clearCookies();
    if (keep.length) await context.addCookies(keep);
  });
  world.cmsSignedIn = '';
}

/** The account the back office knows this browser's session as (its email address), asked from its API, or ''. */
async function currentUser(world) {
  const r = await world.page.context().request.get(office(world, '/management/api/v1/user/current'), { failOnStatusCode: false, headers: { Accept: 'application/json' } }).catch(() => null);
  if (!r || r.status() !== 200) return '';
  const me = await r.json().catch(() => ({}));
  return me.email || me.userName || '';
}

/** The back office's login form on the page: its fields and its button. */
function loginForm(page) {
  return {
    email: page.locator('input[name="username"]'),
    password: page.locator('input[name="password"]'),
    button: page.getByRole('button', { name: 'Login', exact: true }),
  };
}

/** Open the back office's login form: after a logout the site first greets with a "Sign in" button. */
async function openLogin(page, world) {
  await go(page, office(world, '/login'));
  const form = loginForm(page);
  const shown = await until(async () => {
    if (await form.email.isVisible().catch(() => false)) return 'form';
    const signIn = page.getByRole('button', { name: /^Sign in/ });
    if (await signIn.isVisible().catch(() => false)) { await signIn.click().catch(() => {}); return ''; }
    if (/\/umbraco\/section\//.test(page.url())) return 'app';
    return '';
  }, WAIT.page);
  if (shown === 'app') throw failure(page, 'The back office shows no login form: the browser is logged in already.', { hint: 'Log out first ("Given I am not logged in").' });
  if (!shown) throw failure(page, 'The back office shows no login form.', { hint: 'Open /umbraco/login in a browser; its scripts may have failed to load.' });
}

/** Fill in the back office's login form with an email address and a password, and send it. It asserts nothing. */
async function submitLogin(page, world, email, password) {
  await openLogin(page, world);
  const form = loginForm(page);
  await form.email.fill(email);
  await form.password.fill(password);
  await clickAndAwait(page, form.button, (m, u) => m === 'POST' && u.includes('/security/back-office/login'));
  await until(async () => /\/umbraco\/section\//.test(page.url()) || Boolean(await loginError(page)), WAIT.page);
  if (/\/umbraco\/section\//.test(page.url())) await appReady(page);
}

/** The login form's refusal on the page, or ''. */
async function loginError(page) {
  const t = await deepText(page, page.locator('umb-login-page, umb-auth-layout').first());
  const m = t.match(/(Oops![^.]*\.[^.]*\.|[^.]*(?:locked|disabled)[^.]*\.)/i);
  return m ? m[1].trim() : '';
}

/** Wait until the back office has started: its sections (or its login form) are on the page. */
async function appReady(page) {
  const ready = await until(async () => {
    if (await page.getByRole('button', { name: /^User profile for / }).isVisible().catch(() => false)) return 'app';
    if (await loginForm(page).email.isVisible().catch(() => false)) return 'login';
    return '';
  }, WAIT.page);
  if (!ready) throw failure(page, 'The back office did not start.', { hint: 'Open /umbraco in a browser; its scripts may have failed to load.' });
  await settle(page);
  return ready;
}

/**
 * Open a route of the back office ("/section/media") and wait until it has settled. A session the back office ended
 * (the account logged in elsewhere) is logged in again, once, and the route opened again.
 */
async function goOffice(page, world, route, again = false) {
  await go(page, office(world, route));
  const state = await appReady(page);
  if (state === 'login' && world.cmsSignedIn && !again) {
    const handle = world.cmsSignedIn;
    sessions.delete(handle);
    world.cmsSignedIn = '';
    await signInAs(world, handle);
    return goOffice(page, world, route, true);
  }
  return state;
}

/**
 * Log in with an account of the users registry: the first time in a run through the login form, after that by putting
 * its session back. Either way the back office must then know the session as that account's.
 */
async function signInAs(world, handle) {
  const page = world.page;
  const user = resolveUser(world, handle);
  const check = async () => same(await currentUser(world), user.email);
  if (world.cmsSignedIn === handle && (await check())) {
    if (!/\/umbraco\/section\//.test(page.url())) await goOffice(page, world, '/section/content');
    return;
  }
  await dropSession(world);
  const kept = sessions.get(handle);
  if (kept) {
    await page.context().addCookies(kept);
    if (await check()) {
      world.cmsSignedIn = handle;
      // The page shows the back office as this account.
      await goOffice(page, world, '/section/content');
      return;
    }
    sessions.delete(handle);
    await dropSession(world);
  }
  await submitLogin(page, world, user.email, user.password);
  if (!(await until(check, WAIT.element))) {
    const said = await loginError(page);
    throw failure(page, `The "${handle}" user could not log in to the back office${said ? `: ${said}` : '.'}`, { hint: `Check its email and password in worldParameters.users; the build of the site makes the account "${user.email}".` });
  }
  sessions.set(handle, await siteCookies(world));
  world.cmsSignedIn = handle;
}

/** The notifications the back office showed on this page since it loaded (each shows for a few seconds only). */
async function notes(page) {
  return page.evaluate(() => (window.cmsNotes || []).slice()).catch(() => []);
}

/** Forget the notifications noted so far on this page (before an action whose own notification a step waits for). */
async function forgetNotes(page) {
  await page.evaluate(() => { window.cmsNotes = []; }).catch(() => {});
}

/** The workspace action of the back office (Save, Save and publish, Save and preview) of the open item, by its label. */
function action(page, label) {
  return page.locator('[data-mark^="workspace-action:"]').and(page.locator(`[label="${label}"]`)).first();
}

/** The modal the back office shows on top (a sidebar or a dialog). */
function modal(page) {
  return page.locator('umb-backoffice-modal-container').locator('uui-modal-sidebar, uui-modal-dialog').last();
}

/**
 * The Management API of the back office, as the manager (worldParameters.manager, an account of the Administrators
 * group), through a request client of its own (its cookies never mix with the browser's). For the clean-up and for
 * reading what the pages do not show; no step makes anything through it.
 */
async function api(world, method, path, body, retried = false) {
  if (!apiClient) {
    const { request } = require('playwright');
    const manager = resolveUser(world, settings(world).manager);
    const client = await request.newContext({ baseURL: base(world), ignoreHTTPSErrors: true, extraHTTPHeaders: { Origin: base(world), Referer: `${base(world)}/umbraco/login` } });
    const r = await client.post('/umbraco/management/api/v1/security/back-office/login', { data: { username: manager.email, password: manager.password }, failOnStatusCode: false });
    if (r.status() !== 200) {
      await client.dispose();
      throw failure(world.page, `The manager could not use the back office's Management API (${r.status()}).`, { hint: 'Check the email and password of the manager in worldParameters.users.' });
    }
    apiClient = client;
  }
  const r = await apiClient.fetch(`/umbraco/management/api/v1${path}`, { method, data: body, headers: { Accept: 'application/json' }, failOnStatusCode: false });
  // The session of the client ends when the manager's account logs in elsewhere: log in again, once.
  if (r.status() === 401 && !retried) {
    await apiClient.dispose().catch(() => {});
    apiClient = null;
    return api(world, method, path, body, true);
  }
  const out = await r.json().catch(() => ({}));
  if (r.status() >= 400) throw failure(world.page, `The back office's Management API refused ${method} ${path} (${r.status()}): ${out.title || out.detail || ''}`, { hint: 'Read the site\'s log.' });
  return out;
}

/** The documents of the content tree (the whole tree, walked): [{ id, name, parent }]. */
async function documents(world) {
  const out = [];
  const walk = async (path, parent, depth) => {
    const r = await api(world, 'GET', `${path}${path.includes('?') ? '&' : '?'}skip=0&take=500`);
    for (const item of r.items || []) {
      const name = (item.variants && item.variants[0] && item.variants[0].name) || '';
      out.push({ id: item.id, name, parent });
      if (item.hasChildren && depth < 10) await walk(`/tree/document/children?parentId=${item.id}`, name, depth + 1);
    }
  };
  await walk('/tree/document/root', '', 0);
  return out;
}

/** The documents in the recycle bin: [{ id, name }]. */
async function trashedDocuments(world) {
  const r = await api(world, 'GET', '/recycle-bin/document/root?skip=0&take=500');
  return (r.items || []).map((i) => ({ id: i.id, name: (i.variants && i.variants[0] && i.variants[0].name) || '' }));
}

/** The media of the library (the whole tree, walked): [{ id, name, parent }]. */
async function media(world) {
  const out = [];
  const walk = async (path, parent, depth) => {
    const r = await api(world, 'GET', `${path}${path.includes('?') ? '&' : '?'}skip=0&take=500`);
    for (const item of r.items || []) {
      const name = (item.variants && item.variants[0] && item.variants[0].name) || '';
      out.push({ id: item.id, name, parent });
      if (item.hasChildren && depth < 10) await walk(`/tree/media/children?parentId=${item.id}`, name, depth + 1);
    }
  };
  await walk('/tree/media/root', '', 0);
  return out;
}

/** The members whose email address is this one: [{ id, email }]. */
async function membersByEmail(world, email) {
  const r = await api(world, 'GET', `/filter/member?filter=${encodeURIComponent(email)}&skip=0&take=100`);
  return (r.items || []).filter((m) => same(m.email, email)).map((m) => ({ id: m.id, email: m.email }));
}

Before(async function () {
  current = this;
  this.cmsSecrets = [];
  this.cmsSignedIn = '';
  // What the scenario made, removed after it: the documents and the media it created (by name) and the members it
  // created (by email address).
  this.cmsDocuments = new Set();
  this.cmsMedia = new Set();
  this.cmsMembers = new Set();
  // A form left with changes asks the browser before it leaves the page ("beforeunload"); unanswered, the browser
  // stays, and the next page never loads. Leaving is what a step that goes elsewhere means.
  if (this.page && !this.page.cmsLeaves) {
    this.page.cmsLeaves = true;
    this.page.on('dialog', (d) => { if (d.type() === 'beforeunload') d.accept().catch(() => {}); });
  }
  // The back office's notifications show for a few seconds only, in shadow roots: each page notes every one it shows.
  if (this.page && !this.page.cmsNotesNoted) {
    this.page.cmsNotesNoted = true;
    await this.page.addInitScript(() => {
      window.cmsNotes = [];
      const seen = new WeakSet();
      const read = (n) => {
        const out = [];
        const walk = (x) => {
          if (x.nodeType === 3) { if (x.textContent.trim()) out.push(x.textContent.trim()); return; }
          if (x.tagName === 'STYLE') return;
          if (x.shadowRoot) walk(x.shadowRoot);
          for (const c of x.childNodes) walk(c);
        };
        walk(n);
        return out.join(' ').replace(/\s+/g, ' ').trim();
      };
      const scan = (root) => {
        for (const n of root.querySelectorAll('*')) {
          if (n.tagName === 'UUI-TOAST-NOTIFICATION' && !seen.has(n)) {
            const t = read(n);
            if (t) {
              seen.add(n);
              window.cmsNotes.push({ text: t, color: n.getAttribute('color') || '' });
            }
          }
          if (n.shadowRoot) scan(n.shadowRoot);
        }
      };
      setInterval(() => scan(document), 100);
    }).catch(() => {});
  }
});

After(async function () {
  if (!this.page) return;
  if (this.cmsDocuments.size) {
    const names = [...this.cmsDocuments];
    for (const d of (await documents(this)).filter((x) => names.some((n) => same(n, x.name)))) {
      await api(this, 'PUT', `/document/${d.id}/move-to-recycle-bin`).catch(() => {});
    }
    for (const d of (await trashedDocuments(this)).filter((x) => names.some((n) => same(n, x.name)))) {
      await api(this, 'DELETE', `/recycle-bin/document/${d.id}`).catch(() => {});
    }
  }
  if (this.cmsMedia.size) {
    const names = [...this.cmsMedia];
    // Children first: a folder goes with what it holds.
    const made = (await media(this)).filter((x) => names.some((n) => same(n, x.name))).reverse();
    for (const m of made) await api(this, 'PUT', `/media/${m.id}/move-to-recycle-bin`).catch(() => {});
    const r = await api(this, 'GET', '/recycle-bin/media/root?skip=0&take=500').catch(() => ({}));
    for (const m of (r.items || []).filter((x) => names.some((n) => same(n, x.variants && x.variants[0] && x.variants[0].name)))) {
      await api(this, 'DELETE', `/recycle-bin/media/${m.id}`).catch(() => {});
    }
  }
  for (const email of this.cmsMembers) {
    for (const m of await membersByEmail(this, email).catch(() => [])) await api(this, 'DELETE', `/member/${m.id}`).catch(() => {});
  }
});

module.exports = {
  WAIT, failure, friendly, hide, base, url, office, settings, resolveUser, until, holds, same, deepText, loading,
  settle, go, clickAndAwait, siteCookies, dropSession, currentUser, loginForm, openLogin, submitLogin, loginError,
  appReady, goOffice, signInAs, notes, forgetNotes, action, modal, api, documents, trashedDocuments, media,
  membersByEmail,
};
