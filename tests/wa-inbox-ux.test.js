'use strict';
// The 2026-12-15 UX batch (user requests):
//  1. Reading/replying in the phone app clears our unread badge:
//     upsertChat must honor an incoming unreadCount (including 0)
//     instead of keeping prev.unread forever.
//  2. Search across chat names/numbers AND message text, server-side.
//  3. Pinned chats first, like WhatsApp Web, persisted in wa_pins.
//  4. The profile drawer can show an "about" line (best-effort).
//  5. Frontend: attach button, search bar, pin button, data-mid on
//     bubbles, LTR shell (list left / thread right), depth, tighter
//     padding, date AND time on older messages, profile drawer,
//     paperclip icon, i18n keys and cache-busts.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const libSrc = read('server', 'lib', 'wa-local.js');
const waSrc = read('public', 'js', 'modules', 'whatsapp.js');
const cssSrc = read('public', 'css', 'style.css');
const iconsSrc = read('public', 'js', 'icons.js');
const i18nSrc = read('public', 'js', 'i18n.js');
const indexHtml = read('public', 'index.html');

test('unread: upsertChat honors unreadCount (0 clears, absent keeps)', () => {
  const fnSrc = libSrc.slice(libSrc.indexOf('function upsertChat('), libSrc.indexOf('// The protobuf ref behind a photo'));
  const chats = new Map([['a@lid', { jid: 'a@lid', unread: 3, ts: 1 }]]);
  const sb = {
    T: { chats },
    lidMap: { set() {} },
    saveInbox() {},
    phoneFromJid: (j) => String(j).split('@')[0],
    isLidJid: () => false,
    secs: (x) => x || 0
  };
  vm.runInNewContext(fnSrc, sb);
  sb.upsertChat({ id: 'a@lid', name: 'A' });
  assert.equal(chats.get('a@lid').unread, 3, 'an update with no count keeps the previous unread');
  sb.upsertChat({ id: 'a@lid', unreadCount: 0 });
  assert.equal(chats.get('a@lid').unread, 0, 'reading in the phone app clears the badge');
  chats.get('a@lid').unread = 4;
  sb.upsertChat({ id: 'a@lid', unreadCount: 7 });
  assert.equal(chats.get('a@lid').unread, 7, 'WhatsApp’s own count wins when present');
});

test('search: names, numbers and message text all match', () => {
  const fnSrc = libSrc.slice(libSrc.indexOf('function searchChats('), libSrc.indexOf('// ── Pinned chats'));
  const chats = new Map([
    ['201111@s.whatsapp.net', { jid: '201111@s.whatsapp.net', name: 'Ahmed Ramadan', ts: 5, last: { text: 'hello', ts: 5 } }],
    ['201222@s.whatsapp.net', { jid: '201222@s.whatsapp.net', name: 'Sara', ts: 3, last: { text: 'price?', ts: 3 } }]
  ]);
  // Production shape: each thread is a Map(messageId → message), so the
  // search must read .values(), never iterate the Map itself.
  const threadA = new Map([['m1', { id: 'm1', text: 'عايز عرض سعر للشاشة', ts: 5, fromMe: false }]]);
  const threadB = new Map([['m2', { id: 'm2', text: 'نص آخر', ts: 4, fromMe: false }]]);
  const threads = new Map([['201111@s.whatsapp.net', threadA], ['201222@s.whatsapp.net', threadB]]);
  const sb = {
    T: { chats, threads },
    customerContacts: () => ({}),
    contactFor: () => null,
    resolveName: (c, chat) => (chat && chat.name) || '',
    displayPhone: (j) => String(j || '').split('@')[0],
    previewOf: (m) => (m && m.text) || '',
    getLabels: () => []
  };
  vm.runInNewContext(fnSrc, sb);
  const byName = sb.searchChats('ahmed');
  assert.equal(byName.chats.length, 1, 'a name matches');
  assert.equal(byName.chats[0].name, 'Ahmed Ramadan');
  const byPhone = sb.searchChats('201222');
  assert.equal(byPhone.chats.length, 1, 'a number matches');
  assert.equal(byPhone.chats[0].name, 'Sara');
  const byText = sb.searchChats('عرض سعر');
  assert.equal(byText.messages.length, 1, 'message text matches too');
  assert.equal(byText.messages[0].id, 'm1');
  assert.equal(byText.messages[0].jid, '201111@s.whatsapp.net');
  assert.match(byText.messages[0].snippet, /عرض سعر/, 'the snippet carries the hit');
  const empty = sb.searchChats('');
  assert.equal(empty.chats.length, 0, 'an empty query returns no chats');
  assert.equal(empty.messages.length, 0, '…and no messages');
});

test('pins: setPin persists and the list is pinned-first', async () => {
  const pinStart = libSrc.indexOf('function isPinned(');
  const fnSrc = libSrc.slice(libSrc.indexOf('function pinsGet('), pinStart) + '\n' + libSrc.slice(pinStart, libSrc.indexOf('\n', pinStart));
  const pins = [];
  const emitted = [];
  const sb = {
    db: { collection: () => pins, setCollection: async (name, val) => { pins.length = 0; pins.push(...val); } },
    emitChat: (ev) => emitted.push(ev)
  };
  vm.runInNewContext(fnSrc, sb);
  await sb.setPin('a@lid', true);
  assert.ok(pins.includes('a@lid'), 'the pin is persisted');
  assert.ok(sb.isPinned('a@lid'));
  await sb.setPin('a@lid', false);
  assert.ok(!pins.includes('a@lid'), 'unpin removes it');
  assert.ok(emitted.length >= 2, 'each change refreshes the stream');
  // getChats sorts pinned first
  assert.match(libSrc, /Number\(b\.pinned\) - Number\(a\.pinned\)/, 'the list sorts pinned first');
  assert.match(libSrc, /wa_pins/, 'the preference lives in its own collection, not in engine data');
});

test('chat-info: the about line is best-effort, never blocking', () => {
  const fn = libSrc.slice(libSrc.indexOf('async function getChatInfo('), libSrc.indexOf('// ── Search across chats'));
  assert.match(fn, /fetchStatus/, 'it asks WhatsApp for the status line');
  assert.match(fn, /Promise\.race\(/, '…raced so a slow lookup cannot hang the profile');
  assert.match(fn, /about/, '…and returns it');
});

test('frontend: attach, search, pin, data-mid, LTR, depth, date+time, profile', () => {
  const form = waSrc.slice(waSrc.indexOf('function _waInboxThread('), waSrc.indexOf('function _waInboxHtml('));
  assert.match(form, /wa-attach-menu-btn/, 'the composer has an attach menu button');
  assert.match(form, /wa-attach-input/, '…with a real file input');
  assert.match(waSrc, /waAttachSend\(/, '…handled per file');
  assert.match(waSrc, /body\.document = \{ data, name: f\.name/, '…non-images go as documents');
  assert.match(waSrc, /body\.image = 'data:'/, '…images go as images');

  const pane = waSrc.slice(waSrc.indexOf('function _waInboxHtml('), waSrc.indexOf('function _waInboxPaintList('));
  assert.match(pane, /wa-inbox-search/, 'the search bar exists above the list');
  assert.match(pane, /wa-search-results/, '…with a results container');
  assert.match(waSrc, /waSearchOpenMessage\(/, 'message hits open the exact message');
  assert.match(waSrc, /data-mid=/, 'bubbles carry their id for the jump-to-message');
  assert.match(waSrc, /wa-msg-flash/, '…and flash on arrival');

  assert.match(waSrc, /wa-pin-btn/, 'every row has a pin button');
  assert.match(waSrc, /waTogglePin\(/, '…that toggles through the API');
  assert.match(waSrc, /Number\(b\.pinned\) - Number\(a\.pinned\)/, '…and the UI re-sorts pinned first');
  // Visual harmony pass (user: الشكل مش متناسق):
  assert.match(waSrc, /wa-row-meta[\s\S]{0,400}?wa-pin-btn[\s\S]{0,600}?wa-row-time/,
    'the pin leads the timestamp at the top-right, WhatsApp order');
  assert.match(cssSrc, /\.wa-row:hover \.wa-pin-btn,\s*\.wa-pin-btn\.on\s*\{\s*opacity:\s*\.7/,
    'the pin stays hidden until hover — only a pinned chat shows it');
  assert.match(cssSrc, /#wa-inbox-msgs::before\s*\{\s*content:\s*'';\s*margin-top:\s*auto/,
    'a short conversation hugs the bottom instead of floating under a void');
  assert.match(iconsSrc, /'megaphone':/, 'the campaigns card has a real icon (it rendered an empty square)');
  assert.match(waSrc, /border-radius:50%;background:#25D366[\s\S]{0,200}?icon\('megaphone'\)/,
    '…in a circle like the other card icons');

  assert.match(cssSrc, /#wa-inbox-shell\s*\{[^}]*direction:\s*ltr/, 'the shell is LTR: list left, thread right, even in RTL');
  assert.match(cssSrc, /#wa-inbox-thread\s*\{[^}]*box-shadow:\s*inset/, 'the thread has depth (inset shadow)');
  assert.match(cssSrc, /#wa-inbox-msgs\s*\{[^}]*background-image:\s*url\('\.\.\/assets\/wa-doodle\.svg'\)/, '…and a local chat-wallpaper texture');
  assert.match(cssSrc, /\.wa-bubble\s*\{[^}]*padding:\s*6px 10px 4px/, 'bubble padding is tightened');
  assert.match(cssSrc, /\.wa-msg\s*\{[^}]*margin:\s*4px 0/, '…and the message gap too');
  assert.match(cssSrc, /\.wa-msg\.mine \+ \.wa-msg\.mine,[\s\S]*?margin-top:\s*1px/, 'consecutive same-sender bubbles group tightly (WhatsApp grouping)');
  assert.match(cssSrc, /\.wa-bubble\s*\{[^}]*border-radius:\s*12px 12px 12px 4px/, 'rounder corners with a small tail');
  assert.match(cssSrc, /\.wa-msg\.mine \.wa-bubble\s*\{[^}]*border-radius:\s*12px 12px 4px 12px/, '…mirrored on the sent side');
  assert.match(cssSrc, /body\.dark-mode \.wa-msg\.other \.wa-bubble\s*\{[^}]*background:\s*#202c33/, 'received bubbles use WhatsApp dark’s own #202c33');
  assert.match(cssSrc, /\.wa-bubble\s*\{[^}]*max-width:\s*72%/, 'bubbles stay compact like WhatsApp Web');
  assert.match(waSrc, /wa-bubble">\$\{quote\}\$\{inner\}\$\{caption\}<div class="wa-bubble-meta"/,
    'the bubble template carries no whitespace — pre-wrap would turn it into phantom line boxes (a voice note measured 215px instead of 81)');
  assert.match(waSrc, /pad\(d\.getMonth\(\) \+ 1\) \+ ' ' \+ hm/, 'older messages show date AND time');

  assert.match(waSrc, /wa-profile-backdrop/, 'the profile drawer has a backdrop');
  assert.match(waSrc, /waProfileOpen\(\)/, '…opened from the contact header');
  assert.match(waSrc, /_waProfileCustomer\(/, '…merged with the CRM record');
  assert.match(iconsSrc, /'paperclip'/, 'the paperclip icon exists');
  assert.match(indexHtml, /js\/icons\.js\?v=20261216a/, 'icons.js is cache-busted');
});

test('frontend: i18n and cache-busts', () => {
  for (const key of ['Attach files', 'Search chats and messages', 'Pin chat', 'Unpin chat', 'Contact info', 'About']) {
    assert.ok(i18nSrc.includes('"' + key + '"'), 'missing Arabic for ' + key);
  }
  assert.match(indexHtml, /modules\/whatsapp\.js\?v=20261217a/, 'whatsapp.js cache-busted');
  assert.match(indexHtml, /css\/style\.css\?v=20261217a/, 'style.css cache-busted');
  assert.match(indexHtml, /js\/i18n\.js\?v=20261217b/, 'i18n.js cache-busted');
});
