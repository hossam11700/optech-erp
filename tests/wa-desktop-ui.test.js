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
