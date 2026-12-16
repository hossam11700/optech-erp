'use strict';
// Piece 4 — product share: a multi-select picker in the chat composer
// sends each chosen product as its photo plus a caption carrying the
// name, the specs and both prices (excl. / incl. the 14% VAT), through
// the same local → business → WhatsApp Web chain every other send
// uses. Pins:
//  1. lib: sendImage takes the bytes (ERP image store path or data
//     url), sends image+caption, mirrors the message with an
//     imageMessage ref and caches its own bytes so the bubble has a
//     url without ever downloading anything.
//  2. routes: POST /send accepts `image`, size-capped, logged as type
//     image.
//  3. frontend: the composer button opens the picker, selection is a
//     Set, the caption builder formats both prices with 1.14, the
//     chain tries local-with-image first and degrades to caption-only
//     business/Web, product names reach the modal escaped, and an
//     optimistic bubble is upgraded in place when the stream delivers
//     the cached url.
//  4. i18n: every new user-visible string has Arabic.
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
const i18n = read('public', 'js', 'i18n.js');

test('lib: sendImage pulls bytes from the ERP store and mirrors with a url', () => {
  const bytes = libSrc.slice(libSrc.indexOf('function _imageBytes('), libSrc.indexOf('async function sendImage('));
  assert.match(bytes, /\/api\/images\/file\//, 'understands the product image paths');
  assert.match(bytes, /path\.basename/, 'file name only — no path traversal');
  assert.match(bytes, /data\/images|'images'/, 'resolves into the ERP image store');
  assert.match(bytes, /data:image\//, 'and plain data urls too');
  assert.match(bytes, /Buffer\.from\([^,]+,\s*'base64'\)/, 'base64 decoded');

  const send = libSrc.slice(libSrc.indexOf('async function sendImage('), libSrc.indexOf('module.exports'));
  assert.match(send, /Local WhatsApp is not connected/, 'same connectivity guard as sendText');
  assert.match(send, /S\.sock\.sendMessage\(jid, \{ image:/, 'sends the image');
  assert.match(send, /caption:/, 'with its caption');
  assert.match(send, /imageMessage:/, 'mirrored as an imageMessage so mediaOf captures it');
  assert.match(send, /rec\.media\.url =/, 'the sender already has the bytes — cached, no download');
  assert.match(send, /saveInbox\(\)/, 'the url is persisted');
  assert.match(send, /emitChat\(chatEvent\(/, 'the stream carries it to the open thread');
  assert.match(send, /waMessageId/, 'the route can key an optimistic bubble');
});

test('routes: POST /send takes an image, caps it, logs it as image', () => {
  const send = routeSrc.slice(routeSrc.indexOf("router.post('/send'"), routeSrc.indexOf("router.get('/messages'"));
  assert.match(send, /image/, 'the body accepts an image');
  assert.match(send, /sendImage\(/, 'an image goes through sendImage');
  assert.match(send, /sendText\(/, 'text keeps its path');
  assert.match(send, /12 \* 1024 \* 1024|12582912/, 'size-capped before it reaches the socket');
  assert.match(send, /type: \w+ \? 'document' : \w+ \? 'image' : 'text'|type: (?:image|img) \? 'image' : 'text'|type: 'image'/, 'logged with its real type');
});

test('frontend: caption carries name, specs and both prices with 14% VAT', () => {
  const cap = waSrc.slice(waSrc.indexOf('function waShareCaption('), waSrc.indexOf('function _waShareRow('));
  const run = (p) => {
    const sb = { __: (s) => s };
    vm.runInNewContext(cap, sb);
    return sb.waShareCaption(p);
  };

  // Full product: name, specs, both prices — 5000 → 5700 with 14%.
  const full = run({ name: 'OPS Core i5', description: 'RAM 16GB · SSD 512', salePrice: 5000 });
  const lines = full.split('\n');
  assert.equal(lines[0], 'OPS Core i5', 'the name leads');
  assert.equal(lines[1], 'RAM 16GB · SSD 512', 'the specs follow');
  assert.match(lines[2], /Price \(excl\. VAT\): 5[.,]?000 EGP/, 'price excl. VAT: ' + lines[2]);
  assert.match(lines[3], /Price \(incl\. 14% VAT\): 5[.,]?700 EGP/, 'price incl. 14%: ' + lines[3]);
  assert.equal(lines.length, 4, 'exactly four lines');

  // No specs → no blank line.
  const bare = run({ name: 'Cable', salePrice: 100 }).split('\n');
  assert.equal(bare.length, 3, 'three lines without specs');
  assert.match(bare[2], /114 EGP/, '100 → 114 with VAT');

  // The VAT multiplier is the invoice's own 14%.
  assert.match(cap, /1\.14/, 'the 14% multiplier');
  assert.match(cap, /salePrice/, 'priced off the sale price');
  assert.match(cap, /__\('Price \(excl\. VAT\)'\)/, 'labels go through __');
  assert.match(cap, /__\('Price \(incl\. 14% VAT\)'\)/, 'both labels translated');
});

test('frontend: picker modal, multi-select, escaped rows, composer button', () => {
  const open = waSrc.slice(waSrc.indexOf('function waShareOpen('), waSrc.indexOf('function waShareFilter('));
  assert.match(open, /openModalShell\(/, 'uses the app modal shell');
  assert.match(open, /__\('Share products'\)/, 'titled through __');
  assert.match(open, /__\('Search products\.\.\.'\)/, 'searchable');

  const row = waSrc.slice(waSrc.indexOf('function _waShareRow('), waSrc.indexOf('function waShareOpen('));
  assert.match(row, /esc\(String\(p\.name/, 'the product name is escaped');
  assert.match(row, /esc\(String\(p\.description|esc\(specs/, 'the specs are escaped');
  assert.match(row, /waShareToggle\(/, 'each row toggles selection');
  assert.match(row, /1\.14/, 'the modal shows both prices too');

  const tog = waSrc.slice(waSrc.indexOf('function waShareToggle('), waSrc.indexOf('async function waShareSend('));
  assert.match(tog, /new Set\(\)|_waShare\.sel/, 'selection lives in a Set');
  assert.match(tog, /wa-share-count/, 'the counter follows');

  const thread = waSrc.slice(waSrc.indexOf('function _waInboxThread('), waSrc.indexOf('function _waInboxHtml('));
  assert.match(thread, /waAttachPick\('product'\)/, 'the attachment menu carries the product action');
  assert.match(thread, /__\('Product'\)/, 'the action is labelled through __');
});

test('frontend: the chain sends local-with-image, then caption-only fallbacks', () => {
  const send = waSrc.slice(waSrc.indexOf('async function waShareSend('), waSrc.indexOf('async function _waShareOne('));
  assert.match(send, /_waShare\.sel/, 'reads the selection');
  assert.match(send, /waShareCaption\(/, 'every product gets its caption');
  assert.match(send, /__\('Select at least one product'\)/, 'refuses an empty selection');
  assert.match(send, /_waInbox\.jid/, 'sends into the open chat');

  const chain = waSrc.slice(waSrc.indexOf('async function _waShareOne('), waSrc.indexOf('function _waPaintUnreadBadge('));
  assert.match(chain, /\/api\/wa-local\/send/, 'local engine first');
  assert.match(chain, /image:/, 'carrying the image');
  assert.match(chain, /\/api\/wa-business\/send/, 'official API second');
  assert.match(chain, /web\.whatsapp\.com\/send/, 'WhatsApp Web last');
  assert.match(chain, /window\.open/, 'the Web fallback opens a pre-filled tab');
  // The order must be local → business → web.
  const iLocal = chain.indexOf('/api/wa-local/send');
  const iBiz = chain.indexOf('/api/wa-business/send');
  const iWeb = chain.indexOf('web.whatsapp.com/send');
  assert.ok(iLocal > -1 && iLocal < iBiz && iBiz < iWeb, 'local → business → web, in that order');
});

test('frontend: an optimistic bubble is upgraded when the stream brings the url', () => {
  const evSrc = waSrc.slice(waSrc.indexOf('function _waInboxEvent('), waSrc.indexOf('function _waMediaPatch('));
  const paints = [];
  const sandbox = {
    _waInbox: {
      jid: 'a@s.whatsapp.net', name: 'أحمد', phone: '', avatar: '', unread: 0,
      msgs: [{ id: 'M1', fromMe: true, text: 'caption', ts: 1, status: 'sent' }],
      chats: []
    },
    _waInboxFind: () => null,
    _waInboxPaintList() {}, _waPaintUnreadBadge() {},
    _waInboxPaintMsgs() { paints.push(1); }, _waInboxPaintHead() {},
    _waInboxMarkRead() {}, waInboxLoad() {},
    addNotification() {}, esc: (s) => String(s), __: (s) => s,
    document: { getElementById: (id) => (id === 'wa-inbox-list' ? { id } : null) }
  };
  vm.runInNewContext(evSrc, sandbox);

  // The same message id arrives again with the cached url — the copy
  // on screen (caption only) is replaced, not duplicated.
  sandbox._waInboxEvent({
    jid: 'a@s.whatsapp.net', ts: 2,
    msg: { id: 'M1', fromMe: true, text: 'caption', ts: 2, status: 'sent',
           media: { kind: 'image', url: '/media/wa/sent-M1.jpg' } }
  });
  assert.equal(sandbox._waInbox.msgs.length, 1, 'no duplicate bubble');
  assert.equal(sandbox._waInbox.msgs[0].media && sandbox._waInbox.msgs[0].media.url,
    '/media/wa/sent-M1.jpg', 'the url landed on the existing bubble');
  assert.ok(paints.length >= 1, 'repainted so the image shows');

  // A genuinely new message still appends.
  sandbox._waInboxEvent({
    jid: 'a@s.whatsapp.net', ts: 3,
    msg: { id: 'M2', fromMe: false, text: 'تمام', ts: 3 }
  });
  assert.equal(sandbox._waInbox.msgs.length, 2, 'new ids append as before');
});

test('i18n: every new share string has Arabic', () => {
  const keys = [
    'Share products',
    'Price (excl. VAT)',
    'Price (incl. 14% VAT)',
    'Products shared',
    'Select at least one product',
    'No products found'
  ];
  for (const k of keys) {
    assert.ok(i18n.includes('"' + k + '"'), 'i18n carries "' + k + '"');
    const m = i18n.match(new RegExp('"' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '":\\s*"([^"]+)"'));
    assert.ok(m && m[1] && m[1] !== k, '"' + k + '" is translated to Arabic');
  }
  for (const k of ['Share products', 'Price (excl. VAT)', 'Price (incl. 14% VAT)', 'Products shared', 'Select at least one product', 'No products found']) {
    assert.ok(waSrc.includes("__('" + k + "'") || waSrc.includes('"' + k + '"'), 'whatsapp.js uses "' + k + '"');
  }
});
