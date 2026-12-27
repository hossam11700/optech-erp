'use strict';
// Piece 5 — per-section WhatsApp send buttons: text and PDF.
// Invoices and quotations keep their text button and gain a WA PDF
// button; purchase orders (supplierPhone lives on the PO itself) and
// customers gain text + PDF / text buttons; inventory deliberately
// gains none — sharing products is the inbox picker's job (piece 4),
// and product rows carry no phone number. The PDF travels on the
// local leg only (the server already owns the bytes from /api/pdf);
// the business and Web fallbacks carry the text alone, in the same
// local → business → web order every other send respects.
// Pins:
//  1. lib: sendDocument decodes base64 in memory (no filesystem on
//     the way in), sends document + caption, mirrors a documentMessage
//     ref, caches the bytes it already holds, emits, returns the id.
//  2. routes: POST /send takes a `document` payload, caps the base64
//     before the socket, logs the audit row as type document.
//  3. frontend: the text builder resolves records per type (invoice /
//     quotation / PO supplier + totalCostEGP / customer by index) and
//     the chain keeps local → business → web.
//  4. frontend: sendWhatsAppPDF fetches /api/pdf/<kind>/<id> with the
//     auth token, takes the filename from Content-Disposition,
//     base64-encodes the blob, sends document+caption locally, then
//     degrades to text-only business/Web.
//  5. buttons: invoices/quotations/POs/customers carry their handlers;
//     inventory carries none (user decision, pinned). The customers
//     button opens the conversation inside the WhatsApp module and
//     skips the Web leg — the CRM contract, ported (no browser tab).
//  6. i18n: new strings translated.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const libSrc = read('server', 'lib', 'wa-local.js');
const routeSrc = read('server', 'routes', 'wa-local.js');
const mainSrc = read('public', 'js', 'main.js');
const poSrc = read('public', 'js', 'modules', 'purchase_orders.js');
const custSrc = read('public', 'js', 'modules', 'customers.js');
const invSrc = read('public', 'js', 'modules', 'inventory.js');
const i18n = read('public', 'js', 'i18n.js');

test('lib: sendDocument decodes base64, sends document + caption, mirrors and caches', () => {
  const sd = libSrc.slice(libSrc.indexOf('async function sendDocument('), libSrc.indexOf('module.exports'));
  assert.ok(sd.length > 200, 'sendDocument exists');
  assert.match(sd, /Local WhatsApp is not connected/, 'same connectivity guard as sendText');
  assert.match(sd, /Buffer\.from\([^,]+, 'base64'\)/, 'decoded in memory — the body never touches disk on the way in');
  assert.match(sd, /A valid phone number is required/, 'same number guard');
  assert.match(sd, /A valid document is required/, 'empty/garbage base64 refused');
  assert.match(sd, /path\.basename\(/, 'file name basenamed — no traversal out of the request');
  assert.match(sd, /S\.sock\.sendMessage\(jid, \{ document:/, 'sends the document');
  assert.match(sd, /fileName:/, 'with its file name');
  assert.match(sd, /caption:/, 'and the caption');
  assert.match(sd, /documentMessage:/, 'mirrored as a documentMessage so mediaOf records the ref');
  assert.match(sd, /rec\.media\.url =/, 'the sender already has the bytes — cached, no download');
  assert.match(sd, /saveInbox\(\)/, 'the url is persisted');
  assert.match(sd, /emitChat\(chatEvent\(/, 'the stream carries it to the open thread');
  assert.match(sd, /waMessageId/, 'the route can key an optimistic bubble');
  assert.match(libSrc, /sendDocument,|, sendDocument/, 'exported');
  // The caption has to survive storage too: extractText knew image and
  // video captions but not document ones, so a sent/received PDF
  // arrived in the thread with an empty text line.
  const ext = libSrc.slice(libSrc.indexOf('function extractText('), libSrc.indexOf('// Baileys WAMessageStatus'));
  assert.match(ext, /documentMessage && message\.documentMessage\.caption|documentMessage\.caption/, 'document captions become the message text');
});

test('routes: POST /send takes a document, caps it, logs it as document', () => {
  const send = routeSrc.slice(routeSrc.indexOf("router.post('/send'"), routeSrc.indexOf("router.get('/messages'"));
  assert.match(send, /document/, 'the body accepts a document payload');
  assert.match(send, /sendDocument\(/, 'a document goes through sendDocument');
  assert.match(send, /sendImage\(/, 'images keep their path');
  assert.match(send, /sendText\(/, 'text keeps its path');
  assert.match(send, /16 \* 1024 \* 1024/, 'base64 capped before it can reach the socket');
  assert.match(send, /type: \w+ \? \w+ \? 'document' : 'image' : 'text'|'document'/, 'logged with its real type');
});

test('frontend: _waSendLines resolves records per type', () => {
  const lines = mainSrc.slice(mainSrc.indexOf('function _waSendLines('), mainSrc.indexOf('function sendWhatsApp('));
  assert.ok(lines.length > 100, '_waSendLines exists');
  assert.match(lines, /db\.quotations/, 'quotations');
  assert.match(lines, /db\.invoices/, 'invoices');
  assert.match(lines, /db\.purchase_orders/, 'purchase orders');
  assert.match(lines, /db\.customers/, 'customers');
  assert.match(lines, /rec\.client\s*\|\|\s*rec\.name\s*\|\|\s*rec\.supplier/, 'the who line works for all four shapes');
  assert.match(lines, /totalCostEGP/, 'POs total under their own key');
  assert.match(lines, /__\('Total'\)/, 'the total label translated');

  // Run it: invoice line shape must match what shipped before.
  const sb = { db: {
    invoices: [{ id: '7', client: 'Ahmed', total: 5000 }],
    quotations: [], purchase_orders: [{ id: 'PO1', supplier: 'danli', totalCostEGP: 1234.5 }],
    customers: [{ name: 'Sara', company: 'X' }]
  }, __: (s) => s };
  const vm = require('vm');
  vm.runInNewContext(lines, sb);
  const inv = sb._waSendLines('Invoice', '7').split('\n');
  assert.deepEqual(inv, ['Invoice #7', 'Ahmed', 'Total: 5,000 EGP'], 'invoice text unchanged from before');
  const po = sb._waSendLines('PO', 'PO1').split('\n');
  assert.deepEqual(po, ['PO #PO1', 'danli', 'Total: 1,234.5 EGP'], 'PO text carries supplier + totalCostEGP');
  const cust = sb._waSendLines('Customer', '0').split('\n');
  // Piece 6 changed this on purpose: a customer is the person on the
  // other end, so they get greeted by name with their company — the
  // internal `Customer #0` label never reaches a recipient.
  assert.deepEqual(cust, ['Hello Sara 👋', 'X'], 'customer is greeted, not labelled');
});

test('frontend: sendWhatsApp keeps local → business → web order', () => {
  const send = mainSrc.slice(mainSrc.indexOf('function sendWhatsApp('), mainSrc.indexOf('function _waBlobBase64('));
  assert.match(send, /_waSendLines\(/, 'text comes from the shared builder');
  assert.match(send, /\/api\/wa-local\/send/, 'local engine first');
  assert.match(send, /\/api\/wa-business\/send/, 'official API second');
  assert.match(send, /web\.whatsapp\.com\/send/, 'WhatsApp Web last');
  assert.match(send, /window\.open/, 'the Web fallback opens a pre-filled tab');
  const iLocal = send.indexOf('/api/wa-local/send');
  const iBiz = send.indexOf('/api/wa-business/send');
  const iOpen = send.indexOf('window.open');
  assert.ok(iLocal > -1 && iLocal < iBiz && iBiz < iOpen, 'local → business → web, in that order');
});

test('frontend: sendWhatsAppPDF fetches the PDF, sends bytes locally, degrades to text', () => {
  const b64 = mainSrc.slice(mainSrc.indexOf('function _waBlobBase64('), mainSrc.indexOf('async function sendWhatsAppPDF('));
  assert.match(b64, /arrayBuffer\(\)|FileReader/, 'blob → bytes');
  assert.match(b64, /btoa\(/, 'bytes → base64 for the JSON body');

  const pdf = mainSrc.slice(mainSrc.indexOf('async function sendWhatsAppPDF('), mainSrc.indexOf('function renderReceipts('));
  assert.match(pdf, /purchase-order/, 'POs map to the pdf route kind');
  assert.match(pdf, /\/api\/pdf\/'\s*\+|\/api\/pdf\//, 'fetches the server-generated PDF');
  assert.match(pdf, /x-auth-token/, 'with the auth token');
  assert.match(pdf, /Content-Disposition/, 'filename from the header');
  assert.match(pdf, /_waBlobBase64\(/, 'encoded for the body');
  assert.match(pdf, /document:\s*\{/, 'the local leg carries the document payload');
  assert.match(pdf, /name:\s*fname|fileName:\s*fname|name: fname/, 'named');
  assert.match(pdf, /mime:\s*'application\/pdf'/, 'as a pdf');
  assert.match(pdf, /\/api\/wa-local\/send/, 'local engine first');
  assert.match(pdf, /\/api\/wa-business\/send/, 'official API second (text only)');
  assert.match(pdf, /web\.whatsapp\.com\/send/, 'WhatsApp Web last (text only)');
  assert.match(pdf, /Failed to download PDF/, 'a PDF failure toasts, it does not throw');
  const iLocal = pdf.indexOf('/api/wa-local/send');
  const iBiz = pdf.indexOf('/api/wa-business/send');
  const iOpen = pdf.indexOf('window.open');
  assert.ok(iLocal > -1 && iLocal < iBiz && iBiz < iOpen, 'local → business → web, in that order');
  // The fallback legs must NOT try to ship the bytes.
  const bizLeg = pdf.slice(iBiz, iOpen);
  assert.ok(!/document:/.test(bizLeg), 'the business leg is text-only');
});

test('frontend: section buttons — invoices, quotations, POs, customers; none in inventory', () => {
  // Invoices (Phase 7 send gate): both row buttons queue a pending send
  // for owner approval instead of sending directly.
  assert.match(mainSrc, /onclick="docProposeSend\('invoice','\$\{inv\.id\}','text'\)"/, 'invoice text button queues a send');
  assert.match(mainSrc, /onclick="docProposeSend\('invoice','\$\{inv\.id\}','pdf'\)"/, 'invoice PDF button queues a send');
  assert.ok(!/sendWhatsApp\('\$\{esc\(inv\.phone/.test(mainSrc), 'invoice rows never send directly');
  assert.ok(!/sendWhatsAppPDF\('\$\{esc\(inv\.phone/.test(mainSrc), 'invoice PDF rows never send directly');
  // Quotations (Phase 6 send gate): both row buttons queue a pending send
  // for owner approval instead of sending to the customer directly.
  assert.match(mainSrc, /onclick="qProposeSend\('\$\{q\.id\}','text'\)" title="\$\{__\('Send to Customer'\)\}"/, 'quotation text button queues a send');
  assert.match(mainSrc, /title="\$\{__\('Send PDF via WhatsApp'\)\}" onclick="qProposeSend\('\$\{q\.id\}','pdf'\)"/, 'quotation PDF button queues a send');
  assert.ok(!/sendWhatsApp\('\$\{esc\(q\.phone/.test(mainSrc), 'quotation rows never send directly');
  assert.ok(!/sendWhatsAppPDF\('\$\{esc\(q\.phone/.test(mainSrc), 'quotation PDF rows never send directly');
  // Purchase orders: phone lives on the PO (supplierPhone); Phase 7 queues
  // both buttons through the document send gate.
  assert.match(poSrc, /onclick="docProposeSend\('purchase-order','\$\{p\.id\}','text'\)"/, 'PO text button queues a send');
  assert.match(poSrc, /onclick="docProposeSend\('purchase-order','\$\{p\.id\}','pdf'\)"/, 'PO PDF button queues a send');
  assert.ok(!/sendWhatsApp\('\$\{esc\(p\.supplierPhone/.test(poSrc), 'PO rows never send directly');
  assert.ok(!/sendWhatsAppPDF\('\$\{esc\(p\.supplierPhone/.test(poSrc), 'PO PDF rows never send directly');
  // Customers: phone on the record, id = row index (customers have no
  // id field) — the button routes through customersWhatsApp, which
  // opens the chat in the inbox and skips the Web leg (next test).
  assert.match(custSrc, /onclick="customersWhatsApp\(\$\{i\}\)"/, 'customer text button by index');
  assert.match(custSrc, /sendWhatsApp\([^)]*'Customer',String\(i\),!0\)/, 'the handler still sends the Customer greeting, noWeb');
  assert.match(custSrc, /__\('Send via WhatsApp'\)|title=/, 'the new button is labelled for its icon');
  // Inventory: deliberately none — product rows carry no phone.
  assert.ok(!/sendWhatsApp\(/.test(invSrc), 'inventory has no send button (piece 4 owns sharing)');
});

test('frontend: the customers WhatsApp button opens the chat in the inbox, never a tab', () => {
  // The CRM button shipped this contract first (piece 6): the
  // conversation opens inside our own WhatsApp module, the greeting is
  // sent with the Web leg suppressed, and a bad number leaves the chat
  // open and silent instead of spawning a browser tab. The customers
  // row button was still the old direct send — it now routes through
  // the same helper.
  const handler = custSrc.slice(custSrc.indexOf('async function customersWhatsApp('), custSrc.indexOf('function openCustomerModal('));
  assert.ok(handler.length > 100, 'the row button routes through customersWhatsApp');
  assert.match(custSrc, /onclick="customersWhatsApp\(\$\{i\}\)"/, 'the row button calls the handler with its index');
  assert.match(handler, /_crmOpenWaChat\(/, 'opens the conversation inside the WhatsApp module first');
  assert.match(handler, /return await sendWhatsApp\([\s\S]*?!0\)/, 'awaits the send with the Web leg skipped — no tab from here');
  assert.doesNotMatch(handler, /window\.open|_waOpen|web\.whatsapp/, 'this path never reaches a browser tab');
  assert.match(handler, /db\.customers\[i\]/, 'resolves the record by row index (customers have no id)');
  assert.match(handler, /'Customer'/, 'keeps the Customer greeting text');

  // Run it: phone + name reach the opener, and the send is awaited
  // with noWeb — a rejected/false send must not fall through anywhere.
  const vm = require('vm');
  const sb = {
    db: { customers: [{ name: 'Sara', phone: '01012345678' }] },
    _crmOpenWaChat: (phone, name) => { sb.opened = { phone, name }; return true; },
    sendWhatsApp: (phone, type, id, noWeb) => { sb.sent = { phone, type, id, noWeb }; return Promise.resolve(true); },
    toast: () => {}, __: (s) => s
  };
  vm.runInNewContext(handler, sb);
  return sb.customersWhatsApp(0).then(() => {
    assert.deepEqual(sb.opened, { phone: '01012345678', name: 'Sara' }, 'the chat opens with the customer’s own name');
    assert.deepEqual(sb.sent, { phone: '01012345678', type: 'Customer', id: '0', noWeb: true }, 'the greeting is sent with noWeb');
  });
});

test('i18n: every new send string has Arabic', () => {
  const keys = ['WA PDF', 'Send PDF via WhatsApp'];
  for (const k of keys) {
    assert.ok(i18n.includes('"' + k + '"'), 'i18n carries "' + k + '"');
    const m = i18n.match(new RegExp('"' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '":\\s*"([^"]+)"'));
    assert.ok(m && m[1] && m[1] !== k, '"' + k + '" is translated to Arabic');
  }
  // Strings the new code reuses must already exist.
  for (const k of ['Send via WhatsApp', 'Failed to download PDF', 'Message sent via WhatsApp local engine.']) {
    assert.ok(i18n.includes('"' + k + '"'), 'i18n carries reused "' + k + '"');
  }
  const html = read('public', 'index.html');
  assert.match(html, /js\/main\.js\?v=20261227a/, 'main.js cache-busted');
  assert.match(html, /modules\/purchase_orders\.js\?v=20261227a/, 'purchase_orders.js cache-busted');
  assert.match(html, /modules\/customers\.js\?v=20261213/, 'customers.js cache-busted');
});
