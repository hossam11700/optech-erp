'use strict';
// Piece 6 — CRM: WhatsApp buttons on leads, deal cards and activities,
// plus activity logging. A confirmed send (local or business — never a
// merely-opened Web tab) leaves a trace in the Activities tab as a
// completed whatsapp-typed entry, so the pipeline remembers who was
// contacted and when. The text a lead/customer receives is a greeting
// with the company, not the internal `Type #id` line documents get:
// the recipient IS the person on the other end.
// Pins:
//  1. frontend: _waSendLines greets for Customer/Lead and keeps the
//     document shape (Invoice/PO byte-identical) for the rest.
//  2. frontend: sendWhatsApp and sendWhatsAppPDF hand their chain's
//     result back (true on confirmed send, false otherwise) so a
//     caller can decide whether to log.
//  3. crm: ACT_TYPES grows a whatsapp entry (label through __, the
//     existing whatsapp icon) so it renders in items and the modal.
//  4. crm: lead rows, deal cards (stopPropagation — the card itself
//     opens the editor) and lead-mapped activity items all carry the
//     button.
//  5. crm: crmWhatsApp awaits the send, logs only on success with the
//     activity shape the rest of the module uses (desc/leadId/
//     leadName/date/done, category work, the API route's 100 cap),
//     saves through saveDB and refreshes only what is on screen.
//  6. crm: the button opens the conversation INSIDE this app's own
//     WhatsApp inbox — section switch + the pending-safe opener, with
//     the person's name carried through — and never a WhatsApp Web
//     tab; the sender gains a noWeb opt-out for exactly this caller.
//  7. crm: the activity button resolves its lead by id, then name.
//  8. i18n: new strings translated, cache-busts bumped.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const mainSrc = read('public', 'js', 'main.js');
const crmSrc = read('public', 'js', 'modules', 'crm.js');
const i18n = read('public', 'js', 'i18n.js');
const html = read('public', 'index.html');

test('frontend: _waSendLines greets people, keeps documents system-shaped', () => {
  const lines = mainSrc.slice(mainSrc.indexOf('function _waSendLines('), mainSrc.indexOf('function sendWhatsApp('));
  assert.match(lines, /db\.leads/, 'knows the leads collection');
  assert.match(lines, /__\('Hello'\)/, 'the greeting goes through __');
  assert.match(lines, /type==='Customer'\|\|type==='Lead'/, 'people types share the greeting branch');

  const sb = { db: {
    invoices: [{ id: '7', client: 'Ahmed', total: 5000 }],
    quotations: [], leads: [{ id: 'L9', name: 'مريم', company: 'ACME' }],
    purchase_orders: [{ id: 'PO1', supplier: 'danli', totalCostEGP: 1234.5 }],
    customers: [{ name: 'Sara', company: 'X' }]
  }, __: (s) => (s === 'Hello' ? 'Hello' : s === 'Total' ? 'Total' : s) };
  vm.runInNewContext(lines, sb);

  const cust = sb._waSendLines('Customer', '0').split('\n');
  assert.equal(cust[0], 'Hello Sara 👋', 'the customer is greeted by name');
  assert.equal(cust[1], 'X', 'company follows');
  assert.ok(!cust.some(l => l.startsWith('Customer #')), 'no internal label reaches the recipient');

  const lead = sb._waSendLines('Lead', 'L9').split('\n');
  assert.deepEqual(lead, ['Hello مريم 👋', 'ACME'], 'lead greeting with company');

  const inv = sb._waSendLines('Invoice', '7').split('\n');
  assert.deepEqual(inv, ['Invoice #7', 'Ahmed', 'Total: 5,000 EGP'], 'invoice text unchanged from piece 5');
  const po = sb._waSendLines('PO', 'PO1').split('\n');
  assert.deepEqual(po, ['PO #PO1', 'danli', 'Total: 1,234.5 EGP'], 'PO text unchanged');
});

test('frontend: senders hand their result back to the caller', () => {
  const send = mainSrc.slice(mainSrc.indexOf('function sendWhatsApp('), mainSrc.indexOf('function _waBlobBase64('));
  assert.match(send, /return \(async\(\)=>\{/, 'the chain is returned, not fire-and-forget');
  assert.match(send, /return true/, 'true on a confirmed local/business send');
  assert.match(send, /return false/, 'false when nothing confirmed (web fallback)');
  assert.match(send, /if\(!num&&type!=='Test'\)\{toast\([\s\S]*?;return false;\}/, 'the no-number guard reports failure');
  assert.match(send, /window\.open\(url,'_blank'\)/, 'the default path still falls back to a Web tab');
  assert.match(send, /if\(noWeb\)return false;/, '…but a caller can opt out of the tab (the CRM button does)');

  const pdf = mainSrc.slice(mainSrc.indexOf('async function sendWhatsAppPDF('), mainSrc.indexOf('function renderReceipts('));
  assert.match(pdf, /return true/, 'pdf: true on confirmed send');
  assert.match(pdf, /return false/, 'pdf: false on fallback or failure');
  const returns = pdf.match(/return (?:true|false)/g) || [];
  assert.ok(returns.length >= 4, 'every exit path reports (no phone, pdf fail, confirmed, fallback)');
});

test('crm: ACT_TYPES grows a whatsapp entry', () => {
  const types = crmSrc.slice(crmSrc.indexOf('const ACT_TYPES ='), crmSrc.indexOf('let _crmTab'));
  assert.match(types, /whatsapp:\s*\{/, 'a whatsapp type exists');
  assert.match(types, /label:\s*__\('WhatsApp'\)/, 'label through __');
  assert.match(types, /icon:\s*'whatsapp'/, 'the existing whatsapp icon');
  assert.match(types, /--act-whatsapp-bg/, 'its own background token');
  const css = read('public', 'css', 'style.css');
  assert.match(css, /--act-whatsapp-bg:\s*#/, 'the token is defined');
  assert.equal((css.match(/--act-whatsapp-bg:/g) || []).length, 2, 'light and dark blocks both define it');
});

test('crm: buttons on lead rows, deal cards and activity items', () => {
  const rows = crmSrc.slice(crmSrc.indexOf('function leadsRows('), crmSrc.indexOf('function filterLeads('));
  assert.match(rows, /crmWhatsApp\(/, 'the lead row carries the button');
  assert.match(rows, /btn-success|25D366/, 'it stands out from Edit/Del');

  const card = crmSrc.slice(crmSrc.indexOf('function dealCardHTML('), crmSrc.indexOf('let dragId'));
  assert.match(card, /crmWhatsApp\(/, 'the deal card carries the button');
  assert.match(card, /stopPropagation/, 'clicks on it do not open the card editor');

  const item = crmSrc.slice(crmSrc.indexOf('function actItemHTML('), crmSrc.indexOf('async function markActDone('));
  assert.match(item, /crmWhatsAppByActivity\(/, 'activities with a lead carry the button');
  assert.match(item, /a\.leadName\?/, 'only when the activity maps to a lead');
});

test('crm: crmWhatsApp logs only a confirmed send, as the module shapes activities', () => {
  const wa = crmSrc.slice(crmSrc.indexOf('async function crmWhatsApp('), crmSrc.indexOf('function crmWhatsAppByActivity('));
  assert.match(wa, /await sendWhatsApp\(/, 'awaits the real send');
  assert.match(wa, /sendWhatsApp\([^)]*!0\)/, 'asks the sender to skip the Web leg — no tab from here');
  assert.match(wa, /_crmOpenWaChat\(/, 'opens the conversation in the inbox before sending');
  assert.doesNotMatch(wa, /window\.open|_waOpen|web\.whatsapp/, 'this path never reaches a browser tab');
  assert.match(wa, /if\(!ok\)return;/, 'an unconfirmed send (bad number, engine down) logs nothing');
  assert.match(wa, /type:\s*'whatsapp'/, 'typed whatsapp');
  assert.match(wa, /category:\s*'work'/, 'the category the activity panes filter on');
  assert.match(wa, /desc:\s*__\('WhatsApp sent to'\)/, 'readable description, translated');
  assert.match(wa, /leadId:/, 'maps back to the lead');
  assert.match(wa, /leadName:/, 'renders in the item without a lookup');
  assert.match(wa, /done:\s*true/, 'it happened — completed, not pending');
  assert.match(wa, /await saveDB\('activities'\)/, 'saved through the module’s own path');
  assert.match(wa, /100/, 'the same 100-entry cap as the API route');
  assert.match(wa, /renderCRMStats\(\)/, 'stats refresh');
  assert.match(wa, /updateBadges\(\)/, 'badges refresh');
  assert.match(wa, /getElementById\('crm-stats'\)/, 'and only while the CRM is on screen');

  const by = crmSrc.slice(crmSrc.indexOf('function crmWhatsAppByActivity('), crmSrc.indexOf('// ── LEADS TABLE ──'));
  assert.match(by, /leadId/, 'resolves the lead by id first');
  assert.match(by, /leadName/, 'falls back to the name older rows carry');
  assert.match(by, /crmWhatsApp\(/, 'then reuses the same send+log path');
});

test('crm: _crmOpenWaChat opens the right conversation inside the inbox', () => {
  const src = crmSrc.slice(crmSrc.indexOf('function _crmOpenWaChat('), crmSrc.indexOf('async function crmWhatsApp('));
  const sb = {
    _waInbox: { chats: [{ jid: '199767552471164@lid', phone: '201121450646' }] },
    showSection: (s) => { sb.shown = s; },
    waInboxNotifyOpen: (jid, name) => { sb.opened = { jid, name }; }
  };
  vm.runInNewContext(src, sb);

  // A thread the store keys by an internal serial: match the phone in
  // the loaded list and open THAT jid — the plain phone jid would
  // render an empty second conversation next to the real one.
  assert.equal(sb._crmOpenWaChat('01121450646', 'أحمد'), true, 'a number we know opens');
  assert.equal(sb.shown, 'whatsapp', 'lands in the WhatsApp section');
  assert.deepEqual(sb.opened, { jid: '199767552471164@lid', name: 'أحمد' }, 'the stored thread, with the person’s name');

  // Never seen: normalise 01… → 201… and fall back to the plain jid.
  sb._crmOpenWaChat('010999999', 'زبون');
  assert.equal(sb.opened.jid, '2010999999@s.whatsapp.net', 'an unseen number gets the phone jid');

  // No number at all: do not navigate to an empty conversation.
  sb.shown = ''; sb.opened = null;
  assert.equal(sb._crmOpenWaChat('', 'x'), false, 'refuses without a number');
  assert.equal(sb.shown, '', 'the section stays where it was');
});

test('crm: the inbox opener carries the caller’s name through both render paths', () => {
  const waSrc = read('public', 'js', 'modules', 'whatsapp.js');
  const notify = waSrc.slice(waSrc.indexOf('function waInboxNotifyOpen('), waSrc.indexOf('// Everything the `chat` stream pushes'));
  assert.match(notify, /waInboxOpen\(jid, name\)/, 'shell on screen: opens with the name now');
  assert.match(notify, /pendingName/, 'shell still rendering: holds the name too');
  const inboxOpen = waSrc.slice(waSrc.indexOf('async function waInboxOpen('), waSrc.indexOf('// Start a chat with any number'));
  assert.match(inboxOpen, /rowName \|\| name/, 'a real contact name wins, the caller’s fills the gap');
  assert.match(inboxOpen, /\\d\[\\d/, 'a phone-shaped row name is not treated as a name at all');
  assert.match(inboxOpen, /_waInbox\.name = _waInbox\.name \|\| r\.chat\.name/, 'the name already shown survives the thread fetch — the server falls back to a phone string');
  const render = waSrc.slice(waSrc.indexOf('function renderWhatsApp('), waSrc.indexOf('// The badge must be right'));
  assert.match(render, /waInboxOpen\(pending, _waInbox\.pendingName/, 'the deferred open carries the name as well');
});

test('i18n: every new CRM string has Arabic', () => {
  for (const k of ['WhatsApp', 'Hello', 'WhatsApp sent to']) {
    assert.ok(i18n.includes('"' + k + '"'), 'i18n carries "' + k + '"');
    const m = i18n.match(new RegExp('"' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '":\\s*"([^"]+)"'));
    assert.ok(m && m[1] && m[1] !== k, '"' + k + '" is translated to Arabic');
  }
  assert.match(html, /js\/main\.js\?v=20261212a/, 'main.js cache-busted again');
  assert.match(html, /modules\/crm\.js\?v=20261212a/, 'crm.js cache-busted');
  assert.match(html, /modules\/whatsapp\.js\?v=20261212c/, 'whatsapp.js cache-busted (the opener gained a name)');
});
