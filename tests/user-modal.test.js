'use strict';
// Regression tests for the Admin → Users screen:
//  1. The Edit button's onclick must survive HTML attribute parsing. The old
//     code inlined escapeHtml(JSON.stringify(perms)) into onclick="..." —
//     escapeHtml never escapes quotes, so the first `"` in the JSON ended the
//     attribute and the browser handed JS an unterminated string (SyntaxError,
//     click did nothing).
//  2. openUserModal(id) must resolve the user itself (no positional args) and
//     prefill the form with escaped values.
//  3. The modal must be theme-aware (no hardcoded light-theme colors).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const JS_DIR = path.resolve(__dirname, '..', 'public', 'js');
const AUTH_SRC = fs.readFileSync(path.join(JS_DIR, 'modules', 'auth.js'), 'utf8');
const MAIN_SRC = fs.readFileSync(path.join(JS_DIR, 'main.js'), 'utf8');

// The real esc() from main.js — executed, not re-implemented (no drift).
const ESC_SRC = MAIN_SRC.match(/function esc\(s\)\{[^}]*\}/);
assert.ok(ESC_SRC, 'main.js must define function esc(s){...}');
const esc = vm.runInNewContext(ESC_SRC[0] + '\nesc', {});

// Faithful stand-in for escapeHtml() (textContent → innerHTML): escapes
// & < > but NEVER quotes — exactly why the old inline onclick broke.
const escapeHtml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function boot(users) {
  const el = { innerHTML: '' };
  const modals = [];
  const state = { fetches: 0 };
  const sandbox = {
    console,
    document: { getElementById: id => (id === 'users-list-area' ? el : null) },
    DbClient: {
      IS_SERVER: true,
      getUsers: async () => { state.fetches++; return users; },
    },
    esc, escapeHtml,
    __: k => k, icon: () => '',
    authUnlocked: true,
    toast: () => {},
    openModalShell: html => modals.push(html),
    closeModalShell: () => {},
  };
  vm.createContext(sandbox);
  vm.runInContext(AUTH_SRC, sandbox, { filename: 'auth.js' });
  return { sandbox, el, modals, state };
}

test('Edit button onclick survives HTML attribute parsing and passes only the id', async () => {
  const users = [{
    id: '7', username: 'bob', name: 'Bob "B" O\'Brien',
    role: 'manager', active: true,
    permissions: { dashboard: true, inventory: false },
  }];
  const { sandbox, el } = boot(users);
  await sandbox.loadUsersTable();
  const html = el.innerHTML;

  // A browser ends a double-quoted attribute at the next raw `"`. Compile
  // exactly what the parser would hand to JS — a broken escape = SyntaxError.
  const attrs = [...html.matchAll(/onclick="([^"]*)"/g)].map(m => m[1]);
  assert.ok(attrs.length >= 1, 'row renders an Edit button');
  for (const attr of attrs) {
    assert.doesNotThrow(
      () => new Function('openUserModal', 'doDeleteUser', attr + ';'),
      'onclick must be valid JS after attribute parsing, got: ' + attr,
    );
  }
  const edit = attrs.find(a => a.startsWith('openUserModal'));
  assert.ok(edit, 'an Edit onclick is present');
  let called = null;
  new Function('openUserModal', edit + ';')((...args) => { called = args; });
  assert.deepEqual(called, ['7'], 'onclick must call openUserModal with just the user id');
});

test('openUserModal(id) prefills the edit form from the user record', async () => {
  const users = [{
    id: '7', username: 'bob', name: 'Bob "B"',
    role: 'manager', active: false,
    permissions: { dashboard: true },
  }];
  const { sandbox, modals } = boot(users);
  await sandbox.loadUsersTable(); // populates the cache the modal reads
  await sandbox.openUserModal('7');
  assert.equal(modals.length, 1, 'exactly one modal opened');
  const html = modals[0];
  assert.ok(html.includes('value="Bob &quot;B&quot;"'), 'name prefilled and attribute-safe');
  assert.ok(html.includes('value="bob"'), 'username prefilled');
  assert.match(html, /<option value="manager"[^>]*selected/, 'role prefilled');
  assert.match(html, /<option value="false"[^>]*selected/, 'disabled status prefilled');
  assert.doesNotMatch(html, /<option value="true"[^>]*selected/, 'active must not also be selected');
  assert.match(html, /id="perm-dashboard"[^>]*checked/, 'granted permission checked');
  assert.doesNotMatch(html, /id="perm-inventory"[^>]*checked/, 'denied permission unchecked');
  assert.ok(html.includes('Edit User'), 'edit-mode title');
});

test('openUserModal() with no id renders the New User form without fetching', async () => {
  const { sandbox, modals, state } = boot([]);
  await sandbox.openUserModal();
  assert.equal(state.fetches, 0, 'creating must not hit the network');
  assert.equal(modals.length, 1, 'modal opened');
  const html = modals[0];
  assert.ok(html.includes('New User'), 'create-mode title');
  assert.ok(!html.includes('u-active'), 'no status select when creating');
  assert.ok(html.includes("saveUser('')"), 'create path posts to createUser');
});

test('user modal markup is theme-aware — no hardcoded light-theme styles', async () => {
  const users = [{ id: '7', username: 'bob', name: 'Bob', role: 'user', active: true, permissions: {} }];
  const { sandbox, modals } = boot(users);
  await sandbox.loadUsersTable();
  const seen = [];
  for (const call of [() => sandbox.openUserModal('7'), () => sandbox.openUserModal()]) {
    modals.length = 0;
    await call();
    const html = modals[0];
    assert.ok(html, 'modal opened');
    seen.push(html);
    assert.match(html, /class="crm-modal|var\(--card-bg/, 'modal card uses a theme token');
    for (const bad of [
      'background:white', 'background: white', 'color:#444', 'color:#666',
      'color:#1A4325', 'background:#fafafa', 'border:1.5px solid #ddd',
      'border:1.5px solid #eee', 'background:#f5f5f5', 'color:#aaa',
    ]) {
      assert.ok(!html.includes(bad), 'must not hardcode ' + bad);
    }
  }
  assert.equal(seen.length, 2, 'both edit and create modals checked');
});

test('admin (id 1) username field is readonly with a single style attribute', async () => {
  const users = [{ id: '1', username: 'admin', name: 'Admin', role: 'admin', active: true, permissions: {} }];
  const { sandbox, modals } = boot(users);
  await sandbox.loadUsersTable();
  await sandbox.openUserModal('1');
  const input = modals[0].match(/<input id="u-username"[^>]*>/);
  assert.ok(input, 'username input rendered');
  assert.ok(input[0].includes('readonly'), 'admin username is readonly');
  assert.equal((input[0].match(/style="/g) || []).length, 1, 'exactly one style attribute (old code emitted two)');
  assert.match(input[0], /var\(--bg-gray/, 'readonly tint uses a theme token');
});
