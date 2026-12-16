'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..');
const libSrc = fs.readFileSync(path.join(ROOT, 'server', 'lib', 'wa-local.js'), 'utf8');

test('an incoming reply stores the quoted id and preview', () => {
  const fnSrc = libSrc.slice(libSrc.indexOf('function replyOf('), libSrc.indexOf('function messageRec('));
  const jid = '201111@s.whatsapp.net';
  const chats = new Map([[jid, { jid, unread: 1, ts: 1, last: null }]]);
  const threads = new Map([[jid, new Map()]]);
  const sb = {
    T: { chats, threads }, MAX_THREAD_MSGS: 500,
    isGroupJid: () => false, upsertContact: () => {}, saveInbox: () => {},
    extractText: (m) => String((m && (m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption)) || ''),
    mediaLabel: (m) => m && m.documentMessage ? 'Document' : '',
    mediaOf: () => null,
    secs: (x) => x || 0
  };
  vm.runInNewContext(fnSrc, sb);
  const rec = sb.addThreadMessage({
    key: { remoteJid: jid, fromMe: false, id: 'REPLY-1' }, messageTimestamp: 20,
    message: { extendedTextMessage: {
      text: 'هو ده السعر النهائي؟',
      contextInfo: { stanzaId: 'ORIGINAL-9', quotedMessage: { conversation: 'السعر 1000 جنيه' } }
    } }
  });
  assert.equal(rec.replyTo.id, 'ORIGINAL-9');
  assert.equal(rec.replyTo.text, 'السعر 1000 جنيه');
  assert.equal(chats.get(jid).unread, 1, 'an incoming reply does not clear unread');
});
