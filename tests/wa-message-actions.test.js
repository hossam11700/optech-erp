'use strict';
// Message-level WhatsApp parity requested on 2026-12-15: replies,
// forwards, reactions and CRM-compatible chat labels.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const libSrc = read('server', 'lib', 'wa-local.js');
const routeSrc = read('server', 'routes', 'wa-local.js');
const waSrc = read('public', 'js', 'modules', 'whatsapp.js');
const cssSrc = read('public', 'css', 'style.css');
const iconsSrc = read('public', 'js', 'icons.js');
const i18nSrc = read('public', 'js', 'i18n.js');
const indexHtml = read('public', 'index.html');

test('reply passes the stored message as Baileys quoted options', () => {
  const send = libSrc.slice(libSrc.indexOf('async function sendText('), libSrc.indexOf('async function sendImage('));
  assert.match(send, /S\.sock\.sendMessage\(jid, content, quoted \? \{ quoted \} : undefined\)/,
    'Baileys reads quoted from sendMessage options, not from message content');
  assert.match(send, /rec\.replyTo = \{ id: quoted\.id, text: quoted\.text \}/,
    'the outgoing mirror keeps the quote for the bubble and after restart');
  assert.match(routeSrc, /waLocal\.sendText\(target, text, replyTo\)/,
    'the route forwards only the stored message id');
});

test('forward re-sends a stored message, including real media bytes', () => {
  const fn = libSrc.slice(libSrc.indexOf('async function forward('), libSrc.indexOf('// ── Chat labels'));
  assert.match(fn, /T\.threads\.get\(src\)/, 'the source message comes from our store');
  assert.match(fn, /if \(!rec\.media\) return sendText\(/, 'plain text is re-sent as text');
  assert.match(fn, /await fetchMedia\(src, rec\.id\)/, 'media is fetched through the existing cache');
  assert.match(fn, /path\.basename/, 'a media url cannot become a filesystem traversal');
  assert.match(fn, /S\.sock\.sendMessage\(jid, content\)/, 'the bytes go out as a real WhatsApp bubble');
  assert.match(fn, /emitChat\(chatEvent\(jid, nrec\)\)/, 'the destination thread updates live');
  assert.match(routeSrc, /router\.post\('\/forward'/, 'the forward route exists');
  assert.match(routeSrc, /waLocal\.forward\(jid, from, mid\)/, 'and passes source plus destination');
});

test('reactions use the WhatsApp protocol and never become thread messages', () => {
  const react = libSrc.slice(libSrc.indexOf('async function react('), libSrc.indexOf('function applyReaction('));
  assert.match(react, /react: \{ text, key: \{ remoteJid: j, id: rec\.id, fromMe: !!rec\.fromMe \} \}/,
    'the reaction targets the original message key');
  assert.match(react, /emitChat\(\{ jid: j, react:/, 'the open bubble updates over SSE');
  const apply = libSrc.slice(libSrc.indexOf('function applyReaction('), libSrc.indexOf('// ── Forward:'));
  assert.match(apply, /reactionMessage/, 'incoming phone reactions are understood');
  assert.match(apply, /rec\.myReaction|rec\.reactions/, 'and stored on the original record');
  const upsert = libSrc.slice(libSrc.indexOf("sock.ev.on('messages.upsert'"), libSrc.indexOf("sock.ev.on('messages.update'"));
  assert.ok(upsert.indexOf('applyReaction(m)') < upsert.indexOf('addThreadMessage(m)'),
    'reactions are handled before the thread-message parser');
  assert.match(routeSrc, /router\.post\('\/react'/, 'the react route exists');
});

test('labels persist outside engine data and are searchable', () => {
  const labels = libSrc.slice(libSrc.indexOf('function labelsGet('), libSrc.indexOf('// One conversation, oldest'));
  assert.match(labels, /db\.collection\('wa_labels'\)/, 'labels have their own preference collection');
  assert.match(labels, /db\.setCollection\('wa_labels', all\)/, 'changes persist like pins');
  assert.match(labels, /new Set/, 'duplicates are removed');
  assert.match(labels, /slice\(0, 12\)/, 'a chat has a bounded label list');
  assert.match(labels, /emitChat\(\{ jid: j, labels: list \}\)/, 'chips update over SSE');
  const chats = libSrc.slice(libSrc.indexOf('async function getChats('), libSrc.indexOf('async function getChatInfo('));
  assert.ok((chats.match(/labels: getLabels\(/g) || []).length >= 2, 'chat and contact rows both carry labels');
  const search = libSrc.slice(libSrc.indexOf('function searchChats('), libSrc.indexOf('// ── Pinned chats'));
  assert.match(search, /labels\.some\(/, 'search finds a conversation by its label');
  assert.match(routeSrc, /router\.post\('\/labels'/, 'the labels route exists');
});

test('labels initialize as an object, not the database default array', async () => {
  const fnSrc = libSrc.slice(libSrc.indexOf('function labelsGet('), libSrc.indexOf('// One conversation, oldest'));
  let saved = null;
  const sb = {
    db: {
      collection: () => [], // db.collection() initializes an unknown name this way
      setCollection: async (name, value) => { saved = { name, value }; }
    },
    emitChat: () => {}
  };
  vm.runInNewContext(fnSrc, sb);
  await sb.setLabels('201111@s.whatsapp.net', ['VIP', 'VIP', ' جملة ']);
  assert.equal(saved.name, 'wa_labels');
  assert.equal(Array.isArray(saved.value), false, 'JSON would discard named properties on an array');
  assert.deepEqual(Array.from(saved.value['201111@s.whatsapp.net']), ['VIP', 'جملة']);
});

test('message hover menu wires Reply, Forward and React on any bubble', () => {
  const msg = waSrc.slice(waSrc.indexOf('function _waInboxMsgHtml('), waSrc.indexOf('function _waInboxMsgs('));
  for (const action of ['reply', 'forward', 'react']) {
    assert.ok(msg.includes('data-act="' + action + '"'), action + ' is in the menu');
  }
  assert.match(msg, /wa-quote/, 'replies render the quoted original');
  assert.match(msg, /wa-reactions/, 'reaction chips render under the bubble');
  assert.match(waSrc, /body\.replyTo = _waInbox\.reply\.id/, 'the composer sends the quoted id');
  assert.match(waSrc, /_waLocalPost\('\/forward'/, 'forward uses the server route');
  assert.match(waSrc, /_waLocalPost\('\/react'/, 'react uses the server route');
  assert.match(waSrc, /wa-reply-bar/, 'the reply preview sits above the composer');
});

test('CRM labels merge into row chips and profile edits write both sides', () => {
  const row = waSrc.slice(waSrc.indexOf('function _waInboxRow('), waSrc.indexOf('function _waInboxListRows('));
  assert.match(row, /_waCustomerLabels\(c\.phone\)/, 'CRM labels show even before opening the profile');
  assert.match(row, /wa-row-labels/, 'the row has label chips');
  const save = waSrc.slice(waSrc.indexOf('async function _waLabelsSave('), waSrc.indexOf('// ── Contact profile drawer'));
  assert.match(save, /_waLocalPost\('\/labels'/, 'the chat filing is saved');
  assert.match(save, /person\.labels =/, 'the matching CRM person gets the same list');
  assert.match(save, /saveDB\('customers'\)/, 'the CRM record is persisted');
  assert.match(waSrc, /id="wa-prof-label-in"/, 'labels are editable in contact info');
});

test('visual batch: modern pin, visible badge, depth, send icon and mouse resize', () => {
  assert.match(iconsSrc, /'pin':[^\n]*M12 17v5/, 'the modern Lucide pin is installed');
  assert.match(cssSrc, /#wa-unread-badge\s*\{[^}]*position:\s*static;[^}]*margin-inline-start:\s*auto/s,
    'the module badge flows inside its nav row instead of clipping');
  assert.match(cssSrc, /#wa-inbox-thread\s*\{[^}]*background:\s*#e6e1d8/s, 'the chat field is darker');
  assert.match(cssSrc, /body\.dark-mode #wa-inbox-thread\s*\{[^}]*background:\s*#0b141a/s, 'dark mode has depth too');
  const form = waSrc.slice(waSrc.indexOf('function _waInboxThread('), waSrc.indexOf('function _waInboxHtml('));
  assert.match(form, /id="wa-send-btn"[^>]*>[\s\S]*?icon\('send'\)/, 'Send is now the WhatsApp paper-plane icon');
  assert.match(waSrc, /function waComposerInput\(/, 'mic and send swap with the typed text');
  assert.match(waSrc, /id="wa-inbox-resizer"/, 'the pane has a drag grip');
  assert.match(waSrc, /pointerdown/, 'mouse dragging is wired');
  assert.match(waSrc, /localStorage\.setItem\('waPaneW'/, 'the chosen width persists');
  const paint = waSrc.slice(waSrc.indexOf('function _waLocalPaint('), waSrc.indexOf('function _waLocalEvent('));
  assert.match(paint, /_waInboxResizeInit\(\)/, 'the grip works on the initial inbox render too');
});

test('new Arabic strings and all changed assets are cache-busted', () => {
  for (const key of ['Reply', 'Forward', 'React', 'Message actions', 'Forward message', 'No labels yet', 'Add label', 'Remove label', 'Drag to resize']) {
    assert.ok(i18nSrc.includes('"' + key + '"'), 'missing Arabic for ' + key);
  }
  assert.match(indexHtml, /modules\/whatsapp\.js\?v=20261217a/, 'whatsapp.js cache-busted');
  assert.match(indexHtml, /css\/style\.css\?v=20261217a/, 'style.css cache-busted');
  assert.match(indexHtml, /js\/icons\.js\?v=20261216a/, 'icons.js cache-busted');
  assert.match(indexHtml, /js\/i18n\.js\?v=20261218b/, 'i18n.js cache-busted');
});

test('an outgoing message clears that chat unread count', () => {
  const fnSrc = libSrc.slice(libSrc.indexOf('function addThreadMessage('), libSrc.indexOf('function messageRec('));
  const jid = '201111@s.whatsapp.net';
  const chats = new Map([[jid, { jid, name: 'Ahmed', ts: 1, last: null, unread: 4 }]]);
  const threads = new Map([[jid, new Map()]]);
  let saves = 0;
  const sb = {
    T: { chats, threads },
    MAX_THREAD_MSGS: 500,
    isGroupJid: () => false,
    upsertContact: () => {},
    extractText: (m) => (m && m.conversation) || '',
    mediaLabel: () => '',
    mediaOf: () => null,
    replyOf: () => null,
    secs: (x) => x || 0,
    saveInbox: () => { saves += 1; }
  };
  vm.runInNewContext(fnSrc, sb);
  const rec = sb.addThreadMessage({
    key: { remoteJid: jid, fromMe: true, id: 'OUT-1' },
    messageTimestamp: 20,
    message: { conversation: 'تمام، هبعت العرض' }
  });
  assert.equal(rec.fromMe, true);
  assert.equal(chats.get(jid).unread, 0, 'my own latest message means there is nothing unread for me');
  assert.equal(chats.get(jid).last.id, 'OUT-1', 'the outgoing message is now the preview');
  assert.ok(saves > 0, 'the cleared count is persisted');
});
