'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const waSrc = read('public', 'js', 'modules', 'whatsapp.js');
const i18nSrc = read('public', 'js', 'i18n.js');
const cssSrc = read('public', 'css', 'style.css');
const indexHtml = read('public', 'index.html');

test('chat filters derive rows without changing the canonical chat list', () => {
  const start = waSrc.indexOf('function _waInboxMatchesFilter(');
  const end = waSrc.indexOf('function _waInboxFilterBar(');
  const fnSrc = waSrc.slice(start, end);
  const chats = [
    { jid: 'a', unread: 2, pinned: false, labels: [] },
    { jid: 'b', unread: 0, pinned: true, labels: ['VIP'] },
    { jid: 'g', unread: 0, pinned: false, isGroup: true, labels: [] }
  ];
  const sb = { _waInbox: { filter: 'all', labelFilter: '' }, _waCustomerLabels: () => [] };
  vm.runInNewContext(fnSrc, sb);
  assert.equal(chats.filter(sb._waInboxMatchesFilter).length, 3);
  sb._waInbox.filter = 'unread';
  assert.deepEqual(chats.filter(sb._waInboxMatchesFilter).map(c => c.jid), ['a']);
  sb._waInbox.filter = 'favorites';
  assert.deepEqual(chats.filter(sb._waInboxMatchesFilter).map(c => c.jid), ['b']);
  sb._waInbox.filter = 'groups';
  assert.deepEqual(chats.filter(sb._waInboxMatchesFilter).map(c => c.jid), ['g']);
  sb._waInbox.filter = 'labels'; sb._waInbox.labelFilter = 'VIP';
  assert.deepEqual(chats.filter(sb._waInboxMatchesFilter).map(c => c.jid), ['b']);
});

test('Chats header, filters, label chips and new-chat toggle have Arabic copy', () => {
  for (const id of ['wa-inbox-filters', 'wa-inbox-new-toggle', 'wa-inbox-new-row']) {
    assert.ok(waSrc.includes(id), 'missing ' + id);
  }
  const barSrc = waSrc.slice(waSrc.indexOf('function _waInboxFilterBar('), waSrc.indexOf('function _waInboxPaintFilters('));
  const sb = { _waInbox: { filter: 'all', labelFilter: '' }, _waInboxLabelVocab: () => ['VIP'], esc: (s) => s, __: (s) => s };
  vm.runInNewContext(barSrc, sb);
  for (const action of ['unread', 'favorites', 'groups', 'labels']) {
    sb._waInbox.filter = action;
    assert.ok(sb._waInboxFilterBar().includes("waInboxFilter('" + action + "'"), 'missing filter ' + action);
  }
  assert.match(waSrc, /function waInboxFilter\(filter, label\)/);
  assert.match(waSrc, /_waInbox\.chats\.filter\(_waInboxMatchesFilter\)/);
  for (const key of ['Chats', 'All', 'Unread', 'Favorites', 'Groups', 'Labels', 'No chats match this filter']) {
    assert.ok(i18nSrc.includes('"' + key + '"'), 'missing Arabic for ' + key);
  }
});

test('desktop wallpaper is local and the shell uses WhatsApp panes', () => {
  assert.match(cssSrc, /url\(['"]?\.\.\/assets\/wa-doodle\.svg['"]?\)/);
  assert.match(cssSrc, /body\.dark-mode #wa-inbox-pane\s*\{[^}]*background:\s*#111b21/s);
  assert.match(cssSrc, /body\.dark-mode #wa-inbox-head[\s\S]*?background:\s*#202c33/);
  assert.match(cssSrc, /\.wa-row\s*\{[^}]*min-height:\s*68px/s);
  assert.match(cssSrc, /\.wa-filter-chip\s*\{[^}]*border-radius:\s*999px/s);
  assert.ok(fs.existsSync(path.join(ROOT, 'public', 'assets', 'wa-doodle.svg')));
  assert.match(waSrc, /rect\.width\) - 327/);
});

test('desktop panes shrink on one row and wrap only in stacked mode', () => {
  assert.match(cssSrc, /#wa-inbox-shell\s*\{[^}]*flex-wrap:\s*nowrap/s,
    'a 640px shell must not wrap at 297 + 7 + 360px flex bases');
  assert.match(cssSrc, /@container \(max-width: 625px\)\s*\{\s*#wa-inbox-shell\s*\{[^}]*flex-wrap:\s*wrap/s,
    'the narrow container query explicitly enables wrapping');
});

test('attachment and emoji controls perform real composer actions', () => {
  assert.match(waSrc, /function waAttachMenuToggle\(/);
  assert.match(waSrc, /function waAttachPick\(kind\)/);
  assert.ok(waSrc.includes("input.accept = kind === 'media' ? 'image/*,video/*' : '';"), 'media picker accepts images and videos');
  assert.match(waSrc, /if \(kind === 'product'\) \{ waShareOpen\(\); return; \}/);
  assert.match(waSrc, /function waComposerEmojiToggle\(/);
  assert.match(waSrc, /input\.setRangeText\(emoji, start, end, 'end'\)/);
  assert.match(waSrc, /event\.key === 'Escape'|e\.key === 'Escape'/);
  assert.match(cssSrc, /\.wa-attach-menu\s*\{[^}]*position:\s*absolute/s);
  for (const key of ['Photos and videos', 'File', 'Product', 'Choose emoji']) {
    assert.ok(i18nSrc.includes('"' + key + '"'), 'missing Arabic for ' + key);
  }
});

test('opening a chat expands the initial empty shell to desktop height', () => {
  const open = waSrc.slice(waSrc.indexOf('async function waInboxOpen('), waSrc.indexOf('// Start a chat with any number'));
  assert.match(open, /classList\.remove\('wa-shell-empty'\)/,
    'the first opened chat must remove the collapsed empty-shell class');
});

test('desktop UI assets receive a fresh cache version', () => {
  for (const match of [
    /modules\/whatsapp\.js\?v=20261217a/,
    /css\/style\.css\?v=20261217a/,
    /js\/icons\.js\?v=20261216a/,
    /js\/i18n\.js\?v=20261218c/
  ]) assert.match(indexHtml, match);
});
