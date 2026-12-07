'use strict';
/**
 * Website → Inventory sync UI (spec §3.5 client half):
 * DbClient.loadCollection/setRev, syncWebsiteToInventory (spinner → POST →
 * reload inventory + rev → conditional re-render → toast), and the
 * once-per-session auto-sync guard in renderInventory.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

// ── db-client: loadCollection + setRev ─────────────────────────────────

test('DbClient.loadCollection fetches one collection and clears the token on 401', async () => {
  const src = read('public/js/db-client.js');
  assert.ok(src.includes('loadCollection'), 'loadCollection is defined');
  assert.ok(src.includes('setRev'), 'setRev is defined');
  assert.ok(/return\s*\{[^}]*loadCollection/.test(src.replace(/\s+/g, ' ')), 'loadCollection exported');
  assert.ok(/return\s*\{[^}]*setRev/.test(src.replace(/\s+/g, ' ')), 'setRev exported');

  const requests = [];
  const sandbox = {
    console, setTimeout, clearTimeout,
    /* db-client.js's only top-level side effect is IS_SERVER =
       (location.protocol === …) — stub it so the vm boot can run. */
    location: { protocol: 'http:' },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    fetch: async (url, opts) => {
      requests.push({ url, opts });
      return {
        ok: true, status: 200,
        json: async () => (url.endsWith('/api/db/inventory') ? [{ id: 'r1' }] : {})
      };
    },
    window: {}
  };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'db-client.js' });
  /* db-client.js declares `const DbClient` — a top-level const lives in the
     context's lexical environment, NOT on the sandbox object (verified:
     sandbox.DbClient is undefined after runInContext). Evaluate the
     identifier inside the context to fetch the binding. */
  const DbClient = vm.runInContext('DbClient', sandbox);
  assert.ok(DbClient, 'DbClient global exists');

  const rows = await DbClient.loadCollection('inventory');
  assert.deepEqual(rows, [{ id: 'r1' }], 'bare array returned');
  assert.ok(requests[0].url.endsWith('/api/db/inventory'));

  if (typeof DbClient.setRev === 'function') {
    DbClient.setRev('inventory', 42);
    assert.equal(DbClient.getRev('inventory'), 42, 'setRev updates the cached rev');
  }
});

// ── odoo.js: syncWebsiteToInventory ────────────────────────────────────

function bootOdoo({ postResult } = {}) {
  const calls = { posts: [], toasts: [], spins: [], renders: [] };
  /* The section routers (showSection/_refreshView in main.js) resolve
     `document.getElementById('view-container')` and pass it to
     renderInventory(c) — mirror that exact element so the inventory branch
     can be checked for the right container, not just any truthy value. */
  const viewContainer = { id: 'view-container', innerHTML: '' };
  const sandbox = {
    console, setTimeout, clearTimeout, JSON, Date, Promise,
    window: { addEventListener() {} },
    document: {
      addEventListener() {},
      getElementById: id => (id === 'view-container' ? viewContainer : null),
      querySelectorAll: () => [],
      querySelector: () => null,
      createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }),
      body: { appendChild() {} }
    },
    fetch: async (url, opts) => {
      calls.posts.push({ url, opts });
      const r = typeof postResult === 'function' ? postResult(url, opts) : postResult;
      return {
        ok: r.ok !== false, status: r.status || 200,
        json: async () => r.body || {}
      };
    },
    __: k => k, esc: s => String(s == null ? '' : s), icon: () => '',
    toast: (m, t) => calls.toasts.push([m, t]),
    showBtnSpinner: (b, l) => calls.spins.push(['on', l]),
    hideBtnSpinner: (b, l) => calls.spins.push(['off', l]),
    DbClient: {
      getCurrentUser: () => ({ name: 'Ola' }),
      getToken: () => 'tok',
      loadCollection: async name => { calls.loads = (calls.loads || []).concat(name); return [{ id: 'x' }]; },
      setRev: (name, rev) => { calls.revs = (calls.revs || []).concat([name, rev]); }
    },
    db: { inventory: [{ id: 'old' }], product_categories: [] },
    _currentSection: 'odoo',
    _refreshView() { calls.renders.push('refresh'); },
    /* Strict on purpose: the pre-fix code called renderInventory() with no
       argument, which makes the real renderInventory(container) die on
       container.innerHTML — this stub must surface that, not swallow it. */
    renderInventory(container) {
      if (!container || container.id !== 'view-container') {
        throw new TypeError('renderInventory must receive #view-container, got: ' + (container && container.id));
      }
      calls.renders.push('inventory');
    },
    renderOdooWebsiteProducts() { calls.renders.push('website'); },
    logActivity() {}, saveDB: async () => {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {} }
  };
  vm.createContext(sandbox);
  vm.runInContext(read('public/js/modules/odoo.js'), sandbox, { filename: 'odoo.js' });
  /* odoo.js declares `async function renderOdooWebsiteProducts` at top level;
     a vm function declaration REPLACES the same-named sandbox stub installed
     above (verified: the stub is overwritten at script instantiation). The
     real renderer would then run against this test's null-returning document
     and `calls.renders` could never record 'website'. Re-install the stub
     after the script loads — the standard "stub after module load" pattern;
     the assertions themselves are unchanged. */
  sandbox.renderOdooWebsiteProducts = () => calls.renders.push('website');
  return { sandbox, calls };
}

test('syncWebsiteToInventory POSTs, reloads inventory + rev, re-renders, toasts', async () => {
  const { sandbox, calls } = bootOdoo({
    postResult: { ok: true, body: { ok: true, created: 2, updated: 3, keptLocal: 1, images: 4, errors: 0, rev: 9 } }
  });
  const btn = {};
  await sandbox.syncWebsiteToInventory(btn, {});

  assert.equal(calls.posts.length, 1);
  assert.ok(calls.posts[0].url.endsWith('/api/odoo/sync/products/import'));
  assert.equal(calls.posts[0].opts.method, 'POST');
  assert.deepEqual(calls.loads, ['inventory'], 'inventory reloaded from the server');
  assert.deepEqual(calls.revs, ['inventory', 9], 'server rev adopted (no 409 on next save)');
  assert.ok(calls.renders.includes('website'), 'current odoo section re-rendered');
  assert.ok(calls.spins.some(s => s[0] === 'on') && calls.spins.some(s => s[0] === 'off'), 'button spinner cycled');
  assert.ok(calls.toasts.some(t => /2 created/.test(t[0])), 'success toast carries the counts');
});

test('quiet mode suppresses the success toast but still reloads', async () => {
  const { sandbox, calls } = bootOdoo({
    postResult: { ok: true, body: { ok: true, created: 1, updated: 0, keptLocal: 0, images: 0, errors: 0, rev: 5 } }
  });
  await sandbox.syncWebsiteToInventory(null, { quiet: true });
  assert.deepEqual(calls.loads, ['inventory']);
  assert.equal(calls.toasts.length, 0, 'auto-sync stays silent on success');
});

test('a failed sync always warns and never adopts a rev', async () => {
  const { sandbox, calls } = bootOdoo({ postResult: { ok: false, status: 500, body: { error: 'boom' } } });
  await sandbox.syncWebsiteToInventory(null, {});
  assert.equal((calls.loads || []).length, 0, 'no reload on failure');
  assert.equal((calls.revs || []).length, 0, 'no rev change');
  assert.ok(calls.toasts.some(t => t[1] === 'warn' || t[1] === 'error'), 'failure toast shown');
});

test('a sync while Inventory is on screen re-renders it with the view container', async () => {
  const { sandbox, calls } = bootOdoo({
    postResult: { ok: true, body: { ok: true, created: 4, updated: 1, keptLocal: 0, images: 2, errors: 0, rev: 7 } }
  });
  sandbox._currentSection = 'inventory';
  const d = await sandbox.syncWebsiteToInventory(null, {});

  assert.ok(calls.renders.includes('inventory'), 'the inventory section re-rendered');
  assert.deepEqual(calls.loads, ['inventory'], 'inventory reloaded from the server');
  assert.deepEqual(calls.revs, ['inventory', 7], 'server rev adopted');
  assert.ok(d, 'a successful sync must not be reported as a failure');
  assert.ok(!calls.toasts.some(t => t[1] === 'warn' || t[1] === 'error'),
    'no false failure toast on a successful sync: ' + JSON.stringify(calls.toasts));
});

// ── inventory.js: once-per-session auto-sync + button ──────────────────

test('renderInventory triggers a quiet sync once per session', () => {
  const src = read('public/js/modules/inventory.js');
  assert.ok(src.includes('syncWebsiteToInventory'), 'inventory.js calls the sync');
  assert.ok(src.includes('optech_inv_synced'), 'session guard key present');
  assert.ok(src.includes('renderInventory._synced'), 'module-level guard present');
  assert.ok(src.includes("'Sync website products'") || src.includes('"Sync website products"'),
    'Inventory top bar exposes the sync label (i18n key)');
});

test('the i18n keys for the sync UI exist in Arabic', () => {
  const src = read('public/js/i18n.js');
  for (const key of ['Sync website products', 'Syncing…',
    'Synced: {created} created, {updated} updated, {kept} kept local, {images} images, {errors} errors']) {
    assert.ok(src.includes(JSON.stringify(key).slice(1, -1)) || src.includes(key),
      'i18n key present: ' + key);
  }
});
