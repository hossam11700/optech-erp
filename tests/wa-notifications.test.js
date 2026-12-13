'use strict';
// The system bell now speaks WhatsApp: an incoming message rings the
// notification panel with the customer's photo, their name and a
// shortened preview, and clicking the item opens that chat. Pins:
//  1. main.js: a `whatsapp` type, `addNotification` carries a photo,
//     the panel item renders it escaped with the type tile as the
//     fallback, and a `whatsapp:` link lands in the WhatsApp section.
//  2. whatsapp.js: only live incoming messages ring it — never your
//     own sends, never a refresh/status event, and never the chat that
//     is already on screen (it is being read right now); the preview
//     collapses to one 80-character line.
//  3. style.css: the photo is a round tile the same size as the icon.
//  4. i18n: no new keys — a nameless sender reuses an existing string.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const mainSrc = read('public', 'js', 'main.js');
const waSrc = read('public', 'js', 'modules', 'whatsapp.js');
const cssSrc = read('public', 'css', 'style.css');
const i18n = read('public', 'js', 'i18n.js');

test('bell: a WhatsApp type that carries the customer photo', () => {
  const types = mainSrc.slice(mainSrc.indexOf('const NOTIF_TYPES'), mainSrc.indexOf('let _notifications'));
  assert.match(types, /whatsapp:\s*\{\s*icon:\s*`?\$\{icon\('whatsapp'\)\}/, 'a whatsapp tile in the type table');
  assert.match(types, /#25D366/, 'painted WhatsApp green');

  const add = mainSrc.slice(mainSrc.indexOf('function addNotification('), mainSrc.indexOf('function _saveNotifs('));
  assert.match(add, /function addNotification\(type, title, message, link, avatar\)/, 'accepts a photo');
  assert.match(add, /avatar: avatar \|\| ''/, 'stores it on the notification');
  assert.match(add, /_renderNotifBadge\(\)/, 'and the bell still counts it');
  // A live message must appear in the panel that is already open —
  // without this the list only refreshes on clear/remove.
  assert.match(add, /getElementById\('notif-panel'\)[^)]*\)\s*_renderNotifPanel\(\)/,
    'an open panel refreshes the moment something new arrives');

  const item = mainSrc.slice(mainSrc.indexOf('function _notifItemHTML('), mainSrc.indexOf('function _timeAgo('));
  assert.match(item, /notif-avatar/, 'the panel renders the photo');
  assert.match(item, /escapeHtml\(n\.avatar\)/, 'escaped before it reaches the markup');
  assert.match(item, /class="notif-icon"/, 'without a photo it falls back to the type tile');
  assert.match(item, /openNotifLink/, 'clicking the row opens what it is about');

  // The link only ever reaches the panel from this file, so it may
  // navigate without touching the legacy empty-link notifications.
  const open = mainSrc.slice(mainSrc.indexOf('function openNotifLink('), mainSrc.indexOf('function _checkSystemNotif('));
  assert.match(open, /whatsapp:/, 'understands the whatsapp link');
  assert.match(open, /showSection\('whatsapp'\)/, 'lands in the WhatsApp section');
  assert.match(open, /waInboxNotifyOpen\(/, 'and asks for that chat to open');
  assert.match(open, /find\(x => x\.id === id\)/, 'looks the notification up by id — never by injected markup');
});

test('bell: the photo is a round tile beside the text', () => {
  const m = cssSrc.match(/\.notif-avatar\s*\{[^}]+\}/);
  assert.ok(m, '.notif-avatar exists in style.css');
  assert.match(m[0], /border-radius:\s*50%/, 'round, not square');
  assert.match(m[0], /object-fit:\s*cover/, 'cropped rather than squashed');
  assert.match(m[0], /34px/, 'the same size as .notif-icon');
  assert.match(m[0], /flex-shrink:\s*0/, 'it never squeezes the text');
});

test('bell: only a live incoming message rings it — one short line of preview', () => {
  // Runs the real handler in a sandbox: photo + name + preview travel
  // together; your own sends, on-screen chats and non-message events
  // stay silent; the preview collapses to a single 80-char line.
  // The label helper ships with the handler now — include its real
  // source so the sandbox sees the same function the page runs.
  const evSrc = waSrc.slice(waSrc.indexOf('function _waCustomerLabels('), waSrc.indexOf('// ── Business API panel'));
  const calls = [];
  const sandbox = {
    _waInbox: {
      jid: '', name: '', phone: '', avatar: '', msgs: [],
      chats: [{
        jid: 'a@s.whatsapp.net', name: 'أحمد', phone: '20111',
        preview: '', ts: 1, avatar: 'data:image/jpeg;base64,AAA', unread: 0
      }]
    },
    _waInboxFind: (jid) => sandbox._waInbox.chats.find((c) => c.jid === jid) || null,
    _waInboxPaintList() {}, _waPaintUnreadBadge() {}, _waInboxPaintMsgs() {},
    _waInboxPaintHead() {}, _waInboxMarkRead() {}, waInboxLoad() {},
    addNotification: (...a) => calls.push(a),
    esc: (s) => String(s), __: (s) => s,
    document: { getElementById: (id) => (id === 'wa-inbox-list' ? { id } : null) }
  };
  vm.runInNewContext(evSrc, sandbox);

  // 1. A live incoming message rings the bell: type, name, preview,
  //    the link that opens the chat, and the photo.
  sandbox._waInboxEvent({
    jid: 'a@s.whatsapp.net', name: 'أحمد', ts: 10, unread: 1, preview: 'مرحبا',
    msg: { id: 'm1', text: 'مرحبا', ts: 10, fromMe: false }
  });
  assert.equal(calls.length, 1, 'one notification for one arrival');
  const [type, title, message, link, avatar] = calls[0];
  assert.equal(type, 'whatsapp', 'rings as a WhatsApp notification');
  assert.equal(title, 'أحمد', 'the customer name is the title');
  assert.equal(message, 'مرحبا', 'the preview is the message');
  assert.equal(link, 'whatsapp:a@s.whatsapp.net', 'clicking opens this exact chat');
  assert.equal(avatar, 'data:image/jpeg;base64,AAA', 'the customer photo travels with it');

  // 2. Your own message never rings it.
  sandbox._waInboxEvent({
    jid: 'a@s.whatsapp.net', ts: 11, preview: 'تمام',
    msg: { id: 'm2', text: 'تمام', ts: 11, fromMe: true }
  });
  assert.equal(calls.length, 1, 'silent for your own sends');

  // 3. The chat open on screen is being read right now — no ring
  //    (the badge clear still runs through _waInboxMarkRead).
  sandbox._waInbox.jid = 'a@s.whatsapp.net';
  sandbox._waInboxEvent({
    jid: 'a@s.whatsapp.net', ts: 12, unread: 2, preview: 'hello',
    msg: { id: 'm3', text: 'hello', ts: 12, fromMe: false }
  });
  assert.equal(calls.length, 1, 'no notification for the conversation on screen');

  // 4. Refreshes, delivery ticks and edits carry no message — silent.
  sandbox._waInbox.jid = '';
  sandbox._waInboxEvent({ refresh: true });
  sandbox._waInboxEvent({ jid: 'a@s.whatsapp.net', status: { id: 'm1', status: 'read' } });
  sandbox._waInboxEvent({ jid: 'a@s.whatsapp.net', removed: 'm1' });
  assert.equal(calls.length, 1, 'only message arrivals notify');

  // 5. A photo/voice message has no text — its label is the preview.
  sandbox._waInboxEvent({
    jid: 'a@s.whatsapp.net', ts: 13,
    msg: { id: 'm4', text: '', label: '📷 Photo', ts: 13, fromMe: false }
  });
  assert.equal(calls.length, 2, 'media still announces itself');
  assert.equal(calls[1][2], '📷 Photo', 'falls back to the media label');

  // 6. The preview collapses to one short line — no walls of text and
  //    no line breaks tearing the panel row apart.
  const long = 'كلام طويل '.repeat(30).trim();
  sandbox._waInboxEvent({
    jid: 'a@s.whatsapp.net', ts: 14, preview: long,
    msg: { id: 'm5', text: long, ts: 14, fromMe: false }
  });
  assert.equal(calls.length, 3);
  const short = calls[2][2];
  assert.ok(short.length <= 80, 'at most 80 characters, got ' + short.length);
  assert.ok(short.endsWith('…'), 'ends with an ellipsis');
  assert.ok(!/\n/.test(short), 'newlines collapsed into one line');
});

test('bell: a nameless sender reuses an existing translated string', () => {
  assert.match(waSrc, /\__\('Unknown contact'\)/, 'no new key invented for the fallback name');
  assert.ok(i18n.includes('"Unknown contact"'), 'i18n carries the fallback name');
});
