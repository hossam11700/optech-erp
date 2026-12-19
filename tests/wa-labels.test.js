'use strict';
// Phase 1a (user request, 2026-12-13): customer LABELS — editable on the
// customer record and shown in the WhatsApp bell notification next to
// the customer's name and photo ("ليبل العميل لو موجود").
// Pins:
//  1. _parseLabels splits on commas / Arabic commas / newlines, trims,
//     dedupes and caps the list (no 40-label mega titles).
//  2. Both save paths keep labels — critically saveCustomerEdit, which
//     rebuilds the record field-by-field and would silently DROP them.
//  3. The add/edit forms expose the input and the rows render chips.
//  4. The bell title carries the labels of the customer whose phone
//     matches (local 01… and international 201… forms both match),
//     and stays untouched when there is no match or no labels.
//  5. i18n + cache-busts.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const custSrc = read('public', 'js', 'modules', 'customers.js');
const waSrc = read('public', 'js', 'modules', 'whatsapp.js');
const i18nSrc = read('public', 'js', 'i18n.js');
const indexHtml = read('public', 'index.html');

test('labels: the parser splits, trims, dedupes and caps', () => {
  const fnSrc = custSrc.slice(custSrc.indexOf('function _parseLabels('), custSrc.indexOf('function filterCustomers('));
  assert.ok(fnSrc.length > 40, '_parseLabels exists in customers.js');
  const sb = {};
  vm.runInNewContext(fnSrc, sb);
  // Spread into a HOST array first: deepEqual compares prototypes, and
  // an array built inside the VM realm is not the host's Array.
  const parse = (x) => [...sb._parseLabels(x)];
  assert.deepEqual(parse('VIP, جملة ,VIP\nمتأخر'), ['VIP', 'جملة', 'متأخر'], 'commas, Arabic commas and newlines all split; duplicates drop');
  assert.deepEqual(parse(''), [], 'empty input is no labels');
  assert.deepEqual(parse('  ,  ,'), [], 'only separators is no labels');
  const many = parse(Array.from({ length: 12 }, (_, i) => 'L' + i).join(','));
  assert.ok(many.length <= 5, 'the list is capped, got ' + many.length);
  const long = parse('x'.repeat(80));
  assert.ok(long[0].length <= 32, 'a single label is length-capped for the bell title');
});

test('labels: both save paths keep them (edit must not drop them)', () => {
  const add = custSrc.slice(custSrc.indexOf('async function saveCustomer()'), custSrc.indexOf('async function deleteCustomer('));
  assert.match(add, /labels:\s*_parseLabels\(document\.getElementById\('c-labels'\)\.value\)/, 'the add save parses c-labels');
  const edit = custSrc.slice(custSrc.indexOf('async function saveCustomerEdit('));
  assert.ok(edit.length > 40, 'saveCustomerEdit found');
  assert.match(edit, /labels:\s*_parseLabels\(document\.getElementById\('ec-labels'\)\.value\)/, 'the edit save parses ec-labels — otherwise editing a customer erased its labels');
  const addForm = custSrc.slice(custSrc.indexOf('function showAddCustomerForm('), custSrc.indexOf('async function saveCustomer()'));
  assert.match(addForm, /c-labels/, 'the add form has the input');
  const editForm = custSrc.slice(custSrc.indexOf('function openCustomerModal('), custSrc.indexOf('async function saveCustomerEdit('));
  assert.match(editForm, /ec-labels/, 'the edit form has the input');
  assert.match(editForm, /labels/, '…pre-filled from the record');
});

test('labels: rows render chips only when the customer has labels', () => {
  const helpers = custSrc.slice(custSrc.indexOf('function _parseLabels('), custSrc.indexOf('function filterCustomers('));
  const rowsSrc = helpers + '\n' + custSrc.slice(custSrc.indexOf('function renderCustomerRows('), custSrc.indexOf('function showAddCustomerForm('));
  const sb = {
    db: { customers: [
      { name: 'With Tags', phone: '0101', labels: ['VIP', 'جملة'] },
      { name: 'No Tags', phone: '0102' }
    ] },
    esc: (s) => String(s), __: (s) => s, icon: () => '',
    customersWhatsApp: () => {}, openCustomerModal: () => {}, deleteCustomer: () => {}
  };
  vm.runInNewContext(rowsSrc, sb);
  const html = sb.renderCustomerRows();
  assert.match(html, /cust-label/, 'a chip class exists');
  assert.match(html, /VIP/, 'the label text is rendered');
  assert.match(html, /جملة/, 'Arabic labels render too');
  const noTags = html.split('<tr>')[2];
  assert.ok(!/cust-label/.test(noTags), 'a customer without labels gets no chip markup');
});

test('labels: the phone matcher handles local and international forms', () => {
  const helperSrc = waSrc.slice(waSrc.indexOf('function _waCustomerLabels('), waSrc.indexOf('function _waInboxEvent('));
  assert.ok(helperSrc.length > 60, '_waCustomerLabels exists in whatsapp.js');
  const sb = { db: { customers: [
    { name: 'Local', phone: '01012345678', labels: ['VIP'] },
    { name: 'Intl', phone: '+20 111 222 333', labels: ['جملة'] },
    { name: 'NoLabels', phone: '01099988877' }
  ] } };
  vm.runInNewContext(helperSrc, sb);
  const labels = (p) => [...sb._waCustomerLabels(p)];
  assert.deepEqual(labels('01012345678'), ['VIP'], 'exact local match');
  assert.deepEqual(labels('201012345678'), ['VIP'], 'international matches the local record');
  assert.deepEqual(labels('01012345678'), labels('+20 10 1234 5678'), 'formatting is irrelevant');
  assert.deepEqual(labels('20111222333'), ['جملة'], 'local matches the international record');
  assert.deepEqual(labels('01099988877'), [], 'a customer without labels yields none');
  assert.deepEqual(labels('20100000000'), [], 'no match yields none');
  assert.deepEqual(labels(''), [], 'empty phone is safe');
});

test('labels: the bell title carries them, and stays clean without them', () => {
  const helperSrc = waSrc.slice(waSrc.indexOf('function _waCustomerLabels('), waSrc.indexOf('function _waInboxEvent('));
  const evSrc = waSrc.slice(waSrc.indexOf('function _waInboxEvent('), waSrc.indexOf('// ── Business API panel'));
  const run = (customers, phone) => {
    const notes = [];
    const sandbox = {
      db: { customers },
      _waInbox: { jid: 'someone-else@s.whatsapp.net', msgs: [], chats: [{ jid: 'a@lid', name: 'A', phone, preview: '', ts: 1, unread: 0 }] },
      _waInboxFind: (jid) => sandbox._waInbox.chats.find((c) => c.jid === jid) || null,
      _waInboxPaintList() {}, _waInboxPaintMsgs() {}, _waInboxPaintHead() {},
      _waPaintUnreadBadge() {}, _waInboxMarkRead: async () => {},
      waInboxLoad: async () => {},
      addNotification: (...args) => notes.push(args),
      esc: (s) => String(s), __: (s) => s, toast() {},
      document: { getElementById: () => null }
    };
    vm.runInNewContext(helperSrc + '\n' + evSrc, sandbox);
    sandbox._waInboxEvent({ jid: 'a@lid', name: 'A', phone, ts: 5, unread: 1, msg: { id: 'm1', text: 'hi', ts: 5 } });
    return notes;
  };
  const tagged = run([{ name: 'A', phone: '01012345678', labels: ['VIP', 'جملة'] }], '201012345678');
  assert.equal(tagged.length, 1, 'an incoming message rings the bell');
  assert.equal(tagged[0][0], 'whatsapp');
  assert.match(tagged[0][1], /VIP/, 'the title carries the customer label');
  assert.match(tagged[0][1], /جملة/, '…all of them');
  assert.match(tagged[0][1], /^A/, '…after the name, not instead of it');

  const untagged = run([{ name: 'A', phone: '01012345678' }], '201012345678');
  assert.equal(untagged[0][1], 'A', 'no labels → the title is exactly the name, as before');
  const stranger = run([], '20100000000');
  assert.equal(stranger[0][1], 'A', 'no matching customer → unchanged');
});

test('labels: i18n and cache-busts', () => {
  for (const key of ['Labels', 'Labels (comma separated)']) {
    assert.ok(i18nSrc.includes('"' + key + '"'), 'missing Arabic entry for ' + key);
  }
  assert.match(indexHtml, /modules\/customers\.js\?v=20261213a/, 'customers.js cache-busted');
  assert.match(indexHtml, /modules\/whatsapp\.js\?v=20261219a/, 'whatsapp.js cache-busted');
  assert.match(indexHtml, /js\/i18n\.js\?v=20261218c/, 'i18n.js cache-busted');
  const css = read('public', 'css', 'style.css');
  assert.match(css, /\.cust-label/, 'the chip has theme-aware styling');
  assert.match(css, /body\.dark-mode \.cust-label/, '…including dark mode');
  assert.match(indexHtml, /css\/style\.css\?v=20261219a/, 'style.css cache-busted');
});
